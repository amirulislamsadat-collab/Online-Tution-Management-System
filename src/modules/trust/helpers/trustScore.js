const { Op, fn, col } = require('sequelize');
const {
  User,
  TrialBooking,
  ActiveTuition,
  BatchMember,
  LiveClass,
  ClassAttendance,
  Review,
} = require('../../../models');
const { getHiddenIds, countReportsReceived } = require('./moderation');

/**
 * Feature 12.2 - Trust score out of 100 for each tutor.
 *
 *   Part                     Max   How it is earned
 *   Verification status       25   25 if the account is Verified (Feature 10), else 0
 *   Average rating            30   average stars / 5 x 30 (reviews hidden by reports do not count)
 *   Completed trial classes   15   3 points per completed trial class, up to 5 trials
 *   Class attendance rate     20   attendance rate of the tutor's finished online classes x 20
 *   Reports received          10   starts at 10, minus 2 for every report received, never below 0
 *
 * Everything is calculated from live data every time, so the score is always current.
 */

const WEIGHTS = {
  verification: 25,
  rating: 30,
  trials: 15,
  attendance: 20,
  reports: 10,
};
const POINTS_PER_TRIAL = 3;
const TRIALS_FOR_FULL = WEIGHTS.trials / POINTS_PER_TRIAL; // 5
const POINTS_PER_REPORT = 2;

const round1 = (n) => Math.round(n * 10) / 10;

const levelOf = (score) => {
  if (score >= 80) return { key: 'high', label: 'Highly trusted' };
  if (score >= 60) return { key: 'good', label: 'Trusted' };
  if (score >= 40) return { key: 'fair', label: 'Building trust' };
  return { key: 'low', label: 'New / low trust' };
};

/* --------------------------- data loaders --------------------------- */

// { tutorId: { average, count } } from reviews that are not hidden.
const loadRatings = async (tutorIds) => {
  const hiddenReviewIds = [...(await getHiddenIds('review'))];
  const where = { tutorId: { [Op.in]: tutorIds } };
  if (hiddenReviewIds.length) where.id = { [Op.notIn]: hiddenReviewIds };
  const rows = await Review.findAll({
    attributes: ['tutorId', [fn('AVG', col('rating')), 'average'], [fn('COUNT', col('id')), 'count']],
    where,
    group: ['tutorId'],
    raw: true,
  });
  return Object.fromEntries(
    rows.map((r) => [r.tutorId, { average: Number(r.average), count: Number(r.count) }])
  );
};

// { tutorId: number of completed trial classes }
const loadCompletedTrials = async (tutorIds) => {
  const rows = await TrialBooking.findAll({
    attributes: ['tutorId', [fn('COUNT', col('id')), 'count']],
    where: { tutorId: { [Op.in]: tutorIds }, status: 'completed' },
    group: ['tutorId'],
    raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r.tutorId, Number(r.count)]));
};

/**
 * { tutorId: { held, attended } } over all finished online classes (Feature 14).
 * Same rule as Member 4's attendance page: a class counts for a student only if
 * it started after the student joined the batch, or after the tuition started.
 */
const loadAttendance = async (tutorIds) => {
  const classes = await LiveClass.findAll({
    where: { tutorId: { [Op.in]: tutorIds }, status: 'ended' },
    attributes: ['id', 'tutorId', 'batchId', 'tuitionId', 'createdAt'],
    include: [{ model: ClassAttendance, as: 'attendance', attributes: ['studentId'] }],
  });
  const result = {};
  if (!classes.length) return result;

  const tuitionIds = [...new Set(classes.filter((c) => c.tuitionId).map((c) => c.tuitionId))];
  const batchIds = [...new Set(classes.filter((c) => c.batchId).map((c) => c.batchId))];
  const [tuitions, members] = await Promise.all([
    tuitionIds.length
      ? ActiveTuition.findAll({
          where: { id: { [Op.in]: tuitionIds } },
          attributes: ['id', 'studentId', 'startedAt'],
        })
      : [],
    batchIds.length
      ? BatchMember.findAll({
          where: { batchId: { [Op.in]: batchIds } },
          attributes: ['batchId', 'studentId', 'createdAt'],
        })
      : [],
  ]);

  // Students expected in each batch / tuition, with the time they joined.
  const studentsOf = {};
  tuitions.forEach((t) => {
    studentsOf[`tuition-${t.id}`] = [{ id: t.studentId, since: t.startedAt }];
  });
  members.forEach((m) => {
    const key = `batch-${m.batchId}`;
    (studentsOf[key] = studentsOf[key] || []).push({ id: m.studentId, since: m.createdAt });
  });

  classes.forEach((c) => {
    const key = c.batchId ? `batch-${c.batchId}` : `tuition-${c.tuitionId}`;
    const present = new Set(c.attendance.map((a) => a.studentId));
    const expected = (studentsOf[key] || []).filter((s) => new Date(c.createdAt) >= new Date(s.since));
    const stats = (result[c.tutorId] = result[c.tutorId] || { held: 0, attended: 0 });
    stats.held += expected.length;
    stats.attended += expected.filter((s) => present.has(s.id)).length;
  });
  return result;
};

/* ----------------------------- scoring ----------------------------- */

// Builds the score and its breakdown from the raw numbers of one tutor.
const buildScore = ({ verificationStatus, rating, completedTrials, attendance, reportsReceived }) => {
  const isVerified = verificationStatus === 'verified';
  const ratingAvg = rating && rating.count ? rating.average : null;
  const attendanceRate = attendance && attendance.held ? attendance.attended / attendance.held : null;

  const parts = [
    {
      key: 'verification',
      label: 'Verification status',
      max: WEIGHTS.verification,
      points: isVerified ? WEIGHTS.verification : 0,
      detail: isVerified ? 'Account verified' : 'Account not verified yet',
    },
    {
      key: 'rating',
      label: 'Average rating',
      max: WEIGHTS.rating,
      points: ratingAvg === null ? 0 : round1((ratingAvg / 5) * WEIGHTS.rating),
      detail:
        ratingAvg === null
          ? 'No reviews yet'
          : `${ratingAvg.toFixed(1)} / 5 from ${rating.count} review${rating.count === 1 ? '' : 's'}`,
    },
    {
      key: 'trials',
      label: 'Completed trial classes',
      max: WEIGHTS.trials,
      points: Math.min(completedTrials || 0, TRIALS_FOR_FULL) * POINTS_PER_TRIAL,
      detail: `${completedTrials || 0} completed (${POINTS_PER_TRIAL} points each, up to ${TRIALS_FOR_FULL})`,
    },
    {
      key: 'attendance',
      label: 'Class attendance rate',
      max: WEIGHTS.attendance,
      points: attendanceRate === null ? 0 : round1(attendanceRate * WEIGHTS.attendance),
      detail:
        attendanceRate === null
          ? 'No finished online classes yet'
          : `${Math.round(attendanceRate * 100)}% (${attendance.attended} of ${attendance.held} student seats attended)`,
    },
    {
      key: 'reports',
      label: 'Reports received',
      max: WEIGHTS.reports,
      points: Math.max(0, WEIGHTS.reports - POINTS_PER_REPORT * (reportsReceived || 0)),
      detail:
        reportsReceived
          ? `${reportsReceived} report${reportsReceived === 1 ? '' : 's'} received (−${POINTS_PER_REPORT} each)`
          : 'No reports received',
    },
  ];

  const score = Math.round(parts.reduce((sum, p) => sum + p.points, 0));
  return {
    score,
    outOf: 100,
    level: levelOf(score),
    breakdown: parts,
    stats: {
      verificationStatus,
      averageRating: ratingAvg === null ? null : round1(ratingAvg),
      reviewCount: rating ? rating.count : 0,
      completedTrials: completedTrials || 0,
      attendanceRate: attendanceRate === null ? null : Math.round(attendanceRate * 100),
      reportsReceived: reportsReceived || 0,
    },
  };
};

/**
 * Trust scores for many tutors at once (a few grouped queries, not one per tutor).
 * `tutors` is an array of User rows (needs id and verificationStatus) or ids.
 * Returns a Map: tutorId -> { score, outOf, level, breakdown, stats }.
 */
const computeTrustScores = async (tutors) => {
  let rows = tutors;
  if (rows.length && typeof rows[0] !== 'object') {
    rows = await User.findAll({
      where: { id: { [Op.in]: rows } },
      attributes: ['id', 'verificationStatus'],
    });
  }
  const ids = rows.map((t) => t.id);
  const scores = new Map();
  if (!ids.length) return scores;

  const [ratings, trials, attendance, reports] = await Promise.all([
    loadRatings(ids),
    loadCompletedTrials(ids),
    loadAttendance(ids),
    countReportsReceived(ids),
  ]);

  rows.forEach((t) => {
    scores.set(
      t.id,
      buildScore({
        verificationStatus: t.verificationStatus,
        rating: ratings[t.id],
        completedTrials: trials[t.id],
        attendance: attendance[t.id],
        reportsReceived: reports[t.id],
      })
    );
  });
  return scores;
};

const computeTrustScore = async (tutor) => (await computeTrustScores([tutor])).get(tutor.id);

module.exports = {
  WEIGHTS,
  POINTS_PER_TRIAL,
  POINTS_PER_REPORT,
  computeTrustScores,
  computeTrustScore,
  buildScore,
  levelOf,
};

const { Op } = require('sequelize');
const { User, Review } = require('../../../models');
const { computeTrustScores, computeTrustScore, WEIGHTS } = require('../helpers/trustScore');
const {
  HIDE_THRESHOLD,
  getHiddenIds,
  isHidden,
  getReportedByUser,
  getReasonsFor,
} = require('../helpers/moderation');
const { pendingForTutor } = require('./reviewController');

const BASE = '/tutors';
const MAX_LIST = 100;
// Public fields only: never phone, email or password (Feature 9.2 keeps phone private).
const PUBLIC_ATTRS = [
  'id',
  'name',
  'avatar',
  'area',
  'bio',
  'subjects',
  'qualification',
  'verificationStatus',
  'isActive',
  'role',
  'createdAt',
];
const SORTS = {
  trust: 'Trust score',
  rating: 'Average rating',
  reviews: 'Most reviews',
  name: 'Name (A–Z)',
};

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const reply = (req, res, { status = 200, ok = true, message, redirect, data }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  const type = ok ? 'success' : status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning';
  req.session.flash = { type, message };
  return res.redirect(redirect);
};

const publicTutor = (t) => ({
  id: t.id,
  name: t.name,
  avatar: t.avatar,
  area: t.area,
  bio: t.bio,
  subjects: t.subjects,
  qualification: t.qualification,
  verificationStatus: t.verificationStatus,
  memberSince: t.createdAt,
});

const loadTutor = (id) =>
  User.findOne({ where: { id: Number(id) || 0, role: 'tutor', isActive: true }, attributes: PUBLIC_ATTRS });

// The owner and admins can still open a hidden listing; everyone else cannot.
const canSeeHidden = (viewer, tutorId) => Boolean(viewer && (viewer.id === tutorId || viewer.role === 'admin'));

/* --------------------- tutor list with trust scores --------------------- */

// GET /tutors  &  GET /api/tutors   ?q=&sort=trust|rating|reviews|name
exports.listTutors = async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const sort = Object.prototype.hasOwnProperty.call(SORTS, req.query.sort) ? req.query.sort : 'trust';

    const hiddenTutorIds = [...(await getHiddenIds('tutor'))];
    const where = { role: 'tutor', isActive: true };
    if (hiddenTutorIds.length) where.id = { [Op.notIn]: hiddenTutorIds }; // 11.2: hidden listings
    if (q) {
      const like = { [Op.like]: `%${q}%` };
      where[Op.or] = [{ name: like }, { subjects: like }, { area: like }, { qualification: like }];
    }

    const tutors = await User.findAll({ where, attributes: PUBLIC_ATTRS, limit: 500 });
    const scores = await computeTrustScores(tutors);

    const items = tutors.map((t) => ({ ...publicTutor(t), trust: scores.get(t.id) }));
    const by = {
      trust: (a, b) => b.trust.score - a.trust.score,
      rating: (a, b) => (b.trust.stats.averageRating || 0) - (a.trust.stats.averageRating || 0),
      reviews: (a, b) => b.trust.stats.reviewCount - a.trust.stats.reviewCount,
      name: (a, b) => a.name.localeCompare(b.name),
    }[sort];
    items.sort((a, b) => by(a, b) || a.name.localeCompare(b.name));
    const shown = items.slice(0, MAX_LIST);

    if (wantsJson(req)) {
      return res.json({ success: true, data: { count: shown.length, sort, q, tutors: shown } });
    }
    return res.render('trust/tutors', {
      title: 'Tutors & Trust Scores | OTMS',
      tutors: shown,
      total: items.length,
      q,
      sort,
      sorts: SORTS,
      weights: WEIGHTS,
    });
  } catch (err) {
    console.error('Tutor list error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load tutors.', redirect: '/' });
  }
};

/* ------------------------ one tutor's listing ------------------------ */

// GET /tutors/:id  &  GET /api/tutors/:id
exports.showTutor = async (req, res) => {
  try {
    const viewer = res.locals.currentUser;
    const tutor = await loadTutor(req.params.id);
    if (!tutor) return reply(req, res, { status: 404, ok: false, message: 'Tutor not found.', redirect: BASE });

    const listingHidden = await isHidden('tutor', tutor.id);
    const isOwner = Boolean(viewer && viewer.id === tutor.id);
    if (listingHidden && !canSeeHidden(viewer, tutor.id)) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'This tutor listing is hidden after reports from several users.' });
      }
      return res.status(404).render('trust/tutor-hidden', { title: 'Listing Hidden | OTMS', tutorName: tutor.name });
    }

    const [trust, allReviews] = await Promise.all([
      computeTrustScore(tutor),
      Review.findAll({
        where: { tutorId: tutor.id },
        include: [{ model: User, as: 'student', attributes: ['id', 'name', 'avatar'] }],
        order: [['createdAt', 'DESC']],
      }),
    ]);

    // 11.2: reviews hidden by reports are not shown (their author sees them on /reviews).
    const hiddenReviewIds = await getHiddenIds('review', allReviews.map((r) => r.id));
    const reviews = allReviews
      .filter((r) => !hiddenReviewIds.has(r.id))
      .map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        sourceType: r.sourceType,
        studentId: r.studentId,
        studentName: r.student ? r.student.name : 'Former student',
        studentAvatar: r.student ? r.student.avatar : null,
        createdAt: r.createdAt,
        edited: r.updatedAt - r.createdAt > 1000,
      }));

    const starCounts = [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: reviews.filter((r) => r.rating === stars).length,
    }));

    const data = { tutor: publicTutor(tutor), trust, reviews, listingHidden };
    if (wantsJson(req)) return res.json({ success: true, data });

    // Extra details for the web page, depending on who is looking.
    const isMember = Boolean(viewer && ['student', 'tutor'].includes(viewer.role));
    const [reportedReviews, reportedListing, pendingReviews, listingReasons] = await Promise.all([
      isMember ? getReportedByUser(viewer.id, 'review', reviews.map((r) => r.id)) : new Set(),
      isMember && !isOwner ? getReportedByUser(viewer.id, 'tutor', [tutor.id]) : new Set(),
      viewer && viewer.role === 'student' && !isOwner ? pendingForTutor(viewer.id, tutor.id) : [],
      listingHidden ? getReasonsFor('tutor', tutor.id) : [],
    ]);

    return res.render('trust/tutor-profile', {
      title: `${tutor.name} | Tutor | OTMS`,
      ...data,
      starCounts,
      isOwner,
      isMember,
      reportedReviews,
      listingReported: reportedListing.has(tutor.id),
      pendingReviews,
      listingReasons,
      threshold: HIDE_THRESHOLD,
    });
  } catch (err) {
    console.error('Tutor listing error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load the tutor.', redirect: BASE });
  }
};

// GET /tutors/:id/trust-score  &  GET /api/tutors/:id/trust-score
exports.showTrustScore = async (req, res) => {
  try {
    const viewer = res.locals.currentUser;
    const tutor = await loadTutor(req.params.id);
    if (!tutor) return res.status(404).json({ success: false, message: 'Tutor not found.' });
    if ((await isHidden('tutor', tutor.id)) && !canSeeHidden(viewer, tutor.id)) {
      return res.status(404).json({ success: false, message: 'This tutor listing is hidden after reports from several users.' });
    }
    const trust = await computeTrustScore(tutor);
    return res.json({ success: true, data: { tutorId: tutor.id, name: tutor.name, ...trust } });
  } catch (err) {
    console.error('Trust score error:', err);
    return res.status(500).json({ success: false, message: 'Failed to calculate the trust score.' });
  }
};

// GET /tutors/:id/reviews  &  GET /api/tutors/:id/reviews
exports.listTutorReviews = async (req, res) => {
  try {
    const viewer = res.locals.currentUser;
    const tutor = await loadTutor(req.params.id);
    if (!tutor) return res.status(404).json({ success: false, message: 'Tutor not found.' });
    if ((await isHidden('tutor', tutor.id)) && !canSeeHidden(viewer, tutor.id)) {
      return res.status(404).json({ success: false, message: 'This tutor listing is hidden after reports from several users.' });
    }
    const reviews = await Review.findAll({
      where: { tutorId: tutor.id },
      include: [{ model: User, as: 'student', attributes: ['id', 'name'] }],
      order: [['createdAt', 'DESC']],
    });
    const hidden = await getHiddenIds('review', reviews.map((r) => r.id));
    const visible = reviews
      .filter((r) => !hidden.has(r.id))
      .map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        sourceType: r.sourceType,
        studentName: r.student ? r.student.name : 'Former student',
        createdAt: r.createdAt,
      }));
    const average = visible.length ? visible.reduce((s, r) => s + r.rating, 0) / visible.length : null;
    return res.json({
      success: true,
      data: {
        tutorId: tutor.id,
        averageRating: average === null ? null : Math.round(average * 10) / 10,
        count: visible.length,
        reviews: visible,
      },
    });
  } catch (err) {
    console.error('Tutor reviews error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load reviews.' });
  }
};

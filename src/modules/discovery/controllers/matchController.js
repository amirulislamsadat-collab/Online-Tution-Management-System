const { Op, fn, col } = require('sequelize');
const { User, TuitionPost, TuitionApplication, ActiveTuition, GroupBatch } = require('../../../models');
const { getBlockedUserIds } = require('../../trust/helpers/relationship');
const { getHiddenIds } = require('../../trust/helpers/moderation');
const { WEIGHTS, MAX_DISTANCE_KM, calculateMatchScore, subjectMatch } = require('../helpers/matchScore');

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const fail = (req, res, status, message, redirect = '/tuitions/my-posts') => {
  if (wantsJson(req)) return res.status(status).json({ success: false, message });
  req.session.flash = { type: status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning', message };
  return res.redirect(redirect);
};

// Average fee per tutor for the given tutor ids, as a Map(tutorId -> number).
const averageFees = async (Model, field, tutorIds) => {
  const rows = await Model.findAll({
    attributes: ['tutorId', [fn('AVG', col(field)), 'avgFee']],
    where: { tutorId: { [Op.in]: tutorIds }, [field]: { [Op.ne]: null } },
    group: ['tutorId'],
    raw: true,
  });
  return new Map(rows.map((r) => [r.tutorId, Number(r.avgFee)]));
};

// Subjects a tutor is known to teach: the ones on their profile plus the ones they run batches for.
// Returns Map(tutorId -> "Physics, Higher Math"), without duplicates.
const subjectsByTutor = async (tutors) => {
  const batches = await GroupBatch.findAll({
    attributes: ['tutorId', 'subject'],
    where: { tutorId: { [Op.in]: tutors.map((t) => t.id) } },
    raw: true,
  });
  const batchSubjects = new Map();
  batches.forEach((b) => {
    if (!batchSubjects.has(b.tutorId)) batchSubjects.set(b.tutorId, []);
    batchSubjects.get(b.tutorId).push(b.subject);
  });

  return new Map(
    tutors.map((t) => {
      const seen = new Set();
      const all = [t.subjects, ...(batchSubjects.get(t.id) || [])]
        .filter(Boolean)
        .map((x) => String(x).trim())
        .filter((x) => {
          const key = x.toLowerCase();
          if (!x || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      return [t.id, all.join(', ')];
    })
  );
};

// GET /discovery/match/posts/:postId  &  GET /api/discovery/match/posts/:postId[?limit=10]
// Feature 3.2: the best tutors for one of the student's own posts, with the score breakdown.
exports.suggestTutors = async (req, res) => {
  try {
    const me = res.locals.currentUser;

    const post = await TuitionPost.findByPk(req.params.postId);
    if (!post) return fail(req, res, 404, 'Tuition post not found.');
    if (post.studentId !== me.id) {
      return fail(req, res, 403, 'You can only see tutor suggestions for your own posts.');
    }

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const studentPoint =
      me.latitude !== null && me.latitude !== undefined && me.longitude !== null && me.longitude !== undefined
        ? { latitude: me.latitude, longitude: me.longitude }
        : null;

    // Leave out tutors the student blocked (or who blocked them) and listings hidden by reports.
    const excludedIds = new Set(await getBlockedUserIds(me.id));
    (await getHiddenIds('tutor')).forEach((id) => excludedIds.add(id));

    const where = { role: 'tutor', isActive: true };
    if (excludedIds.size > 0) where.id = { [Op.notIn]: [...excludedIds] };

    const candidates = await User.findAll({
      where,
      // Public fields only (never phone, email or password hash).
      attributes: [
        'id', 'name', 'area', 'qualification', 'subjects',
        'verificationStatus', 'latitude', 'longitude',
      ],
    });

    // Only tutors who teach the subject (on their profile or through a batch) can be suggested.
    const subjectsOf = candidates.length > 0 ? await subjectsByTutor(candidates) : new Map();
    const teachers = candidates.filter((t) => subjectMatch(post.subject, subjectsOf.get(t.id)).ratio > 0);

    let agreedFees = new Map();
    let quotedFees = new Map();
    let appliedIds = new Set();
    if (teachers.length > 0) {
      const ids = teachers.map((t) => t.id);
      agreedFees = await averageFees(ActiveTuition, 'monthlyFee', ids);
      quotedFees = await averageFees(TuitionApplication, 'expectedFee', ids);
      const applications = await TuitionApplication.findAll({
        where: { postId: post.id },
        attributes: ['tutorId'],
        raw: true,
      });
      appliedIds = new Set(applications.map((a) => a.tutorId));
    }

    const scored = teachers.map((t) => {
      // Usual fee: what the tutor really agreed in past tuitions, else what they quoted when applying.
      const feeSource = agreedFees.has(t.id) ? 'agreed' : quotedFees.has(t.id) ? 'quoted' : null;
      const tutorFee = feeSource === 'agreed' ? agreedFees.get(t.id) : feeSource === 'quoted' ? quotedFees.get(t.id) : null;
      const tutorInfo = {
        subjects: subjectsOf.get(t.id),
        verificationStatus: t.verificationStatus,
        latitude: t.latitude,
        longitude: t.longitude,
      };
      const result = calculateMatchScore({ post, studentPoint, tutor: tutorInfo, tutorFee });
      return {
        id: t.id,
        name: t.name,
        area: t.area,
        qualification: t.qualification,
        subjects: subjectsOf.get(t.id),
        verificationStatus: t.verificationStatus,
        matchScore: result.total,
        matchLabel: result.label,
        distanceKm: result.distanceKm,
        usualFee: tutorFee === null ? null : Math.round(tutorFee),
        feeSource,
        applied: appliedIds.has(t.id),
        breakdown: result.breakdown,
      };
    });

    // Best score first; ties go to the closer tutor, then alphabetically.
    scored.sort(
      (a, b) =>
        b.matchScore - a.matchScore ||
        (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) ||
        a.name.localeCompare(b.name)
    );
    const tutors = scored.slice(0, limit).map((t, i) => ({ rank: i + 1, ...t }));

    const data = {
      post: {
        id: post.id,
        subject: post.subject,
        classLevel: post.classLevel,
        mode: post.mode,
        offeredMonthlyFee: Number(post.offeredMonthlyFee),
        status: post.status,
      },
      studentLocationSet: Boolean(studentPoint),
      weights: WEIGHTS,
      maxDistanceKm: MAX_DISTANCE_KM,
      totalMatching: scored.length,
      count: tutors.length,
      tutors,
    };

    if (wantsJson(req)) return res.json({ success: true, data });
    return res.render('discovery/match-tutors', { title: 'Suggested Tutors | OTMS', ...data });
  } catch (err) {
    console.error('Suggest tutors error:', err);
    return fail(req, res, 500, 'Could not load tutor suggestions.');
  }
};
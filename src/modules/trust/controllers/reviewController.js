const { Op } = require('sequelize');
const {
  sequelize,
  User,
  TrialSlot,
  TrialBooking,
  ActiveTuition,
  LiveClass,
  ClassAttendance,
  Review,
} = require('../../../models');
const { getHiddenIds, getReasonsFor, clearModeration, HIDE_THRESHOLD } = require('../helpers/moderation');

const BASE = '/reviews';
const MIN_COMMENT = 3;
const MAX_COMMENT = 1000;
const TUTOR_ATTRS = ['id', 'name', 'avatar'];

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

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

const validateReview = ({ rating, comment }) => {
  const stars = Number(rating);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { error: 'Please choose a rating from 1 to 5 stars.' };
  }
  const text = typeof comment === 'string' ? comment.trim() : '';
  if (text.length < MIN_COMMENT) return { error: 'Please write a short review.' };
  if (text.length > MAX_COMMENT) return { error: `Your review is too long (max ${MAX_COMMENT} characters).` };
  return { rating: stars, comment: text };
};

const serializeReview = (r, hiddenIds) => ({
  id: r.id,
  tutorId: r.tutorId,
  tutorName: r.tutor ? r.tutor.name : null,
  sourceType: r.sourceType,
  sourceId: r.sourceId,
  rating: r.rating,
  comment: r.comment,
  hidden: hiddenIds ? hiddenIds.has(r.id) : false,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

/* ---------------- what a student may review (Feature 12.1) ---------------- */

// A trial: the student's own booking that the tutor marked as completed (Feature 1.2).
const describeTrial = (b) => ({
  sourceType: 'trial',
  sourceId: b.id,
  tutorId: b.tutorId,
  tutorName: b.tutor ? b.tutor.name : 'Tutor',
  title: `Trial class${b.slot ? `: ${b.slot.subject}` : ''}`,
  when: b.slot ? `${fmtDate(b.slot.date)}${b.slot.mode ? ` · ${b.slot.mode === 'home' ? 'At home' : 'Online'}` : ''}` : '',
});

// A tuition: the student's own tuition (Feature 5) in which they attended at
// least one online class (Feature 14).
const describeTuition = (t) => ({
  sourceType: 'tuition',
  sourceId: t.id,
  tutorId: t.tutorId,
  tutorName: t.tutor ? t.tutor.name : 'Tutor',
  title: `Tuition: ${t.subject} (${t.classLevel})`,
  when: `Since ${fmtDate(t.startedAt)}${t.status === 'ended' ? ' · ended' : ''}`,
});

// Ids of the tuitions (from `tuitionIds`) in which the student attended a class.
const attendedTuitionIds = async (studentId, tuitionIds) => {
  if (!tuitionIds.length) return new Set();
  const rows = await ClassAttendance.findAll({
    where: { studentId },
    attributes: ['id'],
    include: [
      {
        model: LiveClass,
        as: 'liveClass',
        attributes: ['tuitionId'],
        where: { tuitionId: { [Op.in]: tuitionIds } },
      },
    ],
  });
  return new Set(rows.map((r) => r.liveClass.tuitionId));
};

// Every trial / tuition this student can review, whether reviewed or not.
const loadReviewableSources = async (studentId) => {
  const [trials, tuitions] = await Promise.all([
    TrialBooking.findAll({
      where: { studentId, status: 'completed' },
      include: [
        { model: TrialSlot, as: 'slot', attributes: ['subject', 'date', 'mode'] },
        { model: User, as: 'tutor', attributes: TUTOR_ATTRS },
      ],
      order: [['updatedAt', 'DESC']],
    }),
    ActiveTuition.findAll({
      where: { studentId },
      include: [{ model: User, as: 'tutor', attributes: TUTOR_ATTRS }],
      order: [['startedAt', 'DESC']],
    }),
  ]);
  const attended = await attendedTuitionIds(studentId, tuitions.map((t) => t.id));
  return [
    ...trials.filter((b) => b.tutorId !== studentId).map(describeTrial),
    ...tuitions.filter((t) => attended.has(t.id) && t.tutorId !== studentId).map(describeTuition),
  ];
};

/**
 * Checks that `studentId` may review this trial / tuition.
 * Returns { source } or { error: { status, message } }.
 */
const checkSource = async (studentId, sourceType, rawId) => {
  const sourceId = Number(rawId);
  if (!['trial', 'tuition'].includes(sourceType) || !Number.isInteger(sourceId) || sourceId <= 0) {
    return { error: { status: 400, message: 'Choose a completed trial class or a tuition to review.' } };
  }

  if (sourceType === 'trial') {
    const booking = await TrialBooking.findByPk(sourceId, {
      include: [
        { model: TrialSlot, as: 'slot', attributes: ['subject', 'date', 'mode'] },
        { model: User, as: 'tutor', attributes: TUTOR_ATTRS },
      ],
    });
    if (!booking || booking.studentId !== studentId) {
      return { error: { status: 404, message: 'Trial class not found.' } };
    }
    if (booking.status !== 'completed') {
      return { error: { status: 400, message: 'You can review a trial class after the tutor marks it completed.' } };
    }
    if (booking.tutorId === studentId) return { error: { status: 400, message: 'You cannot review yourself.' } };
    return { source: describeTrial(booking) };
  }

  const tuition = await ActiveTuition.findByPk(sourceId, {
    include: [{ model: User, as: 'tutor', attributes: TUTOR_ATTRS }],
  });
  if (!tuition || tuition.studentId !== studentId) {
    return { error: { status: 404, message: 'Tuition not found.' } };
  }
  if (tuition.tutorId === studentId) return { error: { status: 400, message: 'You cannot review yourself.' } };
  const attended = await attendedTuitionIds(studentId, [tuition.id]);
  if (!attended.has(tuition.id)) {
    return {
      error: { status: 400, message: 'You can review this tuition after you attend a class with the tutor.' },
    };
  }
  return { source: describeTuition(tuition) };
};

const renderForm = (res, { review = null, source, values = {}, error = null, status = 200 }) =>
  res.status(status).render('trust/review-form', {
    title: review ? 'Edit Review | OTMS' : 'Write a Review | OTMS',
    review,
    source,
    values: {
      rating: values.rating !== undefined ? Number(values.rating) : review ? review.rating : 0,
      comment: values.comment !== undefined ? values.comment : review ? review.comment : '',
    },
    maxComment: MAX_COMMENT,
    error,
  });

// Loads one of the current student's own reviews, or answers 404.
const loadOwnReview = async (req, res) => {
  const review = await Review.findByPk(req.params.id, {
    include: [{ model: User, as: 'tutor', attributes: TUTOR_ATTRS }],
  });
  if (!review || review.studentId !== res.locals.currentUser.id) {
    reply(req, res, { status: 404, ok: false, message: 'Review not found.', redirect: BASE });
    return null;
  }
  return review;
};

/* ------------------------- pages & endpoints ------------------------- */

// GET /reviews  &  GET /api/reviews
// The student's reviews (with hidden status and report reasons, 11.2) and the
// trials / tuitions still waiting for a review.
exports.myReviews = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const [sources, reviews] = await Promise.all([
      loadReviewableSources(me.id),
      Review.findAll({
        where: { studentId: me.id },
        include: [{ model: User, as: 'tutor', attributes: TUTOR_ATTRS }],
        order: [['updatedAt', 'DESC']],
      }),
    ]);
    const reviewedKeys = new Set(reviews.map((r) => `${r.sourceType}-${r.sourceId}`));
    const pending = sources.filter((s) => !reviewedKeys.has(`${s.sourceType}-${s.sourceId}`));

    const hiddenIds = await getHiddenIds('review', reviews.map((r) => r.id));
    const reasonsById = {};
    await Promise.all(
      [...hiddenIds].map(async (id) => {
        reasonsById[id] = await getReasonsFor('review', id);
      })
    );
    const sourceTitle = Object.fromEntries(sources.map((s) => [`${s.sourceType}-${s.sourceId}`, s]));
    const items = reviews.map((r) => ({
      ...serializeReview(r, hiddenIds),
      source: sourceTitle[`${r.sourceType}-${r.sourceId}`] || null,
      hiddenReasons: reasonsById[r.id] || [],
    }));

    if (wantsJson(req)) return res.json({ success: true, data: { pending, reviews: items } });
    return res.render('trust/reviews', {
      title: 'My Reviews | OTMS',
      pending,
      reviews: items,
      threshold: HIDE_THRESHOLD,
    });
  } catch (err) {
    console.error('My reviews error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load your reviews.', redirect: '/dashboard' });
  }
};

// GET /reviews/new?sourceType=trial|tuition&sourceId=<id>
exports.showCreateForm = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const { source, error } = await checkSource(me.id, req.query.sourceType, req.query.sourceId);
    if (error) return reply(req, res, { status: error.status, ok: false, message: error.message, redirect: BASE });

    const existing = await Review.findOne({ where: { sourceType: source.sourceType, sourceId: source.sourceId } });
    if (existing) {
      req.session.flash = { type: 'info', message: 'You already reviewed this. You can edit your review here.' };
      return res.redirect(`${BASE}/${existing.id}/edit`);
    }
    return renderForm(res, { source });
  } catch (err) {
    console.error('Review form error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open the review form.', redirect: BASE });
  }
};

// POST /reviews  &  POST /api/reviews   { sourceType, sourceId, rating, comment }
exports.createReview = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const { source, error } = await checkSource(me.id, req.body.sourceType, req.body.sourceId);
    if (error) return reply(req, res, { status: error.status, ok: false, message: error.message, redirect: BASE });

    const { error: invalid, rating, comment } = validateReview(req.body);
    if (invalid) {
      if (wantsJson(req)) return res.status(400).json({ success: false, message: invalid });
      return renderForm(res, { source, values: req.body, error: invalid, status: 400 });
    }

    let review;
    try {
      review = await Review.create({
        tutorId: source.tutorId,
        studentId: me.id,
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        rating,
        comment,
      });
    } catch (err) {
      // Once per trial or tuition (unique index on sourceType + sourceId).
      if (err.name === 'SequelizeUniqueConstraintError') {
        return reply(req, res, {
          status: 409,
          ok: false,
          message: 'You have already reviewed this. You can edit your existing review instead.',
          redirect: BASE,
        });
      }
      throw err;
    }

    return reply(req, res, {
      status: 201,
      message: `Thank you! Your review of ${source.tutorName} was posted.`,
      redirect: `/tutors/${source.tutorId}#review-${review.id}`,
      data: { ...serializeReview(review), tutorName: source.tutorName },
    });
  } catch (err) {
    console.error('Create review error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not save your review.', redirect: BASE });
  }
};

// GET /reviews/:id/edit
exports.showEditForm = async (req, res) => {
  try {
    const review = await loadOwnReview(req, res);
    if (!review) return undefined;
    const { source } = await checkSource(review.studentId, review.sourceType, review.sourceId);
    return renderForm(res, {
      review,
      source: source || {
        sourceType: review.sourceType,
        sourceId: review.sourceId,
        tutorId: review.tutorId,
        tutorName: review.tutor ? review.tutor.name : 'Tutor',
        title: review.sourceType === 'trial' ? 'Trial class' : 'Tuition',
        when: '',
      },
    });
  } catch (err) {
    console.error('Edit review form error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open your review.', redirect: BASE });
  }
};

// POST /reviews/:id/edit  &  PUT /api/reviews/:id   { rating, comment }
exports.updateReview = async (req, res) => {
  try {
    const review = await loadOwnReview(req, res);
    if (!review) return undefined;

    const { error: invalid, rating, comment } = validateReview(req.body);
    if (invalid) {
      if (wantsJson(req)) return res.status(400).json({ success: false, message: invalid });
      const { source } = await checkSource(review.studentId, review.sourceType, review.sourceId);
      return renderForm(res, {
        review,
        source: source || { tutorName: review.tutor ? review.tutor.name : 'Tutor', title: 'Review', when: '' },
        values: req.body,
        error: invalid,
        status: 400,
      });
    }

    review.rating = rating;
    review.comment = comment;
    await review.save();
    return reply(req, res, {
      message: 'Your review was updated.',
      redirect: BASE,
      data: serializeReview(review),
    });
  } catch (err) {
    console.error('Update review error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not update your review.', redirect: BASE });
  }
};

// POST /reviews/:id/delete  &  DELETE /api/reviews/:id
exports.deleteReview = async (req, res) => {
  try {
    const review = await loadOwnReview(req, res);
    if (!review) return undefined;
    await sequelize.transaction(async (t) => {
      // Reports about a deleted review are removed with it.
      await clearModeration('review', review.id, t);
      await review.destroy({ transaction: t });
    });
    return reply(req, res, { message: 'Your review was deleted.', redirect: BASE, data: { id: review.id } });
  } catch (err) {
    console.error('Delete review error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not delete your review.', redirect: BASE });
  }
};

// Used by the tutor listing page: what this student can still review for one tutor.
exports.pendingForTutor = async (studentId, tutorId) => {
  const sources = (await loadReviewableSources(studentId)).filter((s) => s.tutorId === tutorId);
  if (!sources.length) return [];
  const reviewed = await Review.findAll({
    where: { studentId, tutorId },
    attributes: ['sourceType', 'sourceId'],
    raw: true,
  });
  const done = new Set(reviewed.map((r) => `${r.sourceType}-${r.sourceId}`));
  return sources.filter((s) => !done.has(`${s.sourceType}-${s.sourceId}`));
};

const {
  TuitionPost,
  TuitionApplication,
  TrialSlot,
  TrialBooking,
} = require('../../../models');
const { getBlockState } = require('../helpers/relationship');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

/**
 * Feature 9.3 - Route guard factory.
 * `resolveOtherUserId(req)` returns the id of the other person involved in the
 * action (or null if it cannot be resolved - the route's own controller then
 * handles "not found" as before). If either user has blocked the other, the
 * action is stopped with 403.
 */
const preventIfBlocked = (resolveOtherUserId, fallbackRedirect = '/dashboard') => {
  return async (req, res, next) => {
    try {
      const me = res.locals.currentUser;
      if (!me) return next();
      const otherId = await resolveOtherUserId(req);
      if (!otherId || otherId === me.id) return next();

      const { iBlocked, theyBlocked } = await getBlockState(me.id, otherId);
      if (!iBlocked && !theyBlocked) return next();

      const message = iBlocked
        ? 'You have blocked this user. Unblock them first to continue.'
        : 'This action is not available because this user has blocked you.';
      if (wantsJson(req)) {
        return res.status(403).json({ success: false, message });
      }
      req.session.flash = { type: 'warning', message };
      return res.redirect(req.get('Referer') || fallbackRedirect);
    } catch (err) {
      console.error('Block guard error:', err);
      return next(err);
    }
  };
};

// Ready-made guards for other members' routes.

// Member 2 (5.2): tutor applies to a student's post.
const tuitionApply = preventIfBlocked(async (req) => {
  const post = await TuitionPost.findByPk(req.params.id, { attributes: ['studentId'] });
  return post ? post.studentId : null;
}, '/tuitions/posts');

// Member 2 (5.2): student accepts a tutor's application.
const tuitionAccept = preventIfBlocked(async (req) => {
  const app = await TuitionApplication.findByPk(req.params.appId, { attributes: ['tutorId'] });
  return app ? app.tutorId : null;
}, '/tuitions/my-posts');

// Member 1 (1.2): student books a tutor's trial slot.
const trialBook = preventIfBlocked(async (req) => {
  const slot = await TrialSlot.findByPk(req.params.id, { attributes: ['tutorId'] });
  return slot ? slot.tutorId : null;
}, '/discovery/trials');

// Member 1 (1.2): tutor accepts a student's trial booking.
const trialAccept = preventIfBlocked(async (req) => {
  const booking = await TrialBooking.findByPk(req.params.id, { attributes: ['studentId'] });
  return booking ? booking.studentId : null;
}, '/discovery/trials/requests');

module.exports = {
  preventIfBlocked,
  tuitionApply,
  tuitionAccept,
  trialBook,
  trialAccept,
};

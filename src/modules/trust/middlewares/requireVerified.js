const { refreshPendingStatus } = require('../helpers/verification');

/**
 * Feature 10.3 - Access control.
 * Unverified users can see their dashboard and browse, but any action (booking,
 * posting, applying, messaging, paying, ...) is stopped here and the user is
 * asked to verify their account, or to wait while their documents are checked.
 *
 * Plug it in after ensureAuthenticated / requireRole:
 *   router.post('/slots/:id/book', ...studentOnly, requireVerified, controller.bookSlot);
 */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const requireVerified = async (req, res, next) => {
  try {
    const user = res.locals.currentUser;
    // Not logged in: ensureAuthenticated (placed before this guard) handles it.
    // Admins manage the platform and do not upload documents.
    if (!user || user.role === 'admin') return next();

    const status = await refreshPendingStatus(user);
    if (status === 'verified') return next();

    const pending = status === 'pending';
    const message = pending
      ? 'Your documents are still being checked. Please wait a moment, then try again.'
      : 'Please verify your account first. Until then you can browse, but you cannot book, post, apply, message, or pay.';

    if (wantsJson(req)) {
      return res.status(403).json({
        success: false,
        code: pending ? 'VERIFICATION_PENDING' : 'VERIFICATION_REQUIRED',
        verificationStatus: status,
        message,
        verifyUrl: '/verification',
      });
    }

    req.session.flash = { type: pending ? 'info' : 'warning', message };
    return res.redirect('/verification');
  } catch (err) {
    console.error('Verification guard error:', err);
    return next(err);
  }
};

module.exports = requireVerified;

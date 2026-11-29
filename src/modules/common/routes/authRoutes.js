const express = require('express');
const router = express.Router();
const { passport, isGoogleAuthConfigured } = require('../../../config/passport');
const authController = require('../controllers/authController');
const { ensureAuthenticated, ensureGuest } = require('../../../middlewares/authMiddleware');

router.get('/login', ensureGuest, authController.showLogin);
router.post('/login', ensureGuest, authController.login);

router.get('/signup', ensureGuest, authController.showSignup);
router.post('/signup', ensureGuest, authController.signup);

router.get('/google', (req, res, next) => {
  if (!isGoogleAuthConfigured()) {
    req.session.flash = {
      type: 'warning',
      message:
        'Google OAuth is not configured yet. Please add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
    };
    return res.redirect('/auth/login');
  }
  return passport.authenticate('google', { scope: ['profile', 'email'] })(
    req,
    res,
    next
  );
});

router.get('/google/callback', (req, res, next) => {
  if (!isGoogleAuthConfigured()) {
    return res.redirect('/auth/login');
  }
  return passport.authenticate('google', {
    failureRedirect: '/auth/login',
  })(req, res, () => authController.googleCallback(req, res));
});

router.get('/select-role', ensureAuthenticated, authController.showSelectRole);
router.post('/select-role', ensureAuthenticated, authController.selectRole);

router.post('/logout', authController.logout);
router.get('/logout', authController.logout);

module.exports = router;

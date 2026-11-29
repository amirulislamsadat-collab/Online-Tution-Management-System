const ensureAuthenticated = (req, res, next) => {
  const userId = req.session?.userId || req.user?.id;
  if (userId) {
    return next();
  }
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  req.session.flash = { type: 'warning', message: 'Please sign in to continue.' };
  return res.redirect('/auth/login');
};

const ensureGuest = (req, res, next) => {
  const userId = req.session?.userId || req.user?.id;
  if (userId) {
    return res.redirect('/dashboard');
  }
  return next();
};

const requireRole = (...roles) => {
  return (req, res, next) => {
    const user = res.locals.currentUser;
    if (!user || !roles.includes(user.role)) {
      if (req.originalUrl.startsWith('/api/')) {
        return res.status(403).json({
          success: false,
          message: `Access denied. Required role: ${roles.join(' or ')}`,
        });
      }
      req.session.flash = {
        type: 'danger',
        message: 'You do not have permission to access that page.',
      };
      return res.redirect('/dashboard');
    }
    return next();
  };
};

module.exports = {
  ensureAuthenticated,
  ensureGuest,
  requireRole,
};

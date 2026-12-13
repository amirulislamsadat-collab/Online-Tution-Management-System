const { latestRequestOf, refreshPendingStatus } = require('../helpers/verification');

// Feature 10.3 - puts the user's verification state into res.locals so the
// dashboard banner and navbar can remind unverified users to verify.
// Verified users and API calls cost no extra query.
module.exports = async (req, res, next) => {
  res.locals.verification = null;
  const user = res.locals.currentUser;
  if (
    !user ||
    !['student', 'tutor'].includes(user.role) ||
    user.verificationStatus === 'verified' ||
    req.method !== 'GET' ||
    req.originalUrl.startsWith('/api/')
  ) {
    return next();
  }
  try {
    const status = await refreshPendingStatus(user);
    const latest = status === 'verified' ? null : await latestRequestOf(user.id);
    res.locals.verification = { status, latest };
  } catch (err) {
    console.error('Verification banner error:', err.message);
  }
  return next();
};

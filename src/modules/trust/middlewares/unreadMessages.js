const { countUnread } = require('../controllers/messageController');

// Puts the unread message count into res.locals so the navbar can show a badge.
module.exports = async (req, res, next) => {
  res.locals.unreadMessages = 0;
  const user = res.locals.currentUser;
  if (!user || !['student', 'tutor'].includes(user.role) || req.originalUrl.startsWith('/api/')) {
    return next();
  }
  try {
    res.locals.unreadMessages = await countUnread(user.id);
  } catch (err) {
    console.error('Unread messages badge error:', err.message);
  }
  return next();
};

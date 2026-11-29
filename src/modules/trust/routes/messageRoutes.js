const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Feature 10.3 (Module 2) will add a "verify your account first" check to the
// sending routes below. Kept as a no-op until then, matching Member 1's placeholder.
const requireVerified = (req, res, next) => next();

const members = [ensureAuthenticated, requireRole('student', 'tutor')];

// Feature 9.1 - Private Messaging
router.get('/', ...members, messageController.inbox);
router.get('/unread-count', ...members, messageController.unreadCount);

router.get('/with/:userId(\\d+)', ...members, messageController.openWithUser);
router.post('/with/:userId(\\d+)', ...members, requireVerified, messageController.sendToUser);

router.get('/:id(\\d+)', ...members, messageController.showConversation);
router.post('/:id(\\d+)', ...members, requireVerified, messageController.sendInConversation);
router.get('/:id(\\d+)/poll', ...members, messageController.poll);

module.exports = router;

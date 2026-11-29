const express = require('express');
const router = express.Router();
const blockController = require('../controllers/blockController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

const members = [ensureAuthenticated, requireRole('student', 'tutor')];

// Feature 9.3 - Blocking
router.get('/', ...members, blockController.listBlocked);
router.post('/:userId(\\d+)', ...members, blockController.blockUser);
router.post('/:userId(\\d+)/unblock', ...members, blockController.unblockUser);
router.delete('/:userId(\\d+)', ...members, blockController.unblockUser);

module.exports = router;

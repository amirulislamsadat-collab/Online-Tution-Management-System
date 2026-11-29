const express = require('express');
const router = express.Router();
const blockController = require('../controllers/blockController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Feature 9.2 - phone number visible only after a tuition between the two users is active
router.get('/:userId(\\d+)', ensureAuthenticated, requireRole('student', 'tutor'), blockController.getContact);

module.exports = router;

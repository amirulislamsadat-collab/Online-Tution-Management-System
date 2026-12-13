const express = require('express');
const router = express.Router();
const matchController = require('../controllers/matchController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Feature 3: suggested tutors, ranked by match score, for one of the student's own posts.
// Read-only, so no verification guard is needed (unverified users may browse).
router.get(
  '/posts/:postId(\\d+)',
  ensureAuthenticated,
  requireRole('student'),
  matchController.suggestTutors
);

module.exports = router;
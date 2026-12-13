const express = require('express');
const router = express.Router();
const duesController = require('../controllers/duesController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Member 2 Module 3: Monthly Dues & Email Reminders (Features 7.1 & 7.2)
router.get(
  '/dues',
  ensureAuthenticated,
  requireRole('student', 'tutor'),
  duesController.listDues
);

router.post(
  '/dues/sync',
  ensureAuthenticated,
  requireRole('student', 'tutor', 'admin'),
  duesController.triggerDueSync
);

router.post(
  '/dues/:dueId(\\d+)/remind',
  ensureAuthenticated,
  requireRole('tutor'),
  duesController.sendReminder
);

// Member 2 Module 3: Tutor Monthly Earnings Summary (Feature 7.3)
router.get(
  '/earnings',
  ensureAuthenticated,
  requireRole('tutor'),
  duesController.showEarningsSummary
);

module.exports = router;

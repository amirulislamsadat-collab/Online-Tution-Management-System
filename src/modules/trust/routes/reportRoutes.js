const express = require('express');
const router = express.Router();
const reportController = require('../controllers/reportController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Feature 10.3: sending a report is an action, so it needs a verified account.
const requireVerified = require('../middlewares/requireVerified');

const members = [ensureAuthenticated, requireRole('student', 'tutor')];

// Feature 11.1 - Report a review, a tutor listing or a message (once per user per item)
router.get('/new', ...members, reportController.showReportForm);
router.post('/', ...members, requireVerified, reportController.createReport);
router.get('/mine', ...members, reportController.listMyReports);

// Feature 11.2 - The owner sees their reported items, the hidden status and the reasons
router.get('/about-me', ...members, reportController.listReportsAboutMe);

module.exports = router;

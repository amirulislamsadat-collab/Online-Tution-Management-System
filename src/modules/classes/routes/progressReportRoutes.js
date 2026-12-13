const express = require('express');
const router = express.Router();
const progressReportController = require('../controllers/progressReportController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 10.3): writing remarks and sharing need a verified account
const requireVerified = require('../../trust/middlewares/requireVerified');

const tutorOnly = [ensureAuthenticated, requireRole('tutor')];
const studentOnly = [ensureAuthenticated, requireRole('student')];
const studentOrTutor = [ensureAuthenticated, requireRole('student', 'tutor')];
const month = ':month(\\d{4}-\\d{2})'; // e.g. 2026-12

// Guardian: open a shared report with its secret link, without logging in (16.2)
router.get('/shared/:token([0-9a-f]{48})', progressReportController.showSharedReport);

// My tuitions and their monthly reports
router.get('/', ...studentOrTutor, progressReportController.listReports);

// One month's report (16.1)
router.get(`/:tuitionId(\\d+)/${month}`, ...studentOrTutor, progressReportController.showReport);

// Tutor: write remarks on the report (16.2)
router.post(`/:tuitionId(\\d+)/${month}/remarks`, ...tutorOnly, requireVerified, progressReportController.saveRemarks);
router.put(`/:tuitionId(\\d+)/${month}/remarks`, ...tutorOnly, requireVerified, progressReportController.saveRemarks);

// Student: make or remove the guardian's link (16.2)
router.post(`/:tuitionId(\\d+)/${month}/share`, ...studentOnly, requireVerified, progressReportController.shareReport);
router.post(`/:tuitionId(\\d+)/${month}/unshare`, ...studentOnly, progressReportController.unshareReport);

module.exports = router;

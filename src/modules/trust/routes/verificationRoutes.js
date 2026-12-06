const express = require('express');
const router = express.Router();
const verificationController = require('../controllers/verificationController');
const uploadDocuments = require('../middlewares/uploadDocuments');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

const members = [ensureAuthenticated, requireRole('student', 'tutor')];

// Feature 10 - Account Verification
// Status page / API: current status, required documents and the latest result.
router.get('/', ...members, verificationController.showStatus);

// Upload documents (multipart/form-data). Tutor: `certificate` + `studentId`.
// Student: `documentType` (student_id | guardian_nid) + `document`.
router.post(
  '/',
  ...members,
  verificationController.ensureCanApply,
  uploadDocuments,
  verificationController.submitDocuments
);

module.exports = router;

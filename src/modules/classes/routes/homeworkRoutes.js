const express = require('express');
const router = express.Router();
const homeworkController = require('../controllers/homeworkController');
const uploadHomework = require('../middlewares/uploadHomework');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 10.3): giving, sending and grading homework need a verified account
const requireVerified = require('../../trust/middlewares/requireVerified');

const tutorOnly = [ensureAuthenticated, requireRole('tutor')];
const studentOnly = [ensureAuthenticated, requireRole('student')];
const studentOrTutor = [ensureAuthenticated, requireRole('student', 'tutor')];

// My homework: every batch and tuition of the user
router.get('/', ...studentOrTutor, homeworkController.listMyHomework);

// One batch or tuition: its homework and each student's record
router.get('/:type(batch|tuition)/:id(\\d+)', ...studentOrTutor, homeworkController.showGroup);

// Tutor: give homework to a batch or a tuition (15.1)
router.post('/:type(batch|tuition)/:id(\\d+)', ...tutorOnly, requireVerified, homeworkController.createHomework);

// One homework: the tutor sees every answer, a student sees their own
router.get('/:id(\\d+)', ...studentOrTutor, homeworkController.showHomework);

// Tutor: change or delete a homework
router.post('/:id(\\d+)/edit', ...tutorOnly, requireVerified, homeworkController.updateHomework);
router.put('/:id(\\d+)', ...tutorOnly, requireVerified, homeworkController.updateHomework);
router.post('/:id(\\d+)/delete', ...tutorOnly, homeworkController.deleteHomework);
router.delete('/:id(\\d+)', ...tutorOnly, homeworkController.deleteHomework);

// Student: send an answer as text and/or one file (15.1)
router.post('/:id(\\d+)/submit', ...studentOnly, requireVerified, uploadHomework, homeworkController.submitHomework);

// Tutor: grade an answer with a mark and a comment (15.2)
router.post('/submissions/:id(\\d+)/grade', ...tutorOnly, requireVerified, homeworkController.gradeSubmission);
router.put('/submissions/:id(\\d+)/grade', ...tutorOnly, requireVerified, homeworkController.gradeSubmission);

// Tutor: return an answer (even a graded one) so the student can send a new one
router.post('/submissions/:id(\\d+)/return', ...tutorOnly, requireVerified, homeworkController.returnSubmission);
router.delete('/submissions/:id(\\d+)', ...tutorOnly, requireVerified, homeworkController.returnSubmission);

// The attached file (only the student who sent it and the tutor)
router.get('/submissions/:id(\\d+)/file', ...studentOrTutor, homeworkController.downloadFile);

module.exports = router;

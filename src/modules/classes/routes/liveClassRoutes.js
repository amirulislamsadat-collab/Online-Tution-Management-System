const express = require('express');
const router = express.Router();
const liveClassController = require('../controllers/liveClassController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 10.3): starting or joining a class needs a verified account
const requireVerified = require('../../trust/middlewares/requireVerified');

const tutorOnly = [ensureAuthenticated, requireRole('tutor')];
const studentOnly = [ensureAuthenticated, requireRole('student')];
const studentOrTutor = [ensureAuthenticated, requireRole('student', 'tutor')];

// Before every request here: mark classes whose video room has expired as ended.
router.use(liveClassController.closeExpiredClasses);

// My classes: every batch and tuition of the user, live ones first
router.get('/', ...studentOrTutor, liveClassController.listMyClasses);

// One batch or tuition: its live class, the start / join button and attendance (14.1, 14.2)
router.get('/:type(batch|tuition)/:id(\\d+)', ...studentOrTutor, liveClassController.showGroup);

// Tutor: start a class for a batch or a tuition (14.1)
router.post('/:type(batch|tuition)/:id(\\d+)/start', ...tutorOnly, requireVerified, liveClassController.startClass);

// Student: join a live class; attendance is recorded (14.2)
router.post('/:id(\\d+)/join', ...studentOnly, requireVerified, liveClassController.joinClass);

// The class room inside the app (the tutor, and students who joined)
router.get('/:id(\\d+)/room', ...studentOrTutor, liveClassController.showRoom);

// Tutor: end the class and close the room
router.post('/:id(\\d+)/end', ...tutorOnly, liveClassController.endClass);

module.exports = router;

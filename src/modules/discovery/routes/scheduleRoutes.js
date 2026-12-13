const express = require('express');
const router = express.Router();
const scheduleController = require('../controllers/scheduleController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 10.3): scheduling, changing and opening classes need a verified account
const requireVerified = require('../../trust/middlewares/requireVerified');

const tutorOnly = [ensureAuthenticated, requireRole('tutor')];

// Feature 4.1: upcoming classes. Tutors see their own, students see their batches' and tuitions'.
router.get('/', ensureAuthenticated, requireRole('student', 'tutor'), scheduleController.listSchedule);

// Tutor: schedule, reschedule and cancel (4.1), with clash detection (4.2)
router.post('/', ...tutorOnly, requireVerified, scheduleController.scheduleClass);
router.post('/:id(\\d+)/reschedule', ...tutorOnly, requireVerified, scheduleController.rescheduleClass);
router.put('/:id(\\d+)', ...tutorOnly, requireVerified, scheduleController.rescheduleClass);
router.post('/:id(\\d+)/cancel', ...tutorOnly, requireVerified, scheduleController.cancelClass);
router.patch('/:id(\\d+)/cancel', ...tutorOnly, requireVerified, scheduleController.cancelClass);

// Tutor: open the live class room at class time (4.2)
router.post('/:id(\\d+)/open', ...tutorOnly, requireVerified, scheduleController.openClass);

module.exports = router;
const express = require('express');
const router = express.Router();
const trialController = require('../controllers/trialController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 9.3): stop bookings between users who have blocked each other
const blockGuard = require('../../trust/middlewares/blockGuard');

// Placeholder for Member 3's Account Verification (Feature 10.3): once it exists,
// replace this no-op with its "ask the user to verify first" middleware.
const requireVerified = (req, res, next) => next();

const tutorOnly = [ensureAuthenticated, requireRole('tutor')];
const studentOnly = [ensureAuthenticated, requireRole('student')];

// Browse available slots (public, like the Tuition Board)
router.get('/', trialController.browseSlots);

// Tutor: slot CRUD (Feature 1.1)
router.get('/my-slots', ...tutorOnly, trialController.listMySlots);
router.get('/slots/new', ...tutorOnly, trialController.showCreateForm);
router.post('/slots', ...tutorOnly, requireVerified, trialController.createSlot);
router.get('/slots/:id/edit', ...tutorOnly, trialController.showEditForm);
router.post('/slots/:id/edit', ...tutorOnly, requireVerified, trialController.updateSlot);
router.put('/slots/:id', ...tutorOnly, requireVerified, trialController.updateSlot);
router.post('/slots/:id/delete', ...tutorOnly, trialController.deleteSlot);
router.delete('/slots/:id', ...tutorOnly, trialController.deleteSlot);

// Student: booking (Feature 1.2)
router.post('/slots/:id/book', ...studentOnly, requireVerified, blockGuard.trialBook, trialController.bookSlot);
router.get('/my-bookings', ...studentOnly, trialController.listMyBookings);
router.post('/bookings/:id/cancel', ...studentOnly, trialController.cancelBooking);
router.patch('/bookings/:id/cancel', ...studentOnly, trialController.cancelBooking);

// Tutor: accept / decline / complete bookings (Feature 1.2)
router.get('/requests', ...tutorOnly, trialController.listRequests);
router.post('/bookings/:id/accept', ...tutorOnly, blockGuard.trialAccept, trialController.acceptBooking);
router.patch('/bookings/:id/accept', ...tutorOnly, blockGuard.trialAccept, trialController.acceptBooking);
router.post('/bookings/:id/decline', ...tutorOnly, trialController.declineBooking);
router.patch('/bookings/:id/decline', ...tutorOnly, trialController.declineBooking);
router.post('/bookings/:id/complete', ...tutorOnly, trialController.completeBooking);
router.patch('/bookings/:id/complete', ...tutorOnly, trialController.completeBooking);

module.exports = router;

const express = require('express');
const router = express.Router();
const tutorMapController = require('../controllers/tutorMapController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Map page and nearby search are public (browsing is allowed for everyone).
router.get('/', tutorMapController.showMap);
router.get('/nearby', tutorMapController.findNearby);

// Feature 2.1: a student or tutor saves their location by clicking on the map.
router.put(
  '/location',
  ensureAuthenticated,
  requireRole('student', 'tutor'),
  tutorMapController.setLocation
);

module.exports = router;
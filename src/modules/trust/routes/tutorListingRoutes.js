const express = require('express');
const router = express.Router();
const tutorListingController = require('../controllers/tutorListingController');

// Feature 12.2 - Tutor listings with the trust score and its breakdown.
// Browsing is public (like the tutor map); reporting and reviewing need a login.
router.get('/', tutorListingController.listTutors);
router.get('/:id(\\d+)', tutorListingController.showTutor);
router.get('/:id(\\d+)/trust-score', tutorListingController.showTrustScore);
router.get('/:id(\\d+)/reviews', tutorListingController.listTutorReviews);

module.exports = router;

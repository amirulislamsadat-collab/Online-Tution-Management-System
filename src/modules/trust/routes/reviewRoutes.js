const express = require('express');
const router = express.Router();
const reviewController = require('../controllers/reviewController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

// Feature 10.3: writing or editing a review is an action, so it needs a verified account.
const requireVerified = require('../middlewares/requireVerified');

const studentOnly = [ensureAuthenticated, requireRole('student')];

// Feature 12.1 - Rating & Review (once per completed trial or attended tuition)
router.get('/', ...studentOnly, reviewController.myReviews);
router.get('/new', ...studentOnly, requireVerified, reviewController.showCreateForm);
router.post('/', ...studentOnly, requireVerified, reviewController.createReview);

router.get('/:id(\\d+)/edit', ...studentOnly, reviewController.showEditForm);
router.post('/:id(\\d+)/edit', ...studentOnly, requireVerified, reviewController.updateReview);
router.put('/:id(\\d+)', ...studentOnly, requireVerified, reviewController.updateReview);

router.post('/:id(\\d+)/delete', ...studentOnly, reviewController.deleteReview);
router.delete('/:id(\\d+)', ...studentOnly, reviewController.deleteReview);

module.exports = router;

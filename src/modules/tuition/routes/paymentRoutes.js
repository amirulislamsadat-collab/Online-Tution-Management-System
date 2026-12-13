const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 10.3): paying a fee needs a verified account
const requireVerified = require('../../trust/middlewares/requireVerified');

// Student: Pay Monthly Fee (Feature 6.1)
router.get(
  '/pay/:tuitionId',
  ensureAuthenticated,
  requireRole('student'),
  requireVerified,
  paymentController.showPayForm
);
router.post(
  '/initiate/:tuitionId',
  ensureAuthenticated,
  requireRole('student'),
  requireVerified,
  paymentController.initiatePayment
);

// SSLCommerz Gateway Callbacks (no session auth; validated via tran_id + SSLCommerz Validation API)
router.post('/success', paymentController.handleSuccess);
router.get('/success', paymentController.handleSuccess);
router.post('/fail', paymentController.handleFail);
router.get('/fail', paymentController.handleFail);
router.post('/cancel', paymentController.handleCancel);
router.get('/cancel', paymentController.handleCancel);
router.post('/ipn', paymentController.handleIpn);

// Student & Tutor: Payment History (Feature 6.2)
router.get(
  '/history',
  ensureAuthenticated,
  requireRole('student', 'tutor'),
  paymentController.listPaymentHistory
);

module.exports = router;

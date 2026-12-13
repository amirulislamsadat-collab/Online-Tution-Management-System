const express = require('express');
const router = express.Router();
const changeRequestController = require('../controllers/changeRequestController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
const requireVerified = require('../../trust/middlewares/requireVerified');

const tuitionParty = [ensureAuthenticated, requireRole('student', 'tutor')];

// Member 2 Module 3: Tuition Change & End Requests (Features 8.1 & 8.2)
router.get('/', ...tuitionParty, changeRequestController.listRequests);

router.get(
  '/new/:tuitionId(\\d+)',
  ...tuitionParty,
  requireVerified,
  changeRequestController.showRequestForm
);

router.post(
  '/',
  ...tuitionParty,
  requireVerified,
  changeRequestController.createRequest
);

router.post(
  '/:tuitionId(\\d+)',
  ...tuitionParty,
  requireVerified,
  changeRequestController.createRequest
);

router.post(
  '/:requestId(\\d+)/approve',
  ...tuitionParty,
  requireVerified,
  changeRequestController.approveRequest
);

router.post(
  '/:requestId(\\d+)/reject',
  ...tuitionParty,
  requireVerified,
  changeRequestController.rejectRequest
);

router.post(
  '/:requestId(\\d+)/cancel',
  ...tuitionParty,
  changeRequestController.cancelRequest
);

module.exports = router;

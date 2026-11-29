const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');

router.get('/', ensureAuthenticated, requireRole('admin'), adminController.showAdminPanel);
router.post(
  '/users/:id/toggle-status',
  ensureAuthenticated,
  requireRole('admin'),
  adminController.toggleUserStatus
);
router.post(
  '/users/:id/role',
  ensureAuthenticated,
  requireRole('admin'),
  adminController.updateUserRole
);

module.exports = router;

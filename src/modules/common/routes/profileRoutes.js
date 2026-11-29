const express = require('express');
const router = express.Router();
const profileController = require('../controllers/profileController');
const { ensureAuthenticated } = require('../../../middlewares/authMiddleware');

router.get('/', ensureAuthenticated, profileController.showProfile);
router.post('/update', ensureAuthenticated, profileController.updateProfile);
router.post('/switch-role', ensureAuthenticated, profileController.switchRole);

module.exports = router;

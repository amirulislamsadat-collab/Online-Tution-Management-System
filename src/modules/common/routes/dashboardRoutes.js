const express = require('express');
const router = express.Router();
const dashboardController = require('../controllers/dashboardController');
const { ensureAuthenticated } = require('../../../middlewares/authMiddleware');

router.get('/', dashboardController.showHome);
router.get('/dashboard', ensureAuthenticated, dashboardController.showDashboard);

module.exports = router;

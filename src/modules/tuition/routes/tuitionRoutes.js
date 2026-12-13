const express = require('express');
const router = express.Router();
const postController = require('../controllers/tuitionPostController');
const appController = require('../controllers/applicationController');
const paymentRoutes = require('./paymentRoutes');
const duesRoutes = require('./duesRoutes');
const changeRequestRoutes = require('./changeRequestRoutes');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
// Member 3 (Feature 9.3): stop applications between users who have blocked each other
const blockGuard = require('../../trust/middlewares/blockGuard');
// Member 3 (Feature 10.3): posting, applying and accepting need a verified account
const requireVerified = require('../../trust/middlewares/requireVerified');

// Public / Authenticated Browse
router.get('/posts', postController.listPosts);

// Student Tuition Post CRUD (Feature 5.1)
router.get('/my-posts', ensureAuthenticated, requireRole('student'), postController.listMyPosts);
router.get('/posts/new', ensureAuthenticated, requireRole('student'), requireVerified, postController.showCreateForm);
router.post('/posts', ensureAuthenticated, requireRole('student'), requireVerified, postController.createPost);
router.get('/posts/:id', postController.showPost);
router.get('/posts/:id/edit', ensureAuthenticated, requireRole('student'), postController.showEditForm);
router.post('/posts/:id/edit', ensureAuthenticated, requireRole('student'), requireVerified, postController.updatePost);
router.put('/posts/:id', ensureAuthenticated, requireRole('student'), requireVerified, postController.updatePost);
router.post('/posts/:id/close', ensureAuthenticated, requireRole('student'), postController.closePost);
router.patch('/posts/:id/close', ensureAuthenticated, requireRole('student'), postController.closePost);
router.post('/posts/:id/delete', ensureAuthenticated, requireRole('student'), postController.deletePost);
router.delete('/posts/:id', ensureAuthenticated, requireRole('student'), postController.deletePost);

// Tutor Applications & Accepting Application -> Active Tuition (Feature 5.2)
router.post('/posts/:id/apply', ensureAuthenticated, requireRole('tutor'), requireVerified, blockGuard.tuitionApply, appController.applyToPost);
router.get('/my-applications', ensureAuthenticated, requireRole('tutor'), appController.listMyApplications);
router.post(
  '/applications/:appId/accept',
  ensureAuthenticated,
  requireRole('student'),
  requireVerified,
  blockGuard.tuitionAccept,
  appController.acceptApplication
);

// Active Tuitions (Student & Tutor)
router.get(
  '/active',
  ensureAuthenticated,
  requireRole('student', 'tutor'),
  appController.listActiveTuitions
);

// Member 2 Module 2: Online Fee Payment (Features 6.1 & 6.2)
router.use('/payments', paymentRoutes);

// Member 2 Module 3: Monthly Dues, Email Reminders, Earnings & Change Requests (Features 7 & 8)
router.use('/', duesRoutes);
router.use('/requests', changeRequestRoutes);

module.exports = router;

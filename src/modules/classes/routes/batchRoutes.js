const express = require('express');
const router = express.Router();
const batchController = require('../controllers/batchController');
const { ensureAuthenticated, requireRole } = require('../../../middlewares/authMiddleware');
const { GroupBatch } = require('../../../models');
// Member 3 (Feature 9.3): stop joins between users who have blocked each other
const { preventIfBlocked } = require('../../trust/middlewares/blockGuard');

// Member 3 (Feature 10.3): unverified users can browse but must verify before acting
const requireVerified = require('../../trust/middlewares/requireVerified');

const blockedFromBatch = preventIfBlocked(async (req) => {
  const batch = await GroupBatch.findByPk(req.params.id, { attributes: ['tutorId'] });
  return batch ? batch.tutorId : null;
}, '/classes/batches');

const tutorOnly = [ensureAuthenticated, requireRole('tutor')];
const studentOnly = [ensureAuthenticated, requireRole('student')];
const studentOrTutor = [ensureAuthenticated, requireRole('student', 'tutor')];

// Browse batches (public, like the Trial Classes page)
router.get('/', batchController.browseBatches);
router.get('/mine', ...studentOrTutor, batchController.listMyBatches);

// Tutor: create, edit, delete a batch (Feature 13.1)
router.get('/new', ...tutorOnly, requireVerified, batchController.showCreateForm);
router.post('/', ...tutorOnly, requireVerified, batchController.createBatch);
router.get('/:id/edit', ...tutorOnly, batchController.showEditForm);
router.post('/:id/edit', ...tutorOnly, requireVerified, batchController.updateBatch);
router.put('/:id', ...tutorOnly, requireVerified, batchController.updateBatch);
router.post('/:id/delete', ...tutorOnly, batchController.deleteBatch);
router.delete('/:id', ...tutorOnly, batchController.deleteBatch);

// Student: join the batch, or its waitlist when full (Features 13.1, 13.2)
router.post('/:id/join', ...studentOnly, requireVerified, blockedFromBatch, batchController.joinBatch);

// Student leaves / tutor removes a student (Features 13.1, 13.2)
router.post('/:id/members/:studentId/remove', ...studentOrTutor, batchController.removeMember);
router.delete('/:id/members/:studentId', ...studentOrTutor, batchController.removeMember);
router.post('/:id/waitlist/:studentId/remove', ...studentOrTutor, batchController.removeFromWaitlist);
router.delete('/:id/waitlist/:studentId', ...studentOrTutor, batchController.removeFromWaitlist);

// Batch details (last, so "/mine" and "/new" are not read as an id)
router.get('/:id', batchController.showBatch);

module.exports = router;

const { User, VerificationRequest } = require('../../../models');

/**
 * Feature 10 - shared account-verification helpers used by the verification
 * controller and the access-control guard (10.3).
 */

// Documents each role must upload (Feature 10.1).
const DOC_LABELS = {
  certificate: 'Certificate',
  student_id: 'Student ID',
  guardian_nid: "Guardian's NID",
};

const REQUIREMENTS = {
  tutor: {
    summary: 'your certificate and your student ID',
    docs: ['certificate', 'student_id'],
  },
  student: {
    summary: "your student ID or your guardian's NID",
    docs: ['student_id', 'guardian_nid'], // one of these
  },
};

// A check normally takes a few seconds. A request still "pending" after this
// long was interrupted (e.g. the server restarted), so it is closed automatically.
const STALE_PENDING_MS = 3 * 60 * 1000;
const PENDING_GRACE_MS = 30 * 1000;

const docLabel = (docType) => DOC_LABELS[docType] || 'document';

const latestRequestOf = (userId, options = {}) =>
  VerificationRequest.findOne({
    where: { userId },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    ...options,
  });

/**
 * Makes sure a "pending" user is really being checked right now.
 * Returns the user's up-to-date status ('unverified' | 'pending' | 'verified')
 * and updates `user` in place.
 */
const refreshPendingStatus = async (user) => {
  if (!user || user.verificationStatus !== 'pending') return user?.verificationStatus;

  const latest = await latestRequestOf(user.id);
  let next = 'pending';

  if (!latest || latest.status !== 'pending') {
    // The account was marked pending but its request was never saved (the check
    // crashed at the very start). Give it a short grace period, then reset it.
    // Never upgrade to "verified" here: only a finished check can do that.
    const since = Date.now() - new Date(user.updatedAt || 0).getTime();
    if (since > PENDING_GRACE_MS) next = 'unverified';
  } else if (Date.now() - new Date(latest.createdAt).getTime() > STALE_PENDING_MS) {
    await latest.update({
      status: 'rejected',
      reason: 'The check was interrupted before it finished. Please upload your documents again.',
      checkedAt: new Date(),
    });
    next = 'unverified';
  }

  if (next !== 'pending') {
    await User.update(
      { verificationStatus: next },
      { where: { id: user.id, verificationStatus: 'pending' } }
    );
    user.verificationStatus = next;
  }
  return next;
};

/**
 * Atomically moves the user from 'unverified' to 'pending'.
 * Returns false if another upload is already being checked (or the user is verified),
 * so two uploads at the same time cannot both run.
 */
const claimPending = async (userId) => {
  const [count] = await User.update(
    { verificationStatus: 'pending' },
    { where: { id: userId, verificationStatus: 'unverified' } }
  );
  return count === 1;
};

module.exports = {
  DOC_LABELS,
  REQUIREMENTS,
  STALE_PENDING_MS,
  docLabel,
  latestRequestOf,
  refreshPendingStatus,
  claimPending,
};

const { Op } = require('sequelize');
const { User, Block, ActiveTuition } = require('../../../models');

/**
 * Shared trust checks used by Member 3's features and by the guards that
 * other members' routes plug in.
 */

// Feature 9.3: who (if anyone) has blocked whom between two users.
const getBlockState = async (meId, otherId) => {
  const rows = await Block.findAll({
    where: {
      [Op.or]: [
        { blockerId: meId, blockedId: otherId },
        { blockerId: otherId, blockedId: meId },
      ],
    },
    attributes: ['blockerId', 'blockedId'],
  });
  const iBlocked = rows.some((r) => r.blockerId === meId);
  const theyBlocked = rows.some((r) => r.blockerId === otherId);
  return { iBlocked, theyBlocked, blocked: iBlocked || theyBlocked };
};

const isBlockedBetween = async (a, b) => (await getBlockState(a, b)).blocked;

// Ids of everyone this user has blocked or been blocked by.
const getBlockedUserIds = async (userId) => {
  const rows = await Block.findAll({
    where: { [Op.or]: [{ blockerId: userId }, { blockedId: userId }] },
    attributes: ['blockerId', 'blockedId'],
  });
  return [...new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)))];
};

// Feature 9.2: is there an active tuition between the two users (either side)?
const hasActiveTuition = async (a, b) => {
  const count = await ActiveTuition.count({
    where: {
      status: 'active',
      [Op.or]: [
        { studentId: a, tutorId: b },
        { studentId: b, tutorId: a },
      ],
    },
  });
  return count > 0;
};

// Feature 9.2: a user's phone number is shown to the other side only once a
// tuition between them is active.
const canSeePhone = async (viewerId, ownerId) => {
  if (!viewerId || !ownerId) return false;
  if (viewerId === ownerId) return true;
  return hasActiveTuition(viewerId, ownerId);
};

// Feature 9.2: for a list of ActiveTuition rows, returns { otherUserId: phone }
// for the other side of every tuition that is still active.
const getVisiblePhones = async (viewerId, tuitions) => {
  const ids = [
    ...new Set(
      tuitions
        .filter((t) => t.status === 'active')
        .map((t) => (t.studentId === viewerId ? t.tutorId : t.studentId))
    ),
  ];
  if (!ids.length) return {};
  const users = await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'phone'] });
  return Object.fromEntries(users.filter((u) => u.phone).map((u) => [u.id, u.phone]));
};

module.exports = {
  getVisiblePhones,
  getBlockState,
  isBlockedBetween,
  getBlockedUserIds,
  hasActiveTuition,
  canSeePhone,
};

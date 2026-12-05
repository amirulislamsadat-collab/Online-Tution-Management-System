const { Op } = require('sequelize');
const { Block } = require('../../../models');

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

module.exports = {
  getBlockState,
  isBlockedBetween,
  getBlockedUserIds,
};

const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 9.3 - blockerId has blocked blockedId.
// While a row exists, messages, tuition applications and trial bookings
// between the two users are stopped (in both directions).
const Block = sequelize.define(
  'Block',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    blockerId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    blockedId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
  },
  {
    tableName: 'user_blocks',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['blockerId', 'blockedId'], name: 'user_blocks_pair_unique' },
      { fields: ['blockedId'] },
    ],
  }
);

module.exports = Block;

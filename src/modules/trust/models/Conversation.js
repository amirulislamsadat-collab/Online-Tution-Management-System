const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 9.1 - one conversation per pair of users.
// The pair is always stored with the smaller id in userOneId, so the
// unique index guarantees there is never more than one thread per pair.
const Conversation = sequelize.define(
  'Conversation',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    userOneId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    userTwoId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    lastMessageAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'conversations',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['userOneId', 'userTwoId'], name: 'conversations_pair_unique' },
      { fields: ['userTwoId'] },
    ],
  }
);

module.exports = Conversation;

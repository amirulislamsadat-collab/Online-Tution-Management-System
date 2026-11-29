const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 9.1 - a single text message inside a conversation.
const Message = sequelize.define(
  'Message',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    conversationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    senderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    body: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: {
        len: [1, 2000],
      },
    },
    // Set when the other participant opens the conversation.
    readAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'messages',
    timestamps: true,
    indexes: [{ fields: ['conversationId', 'id'] }, { fields: ['senderId'] }],
  }
);

module.exports = Message;

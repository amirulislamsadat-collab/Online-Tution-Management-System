const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 11.1 - one user's report about a review, a tutor listing or a message.
//   targetType 'review'  -> targetId is tutor_reviews.id, owner = the student who wrote it
//   targetType 'tutor'   -> targetId is the tutor's users.id, owner = the tutor
//   targetType 'message' -> targetId is messages.id, owner = the sender
// The unique index lets a user report the same item only once.
const Report = sequelize.define(
  'Report',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    reporterId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    targetType: {
      type: DataTypes.ENUM('review', 'tutor', 'message'),
      allowNull: false,
    },
    targetId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    // Who the reported item belongs to (used for the owner's view in 11.2
    // and for "reports received" in the trust score, 12.2).
    ownerId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    reason: {
      type: DataTypes.ENUM('spam', 'inappropriate', 'harassment', 'fake', 'scam', 'other'),
      allowNull: false,
    },
    details: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
  },
  {
    tableName: 'content_reports',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['reporterId', 'targetType', 'targetId'],
        name: 'content_reports_once_per_user',
      },
      { fields: ['targetType', 'targetId'] },
      { fields: ['ownerId'] },
    ],
  }
);

module.exports = Report;

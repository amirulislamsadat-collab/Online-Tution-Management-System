const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 10 - one account verification attempt by a user.
// Each upload of documents creates a new request.
// pending  -> the documents are being checked right now
// verified -> every document passed the content check and contains the user's name
// rejected -> a document failed; `reason` says why and the user can upload again
const VerificationRequest = sequelize.define(
  'VerificationRequest',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    // The role the documents were uploaded for (tutors need more documents).
    role: {
      type: DataTypes.ENUM('student', 'tutor'),
      allowNull: false,
    },
    // The registered name the documents were checked against.
    nameChecked: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('pending', 'verified', 'rejected'),
      allowNull: false,
      defaultValue: 'pending',
    },
    reason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    checkedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'verification_requests',
    timestamps: true,
    indexes: [{ fields: ['userId', 'createdAt'] }],
  }
);

module.exports = VerificationRequest;

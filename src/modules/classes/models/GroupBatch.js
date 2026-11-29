const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 13.1 - a group batch created by a tutor.
const GroupBatch = sequelize.define(
  'GroupBatch',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    tutorId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    subject: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    classLevel: {
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    // Free text, e.g. "Sun, Tue - 5:00 PM"
    schedule: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    // Taka per student per month
    feePerStudent: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    maxSeats: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
  },
  {
    tableName: 'group_batches',
    timestamps: true,
    indexes: [{ fields: ['tutorId'] }],
  }
);

module.exports = GroupBatch;

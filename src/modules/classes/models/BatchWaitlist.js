const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 13.2 - a student waiting for a seat in a full batch.
// The row with the smallest id is the student who has waited the longest.
const BatchWaitlist = sequelize.define(
  'BatchWaitlist',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    batchId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
  },
  {
    tableName: 'batch_waitlist',
    timestamps: true,
    // A student can be on the same batch's waitlist only once.
    indexes: [{ unique: true, fields: ['batchId', 'studentId'] }, { fields: ['studentId'] }],
  }
);

module.exports = BatchWaitlist;

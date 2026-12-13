const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 16: the parts of a monthly report that a person writes or creates.
// The numbers (classes, homework, fee) are not stored: they are calculated from
// the other tables every time the report is opened, so they are always up to date.
const ProgressReport = sequelize.define(
  'ProgressReport',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    tuitionId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    month: {
      type: DataTypes.STRING(7), // "2026-12", the same format Member 2 uses for dues
      allowNull: false,
    },
    remarks: {
      type: DataTypes.TEXT,
      allowNull: true, // the tutor's remarks (Feature 16.2)
    },
    remarksAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    shareToken: {
      type: DataTypes.STRING(48),
      allowNull: true, // a secret link for the guardian; empty = not shared
      unique: true,
    },
  },
  {
    tableName: 'progress_reports',
    timestamps: true,
    indexes: [{ unique: true, fields: ['tuitionId', 'month'] }],
  }
);

module.exports = ProgressReport;

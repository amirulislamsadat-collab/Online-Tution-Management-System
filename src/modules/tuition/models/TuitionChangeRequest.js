const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const TuitionChangeRequest = sequelize.define(
  'TuitionChangeRequest',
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
    requesterId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    responderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    requesterRole: {
      type: DataTypes.ENUM('student', 'tutor'),
      allowNull: false,
    },
    requestType: {
      type: DataTypes.ENUM('change', 'end'),
      allowNull: false,
    },
    previousMonthlyFee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    previousDaysPerWeek: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    proposedMonthlyFee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
    },
    proposedDaysPerWeek: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    reason: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('pending', 'approved', 'rejected', 'cancelled'),
      allowNull: false,
      defaultValue: 'pending',
    },
    responseNote: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    respondedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    appliedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'tuition_change_requests',
    timestamps: true,
    indexes: [
      { fields: ['tuitionId', 'status'] },
      { fields: ['requesterId'] },
      { fields: ['responderId'] },
    ],
  }
);

module.exports = TuitionChangeRequest;

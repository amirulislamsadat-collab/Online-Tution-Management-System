const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const TuitionDue = sequelize.define(
  'TuitionDue',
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
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    tutorId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    // Billing month in YYYY-MM format (e.g., "2026-12")
    billingMonth: {
      type: DataTypes.STRING(7),
      allowNull: false,
    },
    amount: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    dueDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('due', 'overdue', 'paid'),
      allowNull: false,
      defaultValue: 'due',
    },
    paymentId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    paidAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    dueEmailSentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    overdueEmailSentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    tutorPaidEmailSentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'tuition_dues',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['tuitionId', 'billingMonth'],
        name: 'unique_tuition_due_month',
      },
      { fields: ['studentId'] },
      { fields: ['tutorId'] },
      { fields: ['status', 'dueDate'] },
    ],
  }
);

module.exports = TuitionDue;

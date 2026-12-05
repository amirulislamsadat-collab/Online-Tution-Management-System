const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const TuitionPayment = sequelize.define(
  'TuitionPayment',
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
    tranId: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true,
    },
    valId: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    bankTranId: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    amount: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    currency: {
      type: DataTypes.STRING(10),
      allowNull: false,
      defaultValue: 'BDT',
    },
    paymentMethod: {
      type: DataTypes.STRING(80),
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM('pending', 'paid', 'failed', 'cancelled'),
      allowNull: false,
      defaultValue: 'pending',
    },
    paidAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    gatewayResponse: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    tableName: 'tuition_payments',
    timestamps: true,
    indexes: [
      { fields: ['tuitionId', 'billingMonth'] },
      { fields: ['studentId'] },
      { fields: ['tutorId'] },
    ],
  }
);

module.exports = TuitionPayment;

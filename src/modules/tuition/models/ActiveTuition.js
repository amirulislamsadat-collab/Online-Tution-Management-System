const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const ActiveTuition = sequelize.define(
  'ActiveTuition',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    postId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      unique: true,
    },
    applicationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      unique: true,
    },
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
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
      type: DataTypes.STRING(80),
      allowNull: false,
    },
    daysPerWeek: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    monthlyFee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('active', 'ended'),
      allowNull: false,
      defaultValue: 'active',
    },
    startedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: 'active_tuitions',
    timestamps: true,
  }
);

module.exports = ActiveTuition;

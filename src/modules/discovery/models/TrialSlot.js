const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 1.1 - a trial class slot published by a tutor.
const TrialSlot = sequelize.define(
  'TrialSlot',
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
    date: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    startTime: {
      type: DataTypes.TIME,
      allowNull: false,
    },
    endTime: {
      type: DataTypes.TIME,
      allowNull: false,
    },
    mode: {
      type: DataTypes.ENUM('online', 'home'),
      allowNull: false,
      defaultValue: 'online',
    },
    // 'available' = shown in the browse list, 'booked' = removed from it (Feature 1.2)
    status: {
      type: DataTypes.ENUM('available', 'booked'),
      allowNull: false,
      defaultValue: 'available',
    },
  },
  {
    tableName: 'trial_slots',
    timestamps: true,
    indexes: [{ fields: ['tutorId', 'date'] }, { fields: ['status', 'date'] }],
  }
);

module.exports = TrialSlot;

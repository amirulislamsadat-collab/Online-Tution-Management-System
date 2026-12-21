const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 1.2 - a student's booking of a trial slot.
const TrialBooking = sequelize.define(
  'TrialBooking',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    slotId: {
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
    // 'completed' is set by the tutor after the class; Member 3's rating feature (12.1) can rely on it.
    status: {
      type: DataTypes.ENUM('pending', 'accepted', 'declined', 'cancelled', 'completed'),
      allowNull: false,
      defaultValue: 'pending',
    },
    // "One trial slot per tutor" is enforced by the database through this column:
    // it holds "<studentId>-<tutorId>" while the booking is pending/accepted/completed
    // and is NULL once declined/cancelled (MySQL allows many NULLs in a UNIQUE index),
    // so a declined or cancelled booking does not block a later retry.
    activeKey: {
      type: DataTypes.STRING(40),
      allowNull: true,
      unique: true,
    },
    note: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
  },
  {
    tableName: 'trial_bookings',
    timestamps: true,
    indexes: [{ fields: ['studentId'] }, { fields: ['tutorId'] }, { fields: ['slotId'] }],
  }
);

module.exports = TrialBooking;

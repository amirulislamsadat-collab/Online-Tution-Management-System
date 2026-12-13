const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 4.1 - a class a tutor has scheduled for a group batch OR an active tuition.
// date / startTime / endTime are Bangladesh time and have no timezone (same as trial slots).
const ScheduledClass = sequelize.define(
  'ScheduledClass',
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
    batchId: {
      type: DataTypes.INTEGER,
      allowNull: true, // set for a group batch class
    },
    tuitionId: {
      type: DataTypes.INTEGER,
      allowNull: true, // set for an active tuition class
    },
    title: {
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
    status: {
      type: DataTypes.ENUM('scheduled', 'cancelled'),
      allowNull: false,
      defaultValue: 'scheduled',
    },
    // Set when the tutor opens the class room (Member 4's LiveClass, Feature 14).
    liveClassId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
  },
  {
    tableName: 'scheduled_classes',
    timestamps: true,
    validate: {
      // Exactly one of batchId and tuitionId must be set (same rule as LiveClass).
      batchOrTuition() {
        if (Boolean(this.batchId) === Boolean(this.tuitionId)) {
          throw new Error('A class must belong to one batch or one tuition.');
        }
      },
    },
    indexes: [
      { fields: ['tutorId', 'date'] },
      { fields: ['batchId'] },
      { fields: ['tuitionId'] },
    ],
  }
);

module.exports = ScheduledClass;
const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 14.2 - a student opened the class room from the app.
// createdAt is the time the student joined.
const ClassAttendance = sequelize.define(
  'ClassAttendance',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    liveClassId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
  },
  {
    tableName: 'class_attendance',
    timestamps: true,
    // A student is counted once per class, even after joining again.
    indexes: [{ unique: true, fields: ['liveClassId', 'studentId'] }, { fields: ['studentId'] }],
  }
);

module.exports = ClassAttendance;

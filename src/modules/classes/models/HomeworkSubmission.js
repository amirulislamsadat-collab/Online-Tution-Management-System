const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 15.1 / 15.2: one student's answer to one homework, and its grade.
const HomeworkSubmission = sequelize.define(
  'HomeworkSubmission',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    homeworkId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    answerText: {
      type: DataTypes.TEXT,
      allowNull: true, // the student may send only a file
    },
    fileName: {
      type: DataTypes.STRING(255),
      allowNull: true, // the name the student's file had, shown on the page
    },
    storedFile: {
      type: DataTypes.STRING(100),
      allowNull: true, // the file's name in the uploads/homework folder
    },
    submittedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    mark: {
      type: DataTypes.INTEGER,
      allowNull: true, // empty until the tutor grades it
    },
    comment: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    gradedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'homework_submissions',
    timestamps: true,
    indexes: [
      // One submission per student per homework (sending again replaces it).
      { unique: true, fields: ['homeworkId', 'studentId'] },
      { fields: ['studentId'] },
    ],
  }
);

module.exports = HomeworkSubmission;

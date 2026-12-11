const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 12.1 - a student's rating (1 to 5) and written review of a tutor.
// A review always comes from one experience with the tutor:
//   sourceType 'trial'   -> sourceId is a completed trial booking (trial_bookings.id)
//   sourceType 'tuition' -> sourceId is an active tuition (active_tuitions.id) in which
//                           the student attended at least one online class
// The unique index allows only one review per trial or per tuition.
const Review = sequelize.define(
  'Review',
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
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    sourceType: {
      type: DataTypes.ENUM('trial', 'tuition'),
      allowNull: false,
    },
    sourceId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    rating: {
      type: DataTypes.TINYINT,
      allowNull: false,
      validate: {
        isInt: true,
        min: 1,
        max: 5,
      },
    },
    comment: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: {
        len: [3, 1000],
      },
    },
  },
  {
    tableName: 'tutor_reviews',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['sourceType', 'sourceId'], name: 'tutor_reviews_source_unique' },
      { fields: ['tutorId'] },
      { fields: ['studentId'] },
    ],
  }
);

module.exports = Review;

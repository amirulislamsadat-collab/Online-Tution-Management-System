const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const TuitionApplication = sequelize.define(
  'TuitionApplication',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    postId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    tutorId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    coverNote: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    expectedFee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM('pending', 'accepted', 'rejected'),
      allowNull: false,
      defaultValue: 'pending',
    },
  },
  {
    tableName: 'tuition_applications',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['postId', 'tutorId'],
        name: 'unique_post_tutor_application',
      },
    ],
  }
);

module.exports = TuitionApplication;

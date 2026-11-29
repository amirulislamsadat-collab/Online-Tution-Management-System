const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const TuitionPost = sequelize.define(
  'TuitionPost',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    studentId: {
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
      validate: {
        min: 1,
        max: 7,
      },
    },
    offeredMonthlyFee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      validate: {
        min: 0,
      },
    },
    mode: {
      type: DataTypes.ENUM('online', 'home', 'hybrid'),
      allowNull: false,
      defaultValue: 'online',
    },
    location: {
      type: DataTypes.STRING(160),
      allowNull: true,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM('open', 'closed'),
      allowNull: false,
      defaultValue: 'open',
    },
  },
  {
    tableName: 'tuition_posts',
    timestamps: true,
  }
);

module.exports = TuitionPost;

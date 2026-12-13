const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 15.1: one homework given by a tutor to a group batch OR an active tuition.
const Homework = sequelize.define(
  'Homework',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    batchId: {
      type: DataTypes.INTEGER,
      allowNull: true, // a tuition's homework has no batch
    },
    tuitionId: {
      type: DataTypes.INTEGER,
      allowNull: true, // a batch's homework has no tuition
    },
    tutorId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    title: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    instructions: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    dueAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    totalMarks: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 10,
      validate: { min: 1, max: 100 },
    },
  },
  {
    tableName: 'homework',
    timestamps: true,
    validate: {
      // Exactly one of batchId / tuitionId must be set.
      batchOrTuition() {
        const hasBatch = Boolean(this.batchId);
        const hasTuition = Boolean(this.tuitionId);
        if (hasBatch === hasTuition) {
          throw new Error('Homework must belong to either a batch or a tuition.');
        }
      },
    },
    indexes: [{ fields: ['batchId'] }, { fields: ['tuitionId'] }],
  }
);

module.exports = Homework;

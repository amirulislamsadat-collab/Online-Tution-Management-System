const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 13.1 - a student who has a seat in a group batch.
const BatchMember = sequelize.define(
  'BatchMember',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    batchId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    studentId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
  },
  {
    tableName: 'batch_members',
    timestamps: true,
    // A student can have only one seat in the same batch.
    indexes: [{ unique: true, fields: ['batchId', 'studentId'] }, { fields: ['studentId'] }],
  }
);

module.exports = BatchMember;

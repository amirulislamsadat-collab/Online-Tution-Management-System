const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 14.1 - one online class. It belongs to a group batch OR an active tuition.
const LiveClass = sequelize.define(
  'LiveClass',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    batchId: {
      type: DataTypes.INTEGER,
      allowNull: true, // set for a group batch class
    },
    tuitionId: {
      type: DataTypes.INTEGER,
      allowNull: true, // set for an active tuition class (Member 2's active_tuitions)
    },
    tutorId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    title: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    roomName: {
      type: DataTypes.STRING(80),
      allowNull: false, // the room's name at Digital Samba
    },
    roomUrl: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM('live', 'ended'),
      allowNull: false,
      defaultValue: 'live',
    },
    endedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'live_classes',
    timestamps: true, // createdAt = when the class started
    validate: {
      // Exactly one of batchId and tuitionId must be set.
      batchOrTuition() {
        const hasBatch = Boolean(this.batchId);
        const hasTuition = Boolean(this.tuitionId);
        if (hasBatch === hasTuition) {
          throw new Error('A class must belong to one batch or one tuition.');
        }
      },
    },
    indexes: [{ fields: ['batchId', 'status'] }, { fields: ['tuitionId', 'status'] }],
  }
);

module.exports = LiveClass;

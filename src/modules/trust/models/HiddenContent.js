const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 11.2 - an item that was hidden automatically because it received
// reports from three different users. While a row exists the item is hidden
// from everyone except its owner, who sees the hidden status and the reasons.
const HiddenContent = sequelize.define(
  'HiddenContent',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    targetType: {
      type: DataTypes.ENUM('review', 'tutor', 'message'),
      allowNull: false,
    },
    targetId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    ownerId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    // Number of reports (from different users) when the item was last checked.
    reportCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    hiddenAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: 'hidden_content',
    timestamps: true,
    indexes: [
      { unique: true, fields: ['targetType', 'targetId'], name: 'hidden_content_target_unique' },
      { fields: ['ownerId'] },
    ],
  }
);

module.exports = HiddenContent;

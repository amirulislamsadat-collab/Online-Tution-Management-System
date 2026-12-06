const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

// Feature 10.1 / 10.2 - the result of checking one uploaded document image.
// For privacy the image itself and the full text read from it are NOT stored:
// only the file details, the content-check result, and the name-match result.
const VerificationDocument = sequelize.define(
  'VerificationDocument',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    requestId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    docType: {
      type: DataTypes.ENUM('certificate', 'student_id', 'guardian_nid'),
      allowNull: false,
    },
    originalName: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    mimeType: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    sizeBytes: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    // 10.1 Sightengine content check
    contentStatus: {
      type: DataTypes.ENUM('not_checked', 'safe', 'unsafe'),
      allowNull: false,
      defaultValue: 'not_checked',
    },
    contentReason: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    // 10.2 OCR.space text check (null = not checked)
    nameMatched: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
    },
    missingNameParts: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
  },
  {
    tableName: 'verification_documents',
    timestamps: true,
    indexes: [{ fields: ['requestId'] }],
  }
);

module.exports = VerificationDocument;

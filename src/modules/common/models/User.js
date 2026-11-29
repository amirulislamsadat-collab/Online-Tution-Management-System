const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const User = sequelize.define(
  'User',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    email: {
      type: DataTypes.STRING(180),
      allowNull: false,
      unique: true,
      validate: {
        isEmail: true,
      },
    },
    passwordHash: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    googleId: {
      type: DataTypes.STRING(120),
      allowNull: true,
      unique: true,
    },
    role: {
      type: DataTypes.ENUM('student', 'tutor', 'admin'),
      allowNull: false,
      defaultValue: 'student',
    },
    needsRoleSelection: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    phone: {
      type: DataTypes.STRING(30),
      allowNull: true,
    },
    area: {
      type: DataTypes.STRING(150),
      allowNull: true,
    },
    bio: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    subjects: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    qualification: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    avatar: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    verificationStatus: {
      type: DataTypes.ENUM('unverified', 'pending', 'verified'),
      allowNull: false,
      defaultValue: 'unverified',
    },
  },
  {
    tableName: 'users',
    timestamps: true,
  }
);

// Member 3 (Feature 9.2): never send private fields in JSON API responses.
// The phone number is only released through /api/contacts/:userId (and the
// chat / active tuition pages) once a tuition between the two users is active.
User.prototype.toJSON = function toJSON() {
  const values = { ...this.get() };
  delete values.passwordHash;
  delete values.googleId;
  delete values.phone;
  return values;
};

module.exports = User;

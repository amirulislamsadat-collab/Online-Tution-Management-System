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
    // Member 1 (Feature 2): location picked on the map
    latitude: {
      type: DataTypes.DECIMAL(10, 7),
      allowNull: true,
    },
    longitude: {
      type: DataTypes.DECIMAL(10, 7),
      allowNull: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    // When the user last signed in. Empty until the first sign-in, which is how the app
    // knows to say "Welcome" the first time and "Welcome back" after that.
    lastLoginAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    verificationStatus: {   //one of unverified, pending, verified (default unverified)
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

// Member 3: never send private fields in JSON API responses.
// Phone numbers are private and are never shown to other users.
User.prototype.toJSON = function toJSON() {
  const values = { ...this.get() };
  delete values.passwordHash;
  delete values.googleId;
  delete values.phone;
  return values;
};

module.exports = User;

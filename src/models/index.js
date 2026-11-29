const sequelize = require('../config/database');
const User = require('../modules/common/models/User');
const TuitionPost = require('../modules/tuition/models/TuitionPost');
const TuitionApplication = require('../modules/tuition/models/TuitionApplication');
const ActiveTuition = require('../modules/tuition/models/ActiveTuition');

// User <-> TuitionPost (Student creates posts)
User.hasMany(TuitionPost, { foreignKey: 'studentId', as: 'tuitionPosts' });
TuitionPost.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

// TuitionPost <-> TuitionApplication
TuitionPost.hasMany(TuitionApplication, {
  foreignKey: 'postId',
  as: 'applications',
  onDelete: 'CASCADE',
});
TuitionApplication.belongsTo(TuitionPost, {
  foreignKey: 'postId',
  as: 'post',
});

// User <-> TuitionApplication (Tutor applies to posts)
User.hasMany(TuitionApplication, {
  foreignKey: 'tutorId',
  as: 'tutorApplications',
});
TuitionApplication.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });

// ActiveTuition associations
TuitionPost.hasOne(ActiveTuition, {
  foreignKey: 'postId',
  as: 'activeTuition',
});
ActiveTuition.belongsTo(TuitionPost, {
  foreignKey: 'postId',
  as: 'post',
});

TuitionApplication.hasOne(ActiveTuition, {
  foreignKey: 'applicationId',
  as: 'activeTuition',
});
ActiveTuition.belongsTo(TuitionApplication, {
  foreignKey: 'applicationId',
  as: 'application',
});

User.hasMany(ActiveTuition, {
  foreignKey: 'studentId',
  as: 'studentTuitions',
});
ActiveTuition.belongsTo(User, {
  foreignKey: 'studentId',
  as: 'student',
});

User.hasMany(ActiveTuition, {
  foreignKey: 'tutorId',
  as: 'tutorTuitions',
});
ActiveTuition.belongsTo(User, {
  foreignKey: 'tutorId',
  as: 'tutor',
});

module.exports = {
  sequelize,
  User,
  TuitionPost,
  TuitionApplication,
  ActiveTuition,
};

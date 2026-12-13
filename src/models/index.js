const sequelize = require('../config/database');
const User = require('../modules/common/models/User');
const TuitionPost = require('../modules/tuition/models/TuitionPost');
const TuitionApplication = require('../modules/tuition/models/TuitionApplication');
const ActiveTuition = require('../modules/tuition/models/ActiveTuition');
const TuitionPayment = require('../modules/tuition/models/TuitionPayment');
const TuitionDue = require('../modules/tuition/models/TuitionDue');
const TuitionChangeRequest = require('../modules/tuition/models/TuitionChangeRequest');
const TrialSlot = require('../modules/discovery/models/TrialSlot');
const TrialBooking = require('../modules/discovery/models/TrialBooking');
const Conversation = require('../modules/trust/models/Conversation');
const ScheduledClass = require('../modules/discovery/models/ScheduledClass');
const Message = require('../modules/trust/models/Message');
const Block = require('../modules/trust/models/Block');
const VerificationRequest = require('../modules/trust/models/VerificationRequest');
const VerificationDocument = require('../modules/trust/models/VerificationDocument');
const GroupBatch = require('../modules/classes/models/GroupBatch');
const BatchMember = require('../modules/classes/models/BatchMember');
const BatchWaitlist = require('../modules/classes/models/BatchWaitlist');
const LiveClass = require('../modules/classes/models/LiveClass');
const ClassAttendance = require('../modules/classes/models/ClassAttendance');
const Homework = require('../modules/classes/models/Homework');
const HomeworkSubmission = require('../modules/classes/models/HomeworkSubmission');
const ProgressReport = require('../modules/classes/models/ProgressReport');
const Review = require('../modules/trust/models/Review');
const Report = require('../modules/trust/models/Report');
const HiddenContent = require('../modules/trust/models/HiddenContent');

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

// Member 2 Module 2: Online Fee Payment (Features 6.1 & 6.2)
ActiveTuition.hasMany(TuitionPayment, {
  foreignKey: 'tuitionId',
  as: 'payments',
  onDelete: 'CASCADE',
});
TuitionPayment.belongsTo(ActiveTuition, {
  foreignKey: 'tuitionId',
  as: 'tuition',
});

User.hasMany(TuitionPayment, {
  foreignKey: 'studentId',
  as: 'studentPayments',
});
TuitionPayment.belongsTo(User, {
  foreignKey: 'studentId',
  as: 'student',
});

User.hasMany(TuitionPayment, {
  foreignKey: 'tutorId',
  as: 'tutorPayments',
});
TuitionPayment.belongsTo(User, {
  foreignKey: 'tutorId',
  as: 'tutor',
});

// Member 2 Module 3: Monthly Dues & Email Reminders (Feature 7)
ActiveTuition.hasMany(TuitionDue, {
  foreignKey: 'tuitionId',
  as: 'dues',
  onDelete: 'CASCADE',
});
TuitionDue.belongsTo(ActiveTuition, {
  foreignKey: 'tuitionId',
  as: 'tuition',
});

User.hasMany(TuitionDue, {
  foreignKey: 'studentId',
  as: 'studentDues',
});
TuitionDue.belongsTo(User, {
  foreignKey: 'studentId',
  as: 'student',
});

User.hasMany(TuitionDue, {
  foreignKey: 'tutorId',
  as: 'tutorDues',
});
TuitionDue.belongsTo(User, {
  foreignKey: 'tutorId',
  as: 'tutor',
});

TuitionPayment.hasOne(TuitionDue, {
  foreignKey: 'paymentId',
  as: 'due',
});
TuitionDue.belongsTo(TuitionPayment, {
  foreignKey: 'paymentId',
  as: 'payment',
});

// Member 2 Module 3: Tuition Change & End Requests (Feature 8)
ActiveTuition.hasMany(TuitionChangeRequest, {
  foreignKey: 'tuitionId',
  as: 'changeRequests',
  onDelete: 'CASCADE',
});
TuitionChangeRequest.belongsTo(ActiveTuition, {
  foreignKey: 'tuitionId',
  as: 'tuition',
});

User.hasMany(TuitionChangeRequest, {
  foreignKey: 'requesterId',
  as: 'tuitionRequestsSent',
});
TuitionChangeRequest.belongsTo(User, {
  foreignKey: 'requesterId',
  as: 'requester',
});

User.hasMany(TuitionChangeRequest, {
  foreignKey: 'responderId',
  as: 'tuitionRequestsReceived',
});
TuitionChangeRequest.belongsTo(User, {
  foreignKey: 'responderId',
  as: 'responder',
});

// Member 1 Module 1: Trial Class Booking
User.hasMany(TrialSlot, { foreignKey: 'tutorId', as: 'trialSlots' });
TrialSlot.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });

TrialSlot.hasMany(TrialBooking, {
  foreignKey: 'slotId',
  as: 'bookings',
  onDelete: 'CASCADE',
});
TrialBooking.belongsTo(TrialSlot, { foreignKey: 'slotId', as: 'slot' });

User.hasMany(TrialBooking, { foreignKey: 'studentId', as: 'studentTrialBookings' });
TrialBooking.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

User.hasMany(TrialBooking, { foreignKey: 'tutorId', as: 'tutorTrialBookings' });
TrialBooking.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });

// Member 1 Module 3: Class Scheduling with Conflict Detection (Feature 4)
User.hasMany(ScheduledClass, { foreignKey: 'tutorId', as: 'scheduledClasses' });
ScheduledClass.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });
GroupBatch.hasMany(ScheduledClass, { foreignKey: 'batchId', as: 'scheduledClasses', onDelete: 'CASCADE' });
ScheduledClass.belongsTo(GroupBatch, { foreignKey: 'batchId', as: 'batch', onDelete: 'CASCADE' });
ActiveTuition.hasMany(ScheduledClass, { foreignKey: 'tuitionId', as: 'scheduledClasses', onDelete: 'CASCADE' });
ScheduledClass.belongsTo(ActiveTuition, { foreignKey: 'tuitionId', as: 'tuition', onDelete: 'CASCADE' });
ScheduledClass.belongsTo(LiveClass, { foreignKey: 'liveClassId', as: 'liveClass', onDelete: 'SET NULL' });

// Member 3 Module 1: Private Messaging & Blocking
Conversation.belongsTo(User, { foreignKey: 'userOneId', as: 'userOne' });
Conversation.belongsTo(User, { foreignKey: 'userTwoId', as: 'userTwo' });
Conversation.hasMany(Message, {
  foreignKey: 'conversationId',
  as: 'messages',
  onDelete: 'CASCADE',
});
Message.belongsTo(Conversation, { foreignKey: 'conversationId', as: 'conversation' });
Message.belongsTo(User, { foreignKey: 'senderId', as: 'sender' });

User.hasMany(Block, { foreignKey: 'blockerId', as: 'blocksMade' });
Block.belongsTo(User, { foreignKey: 'blockerId', as: 'blocker' });
Block.belongsTo(User, { foreignKey: 'blockedId', as: 'blocked' });

// Member 3 Module 2: Account Verification & Access Control
User.hasMany(VerificationRequest, { foreignKey: 'userId', as: 'verificationRequests' });
VerificationRequest.belongsTo(User, { foreignKey: 'userId', as: 'user' });
VerificationRequest.hasMany(VerificationDocument, {
  foreignKey: 'requestId',
  as: 'documents',
  onDelete: 'CASCADE',
});
VerificationDocument.belongsTo(VerificationRequest, { foreignKey: 'requestId', as: 'request' });

// Member 4 Module 1: Group Batch with Waitlist
User.hasMany(GroupBatch, { foreignKey: 'tutorId', as: 'groupBatches' });
GroupBatch.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });

GroupBatch.hasMany(BatchMember, { foreignKey: 'batchId', as: 'members', onDelete: 'CASCADE' });
BatchMember.belongsTo(GroupBatch, { foreignKey: 'batchId', as: 'batch', onDelete: 'CASCADE' });
BatchMember.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

GroupBatch.hasMany(BatchWaitlist, { foreignKey: 'batchId', as: 'waitlist', onDelete: 'CASCADE' });
BatchWaitlist.belongsTo(GroupBatch, { foreignKey: 'batchId', as: 'batch', onDelete: 'CASCADE' });
BatchWaitlist.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

// Member 4 Module 2: Online Live Class & Attendance
GroupBatch.hasMany(LiveClass, { foreignKey: 'batchId', as: 'liveClasses', onDelete: 'CASCADE' });
LiveClass.belongsTo(GroupBatch, { foreignKey: 'batchId', as: 'batch', onDelete: 'CASCADE' });
ActiveTuition.hasMany(LiveClass, { foreignKey: 'tuitionId', as: 'liveClasses', onDelete: 'CASCADE' });
LiveClass.belongsTo(ActiveTuition, { foreignKey: 'tuitionId', as: 'tuition', onDelete: 'CASCADE' });
LiveClass.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });

LiveClass.hasMany(ClassAttendance, { foreignKey: 'liveClassId', as: 'attendance', onDelete: 'CASCADE' });
ClassAttendance.belongsTo(LiveClass, { foreignKey: 'liveClassId', as: 'liveClass', onDelete: 'CASCADE' });
ClassAttendance.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

// Member 4 Module 3: Homework Assignment & Grading (Feature 15)
GroupBatch.hasMany(Homework, { foreignKey: 'batchId', as: 'homework', onDelete: 'CASCADE' });
Homework.belongsTo(GroupBatch, { foreignKey: 'batchId', as: 'batch', onDelete: 'CASCADE' });
ActiveTuition.hasMany(Homework, { foreignKey: 'tuitionId', as: 'homework', onDelete: 'CASCADE' });
Homework.belongsTo(ActiveTuition, { foreignKey: 'tuitionId', as: 'tuition', onDelete: 'CASCADE' });
Homework.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });

Homework.hasMany(HomeworkSubmission, { foreignKey: 'homeworkId', as: 'submissions', onDelete: 'CASCADE' });
HomeworkSubmission.belongsTo(Homework, { foreignKey: 'homeworkId', as: 'homework', onDelete: 'CASCADE' });
HomeworkSubmission.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

// Member 4 Module 3: Monthly Progress Report (Feature 16)
ActiveTuition.hasMany(ProgressReport, { foreignKey: 'tuitionId', as: 'progressReports', onDelete: 'CASCADE' });
ProgressReport.belongsTo(ActiveTuition, { foreignKey: 'tuitionId', as: 'tuition', onDelete: 'CASCADE' });

// Member 3 Module 3: Report & Auto-Hide (Feature 11), Rating, Review & Trust Score (Feature 12)
User.hasMany(Review, { foreignKey: 'tutorId', as: 'reviewsReceived' });
User.hasMany(Review, { foreignKey: 'studentId', as: 'reviewsWritten' });
Review.belongsTo(User, { foreignKey: 'tutorId', as: 'tutor' });
Review.belongsTo(User, { foreignKey: 'studentId', as: 'student' });

Report.belongsTo(User, { foreignKey: 'reporterId', as: 'reporter' });
Report.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });
HiddenContent.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });

module.exports = {
  sequelize,
  User,
  TuitionPost,
  TuitionApplication,
  ActiveTuition,
  TuitionPayment,
  TuitionDue,
  TuitionChangeRequest,
  TrialSlot,
  TrialBooking,
  ScheduledClass,
  Conversation,
  Message,
  Block,
  VerificationRequest,
  VerificationDocument,
  GroupBatch,
  BatchMember,
  BatchWaitlist,
  LiveClass,
  ClassAttendance,
  Homework,
  HomeworkSubmission,
  ProgressReport,
  Review,
  Report,
  HiddenContent,
};

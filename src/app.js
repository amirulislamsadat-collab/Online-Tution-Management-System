const path = require('path');
const express = require('express');
const session = require('express-session');
const SequelizeStore = require('connect-session-sequelize')(session.Store);
const methodOverride = require('method-override');

const { sequelize, User } = require('./models');
const { passport } = require('./config/passport');

const dashboardRoutes = require('./modules/common/routes/dashboardRoutes');
const authRoutes = require('./modules/common/routes/authRoutes');
const profileRoutes = require('./modules/common/routes/profileRoutes');
const adminRoutes = require('./modules/common/routes/adminRoutes');
const tuitionRoutes = require('./modules/tuition/routes/tuitionRoutes');
const trialRoutes = require('./modules/discovery/routes/trialRoutes');
const messageRoutes = require('./modules/trust/routes/messageRoutes');
const blockRoutes = require('./modules/trust/routes/blockRoutes');
const unreadMessages = require('./modules/trust/middlewares/unreadMessages');
const verificationRoutes = require('./modules/trust/routes/verificationRoutes');
const verificationLocals = require('./modules/trust/middlewares/verificationLocals');
const reportRoutes = require('./modules/trust/routes/reportRoutes');
const reviewRoutes = require('./modules/trust/routes/reviewRoutes');
const tutorListingRoutes = require('./modules/trust/routes/tutorListingRoutes');
const batchRoutes = require('./modules/classes/routes/batchRoutes');
const liveClassRoutes = require('./modules/classes/routes/liveClassRoutes');
const homeworkRoutes = require('./modules/classes/routes/homeworkRoutes');
const progressReportRoutes = require('./modules/classes/routes/progressReportRoutes');
const tutorMapRoutes = require('./modules/discovery/routes/tutorMapRoutes');
const matchRoutes = require('./modules/discovery/routes/matchRoutes');
const scheduleRoutes = require('./modules/discovery/routes/scheduleRoutes');

const app = express();

// View engine
app.set('view engine', 'ejs');
// Register ejs directly. Express loads it by name, and Vercel can then leave it out of the deployed files.
app.engine('ejs', require('ejs').__express);
app.set('views', path.join(__dirname, 'views'));

// Body parsing & method override
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride('_method'));

// Static assets
app.use(express.static(path.join(__dirname, '..', 'public')));

// Session store backed by MySQL/Sequelize (works locally & on Vercel)
const sessionStore = new SequelizeStore({
  db: sequelize,
  tableName: 'sessions',
});

app.set('trust proxy', 1);
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'otms_dev_secret_change_in_prod',
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    },
  })
);

// Save the session before every redirect. With a remote database the save takes a moment, and
// without this the browser can ask for the next page before its login / flash message is stored.
// We always call Express's own redirect (app.response.redirect, status 302). On Vercel the
// platform puts its own redirect on res, which answers 307, and after a form POST a 307 makes
// the browser POST again to the next page, which breaks login and every other form.
const expressRedirect = app.response.redirect;
app.use((req, res, next) => {
  res.redirect = (...args) => {
    if (!req.session) return expressRedirect.apply(res, args);
    return req.session.save(() => expressRedirect.apply(res, args));
  };
  next();
});

app.use(passport.initialize());
app.use(passport.session());

// Populate res.locals for all EJS templates
app.use(async (req, res, next) => {
  res.locals.currentPath = req.path;
  res.locals.flash = req.session?.flash || null;
  if (req.session) {
    delete req.session.flash;
  }

  res.locals.currentUser = null;
  const userId = req.session?.userId || req.user?.id;
  if (userId) {
    try {
      const user = await User.findByPk(userId);
      if (user && user.isActive) {
        res.locals.currentUser = user;
      }
    } catch (err) {
      console.error('Error loading currentUser:', err.message);
    }
  }
  next();
});

// Member 3: unread message badge for the navbar
app.use(unreadMessages);

// Member 3 (Feature 10.3): verification status for the dashboard banner and navbar
app.use(verificationLocals);

// Common & Feature Module Routes
app.use('/', dashboardRoutes);
app.use('/auth', authRoutes);
app.use('/profile', profileRoutes);
app.use('/admin', adminRoutes);

// Member 2 Module 1: Tuition Posts & Applications (Web + REST API)
app.use('/tuitions', tuitionRoutes);
app.use('/api/tuitions', tuitionRoutes);

// Member 1 Module 1: Trial Class Booking (Web + REST API)
app.use('/discovery/trials', trialRoutes);
app.use('/api/discovery/trials', trialRoutes);

// Member 1 Module 2: Nearby Tutor Map (Web + REST API)
app.use('/discovery/tutors', tutorMapRoutes);
app.use('/api/discovery/tutors', tutorMapRoutes);

// Member 1 Module 3: Tutor Match Score (Web + REST API)
app.use('/discovery/match', matchRoutes);
app.use('/api/discovery/match', matchRoutes);

// Member 1 Module 3: Class Scheduling with Conflict Detection (Web + REST API)
app.use('/discovery/schedule', scheduleRoutes);
app.use('/api/discovery/schedule', scheduleRoutes)

// Member 3 Module 1: Private Messaging & Blocking (Web + REST API)
app.use('/messages', messageRoutes);
app.use('/api/messages', messageRoutes);
app.use('/blocks', blockRoutes);
app.use('/api/blocks', blockRoutes);

// Member 3 Module 2: Account Verification & Access Control (Web + REST API)
app.use('/verification', verificationRoutes);
app.use('/api/verification', verificationRoutes);

// Member 3 Module 3: Report & Auto-Hide (Feature 11) and Rating, Review & Trust Score (Feature 12)
app.use('/reports', reportRoutes);
app.use('/api/reports', reportRoutes);
app.use('/reviews', reviewRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/tutors', tutorListingRoutes);
app.use('/api/tutors', tutorListingRoutes);

// Member 4 Module 1: Group Batch with Waitlist (Web + REST API)
app.use('/classes/batches', batchRoutes);
app.use('/api/classes/batches', batchRoutes);

// Member 4 Module 2: Online Live Class & Attendance (Web + REST API)
app.use('/classes/live', liveClassRoutes);
app.use('/api/classes/live', liveClassRoutes);

// Member 4 Module 3: Homework Assignment & Grading (Feature 15) and Monthly Progress Report (Feature 16)
app.use('/classes/homework', homeworkRoutes);
app.use('/api/classes/homework', homeworkRoutes);
app.use('/classes/progress', progressReportRoutes);
app.use('/api/classes/progress', progressReportRoutes);

// 404 Handler
app.use((req, res) => {
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'API endpoint not found.' });
  }
  return res.status(404).render('common/404', { title: 'Page Not Found | OTMS' });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(500).json({ success: false, message: 'Internal server error.' });
  }
  return res.status(500).render('common/error', {
    title: 'Server Error | OTMS',
    error: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong.',
  });
});

module.exports = app;

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { User } = require('../../../models');
const { isGoogleAuthConfigured } = require('../../../config/passport');

// A device is "known" when its browser carries the otms_device cookie, a random token we give
// it the first time someone signs in or signs up on it. A new phone or laptop has no such
// cookie, so it is greeted as new. (No cookie-parser library: we read the one cookie by hand.)
const DEVICE_COOKIE = 'otms_device';

function isKnownDevice(req) {
  const header = req.headers.cookie || '';
  return header.split(';').some((part) => part.trim().startsWith(`${DEVICE_COOKIE}=`));
}

function rememberDevice(req, res) {
  if (isKnownDevice(req)) return; // already has its token
  res.cookie(DEVICE_COOKIE, crypto.randomBytes(16).toString('hex'), {
    maxAge: 2 * 365 * 24 * 60 * 60 * 1000, // about 2 years
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
}

exports.showLogin = (req, res) => {
  res.render('common/login', {
    title: 'Sign In | OTMS',
    googleAuthEnabled: isGoogleAuthConfigured(),
    returningDevice: isKnownDevice(req), // decides "Welcome Back" or "Welcome to OTMS" in the heading
  });
};

exports.showSignup = (req, res) => {
  res.render('common/signup', {
    title: 'Create Account | OTMS',
    googleAuthEnabled: isGoogleAuthConfigured(),
  });
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      req.session.flash = { type: 'danger', message: 'Email and password are required.' };
      return res.redirect('/auth/login');
    }

    const user = await User.findOne({ where: { email: email.trim().toLowerCase() } });
    if (!user || !user.passwordHash) {
      req.session.flash = {
        type: 'danger',
        message: 'Invalid email or password. If you signed up with Google, use Google Sign-In.',
      };
      return res.redirect('/auth/login');
    }

    if (!user.isActive) {
      req.session.flash = {
        type: 'danger',
        message: 'Your account has been deactivated by an administrator.',
      };
      return res.redirect('/auth/login');
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      req.session.flash = { type: 'danger', message: 'Invalid email or password.' };
      return res.redirect('/auth/login');
    }

    req.session.userId = user.id;
    req.session.flash = { type: 'success', message: await recordSignIn(user, req, res) };
    return res.redirect('/dashboard');
  } catch (err) {
    console.error('Login error:', err);
    req.session.flash = { type: 'danger', message: 'Something went wrong during sign in.' };
    return res.redirect('/auth/login');
  }
};

exports.signup = async (req, res) => {
  try {
    const { name, email, password, confirmPassword, role, phone, area } = req.body;

    if (!name || !email || !password) {
      req.session.flash = { type: 'danger', message: 'Name, email, and password are required.' };
      return res.redirect('/auth/signup');
    }

    if (password.length < 6) {
      req.session.flash = { type: 'danger', message: 'Password must be at least 6 characters.' };
      return res.redirect('/auth/signup');
    }

    if (password !== confirmPassword) {
      req.session.flash = { type: 'danger', message: 'Passwords do not match.' };
      return res.redirect('/auth/signup');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ where: { email: normalizedEmail } });
    if (existing) {
      req.session.flash = { type: 'warning', message: 'An account with this email already exists.' };
      return res.redirect('/auth/login');
    }

    const allowedRole = ['student', 'tutor'].includes(role) ? role : 'student';
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: allowedRole,
      phone: phone ? phone.trim() : null,
      area: area ? area.trim() : null,
      needsRoleSelection: false,
      lastLoginAt: new Date(), // signing up counts as the first sign-in
    });

    rememberDevice(req, res); // this device is now known
    req.session.userId = user.id;
    req.session.flash = {
      type: 'success',
      message: `Account created! Welcome to OTMS, ${user.name}.`,
    };
    return res.redirect('/dashboard');
  } catch (err) {
    console.error('Signup error:', err);
    req.session.flash = { type: 'danger', message: 'Could not create account. Please try again.' };
    return res.redirect('/auth/signup');
  }
};

// Saves the time of this sign-in and returns the greeting to show. It says "Welcome" the first
// time for this account (lastLoginAt is still empty) or the first time on this device (no
// device cookie yet), and "Welcome back" otherwise.
async function recordSignIn(user, req, res) {
  const isFirstTime = !user.lastLoginAt || !isKnownDevice(req);
  rememberDevice(req, res);
  await user.update({ lastLoginAt: new Date() });
  return isFirstTime
    ? `Welcome to OTMS, ${user.name}!`
    : `Welcome back, ${user.name}!`;
}

exports.googleCallback = async (req, res) => {
  if (!req.user) {
    req.session.flash = { type: 'danger', message: 'Google authentication failed.' };
    return res.redirect('/auth/login');
  }

  if (!req.user.isActive) {
    req.logout(() => {});
    req.session.flash = {
      type: 'danger',
      message: 'Your account has been deactivated by an administrator.',
    };
    return res.redirect('/auth/login');
  }

  req.session.userId = req.user.id;
  let greeting = `Welcome, ${req.user.name}!`;
  try {
    greeting = await recordSignIn(req.user, req, res);
  } catch (err) {
    console.error('Could not save sign-in time:', err.message); // the sign-in itself still works
  }
  if (req.user.needsRoleSelection) {
    return res.redirect('/auth/select-role'); // new Google user: the role page welcomes them
  }
  req.session.flash = { type: 'success', message: greeting };
  return res.redirect('/dashboard');
};

exports.showSelectRole = (req, res) => {
  res.render('common/select-role', {
    title: 'Complete Your Profile | OTMS',
  });
};

exports.selectRole = async (req, res) => {
  try {
    const { role, phone, area } = req.body;
    const allowedRole = ['student', 'tutor'].includes(role) ? role : 'student';

    const user = await User.findByPk(req.session.userId);
    if (!user) {
      return res.redirect('/auth/login');
    }

    user.role = allowedRole;
    user.needsRoleSelection = false;
    if (phone) user.phone = phone.trim();
    if (area) user.area = area.trim();
    await user.save();

    req.session.flash = {
      type: 'success',
      message: `Profile set up as ${allowedRole === 'tutor' ? 'Tutor' : 'Student / Guardian'}!`,
    };
    return res.redirect('/dashboard');
  } catch (err) {
    console.error('Select role error:', err);
    req.session.flash = { type: 'danger', message: 'Failed to save role.' };
    return res.redirect('/auth/select-role');
  }
};

exports.logout = (req, res) => {
  req.logout?.(() => {});
  req.session.destroy((err) => {
    if (err) {
      console.error('Session destroy error:', err);
    }
    res.clearCookie('connect.sid');
    res.redirect('/');
  });
};

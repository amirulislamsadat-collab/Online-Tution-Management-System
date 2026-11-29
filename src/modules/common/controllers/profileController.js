const { User } = require('../../../models');

exports.showProfile = async (req, res) => {
  res.render('common/profile', {
    title: 'My Profile | OTMS',
  });
};

exports.updateProfile = async (req, res) => {
  try {
    const { name, phone, area, bio, subjects, qualification } = req.body;
    const user = await User.findByPk(res.locals.currentUser.id);
    if (!user) {
      return res.redirect('/auth/login');
    }

    if (name && name.trim()) user.name = name.trim();
    user.phone = phone ? phone.trim() : null;
    user.area = area ? area.trim() : null;
    user.bio = bio ? bio.trim() : null;
    user.subjects = subjects ? subjects.trim() : null;
    user.qualification = qualification ? qualification.trim() : null;

    await user.save();
    req.session.flash = { type: 'success', message: 'Profile updated successfully.' };
    return res.redirect('/profile');
  } catch (err) {
    console.error('Update profile error:', err);
    req.session.flash = { type: 'danger', message: 'Could not update profile.' };
    return res.redirect('/profile');
  }
};

exports.switchRole = async (req, res) => {
  try {
    const { role } = req.body;
    const user = await User.findByPk(res.locals.currentUser.id);
    if (!user) return res.redirect('/auth/login');

    if (user.role === 'admin') {
      req.session.flash = { type: 'warning', message: 'Admin role cannot be switched here.' };
      return res.redirect('/profile');
    }

    if (!['student', 'tutor'].includes(role)) {
      req.session.flash = { type: 'danger', message: 'Invalid role selected.' };
      return res.redirect('/profile');
    }

    user.role = role;
    await user.save();

    req.session.flash = {
      type: 'success',
      message: `Switched active role to ${role === 'tutor' ? 'Tutor' : 'Student / Guardian'}.`,
    };
    return res.redirect('/dashboard');
  } catch (err) {
    console.error('Switch role error:', err);
    req.session.flash = { type: 'danger', message: 'Could not switch role.' };
    return res.redirect('/profile');
  }
};

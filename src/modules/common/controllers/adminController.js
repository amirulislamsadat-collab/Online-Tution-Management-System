const { User, TuitionPost, ActiveTuition } = require('../../../models');

exports.showAdminPanel = async (req, res) => {
  try {
    const [users, posts, activeTuitions] = await Promise.all([
      User.findAll({ order: [['createdAt', 'DESC']] }),
      TuitionPost.findAll({
        include: [{ model: User, as: 'student', attributes: ['id', 'name', 'email'] }],
        order: [['createdAt', 'DESC']],
      }),
      ActiveTuition.findAll({
        include: [
          { model: User, as: 'student', attributes: ['id', 'name'] },
          { model: User, as: 'tutor', attributes: ['id', 'name'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
    ]);

    res.render('common/admin', {
      title: 'Admin Management | OTMS',
      users,
      posts,
      activeTuitions,
    });
  } catch (err) {
    console.error('Admin panel error:', err);
    req.session.flash = { type: 'danger', message: 'Could not load admin panel.' };
    res.redirect('/dashboard');
  }
};

exports.toggleUserStatus = async (req, res) => {
  try {
    const targetUser = await User.findByPk(req.params.id);
    if (!targetUser) {
      req.session.flash = { type: 'danger', message: 'User not found.' };
      return res.redirect('/admin');
    }
    if (targetUser.id === res.locals.currentUser.id) {
      req.session.flash = { type: 'warning', message: 'You cannot deactivate your own account.' };
      return res.redirect('/admin');
    }

    targetUser.isActive = !targetUser.isActive;
    await targetUser.save();

    req.session.flash = {
      type: 'success',
      message: `${targetUser.name} is now ${targetUser.isActive ? 'active' : 'suspended'}.`,
    };
    return res.redirect('/admin');
  } catch (err) {
    console.error('Toggle user status error:', err);
    req.session.flash = { type: 'danger', message: 'Failed to update user status.' };
    return res.redirect('/admin');
  }
};

exports.updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    const targetUser = await User.findByPk(req.params.id);
    if (!targetUser || !['student', 'tutor', 'admin'].includes(role)) {
      req.session.flash = { type: 'danger', message: 'Invalid user or role.' };
      return res.redirect('/admin');
    }

    targetUser.role = role;
    await targetUser.save();
    req.session.flash = {
      type: 'success',
      message: `Updated ${targetUser.name}'s role to ${role}.`,
    };
    return res.redirect('/admin');
  } catch (err) {
    console.error('Update user role error:', err);
    req.session.flash = { type: 'danger', message: 'Failed to update role.' };
    return res.redirect('/admin');
  }
};

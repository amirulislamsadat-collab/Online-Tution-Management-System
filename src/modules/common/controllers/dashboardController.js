const {
  User,
  TuitionPost,
  TuitionApplication,
  ActiveTuition,
} = require('../../../models');

exports.showHome = async (req, res) => {
  try {
    const [openPostsCount, tutorsCount, activeTuitionsCount, recentPosts] =
      await Promise.all([
        TuitionPost.count({ where: { status: 'open' } }),
        User.count({ where: { role: 'tutor', isActive: true } }),
        ActiveTuition.count({ where: { status: 'active' } }),
        TuitionPost.findAll({
          where: { status: 'open' },
          include: [
            { model: User, as: 'student', attributes: ['id', 'name', 'area'] },
          ],
          order: [['createdAt', 'DESC']],
          limit: 6,
        }),
      ]);

    res.render('common/home', {
      title: 'OTMS — Online Tuition Management System',
      stats: {
        openPostsCount,
        tutorsCount,
        activeTuitionsCount,
      },
      recentPosts,
    });
  } catch (err) {
    console.error('Home page error:', err);
    res.render('common/home', {
      title: 'OTMS — Online Tuition Management System',
      stats: { openPostsCount: 0, tutorsCount: 0, activeTuitionsCount: 0 },
      recentPosts: [],
    });
  }
};

exports.showDashboard = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    if (user.needsRoleSelection) {
      return res.redirect('/auth/select-role');
    }

    if (user.role === 'student') {
      const [myPosts, activeTuitions, totalApplications] = await Promise.all([
        TuitionPost.findAll({
          where: { studentId: user.id },
          include: [{ model: TuitionApplication, as: 'applications' }],
          order: [['createdAt', 'DESC']],
          limit: 5,
        }),
        ActiveTuition.findAll({
          where: { studentId: user.id, status: 'active' },
          include: [
            { model: User, as: 'tutor', attributes: ['id', 'name', 'email', 'qualification'] },
          ],
          order: [['createdAt', 'DESC']],
        }),
        TuitionApplication.count({
          include: [
            {
              model: TuitionPost,
              as: 'post',
              where: { studentId: user.id },
              attributes: [],
            },
          ],
        }),
      ]);

      const openCount = myPosts.filter((p) => p.status === 'open').length;

      return res.render('common/dashboard', {
        title: 'Student Dashboard | OTMS',
        dashboardData: {
          myPosts,
          activeTuitions,
          openCount,
          totalApplications,
        },
      });
    }

    if (user.role === 'tutor') {
      const [openPosts, myApplications, activeTuitions] = await Promise.all([
        TuitionPost.findAll({
          where: { status: 'open' },
          include: [
            { model: User, as: 'student', attributes: ['id', 'name', 'area'] },
          ],
          order: [['createdAt', 'DESC']],
          limit: 6,
        }),
        TuitionApplication.findAll({
          where: { tutorId: user.id },
          include: [
            {
              model: TuitionPost,
              as: 'post',
              include: [{ model: User, as: 'student', attributes: ['id', 'name'] }],
            },
          ],
          order: [['createdAt', 'DESC']],
          limit: 5,
        }),
        ActiveTuition.findAll({
          where: { tutorId: user.id, status: 'active' },
          include: [
            { model: User, as: 'student', attributes: ['id', 'name', 'email', 'area'] },
          ],
          order: [['createdAt', 'DESC']],
        }),
      ]);

      return res.render('common/dashboard', {
        title: 'Tutor Dashboard | OTMS',
        dashboardData: {
          openPosts,
          myApplications,
          activeTuitions,
        },
      });
    }

    // Admin dashboard
    const [totalUsers, openPostsCount, activeTuitionsCount, recentUsers] =
      await Promise.all([
        User.count(),
        TuitionPost.count({ where: { status: 'open' } }),
        ActiveTuition.count({ where: { status: 'active' } }),
        User.findAll({ order: [['createdAt', 'DESC']], limit: 6 }),
      ]);

    return res.render('common/dashboard', {
      title: 'Admin Dashboard | OTMS',
      dashboardData: {
        totalUsers,
        openPostsCount,
        activeTuitionsCount,
        recentUsers,
      },
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    req.session.flash = { type: 'danger', message: 'Failed to load dashboard.' };
    return res.redirect('/');
  }
};

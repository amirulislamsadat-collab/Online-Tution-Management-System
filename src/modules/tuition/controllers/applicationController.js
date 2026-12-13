const { Op } = require('sequelize');
const {
  sequelize,
  User,
  TuitionPost,
  TuitionApplication,
  ActiveTuition,
  TuitionDue,
  TuitionChangeRequest,
} = require('../../../models');
const { ensureDueForTuition, syncMonthlyDues, formatMonth } = require('../helpers/duesHelper');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

// POST /tuitions/posts/:id/apply & POST /api/tuitions/posts/:id/apply
exports.applyToPost = async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const tutorId = res.locals.currentUser.id;
    const { coverNote, expectedFee } = req.body;

    const post = await TuitionPost.findByPk(postId);
    if (!post) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Tuition post not found.' });
      }
      req.session.flash = { type: 'danger', message: 'Tuition post not found.' };
      return res.redirect('/tuitions/posts');
    }

    if (post.status !== 'open') {
      const msg = 'You can only apply to open tuition posts.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'warning', message: msg };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    if (post.studentId === tutorId) {
      const msg = 'You cannot apply to your own tuition post.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'warning', message: msg };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    const existing = await TuitionApplication.findOne({
      where: { postId: post.id, tutorId },
    });

    if (existing) {
      const msg = 'You have already applied to this tuition post.';
      if (wantsJson(req)) {
        return res.status(409).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'warning', message: msg };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    let parsedExpectedFee = null;
    if (expectedFee !== undefined && expectedFee !== '') {
      const num = Number(expectedFee);
      if (Number.isNaN(num) || num < 0) {
        const msg = 'Expected monthly fee must be a valid non-negative number.';
        if (wantsJson(req)) {
          return res.status(400).json({ success: false, message: msg });
        }
        req.session.flash = { type: 'danger', message: msg };
        return res.redirect(`/tuitions/posts/${post.id}`);
      }
      parsedExpectedFee = num;
    }

    const application = await TuitionApplication.create({
      postId: post.id,
      tutorId,
      coverNote: coverNote ? coverNote.trim() : null,
      expectedFee: parsedExpectedFee,
      status: 'pending',
    });

    if (wantsJson(req)) {
      return res.status(201).json({ success: true, data: application });
    }
    req.session.flash = {
      type: 'success',
      message: 'Application submitted! The student will review your profile.',
    };
    return res.redirect(`/tuitions/posts/${post.id}`);
  } catch (err) {
    console.error('Apply to post error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to submit application.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not submit application.' };
    return res.redirect(`/tuitions/posts/${req.params.id}`);
  }
};

// POST /tuitions/applications/:appId/accept & POST /api/tuitions/applications/:appId/accept
exports.acceptApplication = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const application = await TuitionApplication.findByPk(req.params.appId, {
      include: [{ model: TuitionPost, as: 'post' }],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!application || !application.post) {
      await t.rollback();
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Application not found.' });
      }
      req.session.flash = { type: 'danger', message: 'Application not found.' };
      return res.redirect('/tuitions/my-posts');
    }

    const post = application.post;

    if (post.studentId !== res.locals.currentUser.id) {
      await t.rollback();
      if (wantsJson(req)) {
        return res.status(403).json({ success: false, message: 'Unauthorized.' });
      }
      req.session.flash = { type: 'danger', message: 'You are not authorized to accept this application.' };
      return res.redirect('/tuitions/my-posts');
    }

    if (post.status !== 'open' || application.status !== 'pending') {
      await t.rollback();
      const msg = 'This post is already closed or the application is no longer pending.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'warning', message: msg };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    // 1. Accept selected application
    application.status = 'accepted';
    await application.save({ transaction: t });

    // 2. Reject all other pending applications for this post
    await TuitionApplication.update(
      { status: 'rejected' },
      {
        where: {
          postId: post.id,
          id: { [Op.ne]: application.id },
          status: 'pending',
        },
        transaction: t,
      }
    );

    // 3. Close the tuition post
    post.status = 'closed';
    await post.save({ transaction: t });

    // 4. Create the ActiveTuition record
    const activeTuition = await ActiveTuition.create(
      {
        postId: post.id,
        applicationId: application.id,
        studentId: post.studentId,
        tutorId: application.tutorId,
        subject: post.subject,
        classLevel: post.classLevel,
        daysPerWeek: post.daysPerWeek,
        monthlyFee: application.expectedFee ?? post.offeredMonthlyFee,
        status: 'active',
        startedAt: new Date(),
      },
      { transaction: t }
    );

    await t.commit();

    // Member 2 Module 3 (Features 7.1 & 7.2): create initial monthly due & email student
    try {
      await ensureDueForTuition(activeTuition.id);
    } catch (dueErr) {
      console.error('Initial monthly due creation error:', dueErr.message);
    }

    if (wantsJson(req)) {
      return res.json({
        success: true,
        message: 'Application accepted, active tuition created, and post closed.',
        data: { application, activeTuition, post },
      });
    }

    req.session.flash = {
      type: 'success',
      message: 'Tutor accepted! An active tuition has been created and the post is now closed.',
    };
    return res.redirect('/tuitions/active');
  } catch (err) {
    await t.rollback();
    console.error('Accept application error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to accept application.' });
    }
    req.session.flash = { type: 'danger', message: 'Failed to accept application.' };
    return res.redirect('/tuitions/my-posts');
  }
};

// GET /tuitions/my-applications (Tutor's submitted applications)
exports.listMyApplications = async (req, res) => {
  try {
    const applications = await TuitionApplication.findAll({
      where: { tutorId: res.locals.currentUser.id },
      include: [
        {
          model: TuitionPost,
          as: 'post',
          include: [{ model: User, as: 'student', attributes: ['id', 'name', 'area'] }],
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    if (wantsJson(req)) {
      return res.json({ success: true, data: applications });
    }

    return res.render('tuition/my-applications', {
      title: 'My Applications | OTMS',
      applications,
    });
  } catch (err) {
    console.error('My applications error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to load applications.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load your applications.' };
    return res.redirect('/dashboard');
  }
};

// GET /tuitions/active (Active tuitions for current Student or Tutor)
exports.listActiveTuitions = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const where =
      user.role === 'tutor' ? { tutorId: user.id } : { studentId: user.id };

    const activeTuitions = await ActiveTuition.findAll({
      where,
      include: [
        { model: User, as: 'student', attributes: ['id', 'name', 'email', 'area'] },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email', 'qualification'] },
        { model: TuitionPost, as: 'post', attributes: ['id', 'mode', 'location'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    const tuitionIds = activeTuitions.map((t) => t.id);
    const currentMonth = formatMonth(new Date());
    const currentDuesByTuition = {};
    const pendingRequestsByTuition = {};

    if (tuitionIds.length > 0) {
      await syncMonthlyDues({ tuitionIds, sendEmails: true });

      const [dues, pendingRequests] = await Promise.all([
        TuitionDue.findAll({
          where: { tuitionId: { [Op.in]: tuitionIds }, billingMonth: currentMonth },
        }),
        TuitionChangeRequest.findAll({
          where: { tuitionId: { [Op.in]: tuitionIds }, status: 'pending' },
        }),
      ]);

      dues.forEach((d) => {
        currentDuesByTuition[d.tuitionId] = d;
      });
      pendingRequests.forEach((r) => {
        pendingRequestsByTuition[r.tuitionId] = r;
      });
    }

    if (wantsJson(req)) {
      return res.json({ success: true, data: activeTuitions });
    }

    return res.render('tuition/active-tuitions', {
      title: 'Active Tuitions | OTMS',
      activeTuitions,
      currentMonth,
      currentDuesByTuition,
      pendingRequestsByTuition,
    });
  } catch (err) {
    console.error('Active tuitions error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to load active tuitions.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load active tuitions.' };
    return res.redirect('/dashboard');
  }
};

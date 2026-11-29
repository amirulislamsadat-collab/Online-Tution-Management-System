const { Op } = require('sequelize');
const {
  User,
  TuitionPost,
  TuitionApplication,
  ActiveTuition,
} = require('../../../models');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

const validatePostPayload = (body) => {
  const subject = body.subject?.trim();
  const classLevel = body.classLevel?.trim();
  const daysPerWeek = Number(body.daysPerWeek);
  const offeredMonthlyFee = Number(body.offeredMonthlyFee);
  const mode = ['online', 'home', 'hybrid'].includes(body.mode)
    ? body.mode
    : 'online';

  if (!subject || !classLevel) {
    return { error: 'Subject and Class Level are required.' };
  }
  if (!Number.isInteger(daysPerWeek) || daysPerWeek < 1 || daysPerWeek > 7) {
    return { error: 'Days per week must be a whole number between 1 and 7.' };
  }
  if (Number.isNaN(offeredMonthlyFee) || offeredMonthlyFee < 0) {
    return { error: 'Offered monthly fee must be a valid non-negative amount.' };
  }

  return {
    data: {
      subject,
      classLevel,
      daysPerWeek,
      offeredMonthlyFee,
      mode,
      location: body.location ? body.location.trim() : null,
      description: body.description ? body.description.trim() : null,
    },
  };
};

// GET /tuitions/posts (Browse open tuition posts) & GET /api/tuitions/posts
exports.listPosts = async (req, res) => {
  try {
    const { q, mode, status } = req.query;
    const where = {};

    if (status && ['open', 'closed'].includes(status)) {
      where.status = status;
    } else if (!wantsJson(req)) {
      where.status = 'open';
    }

    if (mode && ['online', 'home', 'hybrid'].includes(mode)) {
      where.mode = mode;
    }

    if (q && q.trim()) {
      const term = `%${q.trim()}%`;
      where[Op.or] = [
        { subject: { [Op.like]: term } },
        { classLevel: { [Op.like]: term } },
        { location: { [Op.like]: term } },
      ];
    }

    const posts = await TuitionPost.findAll({
      where,
      include: [
        { model: User, as: 'student', attributes: ['id', 'name', 'area'] },
        { model: TuitionApplication, as: 'applications', attributes: ['id', 'tutorId', 'status'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    if (wantsJson(req)) {
      return res.json({ success: true, data: posts });
    }

    return res.render('tuition/posts', {
      title: 'Browse Tuition Posts | OTMS',
      posts,
      filters: { q: q || '', mode: mode || '', status: status || 'open' },
    });
  } catch (err) {
    console.error('List posts error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to fetch tuition posts.' });
    }
    req.session.flash = { type: 'danger', message: 'Failed to load tuition posts.' };
    return res.redirect('/dashboard');
  }
};

// GET /tuitions/my-posts (Student's own posts)
exports.listMyPosts = async (req, res) => {
  try {
    const posts = await TuitionPost.findAll({
      where: { studentId: res.locals.currentUser.id },
      include: [
        {
          model: TuitionApplication,
          as: 'applications',
          attributes: ['id', 'status'],
        },
        {
          model: ActiveTuition,
          as: 'activeTuition',
          attributes: ['id', 'status'],
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    if (wantsJson(req)) {
      return res.json({ success: true, data: posts });
    }

    return res.render('tuition/my-posts', {
      title: 'My Tuition Posts | OTMS',
      posts,
    });
  } catch (err) {
    console.error('My posts error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to fetch your posts.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load your tuition posts.' };
    return res.redirect('/dashboard');
  }
};

// GET /tuitions/posts/new
exports.showCreateForm = (req, res) => {
  res.render('tuition/post-form', {
    title: 'Post a Tuition Need | OTMS',
    post: null,
    isEdit: false,
  });
};

// POST /tuitions/posts & POST /api/tuitions/posts
exports.createPost = async (req, res) => {
  try {
    const { error, data } = validatePostPayload(req.body);
    if (error) {
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: error });
      }
      req.session.flash = { type: 'danger', message: error };
      return res.redirect('/tuitions/posts/new');
    }

    const post = await TuitionPost.create({
      ...data,
      studentId: res.locals.currentUser.id,
      status: 'open',
    });

    if (wantsJson(req)) {
      return res.status(201).json({ success: true, data: post });
    }
    req.session.flash = { type: 'success', message: 'Tuition post published successfully!' };
    return res.redirect(`/tuitions/posts/${post.id}`);
  } catch (err) {
    console.error('Create post error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to create tuition post.' });
    }
    req.session.flash = { type: 'danger', message: 'Failed to publish tuition post.' };
    return res.redirect('/tuitions/posts/new');
  }
};

// GET /tuitions/posts/:id & GET /api/tuitions/posts/:id
exports.showPost = async (req, res) => {
  try {
    const post = await TuitionPost.findByPk(req.params.id, {
      include: [
        { model: User, as: 'student', attributes: ['id', 'name', 'area', 'email'] },
        {
          model: TuitionApplication,
          as: 'applications',
          include: [
            {
              model: User,
              as: 'tutor',
              attributes: ['id', 'name', 'email', 'qualification', 'subjects', 'area', 'bio'],
            },
          ],
          order: [['createdAt', 'DESC']],
        },
        {
          model: ActiveTuition,
          as: 'activeTuition',
          include: [{ model: User, as: 'tutor', attributes: ['id', 'name'] }],
        },
      ],
    });

    if (!post) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Tuition post not found.' });
      }
      req.session.flash = { type: 'danger', message: 'Tuition post not found.' };
      return res.redirect('/tuitions/posts');
    }

    if (wantsJson(req)) {
      return res.json({ success: true, data: post });
    }

    const currentUser = res.locals.currentUser;
    const isOwner = currentUser && currentUser.id === post.studentId;
    const myApplication =
      currentUser && currentUser.role === 'tutor'
        ? post.applications.find((app) => app.tutorId === currentUser.id) || null
        : null;

    return res.render('tuition/post-detail', {
      title: `${post.subject} (${post.classLevel}) | OTMS`,
      post,
      isOwner,
      myApplication,
    });
  } catch (err) {
    console.error('Show post error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to load tuition post.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load tuition post.' };
    return res.redirect('/tuitions/posts');
  }
};

// GET /tuitions/posts/:id/edit
exports.showEditForm = async (req, res) => {
  try {
    const post = await TuitionPost.findByPk(req.params.id);
    if (!post || post.studentId !== res.locals.currentUser.id) {
      req.session.flash = { type: 'danger', message: 'Tuition post not found or unauthorized.' };
      return res.redirect('/tuitions/my-posts');
    }

    if (post.status === 'closed') {
      req.session.flash = { type: 'warning', message: 'Closed tuition posts cannot be edited.' };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    return res.render('tuition/post-form', {
      title: 'Edit Tuition Post | OTMS',
      post,
      isEdit: true,
    });
  } catch (err) {
    console.error('Show edit form error:', err);
    req.session.flash = { type: 'danger', message: 'Could not open edit form.' };
    return res.redirect('/tuitions/my-posts');
  }
};

// PUT/POST /tuitions/posts/:id/edit & PUT /api/tuitions/posts/:id
exports.updatePost = async (req, res) => {
  try {
    const post = await TuitionPost.findByPk(req.params.id);
    if (!post || post.studentId !== res.locals.currentUser.id) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Tuition post not found or unauthorized.' });
      }
      req.session.flash = { type: 'danger', message: 'Tuition post not found or unauthorized.' };
      return res.redirect('/tuitions/my-posts');
    }

    if (post.status === 'closed') {
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: 'Closed posts cannot be edited.' });
      }
      req.session.flash = { type: 'warning', message: 'Closed tuition posts cannot be edited.' };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    const { error, data } = validatePostPayload(req.body);
    if (error) {
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: error });
      }
      req.session.flash = { type: 'danger', message: error };
      return res.redirect(`/tuitions/posts/${post.id}/edit`);
    }

    await post.update(data);

    if (wantsJson(req)) {
      return res.json({ success: true, data: post });
    }
    req.session.flash = { type: 'success', message: 'Tuition post updated successfully.' };
    return res.redirect(`/tuitions/posts/${post.id}`);
  } catch (err) {
    console.error('Update post error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to update tuition post.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not update tuition post.' };
    return res.redirect('/tuitions/my-posts');
  }
};

// POST /tuitions/posts/:id/close & PATCH /api/tuitions/posts/:id/close
exports.closePost = async (req, res) => {
  try {
    const post = await TuitionPost.findByPk(req.params.id);
    if (!post || post.studentId !== res.locals.currentUser.id) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Tuition post not found or unauthorized.' });
      }
      req.session.flash = { type: 'danger', message: 'Tuition post not found or unauthorized.' };
      return res.redirect('/tuitions/my-posts');
    }

    if (post.status === 'closed') {
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: 'Post is already closed.' });
      }
      req.session.flash = { type: 'info', message: 'This post is already closed.' };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    post.status = 'closed';
    await post.save();

    if (wantsJson(req)) {
      return res.json({ success: true, data: post });
    }
    req.session.flash = { type: 'success', message: 'Tuition post closed.' };
    return res.redirect(`/tuitions/posts/${post.id}`);
  } catch (err) {
    console.error('Close post error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to close post.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not close tuition post.' };
    return res.redirect('/tuitions/my-posts');
  }
};

// POST /tuitions/posts/:id/delete & DELETE /api/tuitions/posts/:id
exports.deletePost = async (req, res) => {
  try {
    const post = await TuitionPost.findByPk(req.params.id, {
      include: [{ model: ActiveTuition, as: 'activeTuition' }],
    });

    if (!post || post.studentId !== res.locals.currentUser.id) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Tuition post not found or unauthorized.' });
      }
      req.session.flash = { type: 'danger', message: 'Tuition post not found or unauthorized.' };
      return res.redirect('/tuitions/my-posts');
    }

    if (post.activeTuition) {
      const msg = 'Cannot delete a tuition post that already has an active tuition.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'warning', message: msg };
      return res.redirect(`/tuitions/posts/${post.id}`);
    }

    await post.destroy();

    if (wantsJson(req)) {
      return res.json({ success: true, message: 'Tuition post deleted.' });
    }
    req.session.flash = { type: 'success', message: 'Tuition post deleted.' };
    return res.redirect('/tuitions/my-posts');
  } catch (err) {
    console.error('Delete post error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to delete post.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not delete tuition post.' };
    return res.redirect('/tuitions/my-posts');
  }
};

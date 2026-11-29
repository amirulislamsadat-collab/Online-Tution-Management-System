const { User, Block } = require('../../../models');
const { canSeePhone, getBlockState } = require('../helpers/relationship');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const reply = (req, res, { status = 200, ok = true, message, redirect, data }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  req.session.flash = { type: ok ? 'success' : 'warning', message };
  return res.redirect(redirect);
};

// Go back to the page the user came from (e.g. the conversation), else the blocked list.
const backTo = (req) => {
  const ref = req.get('Referer');
  return ref && !ref.includes('/auth/') ? ref : '/blocks';
};

/* ------------------------- 9.3 blocking ------------------------- */

// GET /blocks  &  GET /api/blocks
exports.listBlocked = async (req, res) => {
  try {
    const blocks = await Block.findAll({
      where: { blockerId: res.locals.currentUser.id },
      include: [{ model: User, as: 'blocked', attributes: ['id', 'name', 'role', 'avatar', 'area'] }],
      order: [['createdAt', 'DESC']],
    });
    if (wantsJson(req)) return res.json({ success: true, data: blocks });
    return res.render('trust/blocked', { title: 'Blocked Users | OTMS', blocks });
  } catch (err) {
    console.error('List blocked users error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load blocked users.', redirect: '/dashboard' });
  }
};

// POST /blocks/:userId  &  POST /api/blocks/:userId
exports.blockUser = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const otherId = Number(req.params.userId);
    if (otherId === me.id) {
      return reply(req, res, { status: 400, ok: false, message: 'You cannot block yourself.', redirect: backTo(req) });
    }
    const other = await User.findByPk(otherId, { attributes: ['id', 'name', 'role'] });
    if (!other) {
      return reply(req, res, { status: 404, ok: false, message: 'User not found.', redirect: backTo(req) });
    }
    if (other.role === 'admin') {
      return reply(req, res, { status: 400, ok: false, message: 'Administrators cannot be blocked.', redirect: backTo(req) });
    }

    const [block, created] = await Block.findOrCreate({
      where: { blockerId: me.id, blockedId: otherId },
      defaults: { blockerId: me.id, blockedId: otherId },
    });
    return reply(req, res, {
      status: created ? 201 : 200,
      message: created
        ? `${other.name} is blocked. Messages, applications and bookings between you are stopped until you unblock them.`
        : `${other.name} is already blocked.`,
      redirect: backTo(req),
      data: block,
    });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return reply(req, res, { status: 200, message: 'User is already blocked.', redirect: backTo(req) });
    }
    console.error('Block user error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not block the user.', redirect: backTo(req) });
  }
};

// POST /blocks/:userId/unblock  &  DELETE /api/blocks/:userId
exports.unblockUser = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const otherId = Number(req.params.userId);
    const removed = await Block.destroy({ where: { blockerId: me.id, blockedId: otherId } });
    if (!removed) {
      return reply(req, res, { status: 404, ok: false, message: 'You have not blocked this user.', redirect: backTo(req) });
    }
    const other = await User.findByPk(otherId, { attributes: ['name'] });
    return reply(req, res, {
      message: `${other ? other.name : 'User'} is unblocked.`,
      redirect: backTo(req),
    });
  } catch (err) {
    console.error('Unblock user error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not unblock the user.', redirect: backTo(req) });
  }
};

/* -------------------- 9.2 contact / phone visibility -------------------- */

// GET /api/contacts/:userId
// Returns the other user's phone only when a tuition between them is active.
exports.getContact = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const otherId = Number(req.params.userId);
    const other = await User.findByPk(otherId, { attributes: ['id', 'name', 'role', 'phone', 'isActive'] });
    if (!other || !other.isActive) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    const [phoneVisible, blockState] = await Promise.all([
      canSeePhone(me.id, otherId),
      getBlockState(me.id, otherId),
    ]);
    return res.json({
      success: true,
      data: {
        id: other.id,
        name: other.name,
        role: other.role,
        phoneVisible,
        phone: phoneVisible ? other.phone || null : null,
        reason: phoneVisible
          ? null
          : 'The phone number is shown only after a tuition between you becomes active.',
        ...blockState,
      },
    });
  } catch (err) {
    console.error('Get contact error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load contact info.' });
  }
};

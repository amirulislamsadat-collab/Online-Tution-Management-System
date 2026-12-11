const { Op, fn, col } = require('sequelize');
const { sequelize, User, Conversation, Message } = require('../../../models');
const { getBlockState } = require('../helpers/relationship');
// Feature 11: reported messages and messages hidden after three reports
const { getHiddenIds, getReportedByUser } = require('../helpers/moderation');

const BASE = '/messages';
const MAX_LEN = 2000;
const USER_ATTRS = ['id', 'name', 'role', 'avatar', 'area', 'isActive'];
const HIDDEN_TEXT = 'This message was hidden after reports from several users.';

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const reply = (req, res, { status = 200, ok = true, message, redirect, data }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  const type = ok ? 'success' : status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning';
  req.session.flash = { type, message };
  return res.redirect(redirect);
};

// Conversations always store the smaller user id first.
const orderPair = (a, b) => (a < b ? [a, b] : [b, a]);

const otherOf = (conversation, meId) =>
  conversation.userOneId === meId ? conversation.userTwo : conversation.userOne;

const isParticipant = (conversation, meId) =>
  conversation.userOneId === meId || conversation.userTwoId === meId;

// `moderation` (optional) = { hidden: Set of hidden ids, reported: Set of ids I reported }.
// Feature 11.2: a hidden message keeps its text only for its sender, who sees that it is hidden.
const serializeMessage = (m, meId, moderation = {}) => {
  const mine = m.senderId === meId;
  const hidden = Boolean(moderation.hidden && moderation.hidden.has(m.id));
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: m.senderId,
    body: hidden && !mine ? HIDDEN_TEXT : m.body,
    createdAt: m.createdAt,
    readAt: m.readAt,
    mine,
    hidden,
    reportedByMe: Boolean(moderation.reported && moderation.reported.has(m.id)),
  };
};

// Feature 11: hidden / reported-by-me flags for a list of messages.
const loadModeration = async (messages, meId) => {
  const ids = messages.map((m) => m.id);
  const theirIds = messages.filter((m) => m.senderId !== meId).map((m) => m.id);
  const [hidden, reported] = await Promise.all([
    getHiddenIds('message', ids),
    getReportedByUser(meId, 'message', theirIds),
  ]);
  return { hidden, reported };
};

const validateBody = (raw) => {
  const body = typeof raw === 'string' ? raw.trim() : '';
  if (!body) return { error: 'Message cannot be empty.' };
  if (body.length > MAX_LEN) return { error: `Message is too long (max ${MAX_LEN} characters).` };
  return { body };
};

// Everything the conversation page / API needs about the other person.
const buildPeerInfo = async (meId, other) => {
  const blockState = await getBlockState(meId, other.id);
  return {
    id: other.id,
    name: other.name,
    role: other.role,
    avatar: other.avatar,
    area: other.area,
    isActive: other.isActive,
    ...blockState,
  };
};

const markRead = (conversationId, meId, transaction) =>
  Message.update(
    { readAt: new Date() },
    {
      where: { conversationId, senderId: { [Op.ne]: meId }, readAt: null },
      transaction,
    }
  );

const loadConversation = (id) =>
  Conversation.findByPk(id, {
    include: [
      { model: User, as: 'userOne', attributes: USER_ATTRS },
      { model: User, as: 'userTwo', attributes: USER_ATTRS },
    ],
  });

// Can `me` send a message to `other` right now? Returns an error object or null.
const checkCanSend = async (me, other, { isNewConversation }) => {
  if (!other || !other.isActive) return { status: 404, message: 'User not found.' };
  if (other.id === me.id) return { status: 400, message: 'You cannot message yourself.' };
  if (isNewConversation) {
    const roles = [me.role, other.role];
    const studentTutorPair = roles.includes('student') && roles.includes('tutor');
    if (!studentTutorPair) {
      return { status: 400, message: 'Messages can only be started between a student and a tutor.' };
    }
  }
  const { iBlocked, theyBlocked } = await getBlockState(me.id, other.id);
  if (iBlocked) {
    return { status: 403, message: `You have blocked ${other.name}. Unblock them to send messages.` };
  }
  if (theyBlocked) {
    return { status: 403, message: 'You cannot send messages to this user.' };
  }
  return null;
};

// Creates the message (and the conversation if needed) in one transaction.
const createMessage = async (meId, otherId, body) => {
  const [userOneId, userTwoId] = orderPair(meId, otherId);
  return sequelize.transaction(async (t) => {
    let conversation = await Conversation.findOne({
      where: { userOneId, userTwoId },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!conversation) {
      try {
        conversation = await Conversation.create({ userOneId, userTwoId }, { transaction: t });
      } catch (err) {
        // Another request created it at the same moment.
        if (err.name !== 'SequelizeUniqueConstraintError') throw err;
        conversation = await Conversation.findOne({ where: { userOneId, userTwoId }, transaction: t });
      }
    }
    const message = await Message.create(
      { conversationId: conversation.id, senderId: meId, body },
      { transaction: t }
    );
    conversation.lastMessageAt = message.createdAt;
    await conversation.save({ transaction: t });
    return { conversation, message };
  });
};

/* ------------------------------ inbox ------------------------------ */

// GET /messages  &  GET /api/messages
exports.inbox = async (req, res) => {
  try {
    const meId = res.locals.currentUser.id;
    const conversations = await Conversation.findAll({
      where: { [Op.or]: [{ userOneId: meId }, { userTwoId: meId }] },
      include: [
        { model: User, as: 'userOne', attributes: USER_ATTRS },
        { model: User, as: 'userTwo', attributes: USER_ATTRS },
      ],
      order: [
        ['lastMessageAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });

    const ids = conversations.map((c) => c.id);
    let lastById = {};
    let unreadById = {};
    let lastModeration = {};
    if (ids.length) {
      const maxRows = await Message.findAll({
        attributes: ['conversationId', [fn('MAX', col('id')), 'maxId']],
        where: { conversationId: { [Op.in]: ids } },
        group: ['conversationId'],
        raw: true,
      });
      const lastMessages = await Message.findAll({
        where: { id: { [Op.in]: maxRows.map((r) => r.maxId) } },
      });
      lastById = Object.fromEntries(lastMessages.map((m) => [m.conversationId, m]));
      lastModeration = { hidden: await getHiddenIds('message', lastMessages.map((m) => m.id)) };

      const unreadRows = await Message.findAll({
        attributes: ['conversationId', [fn('COUNT', col('id')), 'count']],
        where: { conversationId: { [Op.in]: ids }, senderId: { [Op.ne]: meId }, readAt: null },
        group: ['conversationId'],
        raw: true,
      });
      unreadById = Object.fromEntries(unreadRows.map((r) => [r.conversationId, Number(r.count)]));
    }

    const items = conversations
      .filter((c) => lastById[c.id]) // hide empty threads
      .map((c) => {
        const other = otherOf(c, meId);
        const last = lastById[c.id];
        return {
          id: c.id,
          other: other ? { id: other.id, name: other.name, role: other.role, avatar: other.avatar } : null,
          lastMessage: serializeMessage(last, meId, lastModeration),
          unread: unreadById[c.id] || 0,
        };
      });

    if (wantsJson(req)) return res.json({ success: true, data: items });
    return res.render('trust/inbox', { title: 'Messages | OTMS', conversations: items });
  } catch (err) {
    console.error('Inbox error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load messages.', redirect: '/dashboard' });
  }
};

// GET /api/messages/unread-count
exports.unreadCount = async (req, res) => {
  try {
    const meId = res.locals.currentUser.id;
    const count = await countUnread(meId);
    return res.json({ success: true, data: { unread: count } });
  } catch (err) {
    console.error('Unread count error:', err);
    return res.status(500).json({ success: false, message: 'Failed to count unread messages.' });
  }
};

const countUnread = (meId) =>
  Message.count({
    where: { senderId: { [Op.ne]: meId }, readAt: null },
    include: [
      {
        model: Conversation,
        as: 'conversation',
        attributes: [],
        where: { [Op.or]: [{ userOneId: meId }, { userTwoId: meId }] },
      },
    ],
  });
exports.countUnread = countUnread;

/* ------------------- open / start a conversation ------------------- */

// GET /messages/with/:userId  -> existing thread, or an empty "new conversation" page
exports.openWithUser = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const otherId = Number(req.params.userId);
    if (otherId === me.id) {
      return reply(req, res, { status: 400, ok: false, message: 'You cannot message yourself.', redirect: BASE });
    }
    const other = await User.findByPk(otherId, { attributes: USER_ATTRS });
    if (!other || !other.isActive || other.role === 'admin') {
      return reply(req, res, { status: 404, ok: false, message: 'User not found.', redirect: BASE });
    }

    const [userOneId, userTwoId] = orderPair(me.id, otherId);
    const existing = await Conversation.findOne({ where: { userOneId, userTwoId } });
    if (existing) {
      if (wantsJson(req)) {
        req.params.id = existing.id;
        return exports.showConversation(req, res);
      }
      return res.redirect(`${BASE}/${existing.id}`);
    }

    const peer = await buildPeerInfo(me.id, other);
    const sendError = await checkCanSend(me, other, { isNewConversation: true });
    if (wantsJson(req)) {
      return res.json({
        success: true,
        data: { conversation: null, peer, messages: [], canSend: !sendError, cannotSendReason: sendError?.message || null },
      });
    }
    return res.render('trust/conversation', {
      title: `Message ${other.name} | OTMS`,
      conversation: null,
      peer,
      messages: [],
      canSend: !sendError,
      cannotSendReason: sendError?.message || null,
      maxLen: MAX_LEN,
    });
  } catch (err) {
    console.error('Open conversation error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open the conversation.', redirect: BASE });
  }
};

// POST /messages/with/:userId  -> send a message, creating the thread if needed
exports.sendToUser = async (req, res) => {
  const otherId = Number(req.params.userId);
  const back = `${BASE}/with/${otherId}`;
  try {
    const me = res.locals.currentUser;
    const { error, body } = validateBody(req.body.body);
    if (error) return reply(req, res, { status: 400, ok: false, message: error, redirect: back });

    const other = await User.findByPk(otherId, { attributes: USER_ATTRS });
    const [userOneId, userTwoId] = orderPair(me.id, otherId);
    const existing = await Conversation.findOne({ where: { userOneId, userTwoId }, attributes: ['id'] });
    const sendError = await checkCanSend(me, other, { isNewConversation: !existing });
    if (sendError) {
      return reply(req, res, { status: sendError.status, ok: false, message: sendError.message, redirect: back });
    }

    const { conversation, message } = await createMessage(me.id, otherId, body);
    if (wantsJson(req)) {
      return res.status(201).json({
        success: true,
        message: 'Message sent.',
        data: { conversationId: conversation.id, message: serializeMessage(message, me.id) },
      });
    }
    return res.redirect(`${BASE}/${conversation.id}#bottom`);
  } catch (err) {
    console.error('Send message error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not send the message.', redirect: back });
  }
};

/* -------------------------- one conversation -------------------------- */

// GET /messages/:id  &  GET /api/messages/:id   (full history)
exports.showConversation = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const conversation = await loadConversation(req.params.id);
    if (!conversation || !isParticipant(conversation, me.id)) {
      return reply(req, res, { status: 404, ok: false, message: 'Conversation not found.', redirect: BASE });
    }
    const other = otherOf(conversation, me.id);

    await markRead(conversation.id, me.id);
    const messages = await Message.findAll({
      where: { conversationId: conversation.id },
      order: [['id', 'ASC']],
    });

    const peer = await buildPeerInfo(me.id, other);
    const sendError = await checkCanSend(me, other, { isNewConversation: false });
    const moderation = await loadModeration(messages, me.id);
    const payload = {
      conversation: { id: conversation.id, createdAt: conversation.createdAt },
      peer,
      messages: messages.map((m) => serializeMessage(m, me.id, moderation)),
      canSend: !sendError,
      cannotSendReason: sendError?.message || null,
    };

    if (wantsJson(req)) return res.json({ success: true, data: payload });
    return res.render('trust/conversation', {
      title: `Chat with ${other.name} | OTMS`,
      ...payload,
      maxLen: MAX_LEN,
    });
  } catch (err) {
    console.error('Show conversation error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load the conversation.', redirect: BASE });
  }
};

// POST /messages/:id  &  POST /api/messages/:id
exports.sendInConversation = async (req, res) => {
  const back = `${BASE}/${req.params.id}`;
  try {
    const me = res.locals.currentUser;
    const conversation = await loadConversation(req.params.id);
    if (!conversation || !isParticipant(conversation, me.id)) {
      return reply(req, res, { status: 404, ok: false, message: 'Conversation not found.', redirect: BASE });
    }
    const { error, body } = validateBody(req.body.body);
    if (error) return reply(req, res, { status: 400, ok: false, message: error, redirect: back });

    const other = otherOf(conversation, me.id);
    const sendError = await checkCanSend(me, other, { isNewConversation: false });
    if (sendError) {
      return reply(req, res, { status: sendError.status, ok: false, message: sendError.message, redirect: back });
    }

    const { message } = await createMessage(me.id, other.id, body);
    if (wantsJson(req)) {
      return res.status(201).json({
        success: true,
        message: 'Message sent.',
        data: { conversationId: conversation.id, message: serializeMessage(message, me.id) },
      });
    }
    return res.redirect(`${back}#bottom`);
  } catch (err) {
    console.error('Send in conversation error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not send the message.', redirect: back });
  }
};

// GET /api/messages/:id/poll?after=<lastMessageId>
// Lightweight polling used by the chat page (works on Vercel, no websockets).
exports.poll = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const conversation = await Conversation.findByPk(req.params.id);
    if (!conversation || !isParticipant(conversation, me.id)) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }
    const after = Number(req.query.after) || 0;
    const otherId = conversation.userOneId === me.id ? conversation.userTwoId : conversation.userOneId;

    await markRead(conversation.id, me.id);
    const [messages, blockState, lastSeenId] = await Promise.all([
      Message.findAll({
        where: { conversationId: conversation.id, id: { [Op.gt]: after } },
        order: [['id', 'ASC']],
      }),
      getBlockState(me.id, otherId),
      // newest of my messages the other side has read (for "Seen" ticks)
      Message.max('id', {
        where: { conversationId: conversation.id, senderId: me.id, readAt: { [Op.ne]: null } },
      }),
    ]);
    const moderation = await loadModeration(messages, me.id);
    return res.json({
      success: true,
      data: {
        messages: messages.map((m) => serializeMessage(m, me.id, moderation)),
        canSend: !blockState.blocked,
        lastSeenId: lastSeenId || 0,
        ...blockState,
      },
    });
  } catch (err) {
    console.error('Poll messages error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch new messages.' });
  }
};

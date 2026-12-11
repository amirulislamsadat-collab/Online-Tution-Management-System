const { Op, fn, col } = require('sequelize');
const {
  User,
  Conversation,
  Message,
  Review,
  Report,
  HiddenContent,
} = require('../../../models');

/**
 * Feature 11 - Report & Auto-Hide.
 * Shared helpers used by the report controller, the review / tutor listing
 * pages (12.1, 12.2) and the messaging pages (9.1) to hide reported items.
 */

// 11.2: an item is hidden once this many different users have reported it.
const HIDE_THRESHOLD = 3;

const TARGET_TYPES = ['review', 'tutor', 'message'];

const TARGET_LABELS = {
  review: 'Review',
  tutor: 'Tutor listing',
  message: 'Message',
};

const REASONS = {
  spam: 'Spam or advertising',
  inappropriate: 'Offensive or inappropriate content',
  harassment: 'Harassment or threats',
  fake: 'Fake or misleading information',
  scam: 'Scam or asking for money outside OTMS',
  other: 'Something else',
};

const MAX_DETAILS = 500;

const reasonLabel = (reason) => REASONS[reason] || reason;
const targetLabel = (type) => TARGET_LABELS[type] || type;

const shorten = (text, max = 140) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

// Only same-site paths are allowed as "go back" links (no open redirects).
const safeReturnTo = (value, fallback) => {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
};

/* ------------------------- hidden state ------------------------- */

// Set of hidden ids of one type. Pass `ids` to check only those items.
const getHiddenIds = async (targetType, ids) => {
  if (Array.isArray(ids) && ids.length === 0) return new Set();
  const where = { targetType };
  if (Array.isArray(ids)) where.targetId = { [Op.in]: ids };
  const rows = await HiddenContent.findAll({ where, attributes: ['targetId'], raw: true });
  return new Set(rows.map((r) => r.targetId));
};

const isHidden = async (targetType, targetId) =>
  Boolean(await HiddenContent.findOne({ where: { targetType, targetId }, attributes: ['id'] }));

// Set of ids of one type that this user has already reported.
const getReportedByUser = async (reporterId, targetType, ids) => {
  if (!reporterId || (Array.isArray(ids) && ids.length === 0)) return new Set();
  const where = { reporterId, targetType };
  if (Array.isArray(ids)) where.targetId = { [Op.in]: ids };
  const rows = await Report.findAll({ where, attributes: ['targetId'], raw: true });
  return new Set(rows.map((r) => r.targetId));
};

// Marks one item hidden (or refreshes its report count). The unique index keeps
// one row per item, so concurrent reports cannot hide the same item twice.
const markHidden = async (targetType, targetId, ownerId, reportCount) => {
  const existing = await HiddenContent.findOne({ where: { targetType, targetId } });
  if (existing) {
    if (existing.reportCount !== reportCount) await existing.update({ reportCount });
    return;
  }
  try {
    await HiddenContent.create({ targetType, targetId, ownerId, reportCount, hiddenAt: new Date() });
  } catch (err) {
    // Another report hid the item at the same moment: that is fine.
    if (err.name !== 'SequelizeUniqueConstraintError') throw err;
  }
};

// Number of different users who reported any message sent by `senderId`.
const countMessageReporters = async (senderId) =>
  Report.count({ where: { targetType: 'message', ownerId: senderId }, distinct: true, col: 'reporterId' });

/**
 * 11.2: hides an item once HIDE_THRESHOLD different users have reported it.
 * Returns { reportCount, hidden } where reportCount is the number of different
 * users counted towards the threshold. Safe to call many times.
 *
 * Reviews and tutor listings are public, so each one counts its own reports.
 * A private message can be seen (and so reported) by only one other person, so
 * a single message could never reach three reports. For messages the reports on
 * all messages of the same sender are counted together: once three different
 * users have reported that sender's messages, every reported message of the
 * sender is hidden (and any message of theirs reported later is hidden at once).
 */
const syncHiddenState = async (targetType, targetId, ownerId) => {
  if (targetType === 'message') {
    const reporters = await countMessageReporters(ownerId);
    if (reporters < HIDE_THRESHOLD) {
      return { reportCount: reporters, hidden: await isHidden(targetType, targetId) };
    }
    const reported = await Report.findAll({
      where: { targetType: 'message', ownerId },
      attributes: ['targetId', [fn('COUNT', col('id')), 'count']],
      group: ['targetId'],
      raw: true,
    });
    for (const row of reported) {
      await markHidden('message', row.targetId, ownerId, Number(row.count));
    }
    return { reportCount: reporters, hidden: true };
  }

  // Reports are unique per user, so this is the number of different users.
  const reportCount = await Report.count({ where: { targetType, targetId } });
  if (reportCount < HIDE_THRESHOLD) {
    return { reportCount, hidden: await isHidden(targetType, targetId) };
  }
  await markHidden(targetType, targetId, ownerId, reportCount);
  return { reportCount, hidden: true };
};

// Removes every report and the hidden flag of an item (used when the item is deleted).
const clearModeration = async (targetType, targetId, transaction) => {
  await Report.destroy({ where: { targetType, targetId }, transaction });
  await HiddenContent.destroy({ where: { targetType, targetId }, transaction });
};

/* ----------------------- report targets ----------------------- */

/**
 * Finds the item a user wants to report and checks that this user may report it.
 * Returns { target } or { error: { status, message } }.
 *   target = { type, id, ownerId, ownerName, title, preview, link }
 */
const resolveTarget = async (targetType, rawId, me) => {
  const targetId = Number(rawId);
  if (!TARGET_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
    return { error: { status: 400, message: 'Choose a review, a tutor listing or a message to report.' } };
  }

  let target = null;

  if (targetType === 'review') {
    const review = await Review.findByPk(targetId, {
      include: [
        { model: User, as: 'student', attributes: ['id', 'name'] },
        { model: User, as: 'tutor', attributes: ['id', 'name'] },
      ],
    });
    if (!review) return { error: { status: 404, message: 'Review not found.' } };
    target = {
      type: targetType,
      id: review.id,
      ownerId: review.studentId,
      ownerName: review.student ? review.student.name : 'Unknown student',
      title: `Review of ${review.tutor ? review.tutor.name : 'a tutor'} (${review.rating}/5)`,
      preview: shorten(review.comment, 300),
      link: `/tutors/${review.tutorId}#review-${review.id}`,
    };
  } else if (targetType === 'tutor') {
    const tutor = await User.findByPk(targetId, {
      attributes: ['id', 'name', 'role', 'isActive', 'subjects', 'area'],
    });
    if (!tutor || tutor.role !== 'tutor' || !tutor.isActive) {
      return { error: { status: 404, message: 'Tutor listing not found.' } };
    }
    target = {
      type: targetType,
      id: tutor.id,
      ownerId: tutor.id,
      ownerName: tutor.name,
      title: `Tutor listing of ${tutor.name}`,
      preview: shorten([tutor.subjects, tutor.area].filter(Boolean).join(' · ') || 'Tutor profile', 300),
      link: `/tutors/${tutor.id}`,
    };
  } else {
    const message = await Message.findByPk(targetId, {
      include: [
        { model: Conversation, as: 'conversation' },
        { model: User, as: 'sender', attributes: ['id', 'name'] },
      ],
    });
    // Only the two people in a conversation can see (and so report) its messages.
    const conv = message && message.conversation;
    const inConversation = conv && me && (conv.userOneId === me.id || conv.userTwoId === me.id);
    if (!message || !inConversation) return { error: { status: 404, message: 'Message not found.' } };
    target = {
      type: targetType,
      id: message.id,
      ownerId: message.senderId,
      ownerName: message.sender ? message.sender.name : 'Unknown user',
      title: `Message from ${message.sender ? message.sender.name : 'a user'}`,
      preview: shorten(message.body, 300),
      link: `/messages/${message.conversationId}`,
    };
  }

  if (me && target.ownerId === me.id) {
    return { error: { status: 400, message: 'You cannot report your own content.' }, target };
  }
  return { target };
};

/* ------------------- owner's view (Feature 11.2) ------------------- */

// A short description of items owned by someone, for the "Reports about my content" page.
const describeOwnedItems = async (items) => {
  const ids = (type) => items.filter((i) => i.targetType === type).map((i) => i.targetId);
  const [reviews, messages, tutors] = await Promise.all([
    ids('review').length
      ? Review.findAll({
          where: { id: { [Op.in]: ids('review') } },
          include: [{ model: User, as: 'tutor', attributes: ['id', 'name'] }],
        })
      : [],
    ids('message').length ? Message.findAll({ where: { id: { [Op.in]: ids('message') } } }) : [],
    ids('tutor').length
      ? User.findAll({ where: { id: { [Op.in]: ids('tutor') } }, attributes: ['id', 'name'] })
      : [],
  ]);
  const byKey = {};
  reviews.forEach((r) => {
    byKey[`review-${r.id}`] = {
      title: `Your review of ${r.tutor ? r.tutor.name : 'a tutor'} (${r.rating}/5)`,
      preview: shorten(r.comment),
      link: '/reviews',
    };
  });
  messages.forEach((m) => {
    byKey[`message-${m.id}`] = {
      title: 'Your message',
      preview: shorten(m.body),
      link: `/messages/${m.conversationId}`,
    };
  });
  tutors.forEach((t) => {
    byKey[`tutor-${t.id}`] = { title: 'Your tutor listing', preview: t.name, link: `/tutors/${t.id}` };
  });
  return byKey;
};

/**
 * Every reported item owned by `ownerId`, with its report count, hidden status
 * and the reasons given (reporters stay anonymous to the owner).
 */
const getOwnerReportSummary = async (ownerId) => {
  const [reports, hiddenRows] = await Promise.all([
    Report.findAll({ where: { ownerId }, order: [['createdAt', 'DESC']] }),
    HiddenContent.findAll({ where: { ownerId } }),
  ]);

  const groups = new Map();
  reports.forEach((r) => {
    const key = `${r.targetType}-${r.targetId}`;
    if (!groups.has(key)) {
      groups.set(key, { key, targetType: r.targetType, targetId: r.targetId, reports: [] });
    }
    groups.get(key).reports.push({
      reason: r.reason,
      reasonLabel: reasonLabel(r.reason),
      details: r.details,
      createdAt: r.createdAt,
    });
  });
  const hiddenByKey = Object.fromEntries(hiddenRows.map((h) => [`${h.targetType}-${h.targetId}`, h]));

  const items = [...groups.values()];
  const described = await describeOwnedItems(items);
  // Messages count reports across all of the owner's messages (see syncHiddenState).
  const messageReporters = items.some((i) => i.targetType === 'message')
    ? await countMessageReporters(ownerId)
    : 0;

  return items
    .map((item) => {
      const hidden = hiddenByKey[item.key];
      const info = described[item.key] || {
        title: `${targetLabel(item.targetType)} (deleted)`,
        preview: '',
        link: null,
      };
      return {
        ...item,
        ...info,
        typeLabel: targetLabel(item.targetType),
        reportCount: item.reports.length,
        // How many different users count towards hiding this item (out of HIDE_THRESHOLD).
        thresholdCount: item.targetType === 'message' ? messageReporters : item.reports.length,
        hidden: Boolean(hidden),
        hiddenAt: hidden ? hidden.hiddenAt : null,
        lastReportedAt: item.reports[0].createdAt,
      };
    })
    .sort((a, b) => Number(b.hidden) - Number(a.hidden) || b.lastReportedAt - a.lastReportedAt);
};

// Report reasons for one item, for its owner (e.g. the hidden-listing banner).
const getReasonsFor = async (targetType, targetId) => {
  const rows = await Report.findAll({
    where: { targetType, targetId },
    attributes: ['reason', 'details', 'createdAt'],
    order: [['createdAt', 'DESC']],
  });
  return rows.map((r) => ({
    reason: r.reason,
    reasonLabel: reasonLabel(r.reason),
    details: r.details,
    createdAt: r.createdAt,
  }));
};

// Number of reports received by each owner (used by the trust score, 12.2).
const countReportsReceived = async (ownerIds) => {
  if (!ownerIds.length) return {};
  const rows = await Report.findAll({
    attributes: ['ownerId', [fn('COUNT', col('id')), 'count']],
    where: { ownerId: { [Op.in]: ownerIds } },
    group: ['ownerId'],
    raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r.ownerId, Number(r.count)]));
};

module.exports = {
  HIDE_THRESHOLD,
  TARGET_TYPES,
  TARGET_LABELS,
  REASONS,
  MAX_DETAILS,
  reasonLabel,
  targetLabel,
  shorten,
  safeReturnTo,
  getHiddenIds,
  isHidden,
  getReportedByUser,
  syncHiddenState,
  clearModeration,
  countMessageReporters,
  resolveTarget,
  getOwnerReportSummary,
  getReasonsFor,
  countReportsReceived,
};

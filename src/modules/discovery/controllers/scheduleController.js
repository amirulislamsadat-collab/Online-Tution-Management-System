const { Op } = require('sequelize');
const {
  sequelize,
  User,
  GroupBatch,
  BatchMember,
  ActiveTuition,
  LiveClass,
  TrialSlot,
  ScheduledClass,
} = require('../../../models');
// External API layer (Member 4): creates the video room. Controllers never call it directly.
const videoService = require('../../../services/digitalSambaService');
const rules = require('../helpers/scheduleRules');
const { findStudentConflicts } = require('../helpers/studentConflicts');

const BASE = '/discovery/schedule';
const { hhmm } = rules;

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

// API calls get JSON; web pages get a flash message and a redirect (same as the other controllers).
const reply = (req, res, { status = 200, ok = true, message, redirect = BASE, data, extra, flashType }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message, ...(extra || {}) };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  const type = flashType || (ok ? 'success' : status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning');
  req.session.flash = { type, message };
  return res.redirect(redirect);
};

const groupWhere = (type, id) => (type === 'batch' ? { batchId: id } : { tuitionId: id });

// The tutor's own batch, or the tutor's own ACTIVE tuition. null if it is not theirs / has ended.
const loadOwnGroup = async (type, id, tutorId, transaction) => {
  if (type === 'batch') {
    const batch = await GroupBatch.findOne({ where: { id, tutorId }, transaction });
    return batch && { type, id: batch.id, subject: batch.subject, classLevel: batch.classLevel };
  }
  const tuition = await ActiveTuition.findOne({ where: { id, tutorId, status: 'active' }, transaction });
  return tuition && { type, id: tuition.id, subject: tuition.subject, classLevel: tuition.classLevel };
};

// Feature 4.2: anything of this tutor's that overlaps the given time on the given date:
// other scheduled classes, and trial slots (available or booked). excludeId lets a class
// be rescheduled without clashing with itself.
const findConflicts = async (tutorId, date, startTime, endTime, { excludeId, transaction } = {}) => {
  const overlap = { startTime: { [Op.lt]: endTime }, endTime: { [Op.gt]: startTime } };

  const classWhere = { tutorId, date, status: 'scheduled', ...overlap };
  if (excludeId) classWhere.id = { [Op.ne]: excludeId };

  const classes = await ScheduledClass.findAll({ where: classWhere, transaction });
  const slots = await TrialSlot.findAll({ where: { tutorId, date, ...overlap }, transaction });

  return [
    ...classes.map((c) => ({
      type: 'class',
      id: c.id,
      title: c.title,
      date: c.date,
      startTime: hhmm(c.startTime),
      endTime: hhmm(c.endTime),
    })),
    ...slots.map((s) => ({
      type: 'trial_slot',
      id: s.id,
      title: `${s.subject} trial class`,
      date: s.date,
      startTime: hhmm(s.startTime),
      endTime: hhmm(s.endTime),
    })),
  ].sort((a, b) => a.startTime.localeCompare(b.startTime));
};

const conflictMessage = (c) =>
  `This time clashes with your ${c.type === 'class' ? 'class' : 'trial slot'} "${c.title}" ` +
  `(${c.date}, ${c.startTime}-${c.endTime}). Please choose another time.`;

// Advisory only (never blocks the tutor): how many students of this batch or tuition already have
// another class or trial class at this time. It is a count on purpose, so one tutor never learns
// what another tutor's students are doing.
const countBusyStudents = async (type, groupId, date, startTime, endTime, excludeClassId) => {
  let studentIds;
  if (type === 'batch') {
    studentIds = (await BatchMember.findAll({ where: { batchId: groupId }, attributes: ['studentId'], raw: true })).map(
      (m) => m.studentId
    );
  } else {
    const tuition = await ActiveTuition.findByPk(groupId, { attributes: ['studentId'] });
    studentIds = tuition ? [tuition.studentId] : [];
  }
  const clashes = await findStudentConflicts(studentIds, date, startTime, endTime, { excludeClassId });
  return new Set(clashes.map((c) => c.studentId)).size;
};

const busyNote = (n, type) =>
  n === 0
    ? ''
    : ` Note: ${n} student${n === 1 ? '' : 's'} in this ${type} already ${n === 1 ? 'has' : 'have'} another class or trial class at this time.`;

// Two requests for the same tutor must not both pass the clash check at the same moment,
// so every change to a tutor's schedule first locks that tutor's row until it finishes.
const lockTutor = (tutorId, transaction) =>
  User.findByPk(tutorId, { attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE });

// One class, shaped for the page and the API.
const present = (c, now) => {
  const group = c.batch || c.tuition;
  return {
    id: c.id,
    title: c.title,
    type: c.batchId ? 'batch' : 'tuition',
    groupId: c.batchId || c.tuitionId,
    subject: group ? group.subject : null,
    classLevel: group ? group.classLevel : null,
    tutorName: c.tutor ? c.tutor.name : null,
    date: c.date,
    startTime: hhmm(c.startTime),
    endTime: hhmm(c.endTime),
    mode: c.mode,
    state: rules.classState(c.date, c.startTime, c.endTime, now), // 'upcoming' | 'now' | 'finished'
    roomOpened: Boolean(c.liveClassId),
    liveClassId: c.liveClassId,
    liveNow: Boolean(c.liveClass && c.liveClass.status === 'live'),
  };
};

/* ------------------- Feature 4.1: upcoming classes ------------------- */

// GET /discovery/schedule  &  GET /api/discovery/schedule
// A tutor sees their own upcoming classes; a student sees the ones for their batches and tuitions.
exports.listSchedule = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const now = new Date();
    const today = rules.nowInBangladesh(now);

    // Not finished yet: a later date, or today and not over.
    const notOver = {
      [Op.or]: [{ date: { [Op.gt]: today.date } }, { date: today.date, endTime: { [Op.gt]: today.time } }],
    };

    let whose;
    let groups = null;
    if (user.role === 'tutor') {
      whose = { tutorId: user.id };

      const batches = await GroupBatch.findAll({
        where: { tutorId: user.id },
        attributes: ['id', 'subject', 'classLevel'],
        order: [['subject', 'ASC']],
      });
      const tuitions = await ActiveTuition.findAll({
        where: { tutorId: user.id, status: 'active' },
        attributes: ['id', 'subject', 'classLevel'],
        include: [{ model: User, as: 'student', attributes: ['name'] }],
        order: [['subject', 'ASC']],
      });
      groups = [
        ...batches.map((b) => ({ type: 'batch', id: b.id, label: `Batch: ${b.subject} (${b.classLevel})` })),
        ...tuitions.map((t) => ({
          type: 'tuition',
          id: t.id,
          label: `Tuition: ${t.subject} (${t.classLevel}) with ${t.student ? t.student.name : 'student'}`,
        })),
      ];
    } else {
      const batchIds = (await BatchMember.findAll({ where: { studentId: user.id }, attributes: ['batchId'] })).map(
        (m) => m.batchId
      );
      const tuitionIds = (
        await ActiveTuition.findAll({ where: { studentId: user.id, status: 'active' }, attributes: ['id'] })
      ).map((t) => t.id);
      const mine = [];
      if (batchIds.length) mine.push({ batchId: { [Op.in]: batchIds } });
      if (tuitionIds.length) mine.push({ tuitionId: { [Op.in]: tuitionIds } });
      whose = mine.length ? { [Op.or]: mine } : null;
    }

    let classes = [];
    if (whose) {
      const rows = await ScheduledClass.findAll({
        where: { [Op.and]: [{ status: 'scheduled' }, notOver, whose] },
        include: [
          { model: GroupBatch, as: 'batch', attributes: ['id', 'subject', 'classLevel'] },
          { model: ActiveTuition, as: 'tuition', attributes: ['id', 'subject', 'classLevel', 'status'] },
          { model: LiveClass, as: 'liveClass', attributes: ['id', 'status'] },
          { model: User, as: 'tutor', attributes: ['id', 'name'] },
        ],
        order: [
          ['date', 'ASC'],
          ['startTime', 'ASC'],
        ],
      });
      // Classes of a tuition that has ended are no longer shown.
      classes = rows.filter((c) => !c.tuition || c.tuition.status === 'active').map((c) => present(c, now));
    }

    const data = { role: user.role, today: today.date, openEarlyMinutes: rules.OPEN_EARLY_MINUTES, classes };
    if (groups) data.groups = groups;

    if (wantsJson(req)) return res.json({ success: true, data });
    return res.render('discovery/schedule', { title: 'Class Schedule | OTMS', ...data });
  } catch (err) {
    console.error('List schedule error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Could not load the class schedule.',
      redirect: '/dashboard',
    });
  }
};

/* ----------------- schedule / reschedule / cancel (4.1) ----------------- */

// POST /discovery/schedule  &  POST /api/discovery/schedule
exports.scheduleClass = async (req, res) => {
  const t = await sequelize.transaction();
  const abort = async (status, message, extra) => {
    await t.rollback();
    return reply(req, res, { status, ok: false, message, extra });
  };
  try {
    const me = res.locals.currentUser;

    const group = rules.parseGroup(req.body);
    if (!group) return abort(400, 'Please choose a batch or an active tuition.');
    const { error, values } = rules.validateScheduleInput(req.body);
    if (error) return abort(400, error);

    await lockTutor(me.id, t);
    const own = await loadOwnGroup(group.type, group.id, me.id, t);
    if (!own) return abort(404, 'That batch or active tuition was not found among yours.');

    // Feature 4.2: block a class that overlaps another class or trial slot of this tutor.
    const conflicts = await findConflicts(me.id, values.date, values.startTime, values.endTime, { transaction: t });
    if (conflicts.length > 0) return abort(409, conflictMessage(conflicts[0]), { conflicts });

    const created = await ScheduledClass.create(
      {
        ...groupWhere(own.type, own.id),
        tutorId: me.id,
        title: values.title || `${own.subject} class`,
        date: values.date,
        startTime: values.startTime,
        endTime: values.endTime,
        mode: values.mode,
        status: 'scheduled',
      },
      { transaction: t }
    );
    await t.commit();

    const busy = await countBusyStudents(own.type, own.id, values.date, values.startTime, values.endTime, created.id);
    return reply(req, res, {
      status: 201,
      message: `Class scheduled.${busyNote(busy, own.type)}`,
      data: created,
      extra: { studentsWithClash: busy },
      flashType: busy > 0 ? 'warning' : undefined,
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Schedule class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not schedule the class.' });
  }
};

// Loads one of the tutor's own scheduled classes (row-locked) that can still be changed.
// Sends the error response itself and returns null when it cannot.
const loadChangeable = async (req, res, t, verb) => {
  const abort = async (status, message) => {
    await t.rollback();
    reply(req, res, { status, ok: false, message });
    return null;
  };
  const cls = await ScheduledClass.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
  if (!cls) return abort(404, 'Class not found.');
  if (cls.tutorId !== res.locals.currentUser.id) return abort(403, `You can only ${verb} your own classes.`);
  if (cls.status !== 'scheduled') return abort(409, 'This class was already cancelled.');
  if (cls.liveClassId) {
    return abort(409, 'The class room was already opened, so this class can no longer be changed.');
  }
  return cls;
};

// POST /discovery/schedule/:id/reschedule  &  PUT /api/discovery/schedule/:id
exports.rescheduleClass = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const me = res.locals.currentUser;
    await lockTutor(me.id, t); // always the tutor first, then the class (same order everywhere)

    const cls = await loadChangeable(req, res, t, 'reschedule');
    if (!cls) return undefined;
    if (rules.isInPast(cls.date, cls.startTime)) {
      await t.rollback();
      return reply(req, res, { status: 409, ok: false, message: 'This class has already started.' });
    }

    const { error, values } = rules.validateScheduleInput(req.body);
    if (error) {
      await t.rollback();
      return reply(req, res, { status: 400, ok: false, message: error });
    }

    const conflicts = await findConflicts(me.id, values.date, values.startTime, values.endTime, {
      excludeId: cls.id,
      transaction: t,
    });
    if (conflicts.length > 0) {
      await t.rollback();
      return reply(req, res, { status: 409, ok: false, message: conflictMessage(conflicts[0]), extra: { conflicts } });
    }

    await cls.update(
      {
        date: values.date,
        startTime: values.startTime,
        endTime: values.endTime,
        mode: values.mode,
        title: values.title || cls.title, // an empty title keeps the old one
      },
      { transaction: t }
    );
    await t.commit();

    const type = cls.batchId ? 'batch' : 'tuition';
    const busy = await countBusyStudents(type, cls.batchId || cls.tuitionId, cls.date, cls.startTime, cls.endTime, cls.id);
    return reply(req, res, {
      message: `Class rescheduled.${busyNote(busy, type)}`,
      data: cls,
      extra: { studentsWithClash: busy },
      flashType: busy > 0 ? 'warning' : undefined,
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Reschedule class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not reschedule the class.' });
  }
};

// POST /discovery/schedule/:id/cancel  &  PATCH /api/discovery/schedule/:id/cancel
exports.cancelClass = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const cls = await loadChangeable(req, res, t, 'cancel');
    if (!cls) return undefined;

    await cls.update({ status: 'cancelled' }, { transaction: t });
    await t.commit();
    return reply(req, res, { message: 'Class cancelled.', data: cls });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Cancel class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not cancel the class.' });
  }
};

/* ---------------- open the live class room at class time ---------------- */

// POST /discovery/schedule/:id/open  &  POST /api/discovery/schedule/:id/open
// Online classes only, from OPEN_EARLY_MINUTES before the start until the end time.
// Creates a Member 4 LiveClass (video room), so joining and attendance work as usual.
exports.openClass = async (req, res) => {
  const t = await sequelize.transaction();
  const abort = async (status, message) => {
    await t.rollback();
    return reply(req, res, { status, ok: false, message });
  };
  try {
    const me = res.locals.currentUser;

    // The class row stays locked until we finish, so a double click cannot open two rooms.
    const cls = await ScheduledClass.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!cls) return abort(404, 'Class not found.');
    if (cls.tutorId !== me.id) return abort(403, 'You can only open your own classes.');
    if (cls.status !== 'scheduled') return abort(409, 'This class was cancelled.');
    if (cls.mode !== 'online') return abort(400, 'Only online classes have a class room.');
    if (cls.liveClassId) return abort(409, 'The class room is already open.');

    const state = rules.classState(cls.date, cls.startTime, cls.endTime);
    if (state !== 'now') {
      return abort(
        409,
        state === 'upcoming'
          ? `Too early. You can open the class room from ${rules.OPEN_EARLY_MINUTES} minutes before ` +
              `the start (${hhmm(cls.startTime)} on ${cls.date}).`
          : 'This class time is over, so the room can no longer be opened.'
      );
    }

    const type = cls.batchId ? 'batch' : 'tuition';
    const groupId = cls.batchId || cls.tuitionId;
    const group = await loadOwnGroup(type, groupId, me.id, t);
    if (!group) return abort(409, 'The batch or tuition of this class no longer exists or has ended.');
    if (type === 'batch' && (await BatchMember.count({ where: { batchId: groupId }, transaction: t })) === 0) {
      return abort(400, 'There are no students to teach yet.');
    }

    const running = await LiveClass.findOne({ where: { ...groupWhere(type, groupId), status: 'live' }, transaction: t });
    if (running) {
      return abort(409, 'A class is already live here. End it before opening another one.');
    }

    // External API: ask Digital Samba for a new private video room.
    let room;
    try {
      room = await videoService.createRoom(`otms-${type}${groupId}-${Date.now()}`);
    } catch (apiErr) {
      console.error('Digital Samba create room error:', apiErr.message);
      return abort(502, `Could not create the video room. ${apiErr.message}`);
    }

    const liveClass = await LiveClass.create(
      {
        ...groupWhere(type, groupId),
        tutorId: me.id,
        title: cls.title,
        roomName: room.name,
        roomUrl: room.url,
      },
      { transaction: t }
    );
    await cls.update({ liveClassId: liveClass.id }, { transaction: t });
    await t.commit();

    return reply(req, res, {
      status: 201,
      message: 'Class room opened. Your students can join now.',
      redirect: `/classes/live/${liveClass.id}/room`,
      data: { scheduledClassId: cls.id, liveClassId: liveClass.id },
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Open class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open the class room.' });
  }
};
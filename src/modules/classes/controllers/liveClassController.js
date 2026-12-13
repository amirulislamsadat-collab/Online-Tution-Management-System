const { Op } = require('sequelize');
const { User, GroupBatch, BatchMember, ActiveTuition, LiveClass, ClassAttendance } = require('../../../models');
const videoService = require('../../../services/digitalSambaService');
// Member 3 (Feature 9.3): who has blocked whom
const { getBlockState } = require('../../trust/helpers/relationship');

const BASE = '/classes/live';

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

// API calls get JSON; web pages get a flash message and a redirect (same as batchController).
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

// A class belongs to a batch or a tuition. These two helpers go from one to the other.
const groupWhere = (type, id) => (type === 'batch' ? { batchId: id } : { tuitionId: id });
const groupOf = (liveClass) =>
  liveClass.batchId
    ? { type: 'batch', id: liveClass.batchId }
    : { type: 'tuition', id: liveClass.tuitionId };

const nameOf = (as) => ({ model: User, as, attributes: ['id', 'name'] });

// Loads a group batch or an active tuition in the same shape, so the rest of
// the code does not need to know which one it is.
const loadGroup = async (type, id) => {
  if (type === 'batch') {
    const batch = await GroupBatch.findByPk(id, {
      include: [nameOf('tutor'), { model: BatchMember, as: 'members', include: [nameOf('student')] }],
    });
    if (!batch) return null;
    return {
      type,
      id: batch.id,
      label: 'Batch',
      subject: batch.subject,
      classLevel: batch.classLevel,
      tutorId: batch.tutorId,
      tutorName: batch.tutor.name,
      isOpen: true,
      // since = when the student got a seat; classes before that do not count for them
      students: batch.members.map((m) => ({ id: m.studentId, name: m.student.name, since: m.createdAt })),
      backUrl: `/classes/batches/${batch.id}`,
    };
  }

  // Member 2's active tuition: one tutor and one student
  const tuition = await ActiveTuition.findByPk(id, { include: [nameOf('tutor'), nameOf('student')] });
  if (!tuition) return null;
  return {
    type,
    id: tuition.id,
    label: 'Tuition',
    subject: tuition.subject,
    classLevel: tuition.classLevel,
    tutorId: tuition.tutorId,
    tutorName: tuition.tutor.name,
    isOpen: tuition.status === 'active',
    students: [{ id: tuition.studentId, name: tuition.student.name, since: tuition.startedAt }],
    backUrl: '/tuitions/active',
  };
};

const canSee = (group, user) => user.id === group.tutorId || group.students.some((s) => s.id === user.id);

// All classes of a batch or tuition with who attended, newest first.
const loadClasses = (group) =>
  LiveClass.findAll({
    where: groupWhere(group.type, group.id),
    include: [{ model: ClassAttendance, as: 'attendance', attributes: ['studentId', 'createdAt'] }],
    order: [['createdAt', 'DESC']],
  });

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

// Feature 14.2: the attendance rate. Only finished classes count (students may
// still be joining a live one), and a class counts for a student only if it
// started after the student joined the batch (or after the tuition started).
const attendanceReport = (group, classes) => {
  const finished = classes.filter((c) => c.status === 'ended');
  const students = group.students.map((s) => {
    const held = finished.filter((c) => c.createdAt >= s.since);
    const attended = held.filter((c) => c.attendance.some((a) => a.studentId === s.id)).length;
    return { id: s.id, name: s.name, held: held.length, attended, rate: percent(attended, held.length) };
  });
  const totalHeld = students.reduce((sum, s) => sum + s.held, 0);
  const totalAttended = students.reduce((sum, s) => sum + s.attended, 0);
  return { classesHeld: finished.length, rate: percent(totalAttended, totalHeld), students };
};

// Everything a page needs about one batch or tuition, as seen by `user`.
// A student sees only their own attendance; the tutor sees everyone's.
const buildSummary = async (group, user) => {
  const classes = await loadClasses(group);
  const report = attendanceReport(group, classes);
  const isTutor = user.id === group.tutorId;
  const me = report.students.find((s) => s.id === user.id);
  const mySeat = group.students.find((s) => s.id === user.id);

  return {
    type: group.type,
    id: group.id,
    label: group.label,
    subject: group.subject,
    classLevel: group.classLevel,
    tutorName: group.tutorName,
    isOpen: group.isOpen,
    backUrl: group.backUrl,
    isTutor,
    studentCount: group.students.length,
    liveClass: classes.find((c) => c.status === 'live') || null,
    classesHeld: report.classesHeld,
    rate: isTutor ? report.rate : me ? me.rate : null,
    students: isTutor ? report.students : me ? [me] : [],
    classes: classes.map((c) => {
      const presentIds = c.attendance.map((a) => a.studentId);
      const expected = group.students.filter((s) => c.createdAt >= s.since);
      return {
        id: c.id,
        title: c.title,
        status: c.status,
        startedAt: c.createdAt,
        endedAt: c.endedAt,
        iAttended: presentIds.includes(user.id),
        countsForMe: Boolean(mySeat && c.createdAt >= mySeat.since),
        present: isTutor ? expected.filter((s) => presentIds.includes(s.id)).map((s) => s.name) : undefined,
        absent: isTutor ? expected.filter((s) => !presentIds.includes(s.id)).map((s) => s.name) : undefined,
      };
    }),
  };
};

/* -------------------- runs before every request -------------------- */

// Digital Samba closes a room by itself after ROOM_HOURS. If the tutor never pressed
// "End Class", mark such classes as ended here too.
exports.closeExpiredClasses = async (req, res, next) => {
  try {
    const cutoff = new Date(Date.now() - videoService.ROOM_HOURS * 60 * 60 * 1000);
    // validate: false - the model's "batch or tuition" check needs batchId and
    // tuitionId, which this update does not send (it changes only status and endedAt).
    await LiveClass.update(
      { status: 'ended', endedAt: new Date() },
      { where: { status: 'live', createdAt: { [Op.lt]: cutoff } }, validate: false }
    );
    return next();
  } catch (err) {
    return next(err);
  }
};

/* --------------------- my classes & one group ---------------------- */

// GET /classes/live - every batch and tuition of the logged-in user, live ones first
exports.listMyClasses = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    let batchIds;
    let tuitionIds;
    if (user.role === 'tutor') {
      batchIds = (await GroupBatch.findAll({ where: { tutorId: user.id }, attributes: ['id'] })).map((b) => b.id);
      tuitionIds = (await ActiveTuition.findAll({ where: { tutorId: user.id }, attributes: ['id'] })).map((t) => t.id);
    } else {
      batchIds = (await BatchMember.findAll({ where: { studentId: user.id }, attributes: ['batchId'] })).map((m) => m.batchId);
      tuitionIds = (await ActiveTuition.findAll({ where: { studentId: user.id }, attributes: ['id'] })).map((t) => t.id);
    }

    const groups = [
      ...(await Promise.all(batchIds.map((id) => loadGroup('batch', id)))),
      ...(await Promise.all(tuitionIds.map((id) => loadGroup('tuition', id)))),
    ];
    const list = await Promise.all(groups.map((g) => buildSummary(g, user)));
    list.sort((a, b) => Number(Boolean(b.liveClass)) - Number(Boolean(a.liveClass)));

    if (wantsJson(req)) {
      return res.json({ success: true, data: list });
    }
    return res.render('classes/live-classes', { title: 'Live Classes | OTMS', groups: list });
  } catch (err) {
    console.error('List live classes error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load your classes.', redirect: '/dashboard' });
  }
};

// GET /classes/live/:type/:id - one batch or tuition: its live class, start / join, attendance
exports.showGroup = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const group = await loadGroup(req.params.type, req.params.id);
    if (!group) {
      return reply(req, res, { status: 404, ok: false, message: 'Batch or tuition not found.', redirect: BASE });
    }
    if (!canSee(group, user)) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the tutor and the students of this batch or tuition can see its classes.',
        redirect: BASE,
      });
    }

    const summary = await buildSummary(group, user);
    if (wantsJson(req)) {
      return res.json({ success: true, data: summary });
    }
    return res.render('classes/live-group', { title: `${group.subject} Classes | OTMS`, group: summary });
  } catch (err) {
    console.error('Show class group error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load the classes.', redirect: BASE });
  }
};

/* ------------------- start, join, room, end (14.1) ------------------ */

// POST /classes/live/:type/:id/start - the tutor starts a class; Digital Samba makes the room
exports.startClass = async (req, res) => {
  const { type, id } = req.params;
  const back = `${BASE}/${type}/${id}`;
  try {
    const user = res.locals.currentUser;
    const group = await loadGroup(type, id);
    if (!group) {
      return reply(req, res, { status: 404, ok: false, message: 'Batch or tuition not found.', redirect: BASE });
    }
    if (group.tutorId !== user.id) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the tutor of this batch or tuition can start a class.',
        redirect: back,
      });
    }
    if (!group.isOpen) {
      return reply(req, res, { status: 400, ok: false, message: 'This tuition has ended.', redirect: back });
    }
    if (group.students.length === 0) {
      return reply(req, res, { status: 400, ok: false, message: 'There are no students to teach yet.', redirect: back });
    }

    const title = (req.body.title || '').trim() || `${group.subject} class`;
    if (title.length > 120) {
      return reply(req, res, {
        status: 400,
        ok: false,
        message: 'The class title can be at most 120 characters.',
        redirect: back,
      });
    }

    const running = await LiveClass.findOne({ where: { ...groupWhere(type, group.id), status: 'live' } });
    if (running) {
      return reply(req, res, {
        status: 409,
        ok: false,
        message: 'A class is already live here. Open it, or end it before starting a new one.',
        redirect: back,
      });
    }

    // External API: ask Digital Samba for a new private video room.
    let room;
    try {
      room = await videoService.createRoom(`otms-${type}${group.id}-${Date.now()}`);
    } catch (apiErr) {
      console.error('Digital Samba create room error:', apiErr.message);
      return reply(req, res, {
        status: 502,
        ok: false,
        message: `Could not create the video room. ${apiErr.message}`,
        redirect: back,
      });
    }

    const liveClass = await LiveClass.create({
      ...groupWhere(type, group.id),
      tutorId: user.id,
      title,
      roomName: room.name,
      roomUrl: room.url,
    });
    return reply(req, res, {
      status: 201,
      message: 'Class started. Your students can join now.',
      redirect: `${BASE}/${liveClass.id}/room`,
      data: liveClass,
    });
  } catch (err) {
    console.error('Start class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not start the class.', redirect: back });
  }
};

// POST /classes/live/:id/join - Feature 14.2: a student joins from the app; attendance is saved
exports.joinClass = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const liveClass = await LiveClass.findByPk(req.params.id);
    if (!liveClass) {
      return reply(req, res, { status: 404, ok: false, message: 'Class not found.', redirect: BASE });
    }
    const { type, id } = groupOf(liveClass);
    const back = `${BASE}/${type}/${id}`;
    if (liveClass.status !== 'live') {
      return reply(req, res, { status: 400, ok: false, message: 'This class has already ended.', redirect: back });
    }

    const group = await loadGroup(type, id);
    if (!group || !group.students.some((s) => s.id === user.id)) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the students of this batch or tuition can join this class.',
        redirect: back,
      });
    }

    // Member 3 (Feature 9.3): a student and a tutor who have blocked each other cannot meet in a class.
    const { iBlocked, theyBlocked } = await getBlockState(user.id, liveClass.tutorId);
    if (iBlocked || theyBlocked) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: iBlocked
          ? 'You have blocked the tutor of this class, so you cannot join it. Unblock the tutor first (account menu > Blocked Users).'
          : 'You cannot join this class because its tutor has blocked you.',
        redirect: back,
      });
    }

    // findOrCreate: joining again (for example after a lost connection) is not counted twice.
    const [record, created] = await ClassAttendance.findOrCreate({
      where: { liveClassId: liveClass.id, studentId: user.id },
    });

    // An API client gets its personal room link here; the web page makes one in showRoom.
    let joinUrl;
    if (wantsJson(req)) {
      joinUrl = await videoService.createJoinLink(liveClass.roomName, user.name, false);
    }

    return reply(req, res, {
      status: created ? 201 : 200,
      message: created
        ? 'Attendance recorded. You have joined the class.'
        : 'Welcome back. Your attendance was already recorded.',
      redirect: `${BASE}/${liveClass.id}/room`,
      data: { liveClassId: liveClass.id, joinedAt: record.createdAt, joinUrl },
    });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      // Two join clicks at the same moment: the first one already saved the attendance.
      return reply(req, res, {
        message: 'Your attendance was already recorded.',
        redirect: `${BASE}/${req.params.id}/room`,
      });
    }
    console.error('Join class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not join the class.', redirect: BASE });
  }
};

// GET /classes/live/:id/room - the class inside the app (Digital Samba's video page in an iframe)
exports.showRoom = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const liveClass = await LiveClass.findByPk(req.params.id);
    if (!liveClass) {
      return reply(req, res, { status: 404, ok: false, message: 'Class not found.', redirect: BASE });
    }
    const { type, id } = groupOf(liveClass);
    const back = `${BASE}/${type}/${id}`;
    if (liveClass.status !== 'live') {
      return reply(req, res, { status: 400, ok: false, message: 'This class has ended.', redirect: back });
    }

    const isTutor = liveClass.tutorId === user.id;
    if (!isTutor) {
      // A student must press "Join Class" first, so everyone in the room has an attendance record.
      const record = await ClassAttendance.findOne({ where: { liveClassId: liveClass.id, studentId: user.id } });
      if (!record) {
        return reply(req, res, {
          status: 403,
          ok: false,
          message: 'Press "Join Class" first, so that your attendance is recorded.',
          redirect: back,
        });
      }
    }

    // External API: a personal join link (with a token), so only this user can use it.
    let joinUrl;
    try {
      joinUrl = await videoService.createJoinLink(liveClass.roomName, user.name, isTutor);
    } catch (apiErr) {
      console.error('Digital Samba token error:', apiErr.message);
      return reply(req, res, {
        status: 502,
        ok: false,
        message: `Could not open the video room. ${apiErr.message}`,
        redirect: back,
      });
    }

    if (wantsJson(req)) {
      return res.json({ success: true, data: { liveClassId: liveClass.id, isTutor, joinUrl } });
    }
    return res.render('classes/live-room', {
      title: `${liveClass.title} | OTMS`,
      liveClass,
      isTutor,
      joinUrl,
      backUrl: back,
    });
  } catch (err) {
    console.error('Show class room error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open the class.', redirect: BASE });
  }
};

// POST /classes/live/:id/end - the tutor ends the class; the Digital Samba room is deleted
exports.endClass = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const liveClass = await LiveClass.findByPk(req.params.id);
    if (!liveClass) {
      return reply(req, res, { status: 404, ok: false, message: 'Class not found.', redirect: BASE });
    }
    const { type, id } = groupOf(liveClass);
    const back = `${BASE}/${type}/${id}`;
    if (liveClass.tutorId !== user.id) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the tutor of this class can end it.', redirect: back });
    }
    if (liveClass.status === 'ended') {
      return reply(req, res, { status: 400, ok: false, message: 'This class has already ended.', redirect: back });
    }

    await liveClass.update({ status: 'ended', endedAt: new Date() });

    // External API: delete the room so everyone leaves. If this fails, the class is
    // still ended here, and Digital Samba closes the room by itself after ROOM_HOURS.
    try {
      await videoService.deleteRoom(liveClass.roomName);
    } catch (apiErr) {
      console.error('Digital Samba delete room error:', apiErr.message);
    }

    return reply(req, res, { message: 'Class ended. The video room is closed.', redirect: back, data: liveClass });
  } catch (err) {
    console.error('End class error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not end the class.', redirect: BASE });
  }
};

const { Op } = require('sequelize');
const { sequelize, User, GroupBatch, BatchMember, BatchWaitlist, Block } = require('../../../models');
// Member 3 (Feature 9.3): who has blocked whom
const { getBlockState, getBlockedUserIds } = require('../../trust/helpers/relationship');

const BASE = '/classes/batches';
const WHOLE_NUMBER = /^\d+$/;

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

// API calls get JSON; web pages get a flash message and a redirect.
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

// Checks the tutor's form. Returns { error } or { values }.
const validateBatchInput = (body) => {
  const subject = (body.subject || '').trim();
  const classLevel = (body.classLevel || '').trim();
  const schedule = (body.schedule || '').trim();
  const fee = String(body.feePerStudent ?? '').trim();
  const seats = String(body.maxSeats ?? '').trim();

  if (subject.length < 2 || subject.length > 120) {
    return { error: 'Subject is required (2-120 characters).' };
  }
  if (classLevel.length < 1 || classLevel.length > 60) {
    return { error: 'Class is required (up to 60 characters).' };
  }
  if (schedule.length < 3 || schedule.length > 120) {
    return { error: 'Schedule is required, e.g. "Sun, Tue - 5:00 PM".' };
  }
  if (!WHOLE_NUMBER.test(fee) || Number(fee) > 100000) {
    return { error: 'Fee per student must be a whole number from 0 to 100000.' };
  }
  if (!WHOLE_NUMBER.test(seats) || Number(seats) < 1 || Number(seats) > 50) {
    return { error: 'Maximum seats must be a whole number from 1 to 50.' };
  }
  return {
    values: { subject, classLevel, schedule, feePerStudent: Number(fee), maxSeats: Number(seats) },
  };
};

const renderBatchForm = (res, { batch, isEdit, error, status = 200 }) => {
  if (error) res.locals.flash = { type: 'danger', message: error };
  return res.status(status).render('classes/batch-form', {
    title: isEdit ? 'Edit Batch | OTMS' : 'Create Batch | OTMS',
    batch,
    isEdit,
  });
};

// Loads a batch owned by the logged-in tutor, or sends a response and returns null.
const loadOwnBatch = async (req, res, options = {}) => {
  const batch = await GroupBatch.findByPk(req.params.id, options);
  if (!batch) {
    reply(req, res, { status: 404, ok: false, message: 'Batch not found.', redirect: `${BASE}/mine` });
    return null;
  }
  if (batch.tutorId !== res.locals.currentUser.id) {
    reply(req, res, {
      status: 403,
      ok: false,
      message: 'You can only manage your own batches.',
      redirect: `${BASE}/mine`,
    });
    return null;
  }
  return batch;
};

// Feature 13.2: moves students from the waitlist into free seats, first come
// first served (smallest waitlist id first). Runs inside the caller's transaction.
// Member 3 (Feature 9.3): a waiting student who has blocked the tutor, or whom the
// tutor has blocked, is skipped: they stay on the waitlist but never move in.
const fillFreeSeats = async (batch, t) => {
  const movedIn = [];
  let seatsFilled = await BatchMember.count({ where: { batchId: batch.id }, transaction: t });
  if (seatsFilled >= batch.maxSeats) return movedIn;

  const blockedIds = await getBlockedUserIds(batch.tutorId);
  const queue = await BatchWaitlist.findAll({
    where: { batchId: batch.id },
    order: [['id', 'ASC']],
    transaction: t,
  });
  for (const next of queue) {
    if (seatsFilled >= batch.maxSeats) break;
    if (blockedIds.includes(next.studentId)) continue;
    await BatchMember.create({ batchId: batch.id, studentId: next.studentId }, { transaction: t });
    await next.destroy({ transaction: t });
    movedIn.push(next.studentId);
    seatsFilled += 1;
  }
  return movedIn;
};

// Member 3 (Feature 9.3): for one student, the tutors that are blocked and by whom.
// A Map: tutorId -> 'you' (the student blocked the tutor) or 'tutor' (the tutor blocked the student).
const blocksOf = async (studentId) => {
  const blocks = new Map();
  if (!studentId) return blocks;
  const rows = await Block.findAll({
    where: { [Op.or]: [{ blockerId: studentId }, { blockedId: studentId }] },
    attributes: ['blockerId', 'blockedId'],
  });
  rows.forEach((r) => {
    if (r.blockerId === studentId) blocks.set(r.blockedId, 'you');
    else if (!blocks.has(r.blockerId)) blocks.set(r.blockerId, 'tutor');
  });
  return blocks;
};

// What a student is told when a block stops them from joining.
const BLOCK_MESSAGES = {
  you: 'You have blocked the tutor of this batch, so you cannot join it. Unblock the tutor first (account menu > Blocked Users).',
  tutor: 'You cannot join this batch because its tutor has blocked you.',
};

const tutorInfo = { model: User, as: 'tutor', attributes: ['id', 'name', 'area', 'qualification', 'verificationStatus'] };
const seatInfo = [
  { model: BatchMember, as: 'members', attributes: ['id', 'studentId'] },
  { model: BatchWaitlist, as: 'waitlist', attributes: ['id', 'studentId'] },
];
const waitlistInOrder = [{ model: BatchWaitlist, as: 'waitlist' }, 'id', 'ASC'];

// Turns a batch (with members and waitlist loaded) into what the pages show.
// studentId is the logged-in student (or null) so we can show their own status;
// blocks (from blocksOf) tells if this student and the batch's tutor are blocked.
const toSummary = (batch, studentId, blocks = new Map()) => {
  const seatsFilled = batch.members.length;
  const position = batch.waitlist.findIndex((w) => w.studentId === studentId) + 1; // 0 = not waiting
  let myStatus = null;
  if (studentId && batch.members.some((m) => m.studentId === studentId)) myStatus = 'enrolled';
  else if (position > 0) myStatus = 'waitlisted';

  return {
    id: batch.id,
    tutorId: batch.tutorId,
    subject: batch.subject,
    classLevel: batch.classLevel,
    schedule: batch.schedule,
    feePerStudent: batch.feePerStudent,
    maxSeats: batch.maxSeats,
    tutor: batch.tutor,
    seatsFilled,
    seatsLeft: Math.max(batch.maxSeats - seatsFilled, 0),
    isFull: seatsFilled >= batch.maxSeats,
    waitingCount: batch.waitlist.length,
    myStatus,
    myPosition: position > 0 ? position : null,
    blockedBy: blocks.get(batch.tutorId) || null, // 'you', 'tutor' or null
  };
};

/* --------------------- browse & my batches (13.1) --------------------- */

// GET /classes/batches  &  GET /api/classes/batches
exports.browseBatches = async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    const where = q ? { subject: { [Op.like]: `%${q}%` } } : {};
    // Member 1 (Feature 2): "?tutorId=" shows only that tutor's batches (linked from the tutor map).
    const tutorId = Number.parseInt(req.query.tutorId, 10);
    if (tutorId > 0) where.tutorId = tutorId;

    const batches = await GroupBatch.findAll({
      where,
      include: [{ ...tutorInfo, where: { isActive: true } }, ...seatInfo],
      order: [['createdAt', 'DESC'], waitlistInOrder],
    });

    const user = res.locals.currentUser;
    const studentId = user && user.role === 'student' ? user.id : null;
    const blocks = await blocksOf(studentId);
    const list = batches.map((b) => toSummary(b, studentId, blocks));

    if (wantsJson(req)) {
      return res.json({ success: true, data: list });
    }
    return res.render('classes/batches', {
      title: 'Group Batches | OTMS',
      batches: list,
      filters: { q, tutorId: tutorId > 0 ? tutorId : null },
      myWaitlist: list.filter((b) => b.myStatus === 'waitlisted'),
    });
  } catch (err) {
    console.error('Browse batches error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load batches.', redirect: '/dashboard' });
  }
};

// GET /classes/batches/mine  (tutor: own batches, student: joined + waiting)
exports.listMyBatches = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    let where;

    if (user.role === 'tutor') {
      where = { tutorId: user.id };
    } else {
      const [seats, waits] = await Promise.all([
        BatchMember.findAll({ where: { studentId: user.id }, attributes: ['batchId'] }),
        BatchWaitlist.findAll({ where: { studentId: user.id }, attributes: ['batchId'] }),
      ]);
      where = { id: { [Op.in]: [...seats, ...waits].map((r) => r.batchId) } };
    }

    const batches = await GroupBatch.findAll({
      where,
      include: [tutorInfo, ...seatInfo],
      order: [['createdAt', 'DESC'], waitlistInOrder],
    });
    const studentId = user.role === 'student' ? user.id : null;
    const blocks = await blocksOf(studentId);
    const list = batches.map((b) => toSummary(b, studentId, blocks));

    if (wantsJson(req)) {
      return res.json({ success: true, data: list });
    }
    return res.render('classes/my-batches', { title: 'My Batches | OTMS', batches: list });
  } catch (err) {
    console.error('List my batches error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load your batches.', redirect: '/dashboard' });
  }
};

// GET /classes/batches/:id  -> batch details (student names only for its tutor)
exports.showBatch = async (req, res) => {
  try {
    const batch = await GroupBatch.findByPk(req.params.id, {
      include: [
        tutorInfo,
        {
          model: BatchMember,
          as: 'members',
          include: [{ model: User, as: 'student', attributes: ['id', 'name', 'area'] }],
        },
        {
          model: BatchWaitlist,
          as: 'waitlist',
          include: [{ model: User, as: 'student', attributes: ['id', 'name', 'area'] }],
        },
      ],
      order: [[{ model: BatchMember, as: 'members' }, 'id', 'ASC'], waitlistInOrder],
    });
    if (!batch) {
      return reply(req, res, { status: 404, ok: false, message: 'Batch not found.', redirect: BASE });
    }

    const user = res.locals.currentUser;
    const isOwner = Boolean(user && user.id === batch.tutorId);
    const studentId = user && user.role === 'student' ? user.id : null;
    const summary = toSummary(batch, studentId, await blocksOf(studentId));
    // The tutor sees which of their students are blocked (Member 3, Feature 9.3).
    const blockedIds = isOwner ? await getBlockedUserIds(user.id) : [];
    const students = isOwner
      ? batch.members.map((m) => ({
        student: m.student,
        joinedAt: m.createdAt,
        blocked: blockedIds.includes(m.studentId),
      }))
      : [];
    const waitlist = isOwner
      ? batch.waitlist.map((w, i) => ({
        position: i + 1,
        student: w.student,
        joinedAt: w.createdAt,
        blocked: blockedIds.includes(w.studentId),
      }))
      : [];

    if (wantsJson(req)) {
      return res.json({ success: true, data: { ...summary, students, waitlist } });
    }
    return res.render('classes/batch-detail', {
      title: `${batch.subject} Batch | OTMS`,
      batch: summary,
      students,
      waitlist,
      isOwner,
    });
  } catch (err) {
    console.error('Show batch error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load the batch.', redirect: BASE });
  }
};

/* ------------------- tutor: create / edit / delete (13.1) ------------------- */

// GET /classes/batches/new
exports.showCreateForm = (req, res) => renderBatchForm(res, { batch: null, isEdit: false });

// POST /classes/batches  &  POST /api/classes/batches
exports.createBatch = async (req, res) => {
  try {
    const { error, values } = validateBatchInput(req.body);
    if (error) {
      if (wantsJson(req)) return res.status(400).json({ success: false, message: error });
      return renderBatchForm(res, { batch: req.body, isEdit: false, error, status: 400 });
    }

    const batch = await GroupBatch.create({ ...values, tutorId: res.locals.currentUser.id });
    return reply(req, res, {
      status: 201,
      message: 'Batch created.',
      redirect: `${BASE}/${batch.id}`,
      data: batch,
    });
  } catch (err) {
    console.error('Create batch error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not create the batch.', redirect: `${BASE}/mine` });
  }
};

// GET /classes/batches/:id/edit
exports.showEditForm = async (req, res) => {
  try {
    const batch = await loadOwnBatch(req, res);
    if (!batch) return undefined;
    return renderBatchForm(res, { batch: batch.toJSON(), isEdit: true });
  } catch (err) {
    console.error('Show edit batch error:', err);
    return res.redirect(`${BASE}/mine`);
  }
};

// POST /classes/batches/:id/edit  &  PUT /api/classes/batches/:id
exports.updateBatch = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const batch = await loadOwnBatch(req, res, { transaction: t, lock: t.LOCK.UPDATE });
    if (!batch) {
      await t.rollback();
      return undefined;
    }

    const { error, values } = validateBatchInput(req.body);
    const seatsFilled = await BatchMember.count({ where: { batchId: batch.id }, transaction: t });
    const problem =
      error ||
      (values.maxSeats < seatsFilled
        ? `Maximum seats cannot be less than the ${seatsFilled} students already in the batch.`
        : null);
    if (problem) {
      await t.rollback();
      if (wantsJson(req)) return res.status(400).json({ success: false, message: problem });
      return renderBatchForm(res, {
        batch: { ...req.body, id: batch.id },
        isEdit: true,
        error: problem,
        status: 400,
      });
    }

    await batch.update(values, { transaction: t });
    // If the tutor added seats, students on the waitlist move in now.
    const movedIn = await fillFreeSeats(batch, t);
    await t.commit();

    return reply(req, res, {
      message: movedIn.length
        ? `Batch updated. ${movedIn.length} student(s) moved in from the waitlist.`
        : 'Batch updated.',
      redirect: `${BASE}/${batch.id}`,
      data: { batch, movedInStudentIds: movedIn },
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Update batch error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not update the batch.', redirect: `${BASE}/mine` });
  }
};

// POST /classes/batches/:id/delete  &  DELETE /api/classes/batches/:id
exports.deleteBatch = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const batch = await loadOwnBatch(req, res, { transaction: t, lock: t.LOCK.UPDATE });
    if (!batch) {
      await t.rollback();
      return undefined;
    }
    // Its members and waitlist rows are deleted too (ON DELETE CASCADE).
    await batch.destroy({ transaction: t });
    await t.commit();
    return reply(req, res, { message: 'Batch deleted.', redirect: `${BASE}/mine` });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Delete batch error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not delete the batch.', redirect: `${BASE}/mine` });
  }
};

/* ------------------- student: join or waitlist (13.1, 13.2) ------------------- */

// Runs before joinBatch (Member 3, Feature 9.3): a student and a tutor who have
// blocked each other, either way, cannot meet in a batch. The message says which.
exports.stopIfBlocked = async (req, res, next) => {
  try {
    const batch = await GroupBatch.findByPk(req.params.id, { attributes: ['id', 'tutorId'] });
    if (!batch) return next(); // joinBatch answers 404
    const { iBlocked, theyBlocked } = await getBlockState(res.locals.currentUser.id, batch.tutorId);
    if (!iBlocked && !theyBlocked) return next();
    const blockedBy = iBlocked ? 'you' : 'tutor';
    return reply(req, res, {
      status: 403,
      ok: false,
      message: BLOCK_MESSAGES[blockedBy],
      redirect: `${BASE}/${batch.id}`,
      data: { blockedBy },
    });
  } catch (err) {
    return next(err);
  }
};

// POST /classes/batches/:id/join  &  POST /api/classes/batches/:id/join
exports.joinBatch = async (req, res) => {
  const t = await sequelize.transaction();
  const fail = async (status, message) => {
    await t.rollback();
    return reply(req, res, { status, ok: false, message, redirect: BASE });
  };
  try {
    const studentId = res.locals.currentUser.id;

    // Lock the batch row so two students cannot take the last seat at the same time.
    const batch = await GroupBatch.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!batch) return fail(404, 'Batch not found.');

    const hasSeat = await BatchMember.findOne({ where: { batchId: batch.id, studentId }, transaction: t });
    if (hasSeat) return fail(409, 'You are already in this batch.');
    const isWaiting = await BatchWaitlist.findOne({ where: { batchId: batch.id, studentId }, transaction: t });
    if (isWaiting) return fail(409, 'You are already on the waitlist for this batch.');

    const seatsFilled = await BatchMember.count({ where: { batchId: batch.id }, transaction: t });
    if (seatsFilled < batch.maxSeats) {
      await BatchMember.create({ batchId: batch.id, studentId }, { transaction: t });
      await t.commit();
      return reply(req, res, {
        status: 201,
        message: 'You joined the batch.',
        redirect: `${BASE}/mine`,
        data: { status: 'enrolled', seatsLeft: batch.maxSeats - seatsFilled - 1 },
      });
    }

    // Feature 13.2: the batch is full, so the student goes to the end of the waitlist.
    await BatchWaitlist.create({ batchId: batch.id, studentId }, { transaction: t });
    const position = await BatchWaitlist.count({ where: { batchId: batch.id }, transaction: t });
    await t.commit();
    return reply(req, res, {
      status: 201,
      message: `The batch is full. You are #${position} on the waitlist.`,
      redirect: `${BASE}/mine`,
      data: { status: 'waitlisted', position },
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    if (err.name === 'SequelizeUniqueConstraintError') {
      return reply(req, res, { status: 409, ok: false, message: 'You have already joined this batch.', redirect: BASE });
    }
    console.error('Join batch error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not join the batch.', redirect: BASE });
  }
};

/* ------------------- leave / remove (13.1, 13.2) ------------------- */

// Removes a student's row from batch_members (seats) or batch_waitlist.
// Allowed for the student themself (leaving) or the batch's tutor (removing).
const removeStudent = (Model, { freesSeat }) => async (req, res) => {
  const t = await sequelize.transaction();
  const me = res.locals.currentUser;
  const studentId = Number(req.params.studentId);
  let redirect = `${BASE}/mine`;
  const fail = async (status, message) => {
    await t.rollback();
    return reply(req, res, { status, ok: false, message, redirect });
  };
  try {
    if (!Number.isInteger(studentId)) return fail(400, 'Invalid student.');

    const batch = await GroupBatch.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!batch) return fail(404, 'Batch not found.');

    const isTutor = batch.tutorId === me.id;
    if (isTutor) redirect = `${BASE}/${batch.id}`;
    if (!isTutor && me.id !== studentId) return fail(403, 'You can only remove yourself.');

    const row = await Model.findOne({ where: { batchId: batch.id, studentId }, transaction: t });
    if (!row) {
      return fail(404, freesSeat ? 'This student is not in the batch.' : 'This student is not on the waitlist.');
    }
    await row.destroy({ transaction: t });

    // Feature 13.2: a seat is free now, so the first student on the waitlist moves in.
    const movedIn = freesSeat ? await fillFreeSeats(batch, t) : [];
    await t.commit();

    let message;
    if (freesSeat) message = isTutor ? 'Student removed from the batch.' : 'You left the batch.';
    else message = isTutor ? 'Student removed from the waitlist.' : 'You left the waitlist.';
    if (movedIn.length) message += ' The first student on the waitlist has moved in.';

    return reply(req, res, { message, redirect, data: { movedInStudentIds: movedIn } });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Remove from batch error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not update the batch.', redirect });
  }
};

// POST /classes/batches/:id/members/:studentId/remove  &  DELETE /api/classes/batches/:id/members/:studentId
exports.removeMember = removeStudent(BatchMember, { freesSeat: true });

// POST /classes/batches/:id/waitlist/:studentId/remove  &  DELETE /api/classes/batches/:id/waitlist/:studentId
exports.removeFromWaitlist = removeStudent(BatchWaitlist, { freesSeat: false });

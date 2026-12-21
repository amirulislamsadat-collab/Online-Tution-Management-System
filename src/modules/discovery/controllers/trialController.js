const { Op } = require('sequelize');
const { sequelize, User, TrialSlot, TrialBooking } = require('../../../models');
const { nowInBangladesh, isInPast } = require('../helpers/scheduleRules');
const { findStudentConflicts, studentConflictMessage } = require('../helpers/studentConflicts');

const BASE = '/discovery/trials';
const MODES = ['online', 'home'];
const ACTIVE_STATUSES = ['pending', 'accepted', 'completed'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

// Today's date (YYYY-MM-DD) in Bangladesh time, not the server's clock (Vercel runs on UTC).
const todayStr = () => nowInBangladesh().date;

// "HH:MM[:SS]" -> "HH:MM"
const hhmm = (t) => String(t).slice(0, 5);

// True when the slot's start moment is already behind us.
const isPast = (date, startTime) => isInPast(date, startTime);

const isValidDate = (s) => {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

const reply = (req, res, { status = 200, ok = true, message, redirect, data, extra }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message, ...(extra || {}) };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  const type = ok ? 'success' : status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning';
  req.session.flash = { type, message };
  return res.redirect(redirect);
};

// Validates tutor input for create/edit. Returns { error } or { values }.
const validateSlotInput = (body) => {
  const subject = (body.subject || '').trim();
  const mode = (body.mode || '').trim();
  const date = (body.date || '').trim();
  const startTime = (body.startTime || '').trim();
  const endTime = (body.endTime || '').trim();
  const note = (body.note || '').trim();

  if (subject.length < 2 || subject.length > 120) {
    return { error: 'Subject is required (2-120 characters).' };
  }
  if (!MODES.includes(mode)) {
    return { error: 'Mode must be either online or home.' };
  }
  if (!isValidDate(date)) {
    return { error: 'Please choose a valid date.' };
  }
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
    return { error: 'Please enter valid start and end times (HH:MM).' };
  }
  if (endTime <= startTime) {
    return { error: 'End time must be after the start time.' };
  }
  if (isPast(date, startTime)) {
    return { error: 'A trial slot must start in the future.' };
  }
  if (note.length!=0 && (note.length<5 || note.length>200)){
    return {error: "A note should be between 5 to 200 characters if provided. "}
  }
  return { values: { subject, mode, date, startTime, endTime, note } };
};

const renderSlotForm = (res, { slot, isEdit, error, status = 200 }) => {
  if (error) res.locals.flash = { type: 'danger', message: error };
  return res.status(status).render('discovery/slot-form', {
    title: isEdit ? 'Edit Trial Slot | OTMS' : 'New Trial Slot | OTMS',
    slot,
    isEdit,
    today: todayStr(),
  });
};

/* ------------------- shared: browse (student / public) ------------------- */

// GET /discovery/trials  &  GET /api/discovery/trials
exports.browseSlots = async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    const mode = MODES.includes(req.query.mode) ? req.query.mode : '';

    const where = { status: 'available', date: { [Op.gte]: todayStr() } };
    if (mode) where.mode = mode;
    if (q) where.subject = { [Op.like]: `%${q}%` };

    let slots = await TrialSlot.findAll({
      where,
      include: [
        {
          model: User,
          as: 'tutor',
          where: { isActive: true },
          attributes: ['id', 'name', 'area', 'qualification', 'subjects', 'verificationStatus'],
        },
      ],
      order: [
        ['date', 'ASC'],
        ['startTime', 'ASC'],
      ],
    });
    slots = slots.filter((s) => !isPast(s.date, s.startTime));

    // Tutors this student already has a trial with (one trial per tutor).
    let bookedTutorIds = [];
    const user = res.locals.currentUser;
    if (user && user.role === 'student') {
      const mine = await TrialBooking.findAll({
        where: { studentId: user.id, status: { [Op.in]: ACTIVE_STATUSES } },
        attributes: ['tutorId'],
      });
      bookedTutorIds = mine.map((b) => b.tutorId);
    }

    if (wantsJson(req)) {
      return res.json({ success: true, data: slots });
    }
    return res.render('discovery/browse-slots', {
      title: 'Trial Classes | OTMS',
      slots,
      filters: { q, mode },
      bookedTutorIds,
    });
  } catch (err) {
    console.error('Browse trial slots error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to load trial slots.',
      redirect: '/dashboard',
    });
  }
};

/* ------------------------ tutor: slot CRUD (1.1) ------------------------ */

// GET /discovery/trials/my-slots
exports.listMySlots = async (req, res) => {
  try {
    const tutorId = res.locals.currentUser.id;
    const slots = await TrialSlot.findAll({
      where: { tutorId },
      include: [
        {
          model: TrialBooking,
          as: 'bookings',
          required: false,
          where: { status: { [Op.in]: ACTIVE_STATUSES } },
          include: [{ model: User, as: 'student', attributes: ['id', 'name'] }],
        },
      ],
      order: [
        ['date', 'DESC'],
        ['startTime', 'DESC'],
      ],
    });

    if (wantsJson(req)) {
      return res.json({ success: true, data: slots });
    }
    return res.render('discovery/my-slots', {
      title: 'My Trial Slots | OTMS',
      slots,
      isPast,
    });
  } catch (err) {
    console.error('List my slots error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to load your trial slots.',
      redirect: '/dashboard',
    });
  }
};

// GET /discovery/trials/slots/new
exports.showCreateForm = (req, res) =>
  renderSlotForm(res, { slot: null, isEdit: false });

// POST /discovery/trials/slots  &  POST /api/discovery/trials/slots
exports.createSlot = async (req, res) => {
  try {
    const { error, values } = validateSlotInput(req.body);
    if (error) {
      if (wantsJson(req)) return res.status(400).json({ success: false, message: error });
      return renderSlotForm(res, { slot: req.body, isEdit: false, error, status: 400 });
    }

    const slot = await TrialSlot.create({
      ...values,
      tutorId: res.locals.currentUser.id,
      status: 'available',
    });

    return reply(req, res, {
      status: 201,
      message: 'Trial slot published.',
      redirect: `${BASE}/my-slots`,
      data: slot,
    });
  } catch (err) {
    console.error('Create trial slot error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Could not create the trial slot.',
      redirect: `${BASE}/my-slots`,
    });
  }
};

// Loads a slot owned by the current tutor, or sends a response and returns null.
const loadOwnSlot = async (req, res, options = {}) => {
  const slot = await TrialSlot.findByPk(req.params.id, options);
  if (!slot) {
    reply(req, res, {
      status: 404,
      ok: false,
      message: 'Trial slot not found.',
      redirect: `${BASE}/my-slots`,
    });
    return null;
  }
  if (slot.tutorId !== res.locals.currentUser.id) {
    reply(req, res, {
      status: 403,
      ok: false,
      message: 'You can only manage your own trial slots.',
      redirect: `${BASE}/my-slots`,
    });
    return null;
  }
  return slot;
};

// GET /discovery/trials/slots/:id/edit
exports.showEditForm = async (req, res) => {
  try {
    const slot = await loadOwnSlot(req, res);
    if (!slot) return undefined;
    if (slot.status !== 'available') {
      return reply(req, res, {
        status: 409,
        ok: false,
        message: 'A booked slot cannot be edited. Decline the booking first.',
        redirect: `${BASE}/my-slots`,
      });
    }
    return renderSlotForm(res, {
      slot: { ...slot.toJSON(), startTime: hhmm(slot.startTime), endTime: hhmm(slot.endTime) },
      isEdit: true,
    });
  } catch (err) {
    console.error('Show edit slot error:', err);
    return res.redirect(`${BASE}/my-slots`);
  }
};

// POST /discovery/trials/slots/:id/edit  &  PUT /api/discovery/trials/slots/:id
exports.updateSlot = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const slot = await loadOwnSlot(req, res, { transaction: t, lock: t.LOCK.UPDATE });
    if (!slot) {
      await t.rollback();
      return undefined;
    }
    if (slot.status !== 'available') {
      await t.rollback();
      return reply(req, res, {
        status: 409,
        ok: false,
        message: 'A booked slot cannot be edited. Decline the booking first.',
        redirect: `${BASE}/my-slots`,
      });
    }

    const { error, values } = validateSlotInput(req.body);
    if (error) {
      await t.rollback();
      if (wantsJson(req)) return res.status(400).json({ success: false, message: error });
      return renderSlotForm(res, {
        slot: { ...req.body, id: slot.id },
        isEdit: true,
        error,
        status: 400,
      });
    }

    await slot.update(values, { transaction: t });
    await t.commit();
    return reply(req, res, {
      message: 'Trial slot updated.',
      redirect: `${BASE}/my-slots`,
      data: slot,
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Update trial slot error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Could not update the trial slot.',
      redirect: `${BASE}/my-slots`,
    });
  }
};

// POST /discovery/trials/slots/:id/delete  &  DELETE /api/discovery/trials/slots/:id
exports.deleteSlot = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const slot = await loadOwnSlot(req, res, { transaction: t, lock: t.LOCK.UPDATE });
    if (!slot) {
      await t.rollback();
      return undefined;
    }
    if (slot.status !== 'available') {
      await t.rollback();
      return reply(req, res, {
        status: 409,
        ok: false,
        message: 'A booked slot cannot be removed. Decline the booking first.',
        redirect: `${BASE}/my-slots`,
      });
    }
    await slot.destroy({ transaction: t });
    await t.commit();
    return reply(req, res, {
      message: 'Trial slot removed.',
      redirect: `${BASE}/my-slots`,
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Delete trial slot error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Could not remove the trial slot.',
      redirect: `${BASE}/my-slots`,
    });
  }
};

/* ----------------------- student: booking (1.2) ----------------------- */

// POST /discovery/trials/slots/:id/book  &  POST /api/discovery/trials/slots/:id/book
exports.bookSlot = async (req, res) => {
  const t = await sequelize.transaction();
  const fail = async (status, message, extra) => {
    await t.rollback();
    return reply(req, res, { status, ok: false, message, redirect: BASE, extra });
  };
  try {
    const studentId = res.locals.currentUser.id;

    // Lock this student's row FIRST, before any other query. Two bookings by the same student
    // then run one after the other, and the second one sees the first one's booking when it
    // checks for overlaps. (A plain read before this lock would fix an older view of the data.)
    await User.findByPk(studentId, { attributes: ['id'], transaction: t, lock: t.LOCK.UPDATE });

    // Lock the slot row so two students cannot book it at the same time.
    const slot = await TrialSlot.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    const note = req.body.note
    if (!slot) return fail(404, 'Trial slot not found.');
    if (slot.tutorId === studentId) return fail(400, 'You cannot book your own trial slot.');
    if (slot.status !== 'available' || isPast(slot.date, slot.startTime)) {
      return fail(409, 'This trial slot is no longer available.');
    }
    if (note.length!=0 && (note.length<5 || note.length>200)){
      return fail(409, 'A note has to be between 5 and 200 characters.'
      )
    }

    // One trial slot per tutor (declined / cancelled bookings do not count).
    const existing = await TrialBooking.findOne({
      where: { studentId, tutorId: slot.tutorId, status: { [Op.in]: ACTIVE_STATUSES } },
      transaction: t,
    });
    if (existing) return fail(409, 'You have already booked a trial class with this tutor.');

    // Feature 4.2 (student side): the slot must not overlap this student's own trial classes or
    // scheduled classes (the student's row is already locked above).
    const clashes = await findStudentConflicts([studentId], slot.date, slot.startTime, slot.endTime, {
      transaction: t,
    });
    if (clashes.length > 0) {
      return fail(409, studentConflictMessage(clashes[0]), { conflicts: clashes });
    }

    const booking = await TrialBooking.create(
      {
        slotId: slot.id,
        studentId,
        tutorId: slot.tutorId,
        status: 'pending',
        activeKey: `${studentId}-${slot.tutorId}`,
        note: note,
      },
      { transaction: t }
    );
    slot.status = 'booked';
    await slot.save({ transaction: t });
    await t.commit();

    return reply(req, res, {
      status: 201,
      message: 'Trial class requested! The tutor will accept or decline it.',
      redirect: `${BASE}/my-bookings`,
      data: booking,
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    if (err.name === 'SequelizeUniqueConstraintError') {
      return reply(req, res, {
        status: 409,
        ok: false,
        message: 'You have already booked a trial class with this tutor.',
        redirect: BASE,
      });
    }
    console.error('Book trial slot error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Could not book the trial slot.',
      redirect: BASE,
    });
  }
};

// GET /discovery/trials/my-bookings
exports.listMyBookings = async (req, res) => {
  try {
    const bookings = await TrialBooking.findAll({
      where: { studentId: res.locals.currentUser.id },
      include: [
        { model: TrialSlot, as: 'slot' },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'area', 'qualification'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    if (wantsJson(req)) {
      return res.json({ success: true, data: bookings });
    }
    return res.render('discovery/my-bookings', {
      title: 'My Trial Classes | OTMS',
      bookings,
    });
  } catch (err) {
    console.error('List my bookings error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to load your trial bookings.',
      redirect: '/dashboard',
    });
  }
};

// Changes a booking's status inside a transaction.
//   allowedFrom : statuses the booking must currently be in
//   to          : new status
//   freeSlot    : put the slot back in the available list
//   actor       : 'student' (booking owner) or 'tutor' (slot owner)
const transition = ({ allowedFrom, to, freeSlot, actor, okMessage, badStateMessage, needsPastSlot }) =>
  async (req, res) => {
    const t = await sequelize.transaction();
    const redirect = actor === 'student' ? `${BASE}/my-bookings` : `${BASE}/requests`;
    const fail = async (status, message) => {
      await t.rollback();
      return reply(req, res, { status, ok: false, message, redirect });
    };
    try {
      const userId = res.locals.currentUser.id;
      const booking = await TrialBooking.findByPk(req.params.id, {
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!booking) return fail(404, 'Booking not found.');

      const ownerId = actor === 'student' ? booking.studentId : booking.tutorId;
      if (ownerId !== userId) return fail(403, 'You are not allowed to change this booking.');
      if (!allowedFrom.includes(booking.status)) return fail(409, badStateMessage);

      const slot = await TrialSlot.findByPk(booking.slotId, { transaction: t, lock: t.LOCK.UPDATE });
      if (needsPastSlot && slot && !isPast(slot.date, slot.startTime)) {
        return fail(409, 'You can mark a trial class completed only after it has started.');
      }

      booking.status = to;
      // Keep the one-per-tutor key only while the booking still counts.
      booking.activeKey = ACTIVE_STATUSES.includes(to)
        ? `${booking.studentId}-${booking.tutorId}`
        : null;
      await booking.save({ transaction: t });

      if (freeSlot && slot) {
        slot.status = 'available';
        await slot.save({ transaction: t });
      }
      await t.commit();

      return reply(req, res, { message: okMessage, redirect, data: booking });
    } catch (err) {
      await t.rollback().catch(() => {});
      console.error(`Trial booking ${to} error:`, err);
      return reply(req, res, {
        status: 500,
        ok: false,
        message: 'Could not update the booking.',
        redirect,
      });
    }
  };

// POST /discovery/trials/bookings/:id/cancel  (student)
exports.cancelBooking = transition({
  actor: 'student',
  allowedFrom: ['pending', 'accepted'],
  to: 'cancelled',
  freeSlot: true,
  okMessage: 'Trial booking cancelled. The slot is available again.',
  badStateMessage: 'Only pending or accepted bookings can be cancelled.',
});

// POST /discovery/trials/bookings/:id/accept  (tutor)
exports.acceptBooking = transition({
  actor: 'tutor',
  allowedFrom: ['pending'],
  to: 'accepted',
  freeSlot: false,
  okMessage: 'Trial booking accepted.',
  badStateMessage: 'Only pending bookings can be accepted.',
});

// POST /discovery/trials/bookings/:id/decline  (tutor)
exports.declineBooking = transition({
  actor: 'tutor',
  allowedFrom: ['pending'],
  to: 'declined',
  freeSlot: true,
  okMessage: 'Trial booking declined. The slot is available again.',
  badStateMessage: 'Only pending bookings can be declined.',
});

// POST /discovery/trials/bookings/:id/complete  (tutor)
exports.completeBooking = transition({
  actor: 'tutor',
  allowedFrom: ['accepted'],
  to: 'completed',
  freeSlot: false,
  needsPastSlot: true,
  okMessage: 'Trial class marked as completed.',
  badStateMessage: 'Only accepted bookings can be marked completed.',
});

// GET /discovery/trials/requests  (tutor)
exports.listRequests = async (req, res) => {
  try {
    const bookings = await TrialBooking.findAll({
      where: { tutorId: res.locals.currentUser.id },
      include: [
        { model: TrialSlot, as: 'slot' },
        { model: User, as: 'student', attributes: ['id', 'name', 'area'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    if (wantsJson(req)) {
      return res.json({ success: true, data: bookings });
    }
    return res.render('discovery/requests', {
      title: 'Trial Requests | OTMS',
      bookings,
      isPast,
    });
  } catch (err) {
    console.error('List trial requests error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to load trial requests.',
      redirect: '/dashboard',
    });
  }
};
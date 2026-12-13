const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  ActiveTuition,
  LiveClass,
  ClassAttendance,
  Homework,
  HomeworkSubmission,
  TuitionDue,
  TuitionPayment,
  ProgressReport,
} = require('../../../models');
const { wantsJson, reply, nameOf } = require('../helpers/classGroups');

const BASE = '/classes/progress';
const REMARKS_MAX = 2000;

/* ----------------------------- months ----------------------------- */

// "2026-12" for a date (local time, the same format Member 2 uses for dues)
const monthKey = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// The first moment of the month and the first moment of the next month
const monthRange = (month) => {
  const [year, m] = month.split('-').map(Number);
  return { start: new Date(year, m - 1, 1), end: new Date(year, m, 1) };
};

const monthLabel = (month) => monthRange(month).start.toLocaleString('en-GB', { month: 'long', year: 'numeric' });

const previousMonth = (month) => {
  const { start } = monthRange(month);
  return monthKey(new Date(start.getFullYear(), start.getMonth() - 1, 1));
};

// Feature 16.1: one report for every month of a tuition, from the month it started
// to this month (or to the month it ended). Newest first.
const monthsOf = (tuition) => {
  const last = tuition.status === 'ended' ? new Date(tuition.updatedAt) : new Date();
  const started = new Date(tuition.startedAt);
  const d = new Date(started.getFullYear(), started.getMonth(), 1);
  const months = [];
  while (d <= last) {
    months.push(monthKey(d));
    d.setMonth(d.getMonth() + 1);
  }
  return months.reverse();
};

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

const todayText = () => {
  const d = new Date();
  return `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ------------------------- the report numbers ------------------------- */

// Member 2 (Feature 7): the fee status of one month.
const feeStatus = async (tuition, month) => {
  const due = await TuitionDue.findOne({ where: { tuitionId: tuition.id, billingMonth: month } });
  if (due) {
    let { status } = due;
    // Member 2 marks dues "overdue" when their reminder job runs; a due date
    // that has already passed is overdue even before that.
    if (status === 'due' && due.dueDate < todayText()) status = 'overdue';
    return { status, amount: Number(due.amount), dueDate: due.dueDate, paidAt: due.paidAt };
  }
  const paid = await TuitionPayment.findOne({ where: { tuitionId: tuition.id, billingMonth: month, status: 'paid' } });
  if (paid) return { status: 'paid', amount: Number(paid.amount), dueDate: null, paidAt: paid.paidAt };
  return { status: 'no-bill', amount: Number(tuition.monthlyFee), dueDate: null, paidAt: null };
};

// Feature 16.1: everything in one month's report, calculated from the other tables.
const buildReport = async (tuition, month) => {
  const { start, end } = monthRange(month);
  const inMonth = { [Op.gte]: start, [Op.lt]: end };
  const now = new Date();

  // My Feature 14: online classes of this tuition that ended this month
  const classes = await LiveClass.findAll({
    where: { tuitionId: tuition.id, status: 'ended', createdAt: inMonth },
    include: [{ model: ClassAttendance, as: 'attendance', attributes: ['studentId'] }],
  });
  const attended = classes.filter((c) => c.attendance.some((a) => a.studentId === tuition.studentId)).length;

  // My Feature 15: homework due this month and the student's answers
  const homework = await Homework.findAll({
    where: { tuitionId: tuition.id, dueAt: inMonth },
    include: [{
      model: HomeworkSubmission,
      as: 'submissions',
      where: { studentId: tuition.studentId },
      required: false, // keep homework without an answer
      attributes: ['submittedAt', 'mark'],
    }],
    order: [['dueAt', 'ASC']],
  });
  const items = homework.map((hw) => {
    const s = hw.submissions[0];
    let status = 'pending'; // not sent, but the due time has not passed yet
    if (s) status = s.mark !== null ? 'graded' : 'submitted';
    else if (now > hw.dueAt) status = 'missing';
    return {
      id: hw.id,
      title: hw.title,
      dueAt: hw.dueAt,
      totalMarks: hw.totalMarks,
      status,
      isLate: Boolean(s && s.submittedAt > hw.dueAt),
      mark: s ? s.mark : null,
      percent: s && s.mark !== null ? percent(s.mark, hw.totalMarks) : null,
    };
  });
  const graded = items.filter((i) => i.percent !== null);

  return {
    month,
    label: monthLabel(month),
    isCurrentMonth: month === monthKey(now),
    classes: { held: classes.length, attended, rate: percent(attended, classes.length) },
    homework: {
      given: items.length,
      submitted: items.filter((i) => i.status === 'submitted' || i.status === 'graded').length,
      late: items.filter((i) => i.isLate).length,
      missing: items.filter((i) => i.status === 'missing').length,
      averagePercent: graded.length ? Math.round(graded.reduce((sum, i) => sum + i.percent, 0) / graded.length) : null,
      items,
    },
    fee: await feeStatus(tuition, month),
  };
};

// Up or down compared with last month: e.g. +10 means 10 percentage points better.
const change = (now, before) => (now === null || before === null ? null : now - before);

/* ---------------------------- loading ---------------------------- */

const loadTuition = (id) => ActiveTuition.findByPk(id, { include: [nameOf('tutor'), nameOf('student')] });

// The whole page: header, this month's report, last month's numbers, remarks, share link.
const reportPage = async (req, tuition, month, { isShared = false } = {}) => {
  const months = monthsOf(tuition);
  const current = await buildReport(tuition, month);
  const prev = previousMonth(month);
  const before = months.includes(prev) ? await buildReport(tuition, prev) : null;
  const saved = await ProgressReport.findOne({ where: { tuitionId: tuition.id, month } });
  const index = months.indexOf(month);

  return {
    tuition: {
      id: tuition.id,
      subject: tuition.subject,
      classLevel: tuition.classLevel,
      tutorName: tuition.tutor.name,
      studentName: tuition.student.name,
      monthlyFee: Number(tuition.monthlyFee),
      status: tuition.status,
    },
    ...current,
    trend: before
      ? {
        label: before.label,
        attendance: change(current.classes.rate, before.classes.rate),
        marks: change(current.homework.averagePercent, before.homework.averagePercent),
      }
      : null,
    newerMonth: index > 0 ? months[index - 1] : null,
    olderMonth: index < months.length - 1 ? months[index + 1] : null,
    remarks: saved ? saved.remarks : null,
    remarksAt: saved ? saved.remarksAt : null,
    // the guardian's link is shown only to the tutor and the student, never on the shared page
    shareUrl: !isShared && saved && saved.shareToken
      ? `${req.protocol}://${req.get('host')}${BASE}/shared/${saved.shareToken}`
      : null,
    isShared,
  };
};

// Loads the tuition and checks the month and that the user may see it.
// Returns { tuition } or { error: { status, message } }.
const openReport = async (req, res) => {
  const user = res.locals.currentUser;
  const tuition = await loadTuition(req.params.tuitionId);
  if (!tuition) return { error: { status: 404, message: 'Tuition not found.' } };
  if (user.id !== tuition.tutorId && user.id !== tuition.studentId) {
    return { error: { status: 403, message: 'Only the tutor and the student of this tuition can see its reports.' } };
  }
  if (!monthsOf(tuition).includes(req.params.month)) {
    return { error: { status: 404, message: 'There is no report for that month.' } };
  }
  return { tuition, user };
};

/* ------------------------------ pages ------------------------------ */

// GET /classes/progress - the user's tuitions and their monthly reports
exports.listReports = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const where = user.role === 'tutor' ? { tutorId: user.id } : { studentId: user.id };
    const tuitions = await ActiveTuition.findAll({
      where,
      include: [nameOf('tutor'), nameOf('student'), { model: ProgressReport, as: 'progressReports' }],
      order: [['startedAt', 'DESC']],
    });

    const list = tuitions.map((t) => ({
      id: t.id,
      subject: t.subject,
      classLevel: t.classLevel,
      tutorName: t.tutor.name,
      studentName: t.student.name,
      status: t.status,
      months: monthsOf(t).map((month) => {
        const saved = t.progressReports.find((r) => r.month === month);
        return {
          month,
          label: monthLabel(month),
          hasRemarks: Boolean(saved && saved.remarks),
          isShared: Boolean(saved && saved.shareToken),
        };
      }),
    }));

    if (wantsJson(req)) return res.json({ success: true, data: list });
    return res.render('classes/progress-list', { title: 'Progress Reports | OTMS', tuitions: list });
  } catch (err) {
    console.error('List progress reports error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load the reports.', redirect: '/dashboard' });
  }
};

// GET /classes/progress/:tuitionId/:month - one month's report (Feature 16.1)
exports.showReport = async (req, res) => {
  try {
    const { tuition, user, error } = await openReport(req, res);
    if (error) return reply(req, res, { ...error, ok: false, redirect: BASE });

    const report = await reportPage(req, tuition, req.params.month);
    report.isTutor = user.id === tuition.tutorId;
    report.isStudent = user.id === tuition.studentId;

    if (wantsJson(req)) return res.json({ success: true, data: report });
    return res.render('classes/progress-report', { title: `${tuition.subject} - ${report.label} | OTMS`, report });
  } catch (err) {
    console.error('Show progress report error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load the report.', redirect: BASE });
  }
};

// POST /classes/progress/:tuitionId/:month/remarks - the tutor's remarks (Feature 16.2)
exports.saveRemarks = async (req, res) => {
  const back = `${BASE}/${req.params.tuitionId}/${req.params.month}`;
  try {
    const { tuition, user, error } = await openReport(req, res);
    if (error) return reply(req, res, { ...error, ok: false, redirect: BASE });
    if (user.id !== tuition.tutorId) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the tutor can write remarks.', redirect: back });
    }

    const remarks = (req.body.remarks || '').trim();
    if (remarks.length > REMARKS_MAX) {
      return reply(req, res, { status: 400, ok: false, message: `Remarks can be at most ${REMARKS_MAX} characters.`, redirect: back });
    }

    // findOrCreate: the row is made the first time someone writes remarks or shares the month
    const [saved] = await ProgressReport.findOrCreate({ where: { tuitionId: tuition.id, month: req.params.month } });
    await saved.update({ remarks: remarks || null, remarksAt: remarks ? new Date() : null });
    return reply(req, res, {
      message: remarks ? 'Remarks saved.' : 'Remarks removed.',
      redirect: back,
      data: { month: saved.month, remarks: saved.remarks, remarksAt: saved.remarksAt },
    });
  } catch (err) {
    console.error('Save remarks error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not save the remarks.', redirect: back });
  }
};

// POST /classes/progress/:tuitionId/:month/share - the student makes a link for the guardian
exports.shareReport = async (req, res) => {
  const back = `${BASE}/${req.params.tuitionId}/${req.params.month}`;
  try {
    const { tuition, user, error } = await openReport(req, res);
    if (error) return reply(req, res, { ...error, ok: false, redirect: BASE });
    if (user.id !== tuition.studentId) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the student can share the report with a guardian.', redirect: back });
    }

    const [saved] = await ProgressReport.findOrCreate({ where: { tuitionId: tuition.id, month: req.params.month } });
    if (!saved.shareToken) {
      // 24 random bytes = 48 hex characters: impossible to guess
      await saved.update({ shareToken: crypto.randomBytes(24).toString('hex') });
    }
    const shareUrl = `${req.protocol}://${req.get('host')}${BASE}/shared/${saved.shareToken}`;
    return reply(req, res, {
      message: 'Guardian link ready. Copy it and send it to your guardian.',
      redirect: back,
      data: { shareUrl },
    });
  } catch (err) {
    console.error('Share report error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not make the link.', redirect: back });
  }
};

// POST /classes/progress/:tuitionId/:month/unshare - the old link stops working
exports.unshareReport = async (req, res) => {
  const back = `${BASE}/${req.params.tuitionId}/${req.params.month}`;
  try {
    const { tuition, user, error } = await openReport(req, res);
    if (error) return reply(req, res, { ...error, ok: false, redirect: BASE });
    if (user.id !== tuition.studentId) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the student can stop sharing the report.', redirect: back });
    }

    await ProgressReport.update(
      { shareToken: null },
      { where: { tuitionId: tuition.id, month: req.params.month } }
    );
    return reply(req, res, { message: 'Sharing stopped. The old link no longer works.', redirect: back });
  } catch (err) {
    console.error('Unshare report error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not stop sharing.', redirect: back });
  }
};

// GET /classes/progress/shared/:token - the guardian's view: no login, read only (Feature 16.2)
exports.showSharedReport = async (req, res) => {
  try {
    const saved = await ProgressReport.findOne({ where: { shareToken: req.params.token } });
    const tuition = saved ? await loadTuition(saved.tuitionId) : null;
    if (!saved || !tuition) {
      if (wantsJson(req)) return res.status(404).json({ success: false, message: 'This link is not valid any more.' });
      return res.status(404).render('common/404', { title: 'Report Not Found | OTMS' });
    }

    const report = await reportPage(req, tuition, saved.month, { isShared: true });
    report.isTutor = false;
    report.isStudent = false;
    // the guardian sees only the shared month, so no links to other months
    report.newerMonth = null;
    report.olderMonth = null;

    if (wantsJson(req)) return res.json({ success: true, data: report });
    return res.render('classes/progress-report', { title: `Progress Report - ${report.label} | OTMS`, report });
  } catch (err) {
    console.error('Show shared report error:', err);
    if (wantsJson(req)) return res.status(500).json({ success: false, message: 'Could not load the report.' });
    return res.status(500).render('common/error', { title: 'Server Error | OTMS', error: 'Could not load the report.' });
  }
};

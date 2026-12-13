const { Op } = require('sequelize');
const {
  ActiveTuition,
  TuitionDue,
  TuitionPayment,
  User,
} = require('../../../models');
const brevoService = require('../../../services/brevoService');

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const formatMonth = (date = new Date()) => {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

const formatDateOnly = (date = new Date()) => {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getDueDay = () => {
  const raw = Number(process.env.FEE_DUE_DAY || 10);
  if (!Number.isInteger(raw) || raw < 1) return 10;
  return Math.min(raw, 28);
};

/**
 * Computes the due date (YYYY-MM-DD) for a billing month.
 * If the tuition started inside this same month after the standard due day,
 * gives a 7-day grace window (capped at month end) so a new tuition is not born overdue.
 */
const computeDueDate = (billingMonth, startedAt) => {
  const [yearStr, monthStr] = billingMonth.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDayOfMonth = new Date(year, month, 0).getDate();
  let dueDay = Math.min(getDueDay(), lastDayOfMonth);

  if (startedAt) {
    const start = new Date(startedAt);
    const startMonth = formatMonth(start);
    if (startMonth === billingMonth && start.getDate() > dueDay) {
      dueDay = Math.min(lastDayOfMonth, start.getDate() + 7);
    }
  }

  return `${billingMonth}-${String(dueDay).padStart(2, '0')}`;
};

/**
 * Feature 7.1 & 7.2:
 * - Creates a monthly fee due for every active tuition for `targetMonth`.
 * - Reconciles any already-paid TuitionPayment rows.
 * - Marks unpaid dues as 'overdue' once `dueDate < todayStr`.
 * - Sends Brevo transactional emails once when a due is created and once when overdue.
 */
const syncMonthlyDues = async ({
  billingMonth = null,
  asOfDate = null,
  tuitionIds = null,
  sendEmails = true,
} = {}) => {
  const todayStr = asOfDate && DATE_REGEX.test(asOfDate) ? asOfDate : formatDateOnly(new Date());
  const targetMonth =
    billingMonth && MONTH_REGEX.test(billingMonth) ? billingMonth : todayStr.slice(0, 7);

  const summary = {
    billingMonth: targetMonth,
    asOfDate: todayStr,
    createdCount: 0,
    markedOverdueCount: 0,
    reconciledPaidCount: 0,
    emailsSent: 0,
    emailErrors: [],
  };

  const tuitionWhere = { status: 'active' };
  if (Array.isArray(tuitionIds)) {
    if (tuitionIds.length === 0) return summary;
    tuitionWhere.id = { [Op.in]: tuitionIds };
  }

  const activeTuitions = await ActiveTuition.findAll({
    where: tuitionWhere,
    include: [
      { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
      { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
    ],
  });

  for (const tuition of activeTuitions) {
    const startedMonth = formatMonth(tuition.startedAt || tuition.createdAt);
    if (startedMonth > targetMonth) {
      continue;
    }

    const paidPayment = await TuitionPayment.findOne({
      where: {
        tuitionId: tuition.id,
        billingMonth: targetMonth,
        status: 'paid',
      },
      order: [['paidAt', 'DESC']],
    });

    const dueDate = computeDueDate(targetMonth, tuition.startedAt || tuition.createdAt);
    let initialStatus = 'due';
    if (paidPayment) {
      initialStatus = 'paid';
    } else if (dueDate < todayStr) {
      initialStatus = 'overdue';
    }

    const [due, created] = await TuitionDue.findOrCreate({
      where: { tuitionId: tuition.id, billingMonth: targetMonth },
      defaults: {
        tuitionId: tuition.id,
        studentId: tuition.studentId,
        tutorId: tuition.tutorId,
        billingMonth: targetMonth,
        amount: Number(tuition.monthlyFee).toFixed(2),
        dueDate,
        status: initialStatus,
        paymentId: paidPayment ? paidPayment.id : null,
        paidAt: paidPayment ? paidPayment.paidAt || new Date() : null,
      },
    });

    if (created) {
      summary.createdCount += 1;
    } else if (paidPayment && due.status !== 'paid') {
      due.status = 'paid';
      due.paymentId = paidPayment.id;
      due.paidAt = paidPayment.paidAt || new Date();
      await due.save();
      summary.reconciledPaidCount += 1;
    }

    if (sendEmails && due.status === 'due' && !due.dueEmailSentAt) {
      const res = await brevoService.sendNewDueEmail({
        student: tuition.student,
        tutor: tuition.tutor,
        tuition,
        due,
      });
      if (res.success) {
        due.dueEmailSentAt = new Date();
        await due.save();
        summary.emailsSent += 1;
      } else if (res.error && !res.skipped) {
        summary.emailErrors.push(res.error);
      }
    }
  }

  // Mark any unpaid 'due' rows whose dueDate has passed as 'overdue'
  const overdueWhere = {
    status: 'due',
    dueDate: { [Op.lt]: todayStr },
  };
  if (Array.isArray(tuitionIds)) {
    overdueWhere.tuitionId = { [Op.in]: tuitionIds };
  }

  const candidateOverdueDues = await TuitionDue.findAll({
    where: overdueWhere,
    include: [
      { model: ActiveTuition, as: 'tuition' },
      { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
      { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
    ],
  });

  for (const due of candidateOverdueDues) {
    const paidPayment = await TuitionPayment.findOne({
      where: {
        tuitionId: due.tuitionId,
        billingMonth: due.billingMonth,
        status: 'paid',
      },
      order: [['paidAt', 'DESC']],
    });

    if (paidPayment) {
      due.status = 'paid';
      due.paymentId = paidPayment.id;
      due.paidAt = paidPayment.paidAt || new Date();
      await due.save();
      summary.reconciledPaidCount += 1;
      continue;
    }

    due.status = 'overdue';
    await due.save();
    summary.markedOverdueCount += 1;
  }

  // Send overdue reminder email once for any overdue due that has not received one
  if (sendEmails) {
    const unsentOverdueWhere = {
      status: 'overdue',
      overdueEmailSentAt: null,
    };
    if (Array.isArray(tuitionIds)) {
      unsentOverdueWhere.tuitionId = { [Op.in]: tuitionIds };
    }

    const unsentOverdueDues = await TuitionDue.findAll({
      where: unsentOverdueWhere,
      include: [
        { model: ActiveTuition, as: 'tuition' },
        { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
      ],
    });

    for (const due of unsentOverdueDues) {
      if (!due.tuition || !due.student) continue;
      const res = await brevoService.sendOverdueDueEmail({
        student: due.student,
        tutor: due.tutor,
        tuition: due.tuition,
        due,
      });
      if (res.success) {
        due.overdueEmailSentAt = new Date();
        await due.save();
        summary.emailsSent += 1;
      } else if (res.error && !res.skipped) {
        summary.emailErrors.push(res.error);
      }
    }
  }

  return summary;
};

/**
 * Ensures the current month's due exists for a single newly activated tuition.
 */
const ensureDueForTuition = async (tuitionId) => {
  return syncMonthlyDues({ tuitionIds: [tuitionId], sendEmails: true });
};

/**
 * Called by paymentController when a TuitionPayment is newly confirmed as 'paid'.
 * Marks the matching TuitionDue as paid (or creates one as paid) and emails the tutor.
 */
const markDuePaidFromPayment = async (payment) => {
  const tuition = await ActiveTuition.findByPk(payment.tuitionId, {
    include: [
      { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
      { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
    ],
  });

  if (!tuition) return { due: null, emailResult: null };

  const dueDate = computeDueDate(payment.billingMonth, tuition.startedAt || tuition.createdAt);
  const [due] = await TuitionDue.findOrCreate({
    where: { tuitionId: payment.tuitionId, billingMonth: payment.billingMonth },
    defaults: {
      tuitionId: payment.tuitionId,
      studentId: payment.studentId,
      tutorId: payment.tutorId,
      billingMonth: payment.billingMonth,
      amount: Number(payment.amount).toFixed(2),
      dueDate,
      status: 'paid',
      paymentId: payment.id,
      paidAt: payment.paidAt || new Date(),
    },
  });

  if (due.status !== 'paid' || due.paymentId !== payment.id) {
    due.status = 'paid';
    due.paymentId = payment.id;
    due.paidAt = payment.paidAt || new Date();
    await due.save();
  }

  let emailResult = null;
  if (!due.tutorPaidEmailSentAt && tuition.tutor) {
    emailResult = await brevoService.sendPaymentReceivedEmail({
      tutor: tuition.tutor,
      student: tuition.student,
      tuition,
      payment,
    });
    if (emailResult.success) {
      due.tutorPaidEmailSentAt = new Date();
      await due.save();
    }
  }

  return { due, emailResult };
};

/**
 * Feature 7.3: Builds a tutor's monthly earnings summary with paid, due, and overdue
 * amounts broken down for each tuition.
 */
const buildTutorEarningsSummary = async (tutorId, selectedMonth) => {
  const dueWhere = { tutorId };
  if (selectedMonth && MONTH_REGEX.test(selectedMonth)) {
    dueWhere.billingMonth = selectedMonth;
  }

  const dues = await TuitionDue.findAll({
    where: dueWhere,
    include: [
      {
        model: ActiveTuition,
        as: 'tuition',
        attributes: ['id', 'subject', 'classLevel', 'daysPerWeek', 'monthlyFee', 'status'],
      },
      { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
      { model: TuitionPayment, as: 'payment', attributes: ['id', 'tranId', 'paidAt'] },
    ],
    order: [
      ['billingMonth', 'DESC'],
      ['dueDate', 'ASC'],
    ],
  });

  const byTuitionMap = new Map();
  const totals = {
    paidAmount: 0,
    dueAmount: 0,
    overdueAmount: 0,
    expectedAmount: 0,
    paidCount: 0,
    dueCount: 0,
    overdueCount: 0,
  };

  for (const due of dues) {
    const amount = Number(due.amount);
    const key = due.tuitionId;

    if (!byTuitionMap.has(key)) {
      byTuitionMap.set(key, {
        tuitionId: due.tuitionId,
        subject: due.tuition ? due.tuition.subject : 'Tuition',
        classLevel: due.tuition ? due.tuition.classLevel : '',
        daysPerWeek: due.tuition ? due.tuition.daysPerWeek : null,
        currentMonthlyFee: due.tuition ? Number(due.tuition.monthlyFee) : amount,
        tuitionStatus: due.tuition ? due.tuition.status : 'active',
        studentName: due.student ? due.student.name : 'Student',
        paidAmount: 0,
        dueAmount: 0,
        overdueAmount: 0,
        expectedAmount: 0,
        dues: [],
      });
    }

    const row = byTuitionMap.get(key);
    row.dues.push(due);
    row.expectedAmount += amount;
    totals.expectedAmount += amount;

    if (due.status === 'paid') {
      row.paidAmount += amount;
      totals.paidAmount += amount;
      totals.paidCount += 1;
    } else if (due.status === 'overdue') {
      row.overdueAmount += amount;
      totals.overdueAmount += amount;
      totals.overdueCount += 1;
    } else {
      row.dueAmount += amount;
      totals.dueAmount += amount;
      totals.dueCount += 1;
    }
  }

  return {
    perTuition: Array.from(byTuitionMap.values()),
    totals,
    dues,
  };
};

module.exports = {
  MONTH_REGEX,
  DATE_REGEX,
  formatMonth,
  formatDateOnly,
  getDueDay,
  computeDueDate,
  syncMonthlyDues,
  ensureDueForTuition,
  markDuePaidFromPayment,
  buildTutorEarningsSummary,
};

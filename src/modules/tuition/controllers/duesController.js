const { ActiveTuition, TuitionDue, TuitionPayment, User } = require('../../../models');
const brevoService = require('../../../services/brevoService');
const {
  MONTH_REGEX,
  DATE_REGEX,
  formatMonth,
  syncMonthlyDues,
  buildTutorEarningsSummary,
} = require('../helpers/duesHelper');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

// GET /tuitions/dues & GET /api/tuitions/dues (Student & Tutor)
exports.listDues = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const ownerField = user.role === 'tutor' ? 'tutorId' : 'studentId';

    // Keep dues & overdue status fresh automatically (important for both local & Vercel)
    const userTuitions = await ActiveTuition.findAll({
      where: { [ownerField]: user.id },
      attributes: ['id'],
    });
    const tuitionIds = userTuitions.map((t) => t.id);
    if (tuitionIds.length > 0) {
      await syncMonthlyDues({ tuitionIds, sendEmails: true });
    }

    const where = { [ownerField]: user.id };
    if (req.query.month && MONTH_REGEX.test(req.query.month)) {
      where.billingMonth = req.query.month;
    }
    if (req.query.status && ['due', 'overdue', 'paid'].includes(req.query.status)) {
      where.status = req.query.status;
    }
    if (req.query.tuitionId && Number.isInteger(Number(req.query.tuitionId))) {
      where.tuitionId = Number(req.query.tuitionId);
    }

    const dues = await TuitionDue.findAll({
      where,
      include: [
        {
          model: ActiveTuition,
          as: 'tuition',
          attributes: ['id', 'subject', 'classLevel', 'monthlyFee', 'status'],
        },
        { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
        { model: TuitionPayment, as: 'payment', attributes: ['id', 'tranId', 'paidAt'] },
      ],
      order: [
        ['billingMonth', 'DESC'],
        ['dueDate', 'ASC'],
      ],
    });

    const summary = dues.reduce(
      (acc, d) => {
        const amt = Number(d.amount);
        if (d.status === 'paid') {
          acc.paidAmount += amt;
          acc.paidCount += 1;
        } else if (d.status === 'overdue') {
          acc.overdueAmount += amt;
          acc.overdueCount += 1;
        } else {
          acc.dueAmount += amt;
          acc.dueCount += 1;
        }
        return acc;
      },
      { paidAmount: 0, dueAmount: 0, overdueAmount: 0, paidCount: 0, dueCount: 0, overdueCount: 0 }
    );

    if (wantsJson(req)) {
      return res.json({ success: true, data: dues, summary });
    }

    return res.render('tuition/dues', {
      title: 'Monthly Dues & Email Reminders | OTMS',
      dues,
      summary,
      filters: {
        month: req.query.month || '',
        status: req.query.status || '',
        tuitionId: req.query.tuitionId || '',
      },
      currentMonth: formatMonth(new Date()),
    });
  } catch (err) {
    console.error('List dues error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to load monthly dues.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load monthly dues.' };
    return res.redirect('/tuitions/active');
  }
};

// POST /tuitions/dues/sync & POST /api/tuitions/dues/sync
// Generates monthly dues for active tuitions and marks past-due unpaid dues as overdue.
exports.triggerDueSync = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const billingMonth = req.body.billingMonth?.trim() || null;
    const asOfDate = req.body.asOfDate?.trim() || null;

    if (billingMonth && !MONTH_REGEX.test(billingMonth)) {
      const msg = 'Invalid billingMonth format. Expected YYYY-MM.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'danger', message: msg };
      return res.redirect('/tuitions/dues');
    }

    if (asOfDate && !DATE_REGEX.test(asOfDate)) {
      const msg = 'Invalid asOfDate format. Expected YYYY-MM-DD.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'danger', message: msg };
      return res.redirect('/tuitions/dues');
    }

    let tuitionIds = null;
    if (user.role !== 'admin') {
      const ownerField = user.role === 'tutor' ? 'tutorId' : 'studentId';
      const userTuitions = await ActiveTuition.findAll({
        where: { [ownerField]: user.id },
        attributes: ['id'],
      });
      tuitionIds = userTuitions.map((t) => t.id);

      // Students can refresh current dues but only tutors/admins can pass custom month/asOfDate simulation
      if (user.role === 'student' && (billingMonth || asOfDate)) {
        const msg = 'Only tutors or admins can run a custom month/date due sync.';
        if (wantsJson(req)) {
          return res.status(403).json({ success: false, message: msg });
        }
        req.session.flash = { type: 'warning', message: msg };
        return res.redirect('/tuitions/dues');
      }
    }

    const result = await syncMonthlyDues({
      billingMonth,
      asOfDate,
      tuitionIds,
      sendEmails: true,
    });

    const msg = `Synced ${result.billingMonth}: ${result.createdCount} new due(s), ${result.markedOverdueCount} marked overdue, ${result.emailsSent} email(s) sent via Brevo.`;
    if (wantsJson(req)) {
      return res.json({ success: true, message: msg, data: result });
    }

    req.session.flash = {
      type: result.emailErrors.length > 0 ? 'warning' : 'success',
      message:
        result.emailErrors.length > 0
          ? `${msg} Email warning: ${result.emailErrors[0]}`
          : msg,
    };
    return res.redirect('/tuitions/dues');
  } catch (err) {
    console.error('Trigger due sync error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to sync monthly dues.' });
    }
    req.session.flash = { type: 'danger', message: 'Failed to sync monthly dues.' };
    return res.redirect('/tuitions/dues');
  }
};

// POST /tuitions/dues/:dueId/remind & POST /api/tuitions/dues/:dueId/remind (Tutor sends reminder email)
exports.sendReminder = async (req, res) => {
  try {
    const tutor = res.locals.currentUser;
    const due = await TuitionDue.findByPk(req.params.dueId, {
      include: [
        { model: ActiveTuition, as: 'tuition' },
        { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
      ],
    });

    if (!due || due.tutorId !== tutor.id) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Monthly due not found.' });
      }
      req.session.flash = { type: 'danger', message: 'Monthly due not found.' };
      return res.redirect('/tuitions/dues');
    }

    if (due.status === 'paid') {
      const msg = 'This monthly due has already been paid.';
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'info', message: msg };
      return res.redirect('/tuitions/dues');
    }

    const emailRes =
      due.status === 'overdue'
        ? await brevoService.sendOverdueDueEmail({
            student: due.student,
            tutor: due.tutor,
            tuition: due.tuition,
            due,
          })
        : await brevoService.sendNewDueEmail({
            student: due.student,
            tutor: due.tutor,
            tuition: due.tuition,
            due,
          });

    if (!emailRes.success) {
      const msg = `Could not send Brevo reminder: ${emailRes.error || 'Unknown error'}`;
      if (wantsJson(req)) {
        return res.status(502).json({ success: false, message: msg });
      }
      req.session.flash = { type: 'warning', message: msg };
      return res.redirect('/tuitions/dues');
    }

    if (due.status === 'overdue') {
      due.overdueEmailSentAt = new Date();
    } else {
      due.dueEmailSentAt = new Date();
    }
    await due.save();

    const msg = `Reminder email sent to ${due.student.email} via Brevo.`;
    if (wantsJson(req)) {
      return res.json({ success: true, message: msg, data: { due, messageId: emailRes.messageId } });
    }
    req.session.flash = { type: 'success', message: msg };
    return res.redirect('/tuitions/dues');
  } catch (err) {
    console.error('Send reminder error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to send reminder email.' });
    }
    req.session.flash = { type: 'danger', message: 'Failed to send reminder email.' };
    return res.redirect('/tuitions/dues');
  }
};

// GET /tuitions/earnings & GET /api/tuitions/earnings (Tutor Monthly Earnings Summary - Feature 7.3)
exports.showEarningsSummary = async (req, res) => {
  try {
    const tutor = res.locals.currentUser;
    const rawMonth = req.query.month;
    const selectedMonth =
      rawMonth === 'all'
        ? 'all'
        : rawMonth && MONTH_REGEX.test(rawMonth)
        ? rawMonth
        : formatMonth(new Date());

    // Ensure dues for tutor's active tuitions are synced before summarizing
    const tutorTuitions = await ActiveTuition.findAll({
      where: { tutorId: tutor.id },
      attributes: ['id'],
    });
    const tuitionIds = tutorTuitions.map((t) => t.id);
    if (tuitionIds.length > 0) {
      await syncMonthlyDues({
        billingMonth: selectedMonth === 'all' ? null : selectedMonth,
        tuitionIds,
        sendEmails: true,
      });
    }

    const summaryData = await buildTutorEarningsSummary(
      tutor.id,
      selectedMonth === 'all' ? null : selectedMonth
    );

    if (wantsJson(req)) {
      return res.json({
        success: true,
        selectedMonth,
        totals: summaryData.totals,
        tuitions: summaryData.perTuition,
      });
    }

    return res.render('tuition/earnings', {
      title: 'Monthly Earnings Summary | OTMS',
      selectedMonth,
      currentMonth: formatMonth(new Date()),
      perTuition: summaryData.perTuition,
      totals: summaryData.totals,
    });
  } catch (err) {
    console.error('Earnings summary error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to load earnings summary.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load monthly earnings summary.' };
    return res.redirect('/tuitions/active');
  }
};

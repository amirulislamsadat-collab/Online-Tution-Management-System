const { Report } = require('../../../models');
const {
  HIDE_THRESHOLD,
  REASONS,
  MAX_DETAILS,
  reasonLabel,
  targetLabel,
  safeReturnTo,
  resolveTarget,
  syncHiddenState,
  getOwnerReportSummary,
} = require('../helpers/moderation');

const BASE = '/reports';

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

const validateReport = ({ reason, details }) => {
  if (!Object.prototype.hasOwnProperty.call(REASONS, reason)) {
    return { error: 'Please choose a reason for the report.' };
  }
  const text = typeof details === 'string' ? details.trim() : '';
  if (text.length > MAX_DETAILS) {
    return { error: `Details are too long (max ${MAX_DETAILS} characters).` };
  }
  if (reason === 'other' && text.length < 5) {
    return { error: 'Please describe the problem when you choose "Something else".' };
  }
  return { reason, details: text || null };
};

const renderForm = (res, { target, returnTo, values = {}, error = null, status = 200 }) =>
  res.status(status).render('trust/report-form', {
    title: 'Report Content | OTMS',
    target,
    typeLabel: targetLabel(target.type),
    reasons: REASONS,
    maxDetails: MAX_DETAILS,
    threshold: HIDE_THRESHOLD,
    returnTo,
    values,
    error,
  });

/* --------------------- Feature 11.1: report form --------------------- */

// GET /reports/new?type=review|tutor|message&id=<id>&returnTo=<path>
exports.showReportForm = async (req, res) => {
  const me = res.locals.currentUser;
  const fallback = req.get('Referer') && !req.get('Referer').includes('/reports') ? req.get('Referer') : '/dashboard';
  try {
    const { target, error } = await resolveTarget(req.query.type, req.query.id, me);
    const returnTo = safeReturnTo(req.query.returnTo, target ? target.link : '/dashboard');
    if (error) return reply(req, res, { status: error.status, ok: false, message: error.message, redirect: fallback });

    const already = await Report.findOne({
      where: { reporterId: me.id, targetType: target.type, targetId: target.id },
    });
    if (already) {
      return reply(req, res, {
        status: 409,
        ok: false,
        message: `You already reported this ${targetLabel(target.type).toLowerCase()} on ${new Date(
          already.createdAt
        ).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`,
        redirect: returnTo,
      });
    }

    if (wantsJson(req)) {
      return res.json({
        success: true,
        data: { target, reasons: REASONS, maxDetails: MAX_DETAILS, hideThreshold: HIDE_THRESHOLD },
      });
    }
    return renderForm(res, { target, returnTo });
  } catch (err) {
    console.error('Report form error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open the report form.', redirect: fallback });
  }
};

// POST /reports  &  POST /api/reports   { targetType, targetId, reason, details, returnTo }
exports.createReport = async (req, res) => {
  const me = res.locals.currentUser;
  const targetType = req.body.targetType || req.body.type;
  const targetId = req.body.targetId || req.body.id;
  let returnTo = safeReturnTo(req.body.returnTo, '/dashboard');
  try {
    const { target, error } = await resolveTarget(targetType, targetId, me);
    if (target) returnTo = safeReturnTo(req.body.returnTo, target.link);
    if (error) return reply(req, res, { status: error.status, ok: false, message: error.message, redirect: returnTo });

    const { error: invalid, reason, details } = validateReport(req.body);
    if (invalid) {
      if (wantsJson(req)) return res.status(400).json({ success: false, message: invalid });
      return renderForm(res, { target, returnTo, values: req.body, error: invalid, status: 400 });
    }

    try {
      await Report.create({
        reporterId: me.id,
        targetType: target.type,
        targetId: target.id,
        ownerId: target.ownerId,
        reason,
        details,
      });
    } catch (err) {
      // 11.1: once per user for the same item (enforced by a unique index).
      if (err.name === 'SequelizeUniqueConstraintError') {
        return reply(req, res, {
          status: 409,
          ok: false,
          message: `You have already reported this ${targetLabel(target.type).toLowerCase()}.`,
          redirect: returnTo,
        });
      }
      throw err;
    }

    // 11.2: hide the item automatically at three reports from different users.
    const { reportCount, hidden } = await syncHiddenState(target.type, target.id, target.ownerId);

    return reply(req, res, {
      status: 201,
      message: hidden
        ? `Thank you. The ${targetLabel(target.type).toLowerCase()} has been reported by several users and is now hidden.`
        : `Thank you. Your report about this ${targetLabel(target.type).toLowerCase()} was sent.`,
      redirect: returnTo,
      data: {
        targetType: target.type,
        targetId: target.id,
        reason,
        reasonLabel: reasonLabel(reason),
        reportCount,
        hidden,
        hideThreshold: HIDE_THRESHOLD,
      },
    });
  } catch (err) {
    console.error('Create report error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not send the report.', redirect: returnTo });
  }
};

/* ------------------- reports I have made (11.1) ------------------- */

// GET /reports/mine  &  GET /api/reports/mine
exports.listMyReports = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const reports = await Report.findAll({ where: { reporterId: me.id }, order: [['createdAt', 'DESC']] });
    const items = reports.map((r) => ({
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      typeLabel: targetLabel(r.targetType),
      reason: r.reason,
      reasonLabel: reasonLabel(r.reason),
      details: r.details,
      createdAt: r.createdAt,
    }));
    if (wantsJson(req)) return res.json({ success: true, data: items });
    return res.render('trust/my-reports', { title: 'My Reports | OTMS', reports: items });
  } catch (err) {
    console.error('List my reports error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load your reports.', redirect: '/dashboard' });
  }
};

/* -------------- reports about my content (Feature 11.2) -------------- */

// GET /reports/about-me  &  GET /api/reports/about-me
// The owner sees which of their items were reported, whether each is hidden, and the reasons.
exports.listReportsAboutMe = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    const items = await getOwnerReportSummary(me.id);
    const hiddenCount = items.filter((i) => i.hidden).length;
    if (wantsJson(req)) {
      return res.json({ success: true, data: { hideThreshold: HIDE_THRESHOLD, hiddenCount, items } });
    }
    return res.render('trust/reported-content', {
      title: 'Reports About My Content | OTMS',
      items,
      hiddenCount,
      threshold: HIDE_THRESHOLD,
    });
  } catch (err) {
    console.error('Reports about me error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Failed to load reports about your content.', redirect: '/dashboard' });
  }
};

const { Op } = require('sequelize');
const {
  sequelize,
  ActiveTuition,
  TuitionChangeRequest,
  User,
} = require('../../../models');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

const reply = (req, res, { status = 200, ok = true, message, redirect, data }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  const type =
    ok ? 'success' : status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning';
  req.session.flash = { type, message };
  return res.redirect(redirect);
};

const normalizeRequestType = (raw) => {
  const val = String(raw || '').trim().toLowerCase();
  if (['change', 'fee_change', 'days_change', 'terms_change'].includes(val)) return 'change';
  if (['end', 'end_tuition'].includes(val)) return 'end';
  return null;
};

// GET /tuitions/requests & GET /api/tuitions/requests
// Lists all requests involving the current user (history + pending incoming/outgoing).
exports.listRequests = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const where = {
      [Op.or]: [{ requesterId: user.id }, { responderId: user.id }],
    };

    if (req.query.tuitionId && Number.isInteger(Number(req.query.tuitionId))) {
      where.tuitionId = Number(req.query.tuitionId);
    }
    if (
      req.query.status &&
      ['pending', 'approved', 'rejected', 'cancelled'].includes(req.query.status)
    ) {
      where.status = req.query.status;
    }

    const [requests, activeTuitions] = await Promise.all([
      TuitionChangeRequest.findAll({
        where,
        include: [
          {
            model: ActiveTuition,
            as: 'tuition',
            attributes: ['id', 'subject', 'classLevel', 'daysPerWeek', 'monthlyFee', 'status'],
          },
          { model: User, as: 'requester', attributes: ['id', 'name', 'role'] },
          { model: User, as: 'responder', attributes: ['id', 'name', 'role'] },
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
      }),
      ActiveTuition.findAll({
        where: {
          [user.role === 'tutor' ? 'tutorId' : 'studentId']: user.id,
          status: 'active',
        },
        include: [
          { model: User, as: 'student', attributes: ['id', 'name'] },
          { model: User, as: 'tutor', attributes: ['id', 'name'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
    ]);

    const incomingPending = requests.filter(
      (r) => r.status === 'pending' && r.responderId === user.id
    );
    const outgoingPending = requests.filter(
      (r) => r.status === 'pending' && r.requesterId === user.id
    );

    if (wantsJson(req)) {
      return res.json({
        success: true,
        data: requests,
        counts: {
          total: requests.length,
          incomingPending: incomingPending.length,
          outgoingPending: outgoingPending.length,
        },
      });
    }

    return res.render('tuition/change-requests', {
      title: 'Tuition Change & End Requests | OTMS',
      requests,
      incomingPending,
      outgoingPending,
      activeTuitions,
      filters: {
        tuitionId: req.query.tuitionId || '',
        status: req.query.status || '',
      },
    });
  } catch (err) {
    console.error('List change requests error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Could not load tuition change requests.',
      redirect: '/tuitions/active',
    });
  }
};

// GET /tuitions/requests/new/:tuitionId (Web form to request a change or end a tuition)
exports.showRequestForm = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const tuition = await ActiveTuition.findByPk(req.params.tuitionId, {
      include: [
        { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
      ],
    });

    if (!tuition || (tuition.studentId !== user.id && tuition.tutorId !== user.id)) {
      req.session.flash = { type: 'danger', message: 'Tuition not found.' };
      return res.redirect('/tuitions/active');
    }

    const history = await TuitionChangeRequest.findAll({
      where: { tuitionId: tuition.id },
      include: [
        { model: User, as: 'requester', attributes: ['id', 'name', 'role'] },
        { model: User, as: 'responder', attributes: ['id', 'name', 'role'] },
      ],
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
    });

    const pendingRequest = history.find((r) => r.status === 'pending') || null;

    return res.render('tuition/request-form', {
      title: 'Request Tuition Change or End | OTMS',
      tuition,
      history,
      pendingRequest,
    });
  } catch (err) {
    console.error('Show request form error:', err);
    req.session.flash = { type: 'danger', message: 'Could not load request form.' };
    return res.redirect('/tuitions/active');
  }
};

// POST /tuitions/requests & POST /tuitions/requests/:tuitionId (+ /api/tuitions/requests...)
exports.createRequest = async (req, res) => {
  const tuitionId = Number(req.params.tuitionId || req.body.tuitionId);
  const fallbackRedirect = Number.isInteger(tuitionId) && tuitionId > 0
    ? `/tuitions/requests/new/${tuitionId}`
    : '/tuitions/requests';

  if (!Number.isInteger(tuitionId) || tuitionId <= 0) {
    return reply(req, res, {
      status: 400,
      ok: false,
      message: 'Valid tuitionId is required.',
      redirect: '/tuitions/active',
    });
  }

  const requestType = normalizeRequestType(req.body.requestType);
  if (!requestType) {
    return reply(req, res, {
      status: 400,
      ok: false,
      message: 'requestType must be "change" or "end".',
      redirect: fallbackRedirect,
    });
  }

  const reason = req.body.reason?.trim() || '';
  if (reason.length < 3 || reason.length > 1000) {
    return reply(req, res, {
      status: 400,
      ok: false,
      message: 'Please provide a reason between 3 and 1000 characters.',
      redirect: fallbackRedirect,
    });
  }

  const t = await sequelize.transaction();
  try {
    const user = res.locals.currentUser;
    const tuition = await ActiveTuition.findByPk(tuitionId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!tuition || (tuition.studentId !== user.id && tuition.tutorId !== user.id)) {
      await t.rollback();
      return reply(req, res, {
        status: 404,
        ok: false,
        message: 'Tuition not found.',
        redirect: '/tuitions/active',
      });
    }

    if (tuition.status !== 'active') {
      await t.rollback();
      return reply(req, res, {
        status: 400,
        ok: false,
        message: 'Cannot submit a change or end request for an already ended tuition.',
        redirect: '/tuitions/requests',
      });
    }

    const existingPending = await TuitionChangeRequest.findOne({
      where: { tuitionId: tuition.id, status: 'pending' },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (existingPending) {
      await t.rollback();
      return reply(req, res, {
        status: 409,
        ok: false,
        message: 'There is already a pending request for this tuition. Resolve or cancel it first.',
        redirect: fallbackRedirect,
      });
    }

    let proposedMonthlyFee = null;
    let proposedDaysPerWeek = null;

    if (requestType === 'change') {
      const rawFee = req.body.proposedMonthlyFee;
      const rawDays = req.body.proposedDaysPerWeek;

      if (rawFee !== undefined && rawFee !== null && String(rawFee).trim() !== '') {
        const feeNum = Number(rawFee);
        if (!Number.isFinite(feeNum) || feeNum < 0) {
          await t.rollback();
          return reply(req, res, {
            status: 400,
            ok: false,
            message: 'Proposed monthly fee must be a valid non-negative number.',
            redirect: fallbackRedirect,
          });
        }
        if (Math.abs(feeNum - Number(tuition.monthlyFee)) > 0.001) {
          proposedMonthlyFee = feeNum.toFixed(2);
        }
      }

      if (rawDays !== undefined && rawDays !== null && String(rawDays).trim() !== '') {
        const daysNum = Number(rawDays);
        if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 7) {
          await t.rollback();
          return reply(req, res, {
            status: 400,
            ok: false,
            message: 'Proposed days per week must be a whole number between 1 and 7.',
            redirect: fallbackRedirect,
          });
        }
        if (daysNum !== tuition.daysPerWeek) {
          proposedDaysPerWeek = daysNum;
        }
      }

      if (proposedMonthlyFee === null && proposedDaysPerWeek === null) {
        await t.rollback();
        return reply(req, res, {
          status: 400,
          ok: false,
          message: 'Please propose a new monthly fee or days per week that differs from the current terms.',
          redirect: fallbackRedirect,
        });
      }
    }

    const requesterRole = user.id === tuition.studentId ? 'student' : 'tutor';
    const responderId = requesterRole === 'student' ? tuition.tutorId : tuition.studentId;

    const request = await TuitionChangeRequest.create(
      {
        tuitionId: tuition.id,
        requesterId: user.id,
        responderId,
        requesterRole,
        requestType,
        previousMonthlyFee: tuition.monthlyFee,
        previousDaysPerWeek: tuition.daysPerWeek,
        proposedMonthlyFee,
        proposedDaysPerWeek,
        reason,
        status: 'pending',
      },
      { transaction: t }
    );

    await t.commit();

    return reply(req, res, {
      status: 201,
      ok: true,
      message:
        requestType === 'end'
          ? 'End-tuition request submitted. Waiting for the other side to approve.'
          : 'Tuition change request submitted. Changes apply once the other side approves.',
      redirect: `/tuitions/requests?tuitionId=${tuition.id}`,
      data: request,
    });
  } catch (err) {
    await t.rollback();
    console.error('Create change request error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to submit request.',
      redirect: fallbackRedirect,
    });
  }
};

// POST /tuitions/requests/:requestId/approve & POST /api/tuitions/requests/:requestId/approve
exports.approveRequest = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const user = res.locals.currentUser;
    const request = await TuitionChangeRequest.findByPk(req.params.requestId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!request) {
      await t.rollback();
      return reply(req, res, {
        status: 404,
        ok: false,
        message: 'Change request not found.',
        redirect: '/tuitions/requests',
      });
    }

    if (request.responderId !== user.id) {
      await t.rollback();
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the other side of the tuition can approve this request.',
        redirect: '/tuitions/requests',
      });
    }

    if (request.status !== 'pending') {
      await t.rollback();
      return reply(req, res, {
        status: 400,
        ok: false,
        message: `This request has already been ${request.status}.`,
        redirect: '/tuitions/requests',
      });
    }

    const tuition = await ActiveTuition.findByPk(request.tuitionId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!tuition || tuition.status !== 'active') {
      await t.rollback();
      return reply(req, res, {
        status: 400,
        ok: false,
        message: 'This tuition is no longer active.',
        redirect: '/tuitions/requests',
      });
    }

    // Apply approved change to ActiveTuition (8.2: new fee is used for future dues)
    if (request.requestType === 'change') {
      if (request.proposedMonthlyFee !== null) {
        tuition.monthlyFee = request.proposedMonthlyFee;
      }
      if (request.proposedDaysPerWeek !== null) {
        tuition.daysPerWeek = request.proposedDaysPerWeek;
      }
    } else if (request.requestType === 'end') {
      tuition.status = 'ended';
    }
    await tuition.save({ transaction: t });

    const now = new Date();
    request.status = 'approved';
    request.responseNote = req.body.responseNote?.trim() || null;
    request.respondedAt = now;
    request.appliedAt = now;
    await request.save({ transaction: t });

    await t.commit();

    const message =
      request.requestType === 'end'
        ? 'Request approved. The tuition has been marked as ended.'
        : 'Request approved and applied! Any new fee will be used for future monthly dues.';

    return reply(req, res, {
      status: 200,
      ok: true,
      message,
      redirect: '/tuitions/requests',
      data: { request, tuition },
    });
  } catch (err) {
    await t.rollback();
    console.error('Approve change request error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to approve request.',
      redirect: '/tuitions/requests',
    });
  }
};

// POST /tuitions/requests/:requestId/reject & POST /api/tuitions/requests/:requestId/reject
exports.rejectRequest = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const user = res.locals.currentUser;
    const request = await TuitionChangeRequest.findByPk(req.params.requestId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!request) {
      await t.rollback();
      return reply(req, res, {
        status: 404,
        ok: false,
        message: 'Change request not found.',
        redirect: '/tuitions/requests',
      });
    }

    if (request.responderId !== user.id) {
      await t.rollback();
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the other side of the tuition can reject this request.',
        redirect: '/tuitions/requests',
      });
    }

    if (request.status !== 'pending') {
      await t.rollback();
      return reply(req, res, {
        status: 400,
        ok: false,
        message: `This request has already been ${request.status}.`,
        redirect: '/tuitions/requests',
      });
    }

    request.status = 'rejected';
    request.responseNote = req.body.responseNote?.trim() || null;
    request.respondedAt = new Date();
    await request.save({ transaction: t });

    await t.commit();

    return reply(req, res, {
      status: 200,
      ok: true,
      message: 'Request rejected. Tuition terms remain unchanged.',
      redirect: '/tuitions/requests',
      data: request,
    });
  } catch (err) {
    await t.rollback();
    console.error('Reject change request error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to reject request.',
      redirect: '/tuitions/requests',
    });
  }
};

// POST /tuitions/requests/:requestId/cancel & POST /api/tuitions/requests/:requestId/cancel
exports.cancelRequest = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const user = res.locals.currentUser;
    const request = await TuitionChangeRequest.findByPk(req.params.requestId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!request) {
      await t.rollback();
      return reply(req, res, {
        status: 404,
        ok: false,
        message: 'Change request not found.',
        redirect: '/tuitions/requests',
      });
    }

    if (request.requesterId !== user.id) {
      await t.rollback();
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the requester can cancel a pending request.',
        redirect: '/tuitions/requests',
      });
    }

    if (request.status !== 'pending') {
      await t.rollback();
      return reply(req, res, {
        status: 400,
        ok: false,
        message: `Cannot cancel a request that is already ${request.status}.`,
        redirect: '/tuitions/requests',
      });
    }

    request.status = 'cancelled';
    request.respondedAt = new Date();
    await request.save({ transaction: t });

    await t.commit();

    return reply(req, res, {
      status: 200,
      ok: true,
      message: 'Pending request cancelled.',
      redirect: '/tuitions/requests',
      data: request,
    });
  } catch (err) {
    await t.rollback();
    console.error('Cancel change request error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      message: 'Failed to cancel request.',
      redirect: '/tuitions/requests',
    });
  }
};

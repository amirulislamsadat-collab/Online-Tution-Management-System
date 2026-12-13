const { ActiveTuition, TuitionPayment, TuitionDue, User } = require('../../../models');
const sslcommerzService = require('../../../services/sslcommerzService');
const { markDuePaidFromPayment, syncMonthlyDues } = require('../helpers/duesHelper');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

const getCurrentMonth = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

const getBaseUrl = (req) => {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto']?.split(',')[0]?.trim() || req.protocol;
  return `${proto}://${req.get('host')}`;
};

/**
 * Confirms a transaction with SSLCommerz's validation API and marks the
 * TuitionPayment as paid only if the gateway confirms it is VALID/VALIDATED.
 */
const confirmAndMarkPaid = async (payment, valId) => {
  if (payment.status === 'paid') {
    return { confirmed: true, alreadyPaid: true };
  }

  const validation = await sslcommerzService.validateTransaction(valId);
  if (!validation.valid || !validation.data) {
    return {
      confirmed: false,
      error: validation.error || 'Gateway validation failed.',
    };
  }

  const vData = validation.data;
  const tranMatches = vData.tran_id === payment.tranId;
  const amountMatches = Math.abs(Number(vData.amount) - Number(payment.amount)) <= 0.01;

  if (!tranMatches || !amountMatches) {
    return {
      confirmed: false,
      error: 'Validated transaction details do not match payment record.',
    };
  }

  payment.status = 'paid';
  payment.valId = vData.val_id || valId;
  payment.bankTranId = vData.bank_tran_id || null;
  payment.paymentMethod = vData.card_type || vData.card_issuer || 'SSLCommerz';
  payment.paidAt = new Date();
  payment.gatewayResponse = JSON.stringify({
    status: vData.status,
    tran_date: vData.tran_date,
    card_type: vData.card_type,
    card_brand: vData.card_brand,
    bank_tran_id: vData.bank_tran_id,
    amount: vData.amount,
    currency: vData.currency,
  });

  await payment.save();

  // Member 2 Module 3 (Features 7.1 & 7.2): mark matching monthly due as paid & email tutor via Brevo
  try {
    await markDuePaidFromPayment(payment);
  } catch (dueErr) {
    console.error('Post-payment due/email sync error:', dueErr.message);
  }

  return { confirmed: true, alreadyPaid: false };
};

// GET /tuitions/payments/pay/:tuitionId (Student: show pay monthly fee page)
exports.showPayForm = async (req, res) => {
  try {
    const student = res.locals.currentUser;
    const tuition = await ActiveTuition.findByPk(req.params.tuitionId, {
      include: [
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email', 'qualification'] },
        { model: User, as: 'student', attributes: ['id', 'name', 'email', 'area'] },
      ],
    });

    if (!tuition || tuition.studentId !== student.id) {
      req.session.flash = { type: 'danger', message: 'Active tuition not found.' };
      return res.redirect('/tuitions/active');
    }

    if (tuition.status !== 'active') {
      req.session.flash = { type: 'warning', message: 'This tuition has already ended.' };
      return res.redirect('/tuitions/active');
    }

    await syncMonthlyDues({ tuitionIds: [tuition.id], sendEmails: true });

    const [payments, dues] = await Promise.all([
      TuitionPayment.findAll({
        where: { tuitionId: tuition.id },
        order: [['createdAt', 'DESC']],
      }),
      TuitionDue.findAll({
        where: { tuitionId: tuition.id },
        order: [['billingMonth', 'DESC']],
      }),
    ]);

    const paidMonths = payments
      .filter((p) => p.status === 'paid')
      .map((p) => p.billingMonth);

    const selectedMonth =
      req.query.month && MONTH_REGEX.test(req.query.month)
        ? req.query.month
        : getCurrentMonth();

    const selectedDue = dues.find((d) => d.billingMonth === selectedMonth) || null;

    return res.render('tuition/pay-fee', {
      title: `Pay Monthly Fee | OTMS`,
      tuition,
      payments,
      dues,
      selectedDue,
      paidMonths,
      selectedMonth,
    });
  } catch (err) {
    console.error('Show pay form error:', err);
    req.session.flash = { type: 'danger', message: 'Could not load payment page.' };
    return res.redirect('/tuitions/active');
  }
};

// POST /tuitions/payments/initiate/:tuitionId & POST /api/tuitions/payments/initiate/:tuitionId
exports.initiatePayment = async (req, res) => {
  try {
    const student = res.locals.currentUser;
    const tuition = await ActiveTuition.findByPk(req.params.tuitionId, {
      include: [{ model: User, as: 'tutor', attributes: ['id', 'name'] }],
    });

    if (!tuition || tuition.studentId !== student.id) {
      if (wantsJson(req)) {
        return res.status(404).json({ success: false, message: 'Active tuition not found.' });
      }
      req.session.flash = { type: 'danger', message: 'Active tuition not found.' };
      return res.redirect('/tuitions/active');
    }

    if (tuition.status !== 'active') {
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: 'Cannot pay for an ended tuition.' });
      }
      req.session.flash = { type: 'warning', message: 'Cannot pay for an ended tuition.' };
      return res.redirect('/tuitions/active');
    }

    const billingMonth = (req.body.billingMonth || getCurrentMonth()).trim();
    if (!MONTH_REGEX.test(billingMonth)) {
      if (wantsJson(req)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid billingMonth format. Expected YYYY-MM.',
        });
      }
      req.session.flash = { type: 'danger', message: 'Please select a valid billing month.' };
      return res.redirect(`/tuitions/payments/pay/${tuition.id}`);
    }

    const existingDue = await TuitionDue.findOne({
      where: { tuitionId: tuition.id, billingMonth },
    });
    const amount =
      existingDue && existingDue.status !== 'paid'
        ? Number(existingDue.amount)
        : Number(tuition.monthlyFee);
    if (!Number.isFinite(amount) || amount <= 0) {
      if (wantsJson(req)) {
        return res.status(400).json({ success: false, message: 'Invalid monthly fee amount.' });
      }
      req.session.flash = { type: 'danger', message: 'Invalid monthly fee amount.' };
      return res.redirect(`/tuitions/payments/pay/${tuition.id}`);
    }

    // Prevent duplicate payment for the same tuition & month
    const existingPaid = await TuitionPayment.findOne({
      where: {
        tuitionId: tuition.id,
        billingMonth,
        status: 'paid',
      },
    });

    if (existingPaid) {
      const msg = `Monthly fee for ${billingMonth} has already been paid (TXN: ${existingPaid.tranId}).`;
      if (wantsJson(req)) {
        return res.status(409).json({ success: false, message: msg, data: existingPaid });
      }
      req.session.flash = { type: 'info', message: msg };
      return res.redirect(`/tuitions/payments/pay/${tuition.id}`);
    }

    const tranId = `OTMS_${tuition.id}_${billingMonth.replace('-', '')}_${Date.now()}`;
    const payment = await TuitionPayment.create({
      tuitionId: tuition.id,
      studentId: student.id,
      tutorId: tuition.tutorId,
      billingMonth,
      tranId,
      amount: amount.toFixed(2),
      currency: 'BDT',
      status: 'pending',
    });

    const baseUrl = getBaseUrl(req);
    const gatewayResult = await sslcommerzService.initPayment({
      total_amount: amount.toFixed(2),
      currency: 'BDT',
      tran_id: tranId,
      success_url: `${baseUrl}/tuitions/payments/success`,
      fail_url: `${baseUrl}/tuitions/payments/fail`,
      cancel_url: `${baseUrl}/tuitions/payments/cancel`,
      ipn_url: `${baseUrl}/tuitions/payments/ipn`,
      cus_name: student.name,
      cus_email: student.email,
      cus_add1: student.area || 'Dhaka',
      cus_city: 'Dhaka',
      cus_postcode: '1000',
      cus_country: 'Bangladesh',
      cus_phone: student.phone || '01700000000',
      product_name: `Tuition Fee - ${tuition.subject} (${billingMonth})`,
      product_category: 'Education',
      product_profile: 'general',
    });

    if (!gatewayResult.success) {
      payment.status = 'failed';
      payment.gatewayResponse = JSON.stringify({ error: gatewayResult.error });
      await payment.save();

      if (wantsJson(req)) {
        return res.status(502).json({
          success: false,
          message: gatewayResult.error || 'Could not reach SSLCommerz gateway.',
        });
      }
      req.session.flash = {
        type: 'danger',
        message: gatewayResult.error || 'Could not connect to payment gateway. Please try again.',
      };
      return res.redirect(`/tuitions/payments/pay/${tuition.id}`);
    }

    if (wantsJson(req)) {
      return res.status(201).json({
        success: true,
        message: 'Payment session created.',
        data: {
          gatewayUrl: gatewayResult.gatewayUrl,
          tranId,
          payment,
        },
      });
    }

    return res.redirect(gatewayResult.gatewayUrl);
  } catch (err) {
    console.error('Initiate payment error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to initiate payment.' });
    }
    req.session.flash = { type: 'danger', message: 'Failed to initiate payment.' };
    return res.redirect('/tuitions/active');
  }
};

// POST /tuitions/payments/success (SSLCommerz callback - no session cookie guaranteed on cross-site POST)
exports.handleSuccess = async (req, res) => {
  try {
    const tranId = req.body.tran_id || req.query.tran_id;
    const valId = req.body.val_id || req.query.val_id;

    if (!tranId) {
      return res.redirect(303, '/tuitions/payments/history?payment=not_found');
    }

    const payment = await TuitionPayment.findOne({ where: { tranId } });
    if (!payment) {
      return res.redirect(303, '/tuitions/payments/history?payment=not_found');
    }

    const result = await confirmAndMarkPaid(payment, valId);
    if (!result.confirmed) {
      if (payment.status === 'pending') {
        payment.status = 'failed';
        payment.gatewayResponse = JSON.stringify({ error: result.error });
        await payment.save();
      }
      return res.redirect(
        303,
        `/tuitions/payments/history?payment=validation_failed&tran_id=${encodeURIComponent(tranId)}`
      );
    }

    return res.redirect(
      303,
      `/tuitions/payments/history?payment=success&tran_id=${encodeURIComponent(tranId)}`
    );
  } catch (err) {
    console.error('Payment success callback error:', err);
    return res.redirect(303, '/tuitions/payments/history?payment=error');
  }
};

// POST /tuitions/payments/fail (SSLCommerz callback)
exports.handleFail = async (req, res) => {
  try {
    const tranId = req.body.tran_id || req.query.tran_id;
    if (tranId) {
      const payment = await TuitionPayment.findOne({ where: { tranId } });
      if (payment && payment.status === 'pending') {
        payment.status = 'failed';
        payment.gatewayResponse = JSON.stringify({
          error: req.body.error || 'Transaction failed at gateway.',
        });
        await payment.save();
      }
    }
    return res.redirect(
      303,
      `/tuitions/payments/history?payment=failed&tran_id=${encodeURIComponent(tranId || '')}`
    );
  } catch (err) {
    console.error('Payment fail callback error:', err);
    return res.redirect(303, '/tuitions/payments/history?payment=failed');
  }
};

// POST /tuitions/payments/cancel (SSLCommerz callback)
exports.handleCancel = async (req, res) => {
  try {
    const tranId = req.body.tran_id || req.query.tran_id;
    if (tranId) {
      const payment = await TuitionPayment.findOne({ where: { tranId } });
      if (payment && payment.status === 'pending') {
        payment.status = 'cancelled';
        await payment.save();
      }
    }
    return res.redirect(
      303,
      `/tuitions/payments/history?payment=cancelled&tran_id=${encodeURIComponent(tranId || '')}`
    );
  } catch (err) {
    console.error('Payment cancel callback error:', err);
    return res.redirect(303, '/tuitions/payments/history?payment=cancelled');
  }
};

// POST /tuitions/payments/ipn (Server-to-server SSLCommerz Instant Payment Notification)
exports.handleIpn = async (req, res) => {
  try {
    const { tran_id: tranId, val_id: valId, status } = req.body;
    if (!tranId) {
      return res.status(400).json({ success: false, message: 'Missing tran_id.' });
    }

    const payment = await TuitionPayment.findOne({ where: { tranId } });
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment record not found.' });
    }

    if (status === 'VALID' || status === 'VALIDATED') {
      const result = await confirmAndMarkPaid(payment, valId);
      if (!result.confirmed) {
        return res.status(400).json({ success: false, message: result.error });
      }
      return res.json({ success: true, message: 'IPN validated and payment marked as paid.' });
    }

    if (payment.status === 'pending' && (status === 'FAILED' || status === 'CANCELLED')) {
      payment.status = status === 'CANCELLED' ? 'cancelled' : 'failed';
      await payment.save();
    }

    return res.json({ success: true, message: 'IPN processed.' });
  } catch (err) {
    console.error('Payment IPN error:', err);
    return res.status(500).json({ success: false, message: 'IPN processing error.' });
  }
};

// GET /tuitions/payments/history & GET /api/tuitions/payments/history (Student & Tutor)
exports.listPaymentHistory = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const where = user.role === 'tutor' ? { tutorId: user.id } : { studentId: user.id };

    if (req.query.tuitionId && Number.isInteger(Number(req.query.tuitionId))) {
      where.tuitionId = Number(req.query.tuitionId);
    }
    if (
      req.query.status &&
      ['pending', 'paid', 'failed', 'cancelled'].includes(req.query.status)
    ) {
      where.status = req.query.status;
    }

    const payments = await TuitionPayment.findAll({
      where,
      include: [
        { model: ActiveTuition, as: 'tuition', attributes: ['id', 'subject', 'classLevel', 'monthlyFee'] },
        { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
        { model: User, as: 'tutor', attributes: ['id', 'name', 'email'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    const paidPayments = payments.filter((p) => p.status === 'paid');
    const summary = {
      totalCount: payments.length,
      paidCount: paidPayments.length,
      totalAmount: paidPayments.reduce((sum, p) => sum + Number(p.amount), 0),
    };

    if (wantsJson(req)) {
      return res.json({ success: true, data: payments, summary });
    }

    return res.render('tuition/payment-history', {
      title: 'Payment History | OTMS',
      payments,
      summary,
      paymentBanner: req.query.payment || null,
      bannerTranId: req.query.tran_id || null,
      selectedStatus: req.query.status || '',
    });
  } catch (err) {
    console.error('Payment history error:', err);
    if (wantsJson(req)) {
      return res.status(500).json({ success: false, message: 'Failed to load payment history.' });
    }
    req.session.flash = { type: 'danger', message: 'Could not load payment history.' };
    return res.redirect('/tuitions/active');
  }
};

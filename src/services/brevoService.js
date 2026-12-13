// External API: Brevo Transactional Email API (Member 2, Feature 7.2).
// Controllers and helpers call this service; they never talk to Brevo directly.

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 10000;

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatAmount = (amount) => `BDT ${Number(amount || 0).toLocaleString('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})}`;

/**
 * Sends a single transactional email via Brevo SMTP REST API.
 * Returns { success, messageId?, skipped?, error? } and never throws.
 */
const sendEmail = async ({ toEmail, toName, subject, htmlContent, textContent }) => {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (process.env.BREVO_SENDER_EMAIL || '').trim();
  const senderName = (process.env.BREVO_SENDER_NAME || 'OTMS Tuition System').trim();

  if (!apiKey) {
    return {
      success: false,
      skipped: true,
      error: 'BREVO_API_KEY is not configured in .env.',
    };
  }

  if (!senderEmail) {
    return {
      success: false,
      skipped: true,
      error: 'BREVO_SENDER_EMAIL is not configured in .env (must be a verified Brevo sender).',
    };
  }

  if (!toEmail) {
    return {
      success: false,
      skipped: true,
      error: 'Recipient email address is missing.',
    };
  }

  try {
    const response = await fetch(BREVO_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail, name: toName || toEmail }],
        subject,
        htmlContent,
        textContent,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.message || `Brevo responded with HTTP ${response.status}`;
      console.error('Brevo email error:', message);
      return { success: false, error: message, raw: data };
    }

    return { success: true, messageId: data.messageId || null };
  } catch (err) {
    const message = err.name === 'AbortError' ? 'Brevo API request timed out.' : err.message;
    console.error('Brevo request failed:', message);
    return { success: false, error: message };
  }
};

/**
 * Feature 7.2: Email the student when a new monthly due is created.
 */
const sendNewDueEmail = async ({ student, tutor, tuition, due }) => {
  const amountText = formatAmount(due.amount);
  const subject = `New Monthly Tuition Fee Due (${due.billingMonth}) - ${tuition.subject}`;
  const tutorName = tutor?.name || 'Your Tutor';
  const studentName = student?.name || 'Student';

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px;">
      <h2 style="color: #2563eb; margin-bottom: 8px;">Monthly Tuition Fee Due</h2>
      <p>Hello ${escapeHtml(studentName)},</p>
      <p>A new monthly tuition fee due has been generated for your active tuition:</p>
      <table style="border-collapse: collapse; width: 100%; margin: 16px 0; background: #f8fafc;">
        <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><strong>Subject</strong></td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">${escapeHtml(tuition.subject)} (${escapeHtml(tuition.classLevel)})</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><strong>Tutor</strong></td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">${escapeHtml(tutorName)}</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><strong>Billing Month</strong></td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">${escapeHtml(due.billingMonth)}</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><strong>Amount Due</strong></td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><strong>${escapeHtml(amountText)}</strong></td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><strong>Due Date</strong></td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">${escapeHtml(due.dueDate)}</td></tr>
      </table>
      <p>Please complete your payment online through your OTMS account before the due date.</p>
      <p style="color: #64748b; font-size: 13px;">Online Tuition Management System (OTMS)</p>
    </div>
  `;

  const textContent = [
    `Hello ${studentName},`,
    `A new monthly tuition fee due has been created for ${tuition.subject} (${tuition.classLevel}).`,
    `Tutor: ${tutorName}`,
    `Billing Month: ${due.billingMonth}`,
    `Amount Due: ${amountText}`,
    `Due Date: ${due.dueDate}`,
    `Please pay online via OTMS before the due date.`,
  ].join('\n');

  return sendEmail({
    toEmail: student?.email,
    toName: studentName,
    subject,
    htmlContent,
    textContent,
  });
};

/**
 * Feature 7.2: Email the student again when an unpaid due becomes overdue.
 */
const sendOverdueDueEmail = async ({ student, tutor, tuition, due }) => {
  const amountText = formatAmount(due.amount);
  const subject = `Overdue Tuition Fee Reminder (${due.billingMonth}) - ${tuition.subject}`;
  const tutorName = tutor?.name || 'Your Tutor';
  const studentName = student?.name || 'Student';

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px;">
      <h2 style="color: #dc2626; margin-bottom: 8px;">Tuition Fee Overdue Notice</h2>
      <p>Hello ${escapeHtml(studentName)},</p>
      <p>Your monthly tuition fee for <strong>${escapeHtml(due.billingMonth)}</strong> is past its due date (<strong>${escapeHtml(due.dueDate)}</strong>) and is now marked as <strong>overdue</strong>:</p>
      <table style="border-collapse: collapse; width: 100%; margin: 16px 0; background: #fef2f2;">
        <tr><td style="padding: 8px 12px; border: 1px solid #fecaca;"><strong>Subject</strong></td><td style="padding: 8px 12px; border: 1px solid #fecaca;">${escapeHtml(tuition.subject)} (${escapeHtml(tuition.classLevel)})</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #fecaca;"><strong>Tutor</strong></td><td style="padding: 8px 12px; border: 1px solid #fecaca;">${escapeHtml(tutorName)}</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #fecaca;"><strong>Billing Month</strong></td><td style="padding: 8px 12px; border: 1px solid #fecaca;">${escapeHtml(due.billingMonth)}</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #fecaca;"><strong>Overdue Amount</strong></td><td style="padding: 8px 12px; border: 1px solid #fecaca;"><strong>${escapeHtml(amountText)}</strong></td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #fecaca;"><strong>Original Due Date</strong></td><td style="padding: 8px 12px; border: 1px solid #fecaca;">${escapeHtml(due.dueDate)}</td></tr>
      </table>
      <p>Please settle this overdue fee as soon as possible in your OTMS account.</p>
      <p style="color: #64748b; font-size: 13px;">Online Tuition Management System (OTMS)</p>
    </div>
  `;

  const textContent = [
    `Hello ${studentName},`,
    `Your tuition fee for ${tuition.subject} (${due.billingMonth}) is now OVERDUE (due date was ${due.dueDate}).`,
    `Tutor: ${tutorName}`,
    `Overdue Amount: ${amountText}`,
    `Please pay online via OTMS as soon as possible.`,
  ].join('\n');

  return sendEmail({
    toEmail: student?.email,
    toName: studentName,
    subject,
    htmlContent,
    textContent,
  });
};

/**
 * Feature 7.2: Email the tutor when a payment is received.
 */
const sendPaymentReceivedEmail = async ({ tutor, student, tuition, payment }) => {
  const amountText = formatAmount(payment.amount);
  const subject = `Tuition Payment Received (${payment.billingMonth}) - ${tuition.subject}`;
  const tutorName = tutor?.name || 'Tutor';
  const studentName = student?.name || 'Student';

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px;">
      <h2 style="color: #059669; margin-bottom: 8px;">Tuition Payment Received</h2>
      <p>Hello ${escapeHtml(tutorName)},</p>
      <p>Good news! A tuition fee payment has been confirmed for your active tuition:</p>
      <table style="border-collapse: collapse; width: 100%; margin: 16px 0; background: #ecfdf5;">
        <tr><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>Subject</strong></td><td style="padding: 8px 12px; border: 1px solid #a7f3d0;">${escapeHtml(tuition.subject)} (${escapeHtml(tuition.classLevel)})</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>Student</strong></td><td style="padding: 8px 12px; border: 1px solid #a7f3d0;">${escapeHtml(studentName)}</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>Billing Month</strong></td><td style="padding: 8px 12px; border: 1px solid #a7f3d0;">${escapeHtml(payment.billingMonth)}</td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>Amount Paid</strong></td><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>${escapeHtml(amountText)}</strong></td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>Transaction ID</strong></td><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><code>${escapeHtml(payment.tranId)}</code></td></tr>
        <tr><td style="padding: 8px 12px; border: 1px solid #a7f3d0;"><strong>Method</strong></td><td style="padding: 8px 12px; border: 1px solid #a7f3d0;">${escapeHtml(payment.paymentMethod || 'SSLCommerz')}</td></tr>
      </table>
      <p>You can view your updated monthly earnings summary and payment history in OTMS.</p>
      <p style="color: #64748b; font-size: 13px;">Online Tuition Management System (OTMS)</p>
    </div>
  `;

  const textContent = [
    `Hello ${tutorName},`,
    `A tuition fee payment has been received from ${studentName} for ${tuition.subject} (${payment.billingMonth}).`,
    `Amount Paid: ${amountText}`,
    `Transaction ID: ${payment.tranId}`,
    `Method: ${payment.paymentMethod || 'SSLCommerz'}`,
  ].join('\n');

  return sendEmail({
    toEmail: tutor?.email,
    toName: tutorName,
    subject,
    htmlContent,
    textContent,
  });
};

module.exports = {
  sendEmail,
  sendNewDueEmail,
  sendOverdueDueEmail,
  sendPaymentReceivedEmail,
};

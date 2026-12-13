const { User, VerificationRequest, VerificationDocument } = require('../../../models');
const sightengineService = require('../../../services/sightengineService');
const ocrSpaceService = require('../../../services/ocrSpaceService');
const { matchNameInText } = require('../helpers/nameMatch');
const {
  REQUIREMENTS,
  DOC_LABELS,
  docLabel,
  latestRequestOf,
  refreshPendingStatus,
  claimPending,
} = require('../helpers/verification');

const BASE = '/verification';
const SERVICE_DOWN_REASON =
  'We could not check your documents right now because the checking service is unavailable. Please try again in a few minutes.';

/* ----------------------------- helpers ----------------------------- */

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const reply = (req, res, { status = 200, ok = true, type, message, redirect = BASE, data }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  req.session.flash = { type: type || (ok ? 'success' : 'warning'), message };
  return res.redirect(redirect);
};

// Check the real file bytes, not only the type the browser claims.
const looksLikeImage = (file) => {
  const b = file.buffer;
  if (!b || b.length < 8) return false;
  const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return (file.mimetype === 'image/jpeg' && isJpeg) || (file.mimetype === 'image/png' && isPng);
};

/**
 * Feature 10.1 - which uploaded file is which document, based on the user's role.
 * Returns { docs: [{ docType, file }] } or { error }.
 */
const collectDocuments = (role, files = {}, body = {}) => {
  const first = (field) => (files[field] && files[field][0]) || null;

  if (role === 'tutor') {
    const certificate = first('certificate');
    const studentId = first('studentId');
    if (!certificate || !studentId) {
      return { error: 'Tutors must upload both documents: your certificate and your student ID.' };
    }
    return {
      docs: [
        { docType: 'certificate', file: certificate },
        { docType: 'student_id', file: studentId },
      ],
    };
  }

  const docType = body.documentType;
  if (!REQUIREMENTS.student.docs.includes(docType)) {
    return { error: "Choose which document you are uploading: your student ID or your guardian's NID." };
  }
  const file = first('document');
  if (!file) {
    return { error: `Please choose an image of your ${docLabel(docType)}.` };
  }
  return { docs: [{ docType, file }] };
};

/**
 * Runs Feature 10.1 (content check) and 10.2 (name check) on every document.
 * Unsafe images are never sent to OCR. Returns the decision and per-document results.
 */
const checkDocuments = async (registeredName, docs) => {
  const results = docs.map(({ docType, file }) => ({
    docType,
    originalName: (file.originalname || '').slice(0, 255),
    mimeType: file.mimetype,
    sizeBytes: file.size,
    contentStatus: 'not_checked',
    contentReason: null,
    nameMatched: null,
    missingNameParts: null,
  }));

  // 10.1 - Sightengine: nudity, offensive, violent content
  const moderation = await Promise.all(docs.map((d) => sightengineService.moderateImage(d.file)));
  const moderationError = moderation.find((m) => !m.ok);
  if (moderationError) {
    console.error('Verification content check failed:', moderationError.error);
    return { verified: false, reason: SERVICE_DOWN_REASON, results };
  }

  const unsafeReasons = [];
  moderation.forEach((m, i) => {
    results[i].contentStatus = m.safe ? 'safe' : 'unsafe';
    if (!m.safe) {
      results[i].contentReason = `Contains ${m.reasons.join(', ')}`.slice(0, 255);
      unsafeReasons.push(
        `Your ${docLabel(results[i].docType)} was rejected because it appears to contain ${m.reasons.join(' and ')}.`
      );
    }
  });
  if (unsafeReasons.length) {
    return {
      verified: false,
      reason: `${unsafeReasons.join(' ')} Please upload a clear photo or scan that shows only the document.`,
      results,
    };
  }

  // 10.2 - OCR.space: read the text and look for the registered name
  const ocr = await Promise.all(docs.map((d) => ocrSpaceService.readText(d.file)));
  const ocrError = ocr.find((o) => !o.ok);
  if (ocrError) {
    console.error('Verification text check failed:', ocrError.error);
    return { verified: false, reason: SERVICE_DOWN_REASON, results };
  }

  const nameProblems = [];
  ocr.forEach((o, i) => {
    const label = docLabel(results[i].docType);
    if (!o.text) {
      results[i].nameMatched = false;
      nameProblems.push(`We could not read any text on your ${label}.`);
      return;
    }
    const match = matchNameInText(registeredName, o.text);
    results[i].nameMatched = match.matched;
    if (!match.matched) {
      results[i].missingNameParts = match.missing.join(', ').slice(0, 255);
      nameProblems.push(
        `Your registered name "${registeredName}" was not found on your ${label} (not found: ${match.missing.join(', ')}).`
      );
    }
  });
  if (nameProblems.length) {
    return {
      verified: false,
      reason: `${nameProblems.join(' ')} Please upload a clearer copy.`,
      results,
    };
  }

  return { verified: true, reason: null, results };
};

const serializeRequest = (r) =>
  r && {
    id: r.id,
    role: r.role,
    nameChecked: r.nameChecked,
    status: r.status,
    reason: r.reason,
    createdAt: r.createdAt,
    checkedAt: r.checkedAt,
    documents: (r.documents || []).map((d) => ({
      docType: d.docType,
      label: docLabel(d.docType),
      originalName: d.originalName,
      sizeBytes: d.sizeBytes,
      contentStatus: d.contentStatus,
      contentReason: d.contentReason,
      nameMatched: d.nameMatched,
      missingNameParts: d.missingNameParts,
    })),
  };

/* ------------------------------ pages ------------------------------ */

// GET /verification  &  GET /api/verification
exports.showStatus = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const status = await refreshPendingStatus(user);
    const latest = await latestRequestOf(user.id, {
      include: [{ model: VerificationDocument, as: 'documents' }],
    });

    if (wantsJson(req)) {
      return res.json({
        success: true,
        data: {
          verificationStatus: status,
          role: user.role,
          registeredName: user.name,
          requiredDocuments: REQUIREMENTS[user.role],
          latestRequest: serializeRequest(latest),
        },
      });
    }

    return res.render('trust/verification', {
      title: 'Account Verification | OTMS',
      status,
      latest,
      requirements: REQUIREMENTS[user.role],
      docLabels: DOC_LABELS,
      servicesReady: sightengineService.isConfigured() && ocrSpaceService.isConfigured(),
    });
  } catch (err) {
    console.error('Verification status error:', err);
    return reply(req, res, {
      status: 500,
      ok: false,
      type: 'danger',
      message: 'Could not load your verification status.',
      redirect: '/dashboard',
    });
  }
};

/* ----------------------------- actions ----------------------------- */

// Runs before the upload is read: stops verified users and double submissions early.
exports.ensureCanApply = async (req, res, next) => {
  try {
    const user = res.locals.currentUser;
    const status = await refreshPendingStatus(user);
    if (status === 'verified') {
      return reply(req, res, { status: 409, ok: false, type: 'info', message: 'Your account is already verified.' });
    }
    if (status === 'pending') {
      return reply(req, res, {
        status: 409,
        ok: false,
        type: 'info',
        message: 'Your documents are still being checked. Please wait for the result.',
      });
    }
    return next();
  } catch (err) {
    console.error('Verification pre-check error:', err);
    return next(err);
  }
};

// POST /verification  &  POST /api/verification  (multipart/form-data)
exports.submitDocuments = async (req, res) => {
  const user = res.locals.currentUser;

  const { docs, error } = collectDocuments(user.role, req.files, req.body);
  if (error) return reply(req, res, { status: 400, ok: false, message: error });

  const notImage = docs.find((d) => !looksLikeImage(d.file));
  if (notImage) {
    return reply(req, res, {
      status: 400,
      ok: false,
      message: `Your ${docLabel(notImage.docType)} is not a valid JPG or PNG image.`,
    });
  }

  if (!sightengineService.isConfigured() || !ocrSpaceService.isConfigured()) {
    console.error(
      'Verification is not configured: set SIGHTENGINE_API_USER, SIGHTENGINE_API_SECRET and OCR_SPACE_API_KEY in .env'
    );
    return reply(req, res, {
      status: 503,
      ok: false,
      type: 'danger',
      message: 'Document checking is not set up on this server yet. Please try again later.',
    });
  }

  // Atomically mark the account "pending" so a second upload cannot run at the same time.
  if (!(await claimPending(user.id))) {
    return reply(req, res, {
      status: 409,
      ok: false,
      type: 'info',
      message: 'Your documents are already being checked, or your account is already verified.',
    });
  }

  let request;
  try {
    request = await VerificationRequest.create({
      userId: user.id,
      role: user.role,
      nameChecked: user.name,
      status: 'pending',
    });

    const outcome = await checkDocuments(user.name, docs);

    await VerificationDocument.bulkCreate(outcome.results.map((r) => ({ ...r, requestId: request.id })));
    await request.update({
      status: outcome.verified ? 'verified' : 'rejected',
      reason: outcome.reason,
      checkedAt: new Date(),
    });
    await User.update(
      { verificationStatus: outcome.verified ? 'verified' : 'unverified' },
      { where: { id: user.id } }
    );

    const saved = await VerificationRequest.findByPk(request.id, {
      include: [{ model: VerificationDocument, as: 'documents' }],
    });

    if (outcome.verified) {
      return reply(req, res, {
        status: 201,
        message: 'Your account is verified. You can now book, post, apply, message, and pay.',
        redirect: '/dashboard',
        data: { verificationStatus: 'verified', request: serializeRequest(saved) },
      });
    }

    return reply(req, res, {
      status: 422,
      ok: false,
      type: 'danger',
      message: wantsJson(req)
        ? `Verification rejected. ${outcome.reason}`
        : 'Verification rejected. See the reason below and upload a clearer copy.',
      data: { verificationStatus: 'unverified', request: serializeRequest(saved) },
    });
  } catch (err) {
    console.error('Verification submit error:', err);
    if (request) {
      await request
        .update({ status: 'rejected', reason: SERVICE_DOWN_REASON, checkedAt: new Date() })
        .catch(() => {});
    }
    await User.update({ verificationStatus: 'unverified' }, { where: { id: user.id } }).catch(() => {});
    return reply(req, res, {
      status: 500,
      ok: false,
      type: 'danger',
      message: 'Something went wrong while checking your documents. Please try again.',
    });
  }
};

// Exported for tests.
exports._checkDocuments = checkDocuments;
exports._collectDocuments = collectDocuments;

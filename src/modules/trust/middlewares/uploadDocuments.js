const multer = require('multer');

// Feature 10.1 - document image upload.
// Files are kept in memory only (never written to disk), sent to the checking
// APIs, and then thrown away. This also works on Vercel, which has no writable disk.

const MAX_BYTES = 1024 * 1024; // 1 MB per image (also the OCR.space free-tier limit)
const ALLOWED_TYPES = ['image/jpeg', 'image/png'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 3, fields: 10 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      const err = new Error('Only JPG and PNG images are accepted.');
      err.code = 'UNSUPPORTED_TYPE';
      return cb(err);
    }
    return cb(null, true);
  },
}).fields([
  { name: 'certificate', maxCount: 1 }, // tutor
  { name: 'studentId', maxCount: 1 }, // tutor
  { name: 'document', maxCount: 1 }, // student: student ID or guardian's NID
]);

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const messageFor = (err) => {
  if (err.code === 'LIMIT_FILE_SIZE') return 'Each document image must be 1 MB or smaller.';
  if (err.code === 'UNSUPPORTED_TYPE') return err.message;
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return 'Please upload only the requested documents, one image each.';
  }
  return 'The upload could not be read. Please try again.';
};

// Runs multer and turns its errors into a friendly message (JSON or flash).
module.exports = (req, res, next) => {
  upload(req, res, (err) => {
    if (!err) return next();
    const message = messageFor(err);
    if (wantsJson(req)) return res.status(400).json({ success: false, message });
    req.session.flash = { type: 'warning', message };
    return res.redirect('/verification');
  });
};

module.exports.MAX_BYTES = MAX_BYTES;

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

// Feature 15.1: a student may attach one file to a homework answer.
// Files are saved in the project's uploads/homework folder (never in public/, so
// nobody can open them by guessing a URL; they are sent by the controller after a
// permission check). uploads/ is in .gitignore, so files never go to GitHub.
// On Vercel only the system's temporary folder can be written, so we use that there.
const UPLOAD_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'homework')
  : path.join(__dirname, '..', '..', '..', '..', 'uploads', 'homework');

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.txt', '.jpg', '.jpeg', '.png'];

const storage = multer.diskStorage({
  // Make the folder the first time a file arrives.
  destination: (req, file, cb) => {
    fs.mkdir(UPLOAD_DIR, { recursive: true }, (err) => cb(err, UPLOAD_DIR));
  },
  // A new random name, so two students' "answer.pdf" never overwrite each other.
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      const err = new Error('Only PDF, Word, text and image (JPG, PNG) files are accepted.');
      err.code = 'UNSUPPORTED_TYPE';
      return cb(err);
    }
    return cb(null, true);
  },
}).single('file');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') || req.headers.accept?.includes('application/json');

const messageFor = (err) => {
  if (err.code === 'LIMIT_FILE_SIZE') return 'The file must be 2 MB or smaller.';
  if (err.code === 'UNSUPPORTED_TYPE') return err.message;
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return 'Please attach only one file.';
  return 'The file could not be saved. Please try again.';
};

// Runs multer and turns its errors into a friendly message (JSON or flash).
module.exports = (req, res, next) => {
  upload(req, res, (err) => {
    if (!err) return next();
    const message = messageFor(err);
    if (wantsJson(req)) return res.status(400).json({ success: false, message });
    req.session.flash = { type: 'warning', message };
    return res.redirect(`/classes/homework/${req.params.id}`);
  });
};

module.exports.UPLOAD_DIR = UPLOAD_DIR;
module.exports.MAX_BYTES = MAX_BYTES;

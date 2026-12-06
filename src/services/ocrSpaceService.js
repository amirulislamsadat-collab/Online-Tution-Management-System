// External API: OCR.space OCR API (Member 3, Feature 10.2).
// Reads the text printed on an uploaded document image.
// Controllers call this service; they never talk to OCR.space directly.

const API_URL = process.env.OCR_SPACE_URL || 'https://api.ocr.space/parse/image';
const TIMEOUT_MS = 30000;

const isConfigured = () => Boolean(process.env.OCR_SPACE_API_KEY);

const fileTypeOf = (mimetype) => (mimetype === 'image/png' ? 'PNG' : 'JPG');

/**
 * Sends one image to OCR.space and returns the text it found.
 * @param {{buffer: Buffer, originalname: string, mimetype: string}} file - multer file (memory storage)
 * @returns {Promise<{ok: true, text: string} | {ok: false, error: string}>}
 */
const readText = async (file) => {
  if (!isConfigured()) {
    return { ok: false, error: 'OCR.space is not configured (OCR_SPACE_API_KEY).' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const form = new FormData();
    form.append('file', new Blob([file.buffer], { type: file.mimetype }), file.originalname || 'document.jpg');
    form.append('filetype', fileTypeOf(file.mimetype));
    form.append('language', process.env.OCR_SPACE_LANGUAGE || 'eng');
    form.append('OCREngine', process.env.OCR_SPACE_ENGINE || '2');
    form.append('scale', 'true');
    form.append('detectOrientation', 'true');
    form.append('isOverlayRequired', 'false');

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { apikey: process.env.OCR_SPACE_API_KEY },
      body: form,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);

    if (!response.ok || !data) {
      return { ok: false, error: `OCR.space responded with HTTP ${response.status}` };
    }
    if (data.IsErroredOnProcessing) {
      const message = Array.isArray(data.ErrorMessage) ? data.ErrorMessage.join(' ') : data.ErrorMessage;
      return { ok: false, error: `OCR.space error: ${message || 'could not process the image'}` };
    }

    const text = (data.ParsedResults || [])
      .map((r) => r.ParsedText || '')
      .join('\n')
      .trim();
    return { ok: true, text };
  } catch (err) {
    console.error('OCR.space readText error:', err.message);
    return {
      ok: false,
      error: err.name === 'AbortError' ? 'OCR.space timed out.' : `OCR.space error: ${err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
};

module.exports = {
  isConfigured,
  readText,
};

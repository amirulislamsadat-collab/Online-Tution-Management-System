// External API: Sightengine Image Moderation (Member 3, Feature 10.1).
// Checks an uploaded document image for nudity, offensive, and violent content.
// Controllers call this service; they never talk to Sightengine directly.

const API_URL = 'https://api.sightengine.com/1.0/check.json';
const MODELS = 'nudity-2.1,offensive-2.0,gore-2.0,violence';
const TIMEOUT_MS = 20000;

// A score at or above this value counts as unsafe (0-1, default 0.5).
const getThreshold = () => {
  const value = Number(process.env.SIGHTENGINE_THRESHOLD);
  return value > 0 && value <= 1 ? value : 0.5;
};

const isConfigured = () =>
  Boolean(process.env.SIGHTENGINE_API_USER && process.env.SIGHTENGINE_API_SECRET);

const maxOf = (obj, keys) =>
  keys.reduce((max, key) => Math.max(max, Number(obj?.[key]) || 0), 0);

/**
 * Turns a Sightengine response into a safe / unsafe decision with readable reasons.
 * Exported so it can be tested without calling the API.
 */
const evaluate = (data, threshold = getThreshold()) => {
  const scores = {
    nudity: maxOf(data.nudity, ['sexual_activity', 'sexual_display', 'erotica', 'very_suggestive']),
    offensive: maxOf(data.offensive, [
      'nazi',
      'asian_swastika',
      'confederate',
      'supremacist',
      'terrorist',
      'middle_finger',
    ]),
    gore: Number(data.gore?.prob) || 0,
    violence: maxOf(data.violence?.classes, ['physical_violence', 'firearm_threat']),
  };

  const reasons = [];
  if (scores.nudity >= threshold) reasons.push('nudity or sexual content');
  if (scores.offensive >= threshold) reasons.push('offensive symbols or gestures');
  if (scores.gore >= threshold || scores.violence >= threshold) reasons.push('violent or gory content');

  return { safe: reasons.length === 0, reasons, scores };
};

/**
 * Sends one image to Sightengine.
 * @param {{buffer: Buffer, originalname: string, mimetype: string}} file - multer file (memory storage)
 * @returns {Promise<{ok: true, safe: boolean, reasons: string[], scores: object} | {ok: false, error: string}>}
 */
const moderateImage = async (file) => {
  if (!isConfigured()) {
    return { ok: false, error: 'Sightengine is not configured (SIGHTENGINE_API_USER / SIGHTENGINE_API_SECRET).' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const form = new FormData();
    form.append('media', new Blob([file.buffer], { type: file.mimetype }), file.originalname || 'document.jpg');
    form.append('models', MODELS);
    form.append('api_user', process.env.SIGHTENGINE_API_USER);
    form.append('api_secret', process.env.SIGHTENGINE_API_SECRET);

    const response = await fetch(API_URL, { method: 'POST', body: form, signal: controller.signal });
    const data = await response.json().catch(() => null);

    if (!response.ok || !data || data.status !== 'success') {
      const message = data?.error?.message || `HTTP ${response.status}`;
      return { ok: false, error: `Sightengine error: ${message}` };
    }

    return { ok: true, ...evaluate(data) };
  } catch (err) {
    console.error('Sightengine moderateImage error:', err.message);
    return {
      ok: false,
      error: err.name === 'AbortError' ? 'Sightengine timed out.' : `Sightengine error: ${err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
};

module.exports = {
  isConfigured,
  moderateImage,
  evaluate,
};

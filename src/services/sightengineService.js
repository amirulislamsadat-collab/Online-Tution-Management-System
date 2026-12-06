// External API: Sightengine Image Moderation (Member 3, Feature 10.1).
// Checks an uploaded document image for nudity, offensive, and violent content.
// Controllers call this service; they never talk to Sightengine directly.

const API_URL = 'https://api.sightengine.com/1.0/check.json';
const MODELS = 'nudity-2.1,offensive-2.0,gore-2.0,violence'; //sightengine calls these models for checking the image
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
const evaluate = (data, threshold = getThreshold()) => {  //Every category gives a probability between 0 (certainly not) and 1 (certainly yes). 
  //a category with a score of 0.5 or more counts as unsafe. This is the default in getThreshold() and can be changed with SIGHTENGINE_THRESHOLD in .env without touching the code. 0.5 means "more likely than not".


  const scores = {
    nudity: maxOf(data.nudity, ['sexual_activity', 'sexual_display', 'erotica', 'very_suggestive']),  //maxOf takes the highest score inside a category. One strong signal is enough to flag the category.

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

  const reasons = [];    //We collect a readable reason for each unsafe category 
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

  const controller = new AbortController(); // If Sightengine takes more than 20 seconds, we cancel the request so the user does not wait forever.

  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const form = new FormData();  //Build the form: the image bytes as media, the list of models, and the two key fields. FormData and Blob are built into Node 18+, so no extra library is needed.

    form.append('media', new Blob([file.buffer], { type: file.mimetype }), file.originalname || 'document.jpg');
    form.append('models', MODELS);
    form.append('api_user', process.env.SIGHTENGINE_API_USER);
    form.append('api_secret', process.env.SIGHTENGINE_API_SECRET);

    const response = await fetch(API_URL, { method: 'POST', body: form, signal: controller.signal });  //POST it with fetch and read the JSON answer.

    const data = await response.json().catch(() => null);

    if (!response.ok || !data || data.status !== 'success') {
      const message = data?.error?.message || `HTTP ${response.status}`;
      return { ok: false, error: `Sightengine error: ${message}` };  //If the answer is not status: "success" (wrong key, quota used up, server error), return { ok: false, error }. The caller treats this as "the service is down".
    }

    return { ok: true, ...evaluate(data) };     //Otherwise pass the scores to evaluate and return { ok: true, safe, reasons, scores }.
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

// Feature 3.1 - Tutor Match Scores
//
// A tuition post and a tutor get a score out of 100 made of four parts:
//   subject match  40  - does the tutor teach the post's subject?
//   distance       25  - how far is the tutor from the student? (not counted for online posts)
//   fee            20  - how close is the tutor's usual fee to the fee the student offers?
//   verification   15  - is the tutor's account verified?

const WEIGHTS = { subject: 40, distance: 25, fee: 20, verification: 15 };
const MAX_DISTANCE_KM = 15; // at or beyond this distance the distance part scores 0
const UNKNOWN_DISTANCE_RATIO = 0.4; // tutor or student has not set a location
const UNKNOWN_FEE_RATIO = 0.5; // no fee history for the tutor
const VERIFICATION_RATIO = { verified: 1, pending: 0.3, unverified: 0 };

/* --------------------------- subject match --------------------------- */

// Words that describe the level, not the subject ("Physics HSC" is about physics).
const STOP_WORDS = new Set([
  'and', 'of', 'the', 'for', 'in', 'class', 'grade', 'level',
  'hsc', 'ssc', 'jsc', 'psc', 'school', 'college', 'admission', 'medium', 'version',
]);

const words = (text, dropStopWords = true) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .filter((w) => !dropStopWords || (!STOP_WORDS.has(w) && !/^\d+$/.test(w)));

// "math" matches "mathematics" (one word starts with the other, 4+ letters).
const wordsMatch = (a, b) =>
  a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

// "Physics, Higher Math & Chemistry" -> ["Physics", "Higher Math", "Chemistry"]
const splitSubjects = (text) =>
  String(text || '')
    .split(/[,;/|\n&]+|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

const subjectMatch = (postSubject, tutorSubjects) => {
  let postWords = words(postSubject);
  if (postWords.length === 0) postWords = words(postSubject, false);

  let best = { ratio: 0, level: 'none', subject: null };
  if (postWords.length === 0) return best;

  for (const entry of splitSubjects(tutorSubjects)) {
    let entryWords = words(entry);
    if (entryWords.length === 0) entryWords = words(entry, false);
    if (entryWords.length === 0) continue;

    const matched = postWords.filter((pw) => entryWords.some((ew) => wordsMatch(pw, ew))).length;
    if (matched === 0) continue;

    let candidate;
    if (matched === postWords.length && entryWords.length === postWords.length) {
      candidate = { ratio: 1, level: 'exact', subject: entry };
    } else if (matched === postWords.length) {
      candidate = { ratio: 0.8, level: 'related', subject: entry }; // e.g. post "Math", tutor "Higher Math"
    } else {
      candidate = { ratio: 0.5, level: 'partial', subject: entry }; // e.g. post "Higher Math", tutor "Math"
    }
    if (candidate.ratio > best.ratio) best = candidate;
  }
  return best;
};

/* ------------------------------ distance ------------------------------ */

const toRad = (deg) => (deg * Math.PI) / 180;

// Great-circle distance in km (Haversine formula).
const distanceKm = (lat1, lng1, lat2, lng2) => {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const hasPoint = (p) =>
  p && p.latitude !== null && p.latitude !== undefined && p.longitude !== null && p.longitude !== undefined;

const distanceMatch = (postMode, studentPoint, tutorPoint) => {
  if (postMode === 'online') {
    return { ratio: 1, km: null, note: 'Online tuition, so distance is not counted.' };
  }
  if (!hasPoint(studentPoint) || !hasPoint(tutorPoint)) {
    return {
      ratio: UNKNOWN_DISTANCE_RATIO,
      km: null,
      note: !hasPoint(studentPoint)
        ? 'Your location is not set yet, so distance is estimated.'
        : 'This tutor has not set a location, so distance is estimated.',
    };
  }
  const km = distanceKm(
    Number(studentPoint.latitude),
    Number(studentPoint.longitude),
    Number(tutorPoint.latitude),
    Number(tutorPoint.longitude)
  );
  const ratio = Math.max(0, 1 - km / MAX_DISTANCE_KM);
  const rounded = Math.round(km * 10) / 10;
  return { ratio, km: rounded, note: km < 0.1 ? 'Less than 0.1 km away.' : `${rounded.toFixed(1)} km away.` };
};

/* -------------------------------- fee -------------------------------- */

const money = (n) => `\u09F3${Math.round(Number(n)).toLocaleString('en-US')}`;

// A tutor charging the offered fee or less is a full match. Above it, the score falls
// in a straight line and reaches 0 when the tutor charges double the offer.
const feeMatch = (offeredFee, tutorFee) => {
  if (tutorFee === null || tutorFee === undefined || Number.isNaN(Number(tutorFee))) {
    return { ratio: UNKNOWN_FEE_RATIO, difference: null, note: 'No fee history for this tutor yet.' };
  }
  const offered = Number(offeredFee);
  const usual = Number(tutorFee);
  const difference = Math.round(usual - offered);
  let ratio;
  if (usual <= offered) ratio = 1;
  else if (offered <= 0) ratio = 0;
  else ratio = Math.max(0, 1 - (usual - offered) / offered);

  const note =
    difference <= 0
      ? `Usually ${money(usual)}/mo, within your ${money(offered)} offer.`
      : `Usually ${money(usual)}/mo, ${money(difference)} above your ${money(offered)} offer.`;
  return { ratio, difference, note };
};

/* ---------------------------- verification ---------------------------- */

const verificationMatch = (status) => {
  const ratio = VERIFICATION_RATIO[status] ?? 0;
  const note =
    status === 'verified'
      ? 'Verified account.'
      : status === 'pending'
      ? 'Verification is still being checked.'
      : 'Account is not verified.';
  return { ratio, note };
};

/* ------------------------------- overall ------------------------------- */

const labelFor = (total) => {
  if (total >= 80) return 'Excellent match';
  if (total >= 60) return 'Good match';
  if (total >= 40) return 'Fair match';
  return 'Weak match';
};

const subjectNote = (m) => {
  if (m.level === 'exact') return `Teaches ${m.subject}.`;
  if (m.level === 'related') return `Teaches ${m.subject}, which covers this subject.`;
  if (m.level === 'partial') return `Teaches ${m.subject}, which only partly matches.`;
  return 'Does not list this subject.';
};

/**
 * @param {object} args
 * @param {{subject:string, mode:string, offeredMonthlyFee:number|string}} args.post
 * @param {{latitude:*, longitude:*}|null} args.studentPoint  the student's saved location
 * @param {{subjects:string, verificationStatus:string, latitude:*, longitude:*}} args.tutor
 * @param {number|null} args.tutorFee  the tutor's usual monthly fee, or null if unknown
 * @returns {{total:number, label:string, distanceKm:number|null, breakdown:Array}}
 */
const calculateMatchScore = ({ post, studentPoint, tutor, tutorFee }) => {
  const subject = subjectMatch(post.subject, tutor.subjects);
  const distance = distanceMatch(post.mode, studentPoint, tutor);
  const fee = feeMatch(post.offeredMonthlyFee, tutorFee);
  const verification = verificationMatch(tutor.verificationStatus);

  const part = (key, label, result, note) => ({
    key,
    label,
    points: Math.round(WEIGHTS[key] * result.ratio),
    max: WEIGHTS[key],
    percent: Math.round(result.ratio * 100),
    note,
  });

  const breakdown = [
    part('subject', 'Subject match', subject, subjectNote(subject)),
    part('distance', 'Distance', distance, distance.note),
    part('fee', 'Fee difference', fee, fee.note),
    part('verification', 'Verification', verification, verification.note),
  ];

  const total = breakdown.reduce((sum, b) => sum + b.points, 0);
  return { total, label: labelFor(total), distanceKm: distance.km, subjectRatio: subject.ratio, breakdown };
};

module.exports = {
  WEIGHTS,
  MAX_DISTANCE_KM,
  calculateMatchScore,
  // exported for tests
  subjectMatch,
  feeMatch,
  distanceMatch,
};
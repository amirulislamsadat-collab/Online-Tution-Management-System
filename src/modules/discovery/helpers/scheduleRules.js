// Feature 4 - Class Scheduling with Conflict Detection.
// Pure functions (no database, no Express) so the rules are easy to read and test.
//
// Times are stored the same way as trial slots: a plain date ("YYYY-MM-DD") plus a start
// and end time ("HH:MM") with no timezone. They always mean Bangladesh time, so "is it in
// the past" and "is it class time" are worked out in Bangladesh time (UTC+6, no daylight
// saving), NOT with the server's clock. Vercel's servers run on UTC, which is 6 hours behind.

const BANGLADESH_OFFSET_MS = 6 * 60 * 60 * 1000;
const OPEN_EARLY_MINUTES = 10; // the class room can be opened this long before the start
const MODES = ['online', 'home'];
const MAX_TITLE = 120;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// "HH:MM[:SS]" -> "HH:MM"
const hhmm = (t) => String(t).slice(0, 5);

// The current date ("YYYY-MM-DD") and time ("HH:MM") in Bangladesh.
// wallMs is the same moment as a "wall clock" number, comparable with wallClockMs().
const nowInBangladesh = (now = new Date()) => {
  const shifted = new Date(now.getTime() + BANGLADESH_OFFSET_MS);
  const iso = shifted.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16), wallMs: shifted.getTime() };
};

// A Bangladesh date + time written as a number, so two of them can be compared.
const wallClockMs = (date, time) => {
  const [y, m, d] = String(date).split('-').map(Number);
  const [hh, mm] = hhmm(time).split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm);
};

// True when the start moment is already behind us.
const isInPast = (date, startTime, now = new Date()) =>
  wallClockMs(date, startTime) <= nowInBangladesh(now).wallMs;

// 'upcoming' (too early to open the room), 'now' (from OPEN_EARLY_MINUTES before the
// start until the end), or 'finished'.
const classState = (date, startTime, endTime, now = new Date()) => {
  const current = nowInBangladesh(now).wallMs;
  const opensAt = wallClockMs(date, startTime) - OPEN_EARLY_MINUTES * 60 * 1000;
  const endsAt = wallClockMs(date, endTime);
  if (current < opensAt) return 'upcoming';
  if (current < endsAt) return 'now';
  return 'finished';
};

// Two time ranges overlap when each one starts before the other ends.
// Ranges that only touch (10:00-11:00 and 11:00-12:00) do not overlap.
const overlaps = (aStart, aEnd, bStart, bEnd) =>
  hhmm(aStart) < hhmm(bEnd) && hhmm(aEnd) > hhmm(bStart);

const isValidDate = (s) => {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

// Validates what a tutor submits to schedule or reschedule a class.
// Returns { error } or { values }. title is optional (undefined when left empty).
const validateScheduleInput = (body, now = new Date()) => {
  const date = String(body.date || '').trim();
  const startTime = String(body.startTime || '').trim();
  const endTime = String(body.endTime || '').trim();
  const mode = String(body.mode || '').trim();
  const title = String(body.title || '').trim();

  if (title.length > MAX_TITLE) {
    return { error: `The class title can be at most ${MAX_TITLE} characters.` };
  }
  if (!MODES.includes(mode)) {
    return { error: 'Mode must be either online or home.' };
  }
  if (!isValidDate(date)) {
    return { error: 'Please choose a valid date.' };
  }
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
    return { error: 'Please enter valid start and end times (HH:MM).' };
  }
  if (endTime <= startTime) {
    return { error: 'End time must be after the start time.' };
  }
  if (isInPast(date, startTime, now)) {
    return { error: 'A class must start in the future.' };
  }
  return { values: { date, startTime, endTime, mode, title: title || undefined } };
};

// A batch or tuition from the request: "group" = "batch:3", or "type" + "groupId".
const parseGroup = (body) => {
  let type;
  let id;
  if (typeof body.group === 'string' && body.group.includes(':')) {
    [type, id] = body.group.split(':');
  } else {
    type = body.type;
    id = body.groupId;
  }
  const number = Number(id);
  if (!['batch', 'tuition'].includes(type) || !Number.isInteger(number) || number <= 0) return null;
  return { type, id: number };
};

module.exports = {
  OPEN_EARLY_MINUTES,
  MODES,
  hhmm,
  nowInBangladesh,
  wallClockMs,
  isInPast,
  classState,
  overlaps,
  isValidDate,
  validateScheduleInput,
  parseGroup,
};
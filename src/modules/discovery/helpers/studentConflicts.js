// Student-side clash detection (extends Feature 4.2).
// Finds what students already have at a given time, so we can:
//   - block a student from booking a trial class that overlaps their own schedule, and
//   - warn a tutor that some students of a batch or tuition are busy at the time they chose.
//
// What counts as "busy": a pending or accepted trial class, or a scheduled class of one of the
// student's batches or active tuitions. Declined, cancelled and completed trials, cancelled
// classes, and classes of an ended tuition do not count.

const { Op } = require('sequelize');
const { User, TrialSlot, TrialBooking, BatchMember, ActiveTuition, ScheduledClass } = require('../../../models');

const hhmm = (t) => String(t).slice(0, 5);

/**
 * @param {number[]} studentIds
 * @param {string} date        "YYYY-MM-DD"
 * @param {string} startTime   "HH:MM"
 * @param {string} endTime     "HH:MM"
 * @param {{excludeClassId?: number, transaction?: object}} [options]
 *        excludeClassId: a scheduled class to ignore (the one being scheduled or rescheduled)
 * @returns {Promise<Array<{studentId:number, type:'trial'|'class', id:number, title:string,
 *           date:string, startTime:string, endTime:string}>>}
 */
const findStudentConflicts = async (studentIds, date, startTime, endTime, { excludeClassId, transaction } = {}) => {
  if (!studentIds || studentIds.length === 0) return [];
  const overlap = { startTime: { [Op.lt]: endTime }, endTime: { [Op.gt]: startTime } };
  const found = [];

  // 1. Trial classes the students have booked.
  const bookings = await TrialBooking.findAll({
    where: { studentId: { [Op.in]: studentIds }, status: { [Op.in]: ['pending', 'accepted'] } },
    include: [
      { model: TrialSlot, as: 'slot', required: true, where: { date, ...overlap } },
      { model: User, as: 'tutor', attributes: ['name'] },
    ],
    transaction,
  });
  bookings.forEach((b) =>
    found.push({
      studentId: b.studentId,
      type: 'trial',
      id: b.id,
      title: `trial class with ${b.tutor ? b.tutor.name : 'a tutor'}`,
      date: b.slot.date,
      startTime: hhmm(b.slot.startTime),
      endTime: hhmm(b.slot.endTime),
    })
  );

  // 2. Scheduled classes of the students' batches and active tuitions.
  const members = await BatchMember.findAll({
    where: { studentId: { [Op.in]: studentIds } },
    attributes: ['studentId', 'batchId'],
    raw: true,
    transaction,
  });
  const tuitions = await ActiveTuition.findAll({
    where: { studentId: { [Op.in]: studentIds }, status: 'active' },
    attributes: ['id', 'studentId'],
    raw: true,
    transaction,
  });

  const batchIds = [...new Set(members.map((m) => m.batchId))];
  const tuitionIds = tuitions.map((t) => t.id);
  const groupFilter = [];
  if (batchIds.length) groupFilter.push({ batchId: { [Op.in]: batchIds } });
  if (tuitionIds.length) groupFilter.push({ tuitionId: { [Op.in]: tuitionIds } });

  if (groupFilter.length > 0) {
    const where = { status: 'scheduled', date, ...overlap, [Op.or]: groupFilter };
    if (excludeClassId) where.id = { [Op.ne]: excludeClassId };
    const classes = await ScheduledClass.findAll({ where, transaction });

    classes.forEach((c) => {
      const owners = c.batchId
        ? members.filter((m) => m.batchId === c.batchId).map((m) => m.studentId)
        : tuitions.filter((t) => t.id === c.tuitionId).map((t) => t.studentId);
      owners.forEach((studentId) =>
        found.push({
          studentId,
          type: 'class',
          id: c.id,
          title: `class "${c.title}"`,
          date: c.date,
          startTime: hhmm(c.startTime),
          endTime: hhmm(c.endTime),
        })
      );
    });
  }

  return found.sort((a, b) => a.startTime.localeCompare(b.startTime));
};

// The message a student sees (it only describes their own commitments).
const studentConflictMessage = (c) =>
  `This slot overlaps your ${c.title} (${c.date}, ${c.startTime}-${c.endTime}). Please choose another time.`;

module.exports = { findStudentConflicts, studentConflictMessage };
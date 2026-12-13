// Shared by Homework (Feature 15) and Progress Report (Feature 16).
// A group batch (my Feature 13) and an active tuition (Member 2, Feature 5) are both
// a "group": one tutor and some students. These helpers load either one in the
// same shape, so the controllers do not need to know which one it is.

const { User, GroupBatch, BatchMember, ActiveTuition } = require('../../../models');

const wantsJson = (req) =>
  req.originalUrl.startsWith('/api/') ||
  req.headers.accept?.includes('application/json');

// API calls get JSON; web pages get a flash message and a redirect.
const reply = (req, res, { status = 200, ok = true, message, redirect, data }) => {
  if (wantsJson(req)) {
    const body = { success: ok, message };
    if (data !== undefined) body.data = data;
    return res.status(status).json(body);
  }
  const type = ok ? 'success' : status >= 500 || status === 404 || status === 403 ? 'danger' : 'warning';
  req.session.flash = { type, message };
  return res.redirect(redirect);
};

const nameOf = (as) => ({ model: User, as, attributes: ['id', 'name'] });

// The where-clause for "rows of this batch" or "rows of this tuition".
const groupWhere = (type, id) => (type === 'batch' ? { batchId: id } : { tuitionId: id });

// Loads a batch or a tuition. Returns null if it does not exist.
const loadGroup = async (type, id) => {
  if (type === 'batch') {
    const batch = await GroupBatch.findByPk(id, {
      include: [nameOf('tutor'), { model: BatchMember, as: 'members', include: [nameOf('student')] }],
    });
    if (!batch) return null;
    return {
      type,
      id: batch.id,
      label: 'Batch',
      subject: batch.subject,
      classLevel: batch.classLevel,
      tutorId: batch.tutorId,
      tutorName: batch.tutor.name,
      isOpen: true,
      // since = when the student got a seat; older homework does not count for them
      students: batch.members.map((m) => ({ id: m.studentId, name: m.student.name, since: m.createdAt })),
      backUrl: `/classes/batches/${batch.id}`,
    };
  }

  const tuition = await ActiveTuition.findByPk(id, { include: [nameOf('tutor'), nameOf('student')] });
  if (!tuition) return null;
  return {
    type,
    id: tuition.id,
    label: 'Tuition',
    subject: tuition.subject,
    classLevel: tuition.classLevel,
    tutorId: tuition.tutorId,
    tutorName: tuition.tutor.name,
    isOpen: tuition.status === 'active',
    students: [{ id: tuition.studentId, name: tuition.student.name, since: tuition.startedAt }],
    backUrl: '/tuitions/active',
  };
};

// Only the tutor and the students of a group may see its pages.
const canSee = (group, user) => user.id === group.tutorId || group.students.some((s) => s.id === user.id);

// Every batch and tuition of a user: a tutor's own ones, or the ones a student is in.
const myGroups = async (user) => {
  let batchIds;
  let tuitionIds;
  if (user.role === 'tutor') {
    batchIds = (await GroupBatch.findAll({ where: { tutorId: user.id }, attributes: ['id'] })).map((b) => b.id);
    tuitionIds = (await ActiveTuition.findAll({ where: { tutorId: user.id }, attributes: ['id'] })).map((t) => t.id);
  } else {
    batchIds = (await BatchMember.findAll({ where: { studentId: user.id }, attributes: ['batchId'] })).map((m) => m.batchId);
    tuitionIds = (await ActiveTuition.findAll({ where: { studentId: user.id }, attributes: ['id'] })).map((t) => t.id);
  }
  return [
    ...(await Promise.all(batchIds.map((id) => loadGroup('batch', id)))),
    ...(await Promise.all(tuitionIds.map((id) => loadGroup('tuition', id)))),
  ];
};

module.exports = {
  wantsJson,
  reply,
  nameOf,
  groupWhere,
  loadGroup,
  canSee,
  myGroups,
};

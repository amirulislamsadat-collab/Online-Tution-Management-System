const fs = require('fs');
const path = require('path');
const { Homework, HomeworkSubmission, Conversation, Message } = require('../../../models');
const { wantsJson, reply, nameOf, groupWhere, loadGroup, canSee, myGroups } = require('../helpers/classGroups');
const { UPLOAD_DIR } = require('../middlewares/uploadHomework');
// Member 3 (Feature 9.3): who has blocked whom
const { getBlockState } = require('../../trust/helpers/relationship');

const BASE = '/classes/homework';
const TITLE_MAX = 150;
const TEXT_MAX = 5000;
const COMMENT_MAX = 1000;

/* ----------------------------- helpers ----------------------------- */

// Homework belongs to a batch or a tuition; this tells which one.
const groupOf = (hw) => (hw.batchId ? { type: 'batch', id: hw.batchId } : { type: 'tuition', id: hw.tuitionId });

// Removes a saved answer file from the disk. A missing file is not an error.
const deleteFile = (storedFile) => {
  if (storedFile) fs.unlink(path.join(UPLOAD_DIR, storedFile), () => {});
};

const average = (numbers) =>
  numbers.length ? Math.round((numbers.reduce((sum, n) => sum + n, 0) / numbers.length) * 10) / 10 : null;

// "45 min", "3 h 20 min" or "2 days 4 h": how late an answer was.
const lateText = (ms) => {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ${hours % 24} h`;
};

// Feature 15.2: an answer is late when it was sent after the due time.
// It is worked out from the two times (not saved), so it stays right if the
// tutor moves the due date later.
const submissionView = (s, hw) => {
  const lateMs = new Date(s.submittedAt) - new Date(hw.dueAt);
  return {
    id: s.id,
    studentId: s.studentId,
    studentName: s.student ? s.student.name : undefined,
    answerText: s.answerText,
    fileName: s.fileName,
    hasFile: Boolean(s.storedFile),
    submittedAt: s.submittedAt,
    isLate: lateMs > 0,
    lateBy: lateMs > 0 ? lateText(lateMs) : null,
    mark: s.mark,
    comment: s.comment,
    gradedAt: s.gradedAt,
  };
};

// What the pages show about one homework. A student sees only their own answer.
const summarize = (hw, group, user) => {
  const isTutor = user.id === group.tutorId;
  const submissions = hw.submissions.map((s) => submissionView(s, hw));
  const graded = submissions.filter((s) => s.mark !== null);
  // A student counts for a homework only if they were in the group when it was given.
  const expected = group.students.filter((st) => hw.createdAt >= st.since);
  const me = group.students.find((st) => st.id === user.id);
  return {
    id: hw.id,
    title: hw.title,
    instructions: hw.instructions,
    dueAt: hw.dueAt,
    totalMarks: hw.totalMarks,
    createdAt: hw.createdAt,
    isPastDue: new Date() > new Date(hw.dueAt),
    expectedCount: expected.length,
    submittedCount: submissions.length,
    lateCount: submissions.filter((s) => s.isLate).length,
    gradedCount: graded.length,
    averageMark: average(graded.map((s) => s.mark)),
    countsForMe: Boolean(me && hw.createdAt >= me.since),
    mine: isTutor ? null : submissions.find((s) => s.studentId === user.id) || null,
  };
};

// Each student's homework record in one group: given, sent, late, missing, average.
const studentReport = (group, homeworkList) =>
  group.students.map((st) => {
    const given = homeworkList.filter((hw) => hw.createdAt >= st.since);
    const sent = given
      .map((hw) => ({ hw, s: hw.submissions.find((x) => x.studentId === st.id) }))
      .filter((x) => x.s);
    const graded = sent.filter((x) => x.s.mark !== null);
    const now = new Date();
    return {
      id: st.id,
      name: st.name,
      given: given.length,
      submitted: sent.length,
      late: sent.filter((x) => new Date(x.s.submittedAt) > new Date(x.hw.dueAt)).length,
      missing: given.filter((hw) => now > new Date(hw.dueAt) && !hw.submissions.some((x) => x.studentId === st.id)).length,
      // marks out of different totals are compared as percentages
      averagePercent: graded.length
        ? Math.round(graded.reduce((sum, x) => sum + (x.s.mark / x.hw.totalMarks) * 100, 0) / graded.length)
        : null,
    };
  });

// One homework with its submissions and the group it belongs to.
const loadHomework = async (id) => {
  const hw = await Homework.findByPk(id, {
    include: [{ model: HomeworkSubmission, as: 'submissions', include: [nameOf('student')] }],
    order: [[{ model: HomeworkSubmission, as: 'submissions' }, 'submittedAt', 'ASC']],
  });
  if (!hw) return { hw: null, group: null };
  const { type, id: groupId } = groupOf(hw);
  return { hw, group: await loadGroup(type, groupId) };
};

// Reads the homework form. Returns { values } or { error }.
const readForm = (body, isNew) => {
  const title = (body.title || '').trim();
  const instructions = (body.instructions || '').trim();
  const dueAt = new Date(body.dueAt); // "2026-12-20T18:00" from the date-time box (local time)
  const totalMarks = body.totalMarks === undefined || body.totalMarks === '' ? 10 : Number(body.totalMarks);

  if (!title || !instructions) return { error: 'Please enter a title and the instructions.' };
  if (title.length > TITLE_MAX) return { error: `The title can be at most ${TITLE_MAX} characters.` };
  if (instructions.length > TEXT_MAX) return { error: `The instructions can be at most ${TEXT_MAX} characters.` };
  if (!body.dueAt || Number.isNaN(dueAt.getTime())) return { error: 'Please choose a valid due date and time.' };
  if (isNew && dueAt <= new Date()) return { error: 'The due date must be in the future.' };
  if (!Number.isInteger(totalMarks) || totalMarks < 1 || totalMarks > 100) {
    return { error: 'Total marks must be a whole number from 1 to 100.' };
  }
  return { values: { title, instructions, dueAt, totalMarks } };
};

/* ------------------------ my homework & one group ------------------------ */

// GET /classes/homework - every batch and tuition of the user with its homework counts
exports.listMyHomework = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const groups = await myGroups(user);
    const now = new Date();

    const list = await Promise.all(
      groups.map(async (g) => {
        const homework = await Homework.findAll({
          where: groupWhere(g.type, g.id),
          include: [{ model: HomeworkSubmission, as: 'submissions', attributes: ['studentId', 'mark'] }],
          order: [['dueAt', 'ASC']],
        });
        const isTutor = user.id === g.tutorId;
        const me = g.students.find((s) => s.id === user.id);
        // For a student: homework given after they joined that they have not sent yet
        const toDo = isTutor
          ? []
          : homework.filter((hw) => hw.createdAt >= me.since && !hw.submissions.some((s) => s.studentId === user.id));
        const next = toDo.find((hw) => hw.dueAt > now);
        return {
          type: g.type,
          id: g.id,
          label: g.label,
          subject: g.subject,
          classLevel: g.classLevel,
          tutorName: g.tutorName,
          isOpen: g.isOpen,
          studentCount: g.students.length,
          homeworkCount: homework.length,
          toGrade: isTutor ? homework.reduce((n, hw) => n + hw.submissions.filter((s) => s.mark === null).length, 0) : null,
          toDo: isTutor ? null : toDo.length,
          nextDue: next ? { id: next.id, title: next.title, dueAt: next.dueAt } : null,
        };
      })
    );

    if (wantsJson(req)) return res.json({ success: true, data: list });
    return res.render('classes/homework-list', { title: 'Homework | OTMS', groups: list });
  } catch (err) {
    console.error('List homework error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load your homework.', redirect: '/dashboard' });
  }
};

// GET /classes/homework/:type/:id - the homework of one batch or tuition
exports.showGroup = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const group = await loadGroup(req.params.type, req.params.id);
    if (!group) {
      return reply(req, res, { status: 404, ok: false, message: 'Batch or tuition not found.', redirect: BASE });
    }
    if (!canSee(group, user)) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the tutor and the students of this batch or tuition can see its homework.',
        redirect: BASE,
      });
    }

    const homework = await Homework.findAll({
      where: groupWhere(group.type, group.id),
      include: [{ model: HomeworkSubmission, as: 'submissions', attributes: ['id', 'studentId', 'submittedAt', 'mark'] }],
      order: [['dueAt', 'DESC']],
    });
    const isTutor = user.id === group.tutorId;
    const report = studentReport(group, homework);

    const data = {
      type: group.type,
      id: group.id,
      label: group.label,
      subject: group.subject,
      classLevel: group.classLevel,
      tutorName: group.tutorName,
      isOpen: group.isOpen,
      backUrl: group.backUrl,
      isTutor,
      studentCount: group.students.length,
      homework: homework.map((hw) => summarize(hw, group, user)),
      // the tutor sees every student; a student sees only their own row
      students: isTutor ? report : report.filter((r) => r.id === user.id),
    };

    if (wantsJson(req)) return res.json({ success: true, data });
    return res.render('classes/homework-group', { title: `${group.subject} Homework | OTMS`, group: data });
  } catch (err) {
    console.error('Show homework group error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load the homework.', redirect: BASE });
  }
};

/* --------------------- tutor: create, edit, delete (15.1) --------------------- */

// POST /classes/homework/:type/:id - the tutor gives new homework
exports.createHomework = async (req, res) => {
  const { type, id } = req.params;
  const back = `${BASE}/${type}/${id}`;
  try {
    const user = res.locals.currentUser;
    const group = await loadGroup(type, id);
    if (!group) {
      return reply(req, res, { status: 404, ok: false, message: 'Batch or tuition not found.', redirect: BASE });
    }
    if (group.tutorId !== user.id) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the tutor of this batch or tuition can give homework.',
        redirect: back,
      });
    }
    if (!group.isOpen) {
      return reply(req, res, { status: 400, ok: false, message: 'This tuition has ended. You cannot give new homework.', redirect: back });
    }

    const { values, error } = readForm(req.body, true);
    if (error) return reply(req, res, { status: 400, ok: false, message: error, redirect: back });

    const hw = await Homework.create({ ...groupWhere(type, group.id), tutorId: user.id, ...values });
    return reply(req, res, {
      status: 201,
      message: `Homework "${hw.title}" was given.`,
      redirect: back,
      data: hw,
    });
  } catch (err) {
    console.error('Create homework error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not save the homework.', redirect: back });
  }
};

// POST /classes/homework/:id/edit (PUT /api/classes/homework/:id) - the tutor changes the homework
exports.updateHomework = async (req, res) => {
  const back = `${BASE}/${req.params.id}`;
  try {
    const user = res.locals.currentUser;
    const { hw } = await loadHomework(req.params.id);
    if (!hw) return reply(req, res, { status: 404, ok: false, message: 'Homework not found.', redirect: BASE });
    if (hw.tutorId !== user.id) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the tutor who gave this homework can change it.', redirect: back });
    }

    const { values, error } = readForm(req.body, false);
    if (error) return reply(req, res, { status: 400, ok: false, message: error, redirect: back });

    // A mark already given must still fit under the new total.
    const highest = Math.max(0, ...hw.submissions.filter((s) => s.mark !== null).map((s) => s.mark));
    if (values.totalMarks < highest) {
      return reply(req, res, {
        status: 400,
        ok: false,
        message: `A submission already has ${highest} marks, so the total cannot be less than ${highest}.`,
        redirect: back,
      });
    }

    await hw.update(values);
    return reply(req, res, { message: 'Homework updated.', redirect: back, data: hw });
  } catch (err) {
    console.error('Update homework error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not update the homework.', redirect: back });
  }
};

// POST /classes/homework/:id/delete (DELETE /api/classes/homework/:id) - with all answers and files
exports.deleteHomework = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const { hw, group } = await loadHomework(req.params.id);
    if (!hw) return reply(req, res, { status: 404, ok: false, message: 'Homework not found.', redirect: BASE });
    const back = group ? `${BASE}/${group.type}/${group.id}` : BASE;
    if (hw.tutorId !== user.id) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the tutor who gave this homework can delete it.', redirect: back });
    }

    const files = hw.submissions.map((s) => s.storedFile);
    await HomeworkSubmission.destroy({ where: { homeworkId: hw.id } });
    await hw.destroy();
    files.forEach(deleteFile);
    return reply(req, res, { message: 'Homework deleted with all its answers.', redirect: back });
  } catch (err) {
    console.error('Delete homework error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not delete the homework.', redirect: BASE });
  }
};

/* -------------------------- one homework page -------------------------- */

// GET /classes/homework/:id - the tutor sees every answer; a student sees their own
exports.showHomework = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const { hw, group } = await loadHomework(req.params.id);
    if (!hw || !group) return reply(req, res, { status: 404, ok: false, message: 'Homework not found.', redirect: BASE });
    if (!canSee(group, user)) {
      return reply(req, res, {
        status: 403,
        ok: false,
        message: 'Only the tutor and the students of this batch or tuition can see this homework.',
        redirect: BASE,
      });
    }

    const isTutor = user.id === group.tutorId;
    const summary = summarize(hw, group, user);
    const submissions = isTutor ? hw.submissions.map((s) => submissionView(s, hw)) : [];
    // Students who were given this homework but have not sent an answer
    const notSubmitted = isTutor
      ? group.students
        .filter((st) => hw.createdAt >= st.since && !hw.submissions.some((s) => s.studentId === st.id))
        .map((st) => st.name)
      : [];
    // Member 3 (Feature 9.3): a student and a tutor who blocked each other cannot exchange homework
    let blockedBy = null;
    if (!isTutor) {
      const { iBlocked, theyBlocked } = await getBlockState(user.id, hw.tutorId);
      if (iBlocked) blockedBy = 'you';
      else if (theyBlocked) blockedBy = 'tutor';
    }

    const data = {
      ...summary,
      group: { type: group.type, id: group.id, label: group.label, subject: group.subject, isOpen: group.isOpen },
      isTutor,
      submissions,
      notSubmitted,
      blockedBy,
    };
    if (wantsJson(req)) return res.json({ success: true, data });
    return res.render('classes/homework-detail', { title: `${hw.title} | OTMS`, homework: data });
  } catch (err) {
    console.error('Show homework error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not load the homework.', redirect: BASE });
  }
};

/* --------------------------- student: submit (15.1) --------------------------- */

// POST /classes/homework/:id/submit - text and/or one file; sending again replaces the answer
exports.submitHomework = async (req, res) => {
  const back = `${BASE}/${req.params.id}`;
  // multer has already saved the file (if one was attached); if we refuse the
  // answer, that file must be removed again.
  const refuse = (status, message, redirect = back) => {
    if (req.file) deleteFile(req.file.filename);
    return reply(req, res, { status, ok: false, message, redirect });
  };

  try {
    const user = res.locals.currentUser;
    const hw = await Homework.findByPk(req.params.id);
    if (!hw) return refuse(404, 'Homework not found.', BASE);
    const { type, id } = groupOf(hw);
    const group = await loadGroup(type, id);
    if (!group || !group.students.some((s) => s.id === user.id)) {
      return refuse(403, 'Only the students of this batch or tuition can submit this homework.');
    }
    if (!group.isOpen) return refuse(400, 'This tuition has ended, so no more answers can be sent.');

    // Member 3 (Feature 9.3): blocked either way -> no submission
    const { iBlocked, theyBlocked } = await getBlockState(user.id, hw.tutorId);
    if (iBlocked || theyBlocked) {
      return refuse(
        403,
        iBlocked
          ? 'You have blocked the tutor of this homework, so you cannot submit it. Unblock the tutor first (account menu > Blocked Users).'
          : 'You cannot submit this homework because its tutor has blocked you.'
      );
    }

    const existing = await HomeworkSubmission.findOne({ where: { homeworkId: hw.id, studentId: user.id } });
    if (existing && existing.mark !== null) {
      return refuse(400, 'Your answer has already been graded, so it cannot be changed.');
    }

    const answerText = (req.body.answerText || '').trim();
    const keepsOldFile = Boolean(existing && existing.storedFile && !req.file);
    if (!answerText && !req.file && !keepsOldFile) return refuse(400, 'Write an answer or attach a file.');
    if (answerText.length > TEXT_MAX) return refuse(400, `The answer can be at most ${TEXT_MAX} characters.`);

    const values = { answerText: answerText || null, submittedAt: new Date() };
    if (req.file) {
      values.fileName = req.file.originalname.slice(0, 255);
      values.storedFile = req.file.filename;
    }

    let submission;
    if (existing) {
      if (req.file) deleteFile(existing.storedFile); // the new file replaces the old one
      submission = await existing.update(values);
    } else {
      submission = await HomeworkSubmission.create({ homeworkId: hw.id, studentId: user.id, ...values });
    }

    const view = submissionView(submission, hw);
    return reply(req, res, {
      status: existing ? 200 : 201,
      message: view.isLate
        ? `Answer submitted. It is marked late (${view.lateBy} after the due time).`
        : 'Answer submitted on time.',
      redirect: back,
      data: view,
    });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return refuse(409, 'Your answer was already sent. Refresh the page to see it.');
    }
    console.error('Submit homework error:', err);
    return refuse(500, 'Could not submit the answer.');
  }
};

/* --------------------------- tutor: grade (15.2) --------------------------- */

// POST /classes/homework/submissions/:id/grade - a mark and a comment (grading again changes them)
exports.gradeSubmission = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const submission = await HomeworkSubmission.findByPk(req.params.id, {
      include: [{ model: Homework, as: 'homework' }],
    });
    if (!submission) return reply(req, res, { status: 404, ok: false, message: 'Submission not found.', redirect: BASE });
    const hw = submission.homework;
    const back = `${BASE}/${hw.id}`;
    if (hw.tutorId !== user.id) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the tutor who gave this homework can grade it.', redirect: back });
    }

    const raw = req.body.mark;
    const mark = Number(raw);
    if (raw === undefined || raw === '' || !Number.isInteger(mark) || mark < 0 || mark > hw.totalMarks) {
      return reply(req, res, {
        status: 400,
        ok: false,
        message: `The mark must be a whole number from 0 to ${hw.totalMarks}.`,
        redirect: back,
      });
    }
    const comment = (req.body.comment || '').trim();
    if (comment.length > COMMENT_MAX) {
      return reply(req, res, { status: 400, ok: false, message: `The comment can be at most ${COMMENT_MAX} characters.`, redirect: back });
    }

    await submission.update({ mark, comment: comment || null, gradedAt: new Date() });
    return reply(req, res, { message: `Grade saved: ${mark} / ${hw.totalMarks}.`, redirect: back, data: submissionView(submission, hw) });
  } catch (err) {
    console.error('Grade submission error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not save the grade.', redirect: BASE });
  }
};

// GET /classes/homework/submissions/:id/file - only the student who sent it and the tutor
exports.downloadFile = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const submission = await HomeworkSubmission.findByPk(req.params.id, {
      include: [{ model: Homework, as: 'homework', attributes: ['id', 'tutorId'] }],
    });
    if (!submission || !submission.storedFile) {
      return reply(req, res, { status: 404, ok: false, message: 'File not found.', redirect: BASE });
    }
    const back = `${BASE}/${submission.homework.id}`;
    if (user.id !== submission.studentId && user.id !== submission.homework.tutorId) {
      return reply(req, res, { status: 403, ok: false, message: 'You cannot open this file.', redirect: back });
    }
    const fullPath = path.join(UPLOAD_DIR, submission.storedFile);
    if (!fs.existsSync(fullPath)) {
      return reply(req, res, { status: 404, ok: false, message: 'The file is no longer on this server.', redirect: back });
    }
    return res.download(fullPath, submission.fileName);
  } catch (err) {
    console.error('Download homework file error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not open the file.', redirect: BASE });
  }
};

/* ------------- tutor: return an answer so the student can send it again ------------- */

const REASON_MAX = 500;

// Member 3 (Feature 9): the reason reaches the student as a normal message from the tutor.
// A conversation stores the smaller user id first (Member 3's rule), so there is one per pair.
const messageStudent = async (tutorId, studentId, body) => {
  const [userOneId, userTwoId] = tutorId < studentId ? [tutorId, studentId] : [studentId, tutorId];
  const [conversation] = await Conversation.findOrCreate({ where: { userOneId, userTwoId } });
  const message = await Message.create({ conversationId: conversation.id, senderId: tutorId, body });
  await conversation.update({ lastMessageAt: message.createdAt });
};

// POST /classes/homework/submissions/:id/return (DELETE /api/classes/homework/submissions/:id)
// The tutor removes an answer, even a graded one, with its file and grade (for example when the
// file does not open or the wrong file was sent). The student can then send a new answer.
// It is the tutor's choice: without this, a graded answer stays locked.
exports.returnSubmission = async (req, res) => {
  try {
    const user = res.locals.currentUser;
    const submission = await HomeworkSubmission.findByPk(req.params.id, {
      include: [{ model: Homework, as: 'homework' }, nameOf('student')],
    });
    if (!submission) return reply(req, res, { status: 404, ok: false, message: 'Submission not found.', redirect: BASE });
    const hw = submission.homework;
    const back = `${BASE}/${hw.id}`;
    if (hw.tutorId !== user.id) {
      return reply(req, res, { status: 403, ok: false, message: 'Only the tutor who gave this homework can return an answer.', redirect: back });
    }

    // The student must still be able to send a new answer
    const { type, id } = groupOf(hw);
    const group = await loadGroup(type, id);
    if (!group || !group.isOpen || !group.students.some((s) => s.id === submission.studentId)) {
      return reply(req, res, {
        status: 400,
        ok: false,
        message: 'This student can no longer send answers here (the tuition has ended or they left the batch).',
        redirect: back,
      });
    }

    const reason = (req.body.reason || '').trim();
    if (reason.length > REASON_MAX) {
      return reply(req, res, { status: 400, ok: false, message: `The reason can be at most ${REASON_MAX} characters.`, redirect: back });
    }

    const studentName = submission.student.name;
    const wasGraded = submission.mark !== null;
    const file = submission.storedFile;
    await submission.destroy(); // the student now has no answer: "to do" (or "missing" after the due time)
    deleteFile(file);

    // Tell the student why, unless one of them has blocked the other (Member 3's rule)
    const { iBlocked, theyBlocked } = await getBlockState(user.id, submission.studentId);
    const canMessage = !iBlocked && !theyBlocked;
    if (canMessage) {
      const late = new Date() > new Date(hw.dueAt) ? ' The due time has passed, so the new answer will show as late.' : '';
      await messageStudent(
        user.id,
        submission.studentId,
        `I returned your answer to the homework "${hw.title}"${wasGraded ? ' and removed its grade' : ''}. ` +
          `${reason || 'Please send it again.'} You can now send a new answer.${late}`
      );
    }

    return reply(req, res, {
      message: `${studentName}'s answer was returned${wasGraded ? ' and its grade removed' : ''}. ` +
        `${canMessage ? 'They got a message and can' : 'They can'} send a new answer.`,
      redirect: back,
      data: { homeworkId: hw.id, studentId: submission.studentId, wasGraded, messageSent: canMessage },
    });
  } catch (err) {
    console.error('Return submission error:', err);
    return reply(req, res, { status: 500, ok: false, message: 'Could not return the answer.', redirect: BASE });
  }
};

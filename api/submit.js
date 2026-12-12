import { gradeName } from '../lib/grades.js';
import crypto from 'node:crypto';
import { getStore } from '../lib/store.js';
import { cleanAnswers, grade, reveal } from '../lib/grade.js';
import { isAdmin } from '../lib/auth.js';
import { send, body, clientIp, wrap } from '../lib/http.js';
import { currentUser, canAccess, denyMsg } from '../lib/user.js';
import { effStatus, statusMessage, SUBMIT_GRACE_MS } from '../lib/schedule.js';

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export default wrap(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = body(req);
  const store = await getStore();
  const row = await store.getExam(String(b.examId || ''));
  if (!row) return send(res, 404, { error: 'Không tìm thấy bài kiểm tra.' });

  const admin = isAdmin(req);
  const preview = admin && b.preview === true;       // thầy chạy thử: chấm nhưng không lưu
  const st = effStatus(row, Date.now(), SUBMIT_GRACE_MS);
  if (st !== 'open' && !admin) return send(res, 403, { error: statusMessage(st, row) + ' Không nhận bài nộp.', locked: true });
  if (st !== 'open' && !preview) return send(res, 403, { error: 'Đề chưa mở hoặc đã đóng: chỉ chạy thử được.' });

  const user = await currentUser(req, store);
  if (row.exam.grade && !preview) {
    if (!user) return send(res, 401, { error: 'Em cần đăng nhập để nộp bài.', needLogin: true });
    if (!canAccess(row.exam, user)) return send(res, 403, { error: denyMsg(row.exam) });
  }
  const student = user
    ? { name: user.name, className: gradeName(user.grade) + (user.classCode ? ' · ' + user.classCode : ''), school: user.school, province: user.province }
    : {
      name: clean(b.student?.name, 80), className: clean(b.student?.className, 30),
      school: clean(b.student?.school, 100), province: clean(b.student?.province, 60),
    };
  if (!preview && !user) {
    if (student.name.length < 2) return send(res, 400, { error: 'Vui lòng nhập họ và tên.' });
    if (!student.className) return send(res, 400, { error: 'Vui lòng nhập lớp.' });
    if (student.school.length < 2) return send(res, 400, { error: 'Vui lòng nhập trường.' });
    if (student.province.length < 2) return send(res, 400, { error: 'Vui lòng nhập tỉnh/thành phố.' });
  }

  const exam = row.exam;
  const key0 = user ? 'u:' + user.username : [student.name, student.className, student.school, student.province].map((s) => s.toLowerCase()).join('|');
  if (exam.durationMin && !preview) {
    const t0 = await store.getStart(exam.id, key0);
    if (!t0) return send(res, 400, { error: 'Chưa bắt đầu tính giờ. Em tải lại trang rồi bấm "Bắt đầu làm bài".' });
    if (Date.now() - t0 > exam.durationMin * 60000 + 90000) { await store.clearStart(exam.id, key0); return send(res, 403, { error: `Đã quá thời gian làm bài (${exam.durationMin} phút) nên không nhận bài nộp này.` }); }
  }
  const answers = cleanAnswers(exam, b.answers);
  const g = grade(exam, answers);
  const out = reveal(exam, g);

  if (preview) return send(res, 200, { ...out, saved: false, preview: true, attempt: 0 });

  const ipHash = crypto.createHash('sha256').update('bkt|' + clientIp(req)).digest('hex').slice(0, 24);
  // Nhiều học sinh cùng một trường có thể dùng chung IP, nên giới hạn khá rộng.
  if ((await store.countRecentByIp(ipHash, 10)) >= 150) return send(res, 429, { error: 'Quá nhiều lượt nộp từ mạng này, vui lòng thử lại sau ít phút.' });

  const key = user ? 'u:' + user.username : [student.name, student.className, student.school, student.province].map((s) => s.toLowerCase()).join('|');
  const prev = await store.countAttempts(exam.id, key);
  if (exam.maxAttempts > 0 && prev >= exam.maxAttempts) return send(res, 403, { error: `Em đã dùng hết ${exam.maxAttempts} lượt làm bài.` });

  await store.addSubmission({
    examId: exam.id, key, ...student, attempt: prev + 1, score: g.score, maxScore: g.maxScore, answers,
    detail: g.items.map((i) => ({ isCorrect: i.isCorrect, earned: i.earned, max: i.max, parts: i.parts })), ipHash,
  });
  if (exam.durationMin) await store.clearStart(exam.id, key0);
  send(res, 200, { ...out, saved: true, attempt: prev + 1 });
});

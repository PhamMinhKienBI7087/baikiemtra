import { gradeName } from '../lib/grades.js';
import { getStore } from '../lib/store.js';
import { isAdmin } from '../lib/auth.js';
import { send, body, wrap } from '../lib/http.js';
import { currentUser, canAccess, denyMsg } from '../lib/user.js';
import { effStatus, statusMessage, SUBMIT_GRACE_MS } from '../lib/schedule.js';

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Ghi giờ bắt đầu làm bài (một lần cho mỗi lượt) để máy chủ tự đếm ngược.
export default wrap(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = body(req);
  const store = await getStore();
  const row = await store.getExam(String(b.examId || ''));
  if (!row) return send(res, 404, { error: 'Không tìm thấy bài kiểm tra.' });
  const exam = row.exam;
  const admin = isAdmin(req);
  const preview = admin && b.preview === true;
  const st = effStatus(row, Date.now(), SUBMIT_GRACE_MS);
  if (st !== 'open' && !preview) return send(res, 403, { error: statusMessage(st, row), locked: true });
  const user = await currentUser(req, store);
  if (exam.grade && !preview) {
    if (!user) return send(res, 401, { error: 'Em cần đăng nhập để làm bài.', needLogin: true });
    if (!canAccess(exam, user)) return send(res, 403, { error: denyMsg(exam) });
  }
  if (!exam.durationMin) return send(res, 200, { durationMin: 0, now: Date.now() });
  if (preview) return send(res, 200, { durationMin: exam.durationMin, startedAt: Date.now(), now: Date.now() });
  const student = user ? { name: user.name, className: gradeName(user.grade), school: user.school, province: user.province }
    : { name: clean(b.student?.name, 80), className: clean(b.student?.className, 30), school: clean(b.student?.school, 100), province: clean(b.student?.province, 60) };
  const key = user ? 'u:' + user.username : [student.name, student.className, student.school, student.province].map((s) => s.toLowerCase()).join('|');
  const startedAt = await store.startOnce(exam.id, key);
  send(res, 200, { durationMin: exam.durationMin, startedAt, now: Date.now() });
});

import { getStore } from '../lib/store.js';
import { publicExam } from '../lib/validate.js';
import { isAdmin } from '../lib/auth.js';
import { send, wrap } from '../lib/http.js';
import { effStatus, statusMessage } from '../lib/schedule.js';

// Mở trước (ưu tiên mới nhất lên đầu), khóa sau.
export function sortExams(list) {
  const t = (s) => (s ? new Date(s).getTime() : 0);
  return [...list].sort((a, b) => {
    if ((a.status === 'open') !== (b.status === 'open')) return a.status === 'open' ? -1 : 1;
    return (t(b.pinnedAt) - t(a.pinnedAt)) || (t(b.createdAt) - t(a.createdAt));
  });
}

export default wrap(async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  const store = await getStore();
  const id = req.query?.id;
  if (!id) {
    const list = sortExams((await store.listExams()).map((e) => ({
      id: e.id, title: e.title, description: e.description, status: effStatus(e),
      questionCount: e.questionCount, maxScore: e.maxScore, pinnedAt: e.pinnedAt, createdAt: e.createdAt,
      openAt: e.openAt, closeAt: e.closeAt,
    })));
    return send(res, 200, { exams: list });
  }
  const row = await store.getExam(String(id));
  if (!row) return send(res, 404, { error: 'Không tìm thấy bài kiểm tra.' });
  const admin = isAdmin(req);
  const st = effStatus(row);
  if (st !== 'open' && !admin) return send(res, 403, { error: statusMessage(st, row), locked: true });
  send(res, 200, { exam: publicExam(row.exam), status: st, preview: st !== 'open' });
});

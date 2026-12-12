import { isGrade, gradeName, gradeLow, gradeShort } from '../lib/grades.js';
import ExcelJS from 'exceljs';
import { getStore } from '../lib/store.js';
import { validateExam } from '../lib/validate.js';
import { checkPassword, makeToken, adminOf, hashPw, checkHash } from '../lib/auth.js';
import { send as rawSend, body, wrap } from '../lib/http.js';
import { sortExams } from './exams.js';
import { decryptPw, encryptPw, pwEquals, normClass, validClass } from '../lib/user.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ghi lịch sử hoạt động của admin phụ: ghi trước khi trả lời để không bị mất khi hàm tắt.
async function flushLog(res, ok, err) {
  const c = res.__log; if (!c) return; res.__log = null;
  try { await c.store.addLog({ admin: c.admin, action: c.action, detail: c.detail, ok, err: err || '' }); } catch {}
}
async function send(res, status, obj) {
  await flushLog(res, status < 400, status >= 400 ? [obj?.error, ...(obj?.details || [])].filter(Boolean).join(' · ') : '');
  return rawSend(res, status, obj);
}
const LOGGED = new Set(['examstats', 'statsexport', 'trendexport', 'import', 'status', 'pin', 'setdesc', 'setduration', 'setgrade', 'setclass', 'addclass', 'setuserclass', 'renameuser', 'approveuser', 'approveall', 'export', 'exportusers', 'results', 'delete', 'clear', 'deleteuser', 'delclass', 'get']);
const SUB_ALLOWED = new Set(['whoami', 'subhome', 'examstats', 'statsexport', 'trend', 'trendexport', 'approveuser', 'approveall']);   // admin phụ chỉ được dùng các mục này, trong phạm vi mã lớp được cấp
const MAIN_ONLY = new Set(['setadminclasses', 'listadmins', 'createadmin', 'setadminpw', 'toggleadmin', 'deleteadmin', 'log']);
function describe(action, b, id) {
  const g = b.grade ? gradeLow(b.grade) : 'tất cả khối';
  switch (action) {
    case 'import': return `Thêm đề "${b.exam?.id || '?'}" (${String(b.exam?.title || '').slice(0, 60)})${b.replace ? ', ghi đè' : ''}`;
    case 'status': return `${b.status === 'open' ? 'Mở' : 'Khóa'} đề ${id}`;
    case 'pin': return `Đưa đề ${id} lên đầu`;
    case 'setdesc': return `Sửa mô tả đề ${id}: "${String(b.description || '').slice(0, 80)}"`;
    case 'setduration': return `Đặt thời gian đề ${id}: ${b.minutes || 0} phút`;
    case 'setgrade': return `Đổi khối của đề ${id} thành ${b.grade ? gradeLow(b.grade) : 'mọi khối'}`;
    case 'setclass': return `Gán mã lớp ${b.code || '(chung cả khối)'} cho đề ${id}`;
    case 'addclass': return `Thêm mã lớp ${b.code} (${gradeLow(b.grade)})`;
    case 'setuserclass': return `Đổi mã lớp của ${b.username} thành ${b.code || '(trống)'}`;
    case 'renameuser': return `Sửa tên ${b.username} thành "${b.name}"`;
    case 'approveuser': return `Duyệt tài khoản ${b.username}`;
    case 'approveall': return `Duyệt hàng loạt (${g}, mã ${b.cls || 'tất cả'})`;
    case 'export': return `Tải Excel kết quả đề ${id}`;
    case 'exportusers': return 'Tải Excel danh sách học sinh';
    case 'results': return `Xem kết quả đề ${id}`;
    case 'examstats': return `Xem thống kê đề ${id} (${b.cls || (b.grade ? gradeLow(b.grade) : 'tất cả')})`;
    case 'statsexport': return `Tải Excel thống kê đề ${id}`;
    case 'trendexport': return 'Tải Excel xu hướng điểm';
    case 'get': return `Tải JSON đề ${id}`;
    case 'delete': return `Thử xóa đề ${id}`;
    case 'clear': return `Thử xóa bài nộp của đề ${id}`;
    case 'deleteuser': return `Thử xóa tài khoản ${b.username}`;
    case 'delclass': return `Thử xóa mã lớp ${b.code}`;
    default: return action;
  }
}
const GREEN = 'FF166534', OK = 'FFDCFCE7', BAD = 'FFFEE2E2', HALF = 'FFFEF3C7';
const fmtTime = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }).replace(',', ''); // dd/mm/yyyy hh:mm:ss
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const r2 = (x) => Math.round(x * 100) / 100;

function tfText(a) { return a.map((v) => (v === true ? 'Đ' : v === false ? 'S' : '?')).join('-'); }
function ansText(q, v) {
  if (q.type === 'tf') return tfText(v);
  return v === null || v === '' ? '' : String(v);
}
function correctText(q) { return q.type === 'tf' ? tfText(q.answer) : String(q.answer); }

function headerRow(ws, cols) {
  const r = ws.addRow(cols);
  r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  r.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; });
  r.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

const relevantExams = (exams, c) => exams.filter((e) => e.classCode === c.code || (!e.classCode && (!e.grade || e.grade === c.grade)));

// Thống kê một đề trong một lớp: mỗi học sinh tính lần làm có điểm cao nhất.
async function classStats(store, row, scope) {
  const stu = scope.users, c = { code: scope.label, grade: scope.grade };
  const byKey = new Map(stu.map((u) => ['u:' + u.username, u]));
  const best = new Map(), cnt = new Map();
  for (const s of await store.listSubmissions(row.id)) {
    if (!byKey.has(s.key)) continue;
    cnt.set(s.key, (cnt.get(s.key) || 0) + 1);
    const p = best.get(s.key); if (!p || s.score > p.score) best.set(s.key, s);
  }
  const rows = [...best.entries()].map(([k, s]) => ({ name: byKey.get(k).name, username: byKey.get(k).displayName, score: r2(s.score), maxScore: s.maxScore, scale10: r2((s.score / s.maxScore) * 10), raw10: Math.round((s.score / s.maxScore) * 1e5) / 1e4, attempts: cnt.get(k), submittedAt: s.submittedAt }));
  rows.sort((a, b2) => b2.score - a.score || a.name.localeCompare(b2.name, 'vi'));
  rows.forEach((r, i) => { r.rank = i > 0 && r.score === rows[i - 1].score ? rows[i - 1].rank : i + 1; });
  const notYet = stu.filter((u) => !best.has('u:' + u.username)).map((u) => ({ name: u.name, username: u.displayName })).sort((a, b2) => a.name.localeCompare(b2.name, 'vi'));
  const sc = rows.map((r) => r.score).sort((a, b2) => a - b2), n = sc.length;
  const median = n ? (n % 2 ? sc[(n - 1) / 2] : (sc[n / 2 - 1] + sc[n / 2]) / 2) : 0;
  return { exam: { id: row.id, title: row.title, maxScore: row.maxScore, questionCount: row.questionCount }, cls: { code: c.code, grade: c.grade },
    stats: { students: stu.length, submitted: n, notYet: stu.length - n, avg: r2(mean(sc)), max: n ? sc[n - 1] : 0, min: n ? sc[0] : 0, median: r2(median) }, rows, notYet };
}

// Phạm vi thống kê: admin phụ chỉ trong một mã lớp được cấp; admin chính theo khối / mã lớp đang xem.
async function scopeOf(store, isMain, mine, p) {
  const users = (await store.listUsers()).filter((u) => u.status !== 'pending');
  const exams = await store.listExams();
  if (!isMain) {
    const c = (mine || []).find((x) => x.code === String(p.cls || '').toUpperCase());
    if (!c) return null;
    return { users: users.filter((u) => u.classCode === c.code), label: c.code, grade: c.grade, exams: relevantExams(exams, c), allowed: (e) => relevantExams([e], c).length > 0 };
  }
  const g = Number(p.grade) || 0, cls = String(p.cls || '');
  const real = g && cls && cls !== '*' ? cls.toUpperCase() : '';
  const inScope = (u) => (!g || u.grade === g) && (!g || cls === '' || (cls === '*' ? !u.classCode : u.classCode === real));
  const okE = (e) => (!g || !e.grade || e.grade === g) && (!real || !e.classCode || e.classCode === real);
  return { users: users.filter(inScope), label: !g ? 'Tất cả' : real || (cls === '*' ? `${gradeName(g)} · chung` : gradeName(g)), grade: g || 0, exams: exams.filter(okE), allowed: () => true };
}

// Xu hướng điểm (thang 10) theo từng bài, theo thời gian: của cả nhóm và của từng học sinh (lần làm cao nhất).
async function trendOf(store, scope) {
  const byKey = new Map(scope.users.map((u) => ['u:' + u.username, u]));
  const exams = [], per = new Map(scope.users.map((u) => [u.username, []]));
  for (const e of scope.exams) {
    const best = new Map(); let first = null;
    for (const s of await store.listSubmissions(e.id)) {
      if (!byKey.has(s.key)) continue;
      if (!first || s.submittedAt < first) first = s.submittedAt;
      const q = best.get(s.key); if (!q || s.score > q.score) best.set(s.key, s);
    }
    if (!best.size) continue;
    const v = [...best.values()].map((s) => (s.score / s.maxScore) * 10);
    exams.push({ id: e.id, title: e.title, date: first, n: best.size, avg: r2(mean(v)), max: r2(Math.max(...v)), min: r2(Math.min(...v)) });
    for (const [k, s] of best) per.get(byKey.get(k).username).push({ examId: e.id, title: e.title, date: s.submittedAt, score: r2(s.score), maxScore: s.maxScore, scale10: r2((s.score / s.maxScore) * 10) });
  }
  exams.sort((a, b2) => a.date.localeCompare(b2.date));
  const order = new Map(exams.map((e, i) => [e.id, i]));
  const students = scope.users.map((u) => ({ name: u.name, username: u.displayName, points: per.get(u.username).sort((a, b2) => order.get(a.examId) - order.get(b2.examId)) }))
    .sort((a, b2) => a.name.localeCompare(b2.name, 'vi'));
  return { label: scope.label, grade: scope.grade, exams, students };
}

async function trendWorkbook(t) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Sinh học – Thầy Phạm Minh Kiên';
  let ws = wb.addWorksheet('Điểm từng học sinh');
  headerRow(ws, ['STT', 'Họ và tên', 'Tài khoản', ...t.exams.map((e, i) => `Bài ${i + 1}: ${e.title}`), 'TB các bài']);
  const avgRow = ws.addRow(['', 'TRUNG BÌNH NHÓM', '', ...t.exams.map((e) => e.avg), r2(mean(t.exams.map((e) => e.avg)))]); avgRow.font = { bold: true };
  t.students.forEach((s, i) => {
    const m = new Map(s.points.map((p) => [p.examId, p.scale10]));
    const vals = t.exams.map((e) => (m.has(e.id) ? m.get(e.id) : ''));
    const got = vals.filter((x) => x !== '');
    ws.addRow([i + 1, s.name, s.username, ...vals, got.length ? r2(mean(got)) : '']);
  });
  [6, 28, 20, ...t.exams.map(() => 22), 12].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.addRow([]); ws.addRow(['Điểm quy về thang 10; ô trống là chưa nộp bài đó.']);
  ws = wb.addWorksheet('Xu hướng nhóm');
  headerRow(ws, ['Bài', 'Tên đề', 'Nộp đầu tiên', 'Số học sinh nộp', 'Điểm TB', 'Cao nhất', 'Thấp nhất']);
  t.exams.forEach((e, i) => ws.addRow([i + 1, e.title, fmtTime(e.date), e.n, e.avg, e.max, e.min]));
  [6, 44, 20, 16, 10, 10, 10].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// Làm tròn điểm (thang 10) tới bội số của `step` theo quy tắc thông thường (đúng nửa bước thì làm tròn lên), rồi đếm số học sinh ở từng mức.
const roundTo = (x, step) => Math.min(10, Math.floor(x / step + 0.5 + 1e-9) * step);
function bucket(rows, step) {
  const k = Math.round(10 / step), counts = Array(k + 1).fill(0);
  rows.forEach((r) => { counts[Math.round(roundTo(r.raw10, step) / step)]++; });
  return counts;
}

async function classWorkbook(row, c, d, order) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Sinh học – Thầy Phạm Minh Kiên';
  let ws = wb.addWorksheet('Xếp hạng');
  headerRow(ws, ['STT', 'Hạng', 'Họ và tên', 'Tài khoản', 'Điểm', 'Điểm tối đa', 'Điểm thang 10', 'Số lần làm', 'Thời gian nộp']);
  const list = order === 'asc' ? [...d.rows].reverse() : d.rows;
  list.forEach((r, i) => ws.addRow([i + 1, r.rank, r.name, r.username, r.score, r.maxScore, r.scale10, r.attempts, fmtTime(r.submittedAt)]));
  [6, 8, 28, 22, 9, 12, 14, 11, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws = wb.addWorksheet('Phân phối điểm');
  // Ba bảng cạnh nhau: làm tròn bước 0,25 / 0,5 / 1. Điểm thang 10, làm tròn theo quy tắc thông thường (đúng nửa bước thì lên).
  [[0.25, 1], [0.5, 5], [1, 9]].forEach(([step, col]) => {
    const counts = bucket(d.rows, step), h = ws.getRow(1);
    [`Điểm làm tròn ${String(step).replace('.', ',')}`, 'Số học sinh', 'Tỉ lệ'].forEach((t, j) => { const cell = h.getCell(col + j); cell.value = t; cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; cell.alignment = { horizontal: 'center', wrapText: true }; });
    counts.forEach((v, i) => { const r = ws.getRow(2 + i); r.getCell(col).value = i * step; r.getCell(col + 1).value = v; r.getCell(col + 2).value = d.stats.submitted ? v / d.stats.submitted : 0; r.getCell(col + 2).numFmt = '0%'; });
    [14, 12, 9].forEach((w, j) => (ws.getColumn(col + j).width = w));
  });
  ws.getColumn(4).width = 3; ws.getColumn(8).width = 3;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws = wb.addWorksheet('Chưa nộp');
  headerRow(ws, ['STT', 'Họ và tên', 'Tài khoản']);
  d.notYet.forEach((u, i) => ws.addRow([i + 1, u.name, u.username]));
  [6, 28, 22].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws = wb.addWorksheet('Thống kê chung');
  headerRow(ws, ['Chỉ số', 'Giá trị']);
  [['Đề', row.title], ['Mã lớp', c.code], ['Số học sinh đã duyệt', d.stats.students], ['Đã nộp', d.stats.submitted], ['Chưa nộp', d.stats.notYet], ['Điểm trung bình', d.stats.avg], ['Điểm trung vị', d.stats.median], ['Điểm cao nhất', d.stats.max], ['Điểm thấp nhất', d.stats.min], ['Điểm tối đa', row.maxScore], ['Ghi chú', 'Mỗi học sinh tính lần làm có điểm cao nhất.']].forEach((x) => ws.addRow(x));
  [26, 50].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function buildWorkbook(row, subs) {
  const exam = row.exam, qs = exam.questions;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sinh học – Thầy Phạm Minh Kiên';
  const idCols = ['STT', 'Họ và tên', 'Lớp', 'Trường', 'Tỉnh/Thành phố', 'Lần nộp', 'Thời gian nộp'];
  const idVals = (s, i) => [i + 1, s.name, s.className, s.school, s.province, s.attempt, fmtTime(s.submittedAt)];

  // 1. Tổng hợp
  let ws = wb.addWorksheet('Tổng hợp');
  headerRow(ws, [...idCols, 'Điểm', 'Điểm tối đa', 'Tỉ lệ (%)']);
  subs.forEach((s, i) => ws.addRow([...idVals(s, i), s.score, s.maxScore, r2((s.score / s.maxScore) * 100)]));
  [6, 26, 10, 30, 20, 9, 20, 9, 11, 11].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  // 2. Đáp án đã chọn
  ws = wb.addWorksheet('Đáp án đã chọn');
  headerRow(ws, [...idCols, ...qs.map((_, i) => `Câu ${i + 1}`)]);
  const key = ws.addRow(['', 'ĐÁP ÁN ĐÚNG', '', '', '', '', '', ...qs.map(correctText)]);
  key.font = { bold: true }; key.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } }; });
  subs.forEach((s, i) => {
    const r = ws.addRow([...idVals(s, i), ...qs.map((q, k) => ansText(q, s.answers[k]))]);
    qs.forEach((q, k) => {
      const d = s.detail[k]; const c = r.getCell(8 + k);
      const color = d.isCorrect ? OK : (q.type === 'tf' && d.earned > 0 ? HALF : BAD);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
      c.alignment = { horizontal: 'center' };
    });
  });
  [6, 26, 10, 30, 20, 9, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  qs.forEach((_, k) => (ws.getColumn(8 + k).width = 9));
  ws.getRow(2).eachCell((c, n) => { if (n > 7) c.alignment = { horizontal: 'center' }; });

  // 3. Điểm từng câu
  ws = wb.addWorksheet('Điểm từng câu');
  headerRow(ws, [...idCols, ...qs.map((_, i) => `Câu ${i + 1}`), 'Tổng']);
  const mx = ws.addRow(['', 'ĐIỂM TỐI ĐA', '', '', '', '', '', ...qs.map((q) => q.points), exam.maxScore]);
  mx.font = { bold: true };
  subs.forEach((s, i) => ws.addRow([...idVals(s, i), ...s.detail.map((d) => d.earned), s.score]));
  [6, 26, 10, 30, 20, 9, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  // 4. Thống kê câu hỏi
  ws = wb.addWorksheet('Thống kê câu hỏi');
  headerRow(ws, ['Câu', 'Dạng', 'Đáp án đúng', '% làm đúng hoàn toàn', 'Điểm TB', 'Điểm tối đa', 'Phân bố lựa chọn']);
  const n = subs.length;
  qs.forEach((q, k) => {
    const full = subs.filter((s) => s.detail[k].isCorrect).length;
    const avg = mean(subs.map((s) => s.detail[k].earned));
    let dist = '';
    if (q.type === 'mcq') {
      const c = { A: 0, B: 0, C: 0, D: 0, 'bỏ trống': 0 };
      subs.forEach((s) => { c[s.answers[k] || 'bỏ trống']++; });
      dist = Object.entries(c).map(([a, v]) => `${a}: ${v}`).join(' | ');
    } else if (q.type === 'tf') {
      dist = 'Tỉ lệ chọn đúng từng ý – ' + 'abcd'.split('').map((l, j) => `${l}) ${n ? Math.round((subs.filter((s) => s.detail[k].parts && s.detail[k].parts[j]).length / n) * 100) : 0}%`).join(' | ');
    } else {
      const c = {};
      subs.forEach((s) => { const a = s.answers[k] || '(trống)'; c[a] = (c[a] || 0) + 1; });
      dist = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([a, v]) => `"${a}": ${v}`).join(' | ');
    }
    ws.addRow([k + 1, { mcq: 'Trắc nghiệm', tf: 'Đúng/Sai', short: 'Trả lời ngắn' }[q.type], correctText(q), n ? full / n : 0, r2(avg), q.points, dist]);
    ws.getCell(`D${k + 2}`).numFmt = '0%';
  });
  [6, 14, 14, 20, 10, 12, 80].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.addRow([]); ws.addRow(['Ghi chú: thống kê tính trên tất cả lượt nộp, gồm cả các lần làm lại.']);

  // 5. Theo tỉnh và trường
  ws = wb.addWorksheet('Theo tỉnh và trường');
  headerRow(ws, ['Tỉnh/Thành phố', 'Trường', 'Số bài nộp', 'Điểm TB', 'Điểm cao nhất', 'Điểm thấp nhất']);
  const groups = new Map();
  subs.forEach((s) => { const k2 = `${s.province}|${s.school}`; (groups.get(k2) || groups.set(k2, []).get(k2)).push(s); });
  [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'vi')).forEach(([k2, arr]) => {
    const [p, sc] = k2.split('|'); const sc2 = arr.map((s) => s.score);
    ws.addRow([p, sc, arr.length, r2(mean(sc2)), Math.max(...sc2), Math.min(...sc2)]);
  });
  [22, 36, 12, 10, 14, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function usersWorkbook(users) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sinh học – Thầy Phạm Minh Kiên';
  const ws = wb.addWorksheet('Tài khoản học sinh');
  headerRow(ws, ['STT', 'Tên đăng nhập', 'Mật khẩu', 'Họ và tên', 'Khối', 'Mã lớp', 'Trường', 'Tỉnh/Thành phố', 'Đăng ký lúc']);
  users.forEach((u, i) => ws.addRow([i + 1, u.displayName, decryptPw(u.pwEnc), u.name, gradeShort(u.grade), u.classCode || '', u.school, u.province, fmtTime(u.createdAt)]));
  [6, 26, 18, 28, 8, 12, 32, 20, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export default wrap(async (req, res) => {
  const action = String(req.query?.action || '');

  if (action === 'login') {
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (!process.env.ADMIN_PASSWORD) return send(res, 500, { error: 'Chưa đặt biến môi trường ADMIN_PASSWORD trên Vercel.' });
    const lb = body(req), un = String(lb.username || '').trim().toLowerCase();
    if (un) {  // admin phụ
      const st0 = await getStore();
      const row = await st0.getAdmin(un);
      const good = row && !row.disabled && (row.pwEnc ? pwEquals(row.pwEnc, String(lb.password || '')) : checkHash(String(lb.password || ''), row.pwHash));
      try { await st0.addLog({ admin: un, action: 'login', detail: good ? 'Đăng nhập' : row?.disabled ? 'Đăng nhập bị chặn (tài khoản đã khóa)' : 'Đăng nhập sai tên hoặc mật khẩu', ok: !!good }); } catch {}
      if (!good) { await sleep(800); return send(res, 401, { error: 'Sai tên đăng nhập hoặc mật khẩu admin.' }); }
      return send(res, 200, { token: makeToken('sub', un) });
    }
    if (!checkPassword(String(lb.password || ''))) { await sleep(800); return send(res, 401, { error: 'Sai mật khẩu.' }); }
    return send(res, 200, { token: makeToken() });
  }

  const who = adminOf(req);
  if (!who) return send(res, 401, { error: 'Cần đăng nhập quản trị.' });
  const store = await getStore();
  const b = body(req);
  const id = String(req.query?.id || b.id || '');
  const isMain = who.role === 'main';
  if (!isMain) {
    const row = await store.getAdmin(who.name);
    if (!row || row.disabled) return send(res, 401, { error: 'Tài khoản admin phụ đã bị khóa hoặc xóa.' });
    if (LOGGED.has(action)) res.__log = { store, admin: who.name, action, detail: describe(action, b, id) };
    if (MAIN_ONLY.has(action)) return send(res, 403, { error: 'Chỉ admin chính mới dùng được mục này.' });
    if (!SUB_ALLOWED.has(action)) return send(res, 403, { error: 'Mục này chỉ admin chính dùng được.' });
  }

  // Phạm vi của admin phụ: chỉ những mã lớp thầy cấp (và còn tồn tại).
  let mine = null;
  if (!isMain) {
    const row = await store.getAdmin(who.name), all = await store.listClasses();
    mine = all.filter((c) => (row.classes || []).includes(c.code));
  }
  const mineCodes = () => (mine || []).map((c) => c.code);

  switch (action) {
    case 'whoami': return send(res, 200, { me: { role: who.role, name: who.name } });
    case 'subhome': {
      if (isMain) return send(res, 403, { error: 'Trang này dành cho admin phụ. Thầy dùng trang /admin.' });
      const row = await store.getAdmin(who.name), users = await store.listUsers(), exams = await store.listExams();
      const out = [];
      for (const c of mine) {
        const stu = users.filter((u) => u.classCode === c.code);
        const ok = stu.filter((u) => u.status !== 'pending');
        const myExams = relevantExams(exams, c);
        const list = [];
        for (const e of myExams) {
          const keys = new Set(ok.map((u) => 'u:' + u.username));
          const done = new Set((await store.listSubmissions(e.id)).filter((s) => keys.has(s.key)).map((s) => s.key));
          list.push({ id: e.id, title: e.title, status: e.status, maxScore: e.maxScore, questionCount: e.questionCount, own: e.classCode === c.code, submitted: done.size, total: ok.length });
        }
        out.push({ code: c.code, grade: c.grade, students: stu.map((u) => ({ username: u.displayName, name: u.name, status: u.status || 'approved', createdAt: u.createdAt })), exams: list });
      }
      return send(res, 200, { me: { name: who.name, displayName: row.displayName }, classes: out });
    }
    case 'examstats': case 'statsexport': {
      const p = { ...(req.query || {}), ...b };
      const scope = await scopeOf(store, isMain, mine, p);
      if (!scope) return send(res, 403, { error: 'Thầy chưa cấp mã lớp này cho em.' });
      const row = await store.getExam(id);
      if (!row) return send(res, 404, { error: 'Không thấy đề.' });
      if (!scope.allowed(row)) return send(res, 404, { error: 'Không thấy đề trong phạm vi lớp này.' });
      const data = await classStats(store, row, scope);
      if (action === 'examstats') return send(res, 200, data);
      await flushLog(res, true);
      const buf = await classWorkbook(row, data.cls, data, p.order === 'asc' ? 'asc' : 'desc');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="thong-ke-${row.id}.xlsx"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }
    case 'trend': case 'trendexport': {
      const p = { ...(req.query || {}), ...b };
      const scope = await scopeOf(store, isMain, mine, p);
      if (!scope) return send(res, 403, { error: 'Thầy chưa cấp mã lớp này cho em.' });
      const t = await trendOf(store, scope);
      if (action === 'trend') return send(res, 200, t);
      await flushLog(res, true);
      const buf = await trendWorkbook(t);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="xu-huong-diem.xlsx"');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }
    case 'setadminclasses': {
      const un = String(b.username || '').toLowerCase();
      if (!(await store.getAdmin(un))) return send(res, 404, { error: 'Không thấy admin phụ.' });
      const valid = new Set((await store.listClasses()).map((c) => c.code));
      const arr = [...new Set((Array.isArray(b.classes) ? b.classes : []).map((x) => String(x).toUpperCase()).filter((x) => valid.has(x)))];
      await store.setAdminClasses(un, arr); return send(res, 200, { ok: true, classes: arr });
    }
    case 'list':
      return send(res, 200, { exams: sortExams(await store.listExams()), classes: await store.listClasses(), me: { role: who.role, name: who.name } });
    case 'get': {
      const row = await store.getExam(id);
      return row ? send(res, 200, { exam: row.exam }) : send(res, 404, { error: 'Không thấy đề.' });
    }
    case 'import': {
      const v = validateExam(b.exam);
      if (!v.ok) return send(res, 400, { error: 'Đề chưa hợp lệ.', details: v.errors });
      if (v.exam.classCode && !(await store.listClasses()).some((c) => c.code === v.exam.classCode && c.grade === v.exam.grade)) return send(res, 400, { error: 'Đề chưa hợp lệ.', details: [`Mã lớp "${v.exam.classCode}" chưa có trong ${gradeLow(v.exam.grade)}. Thầy thêm mã lớp ở trang quản trị trước.`] });
      const done = await store.createExam(v.exam, b.replace === true);
      if (!done) return send(res, 409, { error: `Đã có đề với id "${v.exam.id}". Tick "ghi đè" nếu muốn thay.` });
      return send(res, 200, { ok: true, id: v.exam.id, questions: v.exam.questions.length, maxScore: v.exam.maxScore });
    }
    case 'status':
      if (!(await store.getExam(id))) return send(res, 404, { error: 'Không thấy đề.' });
      await store.setStatus(id, b.status === 'open' ? 'open' : 'locked');
      return send(res, 200, { ok: true });
    case 'setdesc': {
      if (!(await store.getExam(id))) return send(res, 404, { error: 'Không thấy đề.' });
      const t = String(b.description || '').trim();
      if (t.length > 1000) return send(res, 400, { error: 'Mô tả tối đa 1000 ký tự.' });
      await store.setDescription(id, t); return send(res, 200, { ok: true });
    }
    case 'setduration': {
      if (!(await store.getExam(id))) return send(res, 404, { error: 'Không thấy đề.' });
      const m = Math.round(Number(b.minutes));
      await store.setDuration(id, Number.isFinite(m) && m >= 1 && m <= 300 ? m : 0);
      return send(res, 200, { ok: true });
    }
    case 'setgrade': {
      if (!(await store.getExam(id))) return send(res, 404, { error: 'Không thấy đề.' });
      const g = Number(b.grade);
      await store.setGrade(id, isGrade(g) ? g : null);
      await store.setClassCode(id, '');
      return send(res, 200, { ok: true });
    }
    case 'addclass': {
      const g = Number(b.grade), code = normClass(b.code);
      if (!isGrade(g)) return send(res, 400, { error: 'Chọn khối 10, 11, 12 hoặc Khoa học tự nhiên.' });
      if (!validClass(code)) return send(res, 400, { error: 'Mã lớp gồm 2–20 ký tự: chữ không dấu, số và . _ - (không dấu cách).' });
      if (!(await store.addClass(code, g))) return send(res, 409, { error: `Mã lớp "${code}" đã có.` });
      return send(res, 200, { ok: true, code });
    }
    case 'delclass': {
      const code = normClass(b.code);
      await store.deleteClass(code);
      for (const e of await store.listExams()) if (e.classCode === code) await store.setClassCode(e.id, '');
      return send(res, 200, { ok: true });
    }
    case 'setclass': {
      const row = await store.getExam(id);
      if (!row) return send(res, 404, { error: 'Không thấy đề.' });
      const code = normClass(b.code);
      if (code) {
        if (!row.exam.grade) return send(res, 400, { error: 'Đề phải thuộc một khối (10, 11, 12 hoặc Khoa học tự nhiên) trước khi gán mã lớp.' });
        if (!(await store.listClasses()).some((c) => c.code === code && c.grade === row.exam.grade)) return send(res, 400, { error: 'Mã lớp này không thuộc khối của đề.' });
      }
      await store.setClassCode(id, code);
      return send(res, 200, { ok: true });
    }
    case 'setuserclass': {
      const u = await store.getUser(String(b.username || '').toLowerCase());
      if (!u) return send(res, 404, { error: 'Không thấy tài khoản.' });
      const code = normClass(b.code);
      if (code && !(await store.listClasses()).some((c) => c.code === code && c.grade === u.grade)) return send(res, 400, { error: `Mã lớp "${code}" chưa có trong ${gradeLow(u.grade)}. Thêm mã lớp trước.` });
      await store.setUserClass(u.username, code);
      return send(res, 200, { ok: true });
    }
    case 'approveuser': {
      const u = await store.getUser(String(b.username || '').toLowerCase());
      if (!u) return send(res, 404, { error: 'Không thấy tài khoản.' });
      if (!isMain && !mineCodes().includes(u.classCode)) return send(res, 403, { error: 'Tài khoản này không thuộc lớp thầy đã cấp cho em.' });
      await store.setUserStatus(u.username, 'approved'); return send(res, 200, { ok: true });
    }
    case 'approveall': {
      const g = Number(b.grade), cls = String(b.cls || '');
      if (!isMain && !mineCodes().includes(cls)) return send(res, 403, { error: 'Chỉ duyệt được trong lớp thầy đã cấp.' });
      let n = 0;
      for (const u of await store.listUsers()) {
        if (u.status !== 'pending') continue;
        if (!isMain && u.classCode !== cls) continue;
        if (g && u.grade !== g) continue;
        if (g && cls && !(cls === '*' ? !u.classCode : u.classCode === cls)) continue;
        await store.setUserStatus(u.username, 'approved'); n++;
      }
      return send(res, 200, { ok: true, approved: n });
    }
    case 'users': {
      const us = await store.listUsers();
      return send(res, 200, { users: us.map((u) => ({ username: u.displayName, password: decryptPw(u.pwEnc), name: u.name, grade: u.grade, classCode: u.classCode || '', status: u.status || 'approved', school: u.school, province: u.province, createdAt: u.createdAt })) });
    }
    case 'renameuser': {
      const name = String(b.name || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (name.length < 2) return send(res, 400, { error: 'Tên không hợp lệ.' });
      await store.renameUser(String(b.username || '').toLowerCase(), name); return send(res, 200, { ok: true });
    }
    case 'deleteuser': {
      await store.deleteUser(String(b.username || '').toLowerCase()); return send(res, 200, { ok: true });
    }
    case 'exportusers': {
      await flushLog(res, true);
      const g = Number(req.query?.grade), cls = String(req.query?.cls || '');
      const buf = await usersWorkbook((await store.listUsers()).filter((u) => u.status !== 'pending' && (!g || u.grade === g) && (g ? (cls === '' || (cls === '*' ? !u.classCode : u.classCode === cls)) : true)));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="tai-khoan-hoc-sinh.xlsx"');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }
    case 'listadmins': return send(res, 200, { admins: (await store.listAdmins()).map(({ pwEnc, ...a }) => ({ ...a, password: pwEnc ? decryptPw(pwEnc) : '' })) });
    case 'createadmin': {
      const un = String(b.username || '').trim().toLowerCase(), pw = String(b.password || '');
      if (!/^[a-z0-9._-]{3,30}$/.test(un)) return send(res, 400, { error: 'Tên đăng nhập admin phụ: 3–30 ký tự, chữ không dấu, số và . _ -' });
      if (pw.length < 6 || pw.length > 60) return send(res, 400, { error: 'Mật khẩu admin phụ từ 6 đến 60 ký tự.' });
      const dn = String(b.displayName || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 60) || un;
      if (!(await store.createAdmin(un, dn, hashPw(pw), encryptPw(pw)))) return send(res, 409, { error: 'Tên đăng nhập này đã có.' });
      return send(res, 200, { ok: true });
    }
    case 'setadminpw': {
      const pw = String(b.password || '');
      if (pw.length < 6 || pw.length > 60) return send(res, 400, { error: 'Mật khẩu từ 6 đến 60 ký tự.' });
      await store.setAdminPw(String(b.username || '').toLowerCase(), hashPw(pw), encryptPw(pw)); return send(res, 200, { ok: true });
    }
    case 'toggleadmin': await store.setAdminDisabled(String(b.username || '').toLowerCase(), b.disabled === true); return send(res, 200, { ok: true });
    case 'deleteadmin': await store.deleteAdmin(String(b.username || '').toLowerCase()); return send(res, 200, { ok: true });
    case 'log': return send(res, 200, { log: await store.listLog(500) });
    case 'pin':
      await store.pin(id); return send(res, 200, { ok: true });
    case 'delete':
      await store.deleteExam(id); return send(res, 200, { ok: true });
    case 'clear':
      await store.clearSubmissions(id); return send(res, 200, { ok: true });
    case 'results': {
      const row = await store.getExam(id);
      if (!row) return send(res, 404, { error: 'Không thấy đề.' });
      const subs = await store.listSubmissions(id);
      return send(res, 200, { exam: { id: row.id, title: row.title, maxScore: row.maxScore, questionCount: row.questionCount },
        rows: subs.map((s) => ({ id: s.id, name: s.name, className: s.className, school: s.school, province: s.province, attempt: s.attempt, score: s.score, maxScore: s.maxScore, submittedAt: s.submittedAt })) });
    }
    case 'export': {
      const row = await store.getExam(id);
      if (!row) return send(res, 404, { error: 'Không thấy đề.' });
      await flushLog(res, true);
      const buf = await buildWorkbook(row, await store.listSubmissions(id));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="ket-qua-${row.id}.xlsx"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }
    default:
      return send(res, 400, { error: 'Hành động không hợp lệ.' });
  }
});

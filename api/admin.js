import ExcelJS from 'exceljs';
import { getStore } from '../lib/store.js';
import { validateExam } from '../lib/validate.js';
import { checkPassword, makeToken, isAdmin } from '../lib/auth.js';
import { send, body, wrap } from '../lib/http.js';
import { sortExams } from './exams.js';
import { decryptPw, normClass, validClass } from '../lib/user.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  users.forEach((u, i) => ws.addRow([i + 1, u.displayName, decryptPw(u.pwEnc), u.name, u.grade, u.classCode || '', u.school, u.province, fmtTime(u.createdAt)]));
  [6, 26, 18, 28, 8, 12, 32, 20, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export default wrap(async (req, res) => {
  const action = String(req.query?.action || '');

  if (action === 'login') {
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (!process.env.ADMIN_PASSWORD) return send(res, 500, { error: 'Chưa đặt biến môi trường ADMIN_PASSWORD trên Vercel.' });
    if (!checkPassword(String(body(req).password || ''))) { await sleep(800); return send(res, 401, { error: 'Sai mật khẩu.' }); }
    return send(res, 200, { token: makeToken() });
  }

  if (!isAdmin(req)) return send(res, 401, { error: 'Cần đăng nhập quản trị.' });
  const store = await getStore();
  const b = body(req);
  const id = String(req.query?.id || b.id || '');

  switch (action) {
    case 'list':
      return send(res, 200, { exams: sortExams(await store.listExams()), classes: await store.listClasses() });
    case 'get': {
      const row = await store.getExam(id);
      return row ? send(res, 200, { exam: row.exam }) : send(res, 404, { error: 'Không thấy đề.' });
    }
    case 'import': {
      const v = validateExam(b.exam);
      if (!v.ok) return send(res, 400, { error: 'Đề chưa hợp lệ.', details: v.errors });
      if (v.exam.classCode && !(await store.listClasses()).some((c) => c.code === v.exam.classCode && c.grade === v.exam.grade)) return send(res, 400, { error: 'Đề chưa hợp lệ.', details: [`Mã lớp "${v.exam.classCode}" chưa có trong khối ${v.exam.grade}. Thầy thêm mã lớp ở trang quản trị trước.`] });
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
      await store.setGrade(id, [10, 11, 12].includes(g) ? g : null);
      await store.setClassCode(id, '');
      return send(res, 200, { ok: true });
    }
    case 'addclass': {
      const g = Number(b.grade), code = normClass(b.code);
      if (![10, 11, 12].includes(g)) return send(res, 400, { error: 'Chọn khối 10, 11 hoặc 12.' });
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
        if (!row.exam.grade) return send(res, 400, { error: 'Đề phải thuộc một khối (10, 11 hoặc 12) trước khi gán mã lớp.' });
        if (!(await store.listClasses()).some((c) => c.code === code && c.grade === row.exam.grade)) return send(res, 400, { error: 'Mã lớp này không thuộc khối của đề.' });
      }
      await store.setClassCode(id, code);
      return send(res, 200, { ok: true });
    }
    case 'setuserclass': {
      const u = await store.getUser(String(b.username || '').toLowerCase());
      if (!u) return send(res, 404, { error: 'Không thấy tài khoản.' });
      const code = normClass(b.code);
      if (code && !(await store.listClasses()).some((c) => c.code === code && c.grade === u.grade)) return send(res, 400, { error: `Mã lớp "${code}" chưa có trong khối ${u.grade}. Thêm mã lớp trước.` });
      await store.setUserClass(u.username, code);
      return send(res, 200, { ok: true });
    }
    case 'approveuser': {
      const u = await store.getUser(String(b.username || '').toLowerCase());
      if (!u) return send(res, 404, { error: 'Không thấy tài khoản.' });
      await store.setUserStatus(u.username, 'approved'); return send(res, 200, { ok: true });
    }
    case 'approveall': {
      const g = Number(b.grade), cls = String(b.cls || '');
      let n = 0;
      for (const u of await store.listUsers()) {
        if (u.status !== 'pending') continue;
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
      const g = Number(req.query?.grade), cls = String(req.query?.cls || '');
      const buf = await usersWorkbook((await store.listUsers()).filter((u) => u.status !== 'pending' && (!g || u.grade === g) && (g ? (cls === '' || (cls === '*' ? !u.classCode : u.classCode === cls)) : true)));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="tai-khoan-hoc-sinh.xlsx"');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buf);
    }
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

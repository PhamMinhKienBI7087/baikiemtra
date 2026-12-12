import { parseGrade } from './grades.js';
// Kiểm tra và chuẩn hóa JSON đề thi.
const DEFAULT_TF_SCALE = [0, 0.1, 0.25, 0.5, 1];
const DEFAULT_POINTS = { mcq: 0.25, tf: 1, short: 0.25 };
const r4 = (x) => Math.round(x * 10000) / 10000;

export function slugify(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}

const isStr = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const okImg = (v) => typeof v === 'string' && v.length <= 500 && (/^https:\/\//.test(v) || /^\/[A-Za-z0-9_\-./]+$/.test(v));

function tfBool(v) {
  if (v === true || v === 'Đ' || v === 'D' || v === 'đ') return true;
  if (v === false || v === 'S' || v === 's') return false;
  return null;
}

export function validateExam(input) {
  const errors = [];
  if (!input || typeof input !== 'object') return { ok: false, errors: ['Đề phải là một đối tượng JSON.'] };

  const title = input.title;
  if (!isStr(title, 3, 200)) errors.push('Thiếu "title" (3–200 ký tự).');
  const description = input.description == null ? '' : String(input.description);
  if (description.length > 1000) errors.push('"description" tối đa 1000 ký tự.');

  let id = input.id ? String(input.id) : slugify(title) + '-' + Math.random().toString(36).slice(2, 6);
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(id)) errors.push('"id" chỉ gồm chữ thường không dấu, số, dấu gạch ngang (3–60 ký tự).');

  let tfScale = DEFAULT_TF_SCALE;
  if (input.tfScale != null) {
    const t = input.tfScale;
    const good = Array.isArray(t) && t.length === 5 && t.every((x, i) => typeof x === 'number' && x >= 0 && x <= 1 && (i === 0 || x >= t[i - 1]));
    if (!good) errors.push('"tfScale" phải gồm 5 số tăng dần trong [0,1] (hệ số điểm khi đúng 0,1,2,3,4 ý).');
    else tfScale = t;
  }

  let maxAttempts = 0;
  if (input.maxAttempts != null) {
    if (!Number.isInteger(input.maxAttempts) || input.maxAttempts < 0 || input.maxAttempts > 50) errors.push('"maxAttempts" là số nguyên 0–50 (0 = không giới hạn).');
    else maxAttempts = input.maxAttempts;
  }

  let durationMin = 0;
  if (input.durationMin != null && input.durationMin !== '') {
    const dm = Number(input.durationMin);
    if (!Number.isInteger(dm) || dm < 0 || dm > 300) errors.push('"durationMin" là số phút nguyên 1–300 (bỏ trống hoặc 0 = không giới hạn).');
    else durationMin = dm;
  }
  const sched = {};
  let grade = null, classCode = '';
  if (input.grade != null && input.grade !== '') {
    if (parseGrade(input.grade) == null) errors.push('"grade" là 10, 11, 12 hoặc "KHTN" (bỏ trống nếu đề dành cho mọi khối).');
    else grade = parseGrade(input.grade);
  }
  if (input.classCode != null && input.classCode !== '') {
    classCode = String(input.classCode).toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9._-]{2,20}$/.test(classCode)) errors.push('"classCode" gồm 2–20 ký tự: chữ không dấu, số và . _ -');
    else if (!grade) errors.push('Đề có "classCode" thì phải có "grade" (10, 11, 12 hoặc "KHTN").');
  }
  for (const k of ['openAt', 'closeAt']) {
    if (input[k] != null && input[k] !== '') {
      if (typeof input[k] !== 'string' || Number.isNaN(Date.parse(input[k]))) errors.push(`"${k}" phải là thời điểm dạng 2026-12-09T21:00:00+07:00.`);
      else sched[k] = new Date(input[k]).toISOString();
    }
  }
  if (sched.openAt && sched.closeAt && Date.parse(sched.closeAt) <= Date.parse(sched.openAt)) errors.push('"closeAt" phải sau "openAt".');

  const qs = input.questions;
  if (!Array.isArray(qs) || qs.length < 1 || qs.length > 200) {
    errors.push('"questions" phải là mảng 1–200 câu.');
    return { ok: false, errors };
  }

  const questions = [];
  qs.forEach((q, i) => {
    const at = `Câu ${i + 1}: `;
    const err = (m) => errors.push(at + m);
    if (!q || typeof q !== 'object') return err('không phải đối tượng.');
    if (!['mcq', 'tf', 'short'].includes(q.type)) return err('"type" phải là mcq, tf hoặc short.');
    if (!isStr(q.text, 1, 3000)) err('thiếu "text" (≤ 3000 ký tự).');
    let points = q.points == null ? DEFAULT_POINTS[q.type] : q.points;
    if (typeof points !== 'number' || !(points > 0) || points > 100) { err('"points" phải là số dương.'); points = DEFAULT_POINTS[q.type]; }
    const out = { type: q.type, text: String(q.text || ''), points };
    if (q.image != null && q.image !== '') {
      if (!okImg(q.image)) err('"image" phải là đường dẫn https:// hoặc bắt đầu bằng "/".'); else out.image = q.image;
    }
    const ex = q.explanation;
    if (ex != null) {
      const okEx = typeof ex === 'string' ? ex.length <= 5000 : (Array.isArray(ex) && ex.length <= 8 && ex.every((s) => typeof s === 'string' && s.length <= 3000));
      if (!okEx) err('"explanation" phải là chuỗi (≤ 5000) hoặc mảng chuỗi.'); else out.explanation = ex;
    }
    if (q.type === 'mcq') {
      if (!Array.isArray(q.options) || q.options.length !== 4 || !q.options.every((o) => isStr(o, 1, 1000))) err('cần đúng 4 phương án A, B, C, D trong "options".');
      else out.options = q.options.map(String);
      if (!['A', 'B', 'C', 'D'].includes(q.answer)) err('"answer" phải là A, B, C hoặc D.'); else out.answer = q.answer;
    } else if (q.type === 'tf') {
      if (!Array.isArray(q.statements) || q.statements.length !== 4 || !q.statements.every((o) => isStr(o, 1, 1500))) err('cần đúng 4 ý a, b, c, d trong "statements".');
      else out.statements = q.statements.map(String);
      const a = Array.isArray(q.answer) ? q.answer.map(tfBool) : null;
      if (!a || a.length !== 4 || a.includes(null)) err('"answer" cần mảng 4 giá trị true/false (hoặc "Đ"/"S").'); else out.answer = a;
    } else {
      const a = String(q.answer == null ? '' : q.answer);
      if (!/^\d+(,\d+)?$/.test(a) || a.length > 4) err('"answer" phải là số tối đa 4 ký tự, dùng dấu phẩy (,) cho số thập phân, ví dụ "0,25" hoặc "3000" (nhập dạng chuỗi).');
      else out.answer = a;
    }
    questions.push(out);
  });

  if (errors.length) return { ok: false, errors };
  const maxScore = r4(questions.reduce((s, q) => s + q.points, 0));
  return { ok: true, exam: { id, title: title.trim(), description: description.trim(), tfScale, maxAttempts, ...(grade ? { grade } : {}), ...(classCode ? { classCode } : {}), ...(durationMin ? { durationMin } : {}), ...sched, questions, maxScore } };
}

// Bản gửi cho học sinh: bỏ đáp án và lời giải.
export function publicExam(exam) {
  return {
    id: exam.id, title: exam.title, description: exam.description, maxScore: exam.maxScore, maxAttempts: exam.maxAttempts,
    openAt: exam.openAt || null, closeAt: exam.closeAt || null, grade: exam.grade || null, classCode: exam.classCode || null, durationMin: exam.durationMin || 0,
    questions: exam.questions.map((q) => {
      const o = { type: q.type, text: q.text, points: q.points };
      if (q.image) o.image = q.image;
      if (q.options) o.options = q.options;
      if (q.statements) o.statements = q.statements;
      return o;
    }),
  };
}

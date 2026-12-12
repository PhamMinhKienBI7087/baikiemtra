import { gradeLow } from './grades.js';
// Tài khoản học sinh: mật khẩu mã hóa hai chiều (để thầy xem lại và đọc cho học sinh), phiên đăng nhập ký HMAC.
import crypto from 'node:crypto';

const TTL_MS = 30 * 24 * 60 * 60 * 1000;

function base() {
  const s = process.env.USER_SECRET || process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD;
  if (!s) { const e = new Error('no secret'); e.code = 'NO_ADMIN'; throw e; }
  return s;
}
const encKey = () => crypto.scryptSync('bkt-user-pw|' + base(), 'bkt-salt-1', 32);
const sigKey = () => 'bkt-user-sess|' + base();

export function encryptPw(pw) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([c.update(String(pw), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
export function decryptPw(b64) {
  try {
    const raw = Buffer.from(String(b64), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', encKey(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}
export function pwEquals(enc, pw) {
  const a = crypto.createHash('sha256').update(decryptPw(enc)).digest();
  const b = crypto.createHash('sha256').update(String(pw)).digest();
  return crypto.timingSafeEqual(a, b);
}

export function makeUserToken(username) {
  const p = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + TTL_MS })).toString('base64url');
  return p + '.' + crypto.createHmac('sha256', sigKey()).update(p).digest('hex');
}
export function readUserToken(token) {
  try {
    const [p, sig] = String(token || '').split('.');
    if (!p || !sig) return null;
    const want = crypto.createHmac('sha256', sigKey()).update(p).digest('hex');
    const ha = crypto.createHash('sha256').update(sig).digest(), hb = crypto.createHash('sha256').update(want).digest();
    if (!crypto.timingSafeEqual(ha, hb)) return null;
    const o = JSON.parse(Buffer.from(p, 'base64url').toString());
    return o.exp > Date.now() ? o.u : null;
  } catch { return null; }
}
// Lấy học sinh đang đăng nhập (hoặc null). Dùng header X-User-Token để không lẫn với token quản trị.
export async function currentUser(req, store) {
  const u = readUserToken(req.headers['x-user-token']);
  const row = u ? await store.getUser(u) : null;
  return row && row.status !== 'pending' ? row : null;
}
export const publicUser = (u) => ({ username: u.displayName, name: u.name, grade: u.grade, classCode: u.classCode || '', school: u.school, province: u.province });
// Mã lớp: viết hoa, bỏ dấu cách; 2–20 ký tự gồm chữ không dấu, số và . _ -
export const normClass = (s) => String(s || '').normalize('NFC').toUpperCase().replace(/\s+/g, '').slice(0, 20);
export const validClass = (c) => /^[A-Z0-9._-]{2,20}$/.test(c);
// Học sinh có được thấy/làm đề này không: đề có khối thì đúng khối; đề có mã lớp thì đúng mã lớp.
export function canAccess(exam, user) {
  if (!exam.grade) return true;
  if (!user || user.grade !== exam.grade) return false;
  return !exam.classCode || user.classCode === exam.classCode;
}
export const denyMsg = (exam) => exam.classCode ? `Bài này dành cho ${gradeLow(exam.grade)}, mã lớp ${exam.classCode}.` : `Bài này dành cho học sinh ${gradeLow(exam.grade)}.`;

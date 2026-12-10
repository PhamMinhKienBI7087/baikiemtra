import crypto from 'node:crypto';

const TTL_MS = 12 * 60 * 60 * 1000; // phiên quản trị 12 giờ

function secret() {
  const s = process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD;
  if (!s) { const e = new Error('no admin password'); e.code = 'NO_ADMIN'; throw e; }
  return 'bkt-sinh|' + s;
}

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('hex');
}

function safeEq(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function checkPassword(pw) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real) return false;
  return safeEq(pw || '', real);
}

// Phiên quản trị: admin chính (role 'main') hoặc admin phụ (role 'sub', kèm tên tài khoản).
export function makeToken(role = 'main', name = '') {
  const exp = String(Date.now() + TTL_MS);
  if (role === 'main') return exp + '.' + sign(exp);
  const p = Buffer.from(JSON.stringify({ e: Number(exp), r: role, n: name })).toString('base64url');
  return p + '.' + sign(p);
}

// Trả về { role, name } hoặc null.
export function adminInfo(token) {
  try {
    if (!token) return null;
    const [a, sig] = String(token).split('.');
    if (!a || !sig || !safeEq(sig, sign(a))) return null;
    if (/^\d+$/.test(a)) return Number(a) < Date.now() ? null : { role: 'main', name: '' };
    const o = JSON.parse(Buffer.from(a, 'base64url').toString());
    return o.e < Date.now() ? null : { role: o.r === 'sub' ? 'sub' : 'main', name: String(o.n || '') };
  } catch { return null; }
}
export const verifyToken = (token) => !!adminInfo(token);

export function adminOf(req) {
  const h = String(req.headers['authorization'] || '');
  return h.startsWith('Bearer ') ? adminInfo(h.slice(7)) : null;
}
export const isAdmin = (req) => !!adminOf(req);

export function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
export function checkHash(pw, stored) {
  try {
    const [salt, h] = String(stored).split(':');
    return safeEq(crypto.scryptSync(String(pw), salt, 32).toString('hex'), h);
  } catch { return false; }
}

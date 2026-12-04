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

export function makeToken() {
  const exp = String(Date.now() + TTL_MS);
  return exp + '.' + sign(exp);
}

export function verifyToken(token) {
  try {
    if (!token) return false;
    const [exp, sig] = String(token).split('.');
    if (!exp || !sig || Number(exp) < Date.now()) return false;
    return safeEq(sig, sign(exp));
  } catch { return false; }
}

export function isAdmin(req) {
  const h = String(req.headers['authorization'] || '');
  return h.startsWith('Bearer ') && verifyToken(h.slice(7));
}

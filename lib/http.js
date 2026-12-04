// Tiện ích dùng chung cho các hàm API
export function send(res, status, obj) {
  res.status(status).setHeader('Cache-Control', 'no-store');
  res.json(obj);
}

export function body(req) {
  let b = req.body;
  if (typeof b === 'string') {
    try { b = JSON.parse(b); } catch { b = {}; }
  }
  return b && typeof b === 'object' ? b : {};
}

export function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket?.remoteAddress || 'unknown';
}

export function wrap(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e && e.code === 'NO_DB') {
        return send(res, 500, { error: 'Chưa gắn kho dữ liệu (DATABASE_URL). Xem README, bước 3.' });
      }
      console.error(e);
      send(res, 500, { error: 'Lỗi máy chủ. Thầy xem log trên Vercel để biết chi tiết.' });
    }
  };
}

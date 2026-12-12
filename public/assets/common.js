// Hàm dùng chung cho các trang
// Các khối: 10, 11, 12 và khối Khoa học tự nhiên (mã nội bộ 99).
export const KHTN = 99;
export const GRADES = [10, 11, 12, KHTN];
export const gradeName = (g) => (Number(g) === KHTN ? 'Khoa học tự nhiên' : 'Lớp ' + g);
export const gradeLow = (g) => (Number(g) === KHTN ? 'khối Khoa học tự nhiên' : 'lớp ' + g);
export const gradeShort = (g) => (Number(g) === KHTN ? 'KHTN' : g);
export const LEAF = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 19c0-8 4-14 15-15 0 11-6 15-13 15" fill="#a3e635"/><path d="M4 20c3-6 7-9 12-11" stroke="#14532d" stroke-width="1.6" stroke-linecap="round"/></svg>';

export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Định dạng nội dung câu hỏi: **đậm**, *nghiêng* (ký hiệu gene), ^trên^, ~dưới~, xuống dòng.
export function fmt(s) {
  return esc(s)
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*\n]+)\*/g, '<i>$1</i>')
    .replace(/\^([^^\n]+)\^/g, '<sup>$1</sup>')
    .replace(/~([^~\n]+)~/g, '<sub>$1</sub>')
    .replace(/\n/g, '<br>');
}

// Banner dùng chung cho mọi trang. size: 'full' (trang chủ) hoặc 'sm' (trang quản trị, trang làm bài).
export function header(rightHtml = '', hero = { line: 'BÀI KIỂM TRA SINH HỌC TRỰC TUYẾN', desc: '', size: 'sm' }) {
  return `<header class="site-head"><div class="wrap">
    <div class="logo">${LEAF}</div>
    <div class="brand"><h1>SINH HỌC</h1><p>Thầy Phạm Minh Kiên</p></div>${rightHtml}
  </div></header>
  <section class="hero ${hero.size === 'full' ? '' : 'hero-sm'}" aria-label="Thầy Phạm Minh Kiên"><div class="hero-in"><div class="hero-img" role="img" aria-label="Thầy Phạm Minh Kiên cùng học sinh"></div>
    <div class="hero-tx"><p class="hero-k">THẦY</p><h2 class="hero-n">PHẠM MINH KIÊN</h2>
      <p class="hero-s">${hero.line}</p>${hero.desc ? `<p class="hero-d">${hero.desc}</p>` : ''}</div></div></section>`;
}

export function footer() {
  return '<footer><div class="wrap">Môn Sinh học · Thầy Phạm Minh Kiên</div></footer>';
}

export async function api(path, opts = {}, token) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && typeof opts.body !== 'string') { headers['Content-Type'] = 'application/json'; opts = { ...opts, body: JSON.stringify(opts.body) }; }
  if (token) headers.Authorization = 'Bearer ' + token;
  try { const ut = localStorage.getItem('bkt_user'); if (ut) headers['X-User-Token'] = ut; } catch {}
  const res = await fetch(path, { ...opts, headers });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) { const e = new Error(data.error || 'Có lỗi xảy ra'); e.status = res.status; e.data = data; throw e; }
    return data;
  }
  if (!res.ok) throw new Error('Có lỗi xảy ra');
  return res;
}

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
  sget(k) { try { return sessionStorage.getItem(k) || (k === 'bkt_admin' ? localStorage.getItem(k) : null); } catch { return null; } },
  sset(k, v) { try { sessionStorage.setItem(k, v); } catch {} if (k === 'bkt_admin') { try { localStorage.setItem(k, v); } catch {} } },
  sdel(k) { try { sessionStorage.removeItem(k); } catch {} if (k === 'bkt_admin') { try { localStorage.removeItem(k); } catch {} } },
};

export const num = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

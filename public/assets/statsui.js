// Biểu đồ và màn hình thống kê dùng chung cho trang admin chính (/admin) và admin phụ (/admin2).
import { esc, num } from '/assets/common.js';

const G = '#166534', G2 = '#15803d', GRID = '#d6e8dc', TX = '#14532d', MUTE = '#5b6f63';
const FONT = 'Inter, Arial, sans-serif';
const fmtT = (iso) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
const fmtD = (iso) => new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

if (!document.getElementById('statsui-css')) {
  const st = document.createElement('style'); st.id = 'statsui-css';
  st.textContent = '.sv{width:100%;height:auto;display:block;background:#fff;border-radius:10px}.lk{background:none;border:0;padding:0;font:inherit;color:#166534;font-weight:700;text-decoration:underline;cursor:pointer;text-align:left}.bh{fill:transparent;cursor:crosshair}.bh:hover{fill:rgba(21,128,61,.14)}.pt{fill:transparent;cursor:crosshair}.legend{display:flex;gap:14px;flex-wrap:wrap;margin:6px 0 0;font-size:.88rem}.legend i{display:inline-block;width:18px;height:4px;border-radius:2px;vertical-align:middle;margin-right:6px}td.num,th.num{text-align:right}';
  document.head.appendChild(st);
}

const head = (W, title, sub) => `<rect width="${W}" height="100%" fill="#fff"/><text x="${W / 2}" y="26" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="700" fill="${TX}">${esc(title)}</text>${sub ? `<text x="${W / 2}" y="46" text-anchor="middle" font-family="${FONT}" font-size="12.5" fill="${MUTE}">${esc(sub)}</text>` : ''}`;

// Biểu đồ cột: số học sinh theo từng khoảng điểm 0–10.
// Làm tròn điểm thang 10 tới bội số của `step` (quy tắc thông thường: đúng nửa bước thì lên) rồi đếm học sinh ở từng mức.
export const roundTo = (x, step) => Math.min(10, Math.floor(x / step + 0.5 + 1e-9) * step);
export function bucket(rows, step) {
  const counts = Array(Math.round(10 / step) + 1).fill(0);
  rows.forEach((r) => { counts[Math.round(roundTo(r.raw10 ?? r.scale10, step) / step)]++; });
  return counts;
}
export function chartBar(hist, bstep, title, sub, tips = []) {
  const W = 720, H = 360, L = 56, R = 18, T = 66, B = 56, pw = W - L - R, ph = H - T - B;
  const mx = Math.max(1, ...hist), step = mx <= 5 ? 1 : mx <= 10 ? 2 : Math.ceil(mx / 5), top = Math.ceil(mx / step) * step;
  let g = '';
  for (let v = 0; v <= top; v += step) { const y = T + ph - (v / top) * ph; g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${GRID}"/><text x="${L - 8}" y="${y + 4}" text-anchor="end" font-family="${FONT}" font-size="12" fill="${MUTE}">${v}</text>`; }
  const bw = pw / hist.length, per = Math.round(1 / bstep), fs = bstep >= 1 ? 13 : bstep >= 0.5 ? 12 : 10.5;
  hist.forEach((v, i) => {
    const h = (v / top) * ph, x = L + i * bw + bw * (bstep < 0.5 ? 0.1 : 0.14), w = bw * (bstep < 0.5 ? 0.8 : 0.72), y = T + ph - h;
    g += `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(h, v ? 2 : 0)}" rx="${bstep < 0.5 ? 2.5 : 5}" fill="${G2}"/>`;
    if (v) g += `<text x="${x + w / 2}" y="${y - 5}" text-anchor="middle" font-family="${FONT}" font-size="${fs}" font-weight="700" fill="${TX}">${v}</text>`;
    const lab = bstep >= 1 || i % (bstep >= 0.5 ? 2 : per) === 0;   // 0,25: nhãn mỗi điểm nguyên; 0,5: mỗi 1; 1: mọi cột
    if (lab) g += `<text x="${x + w / 2}" y="${T + ph + 18}" text-anchor="middle" font-family="${FONT}" font-size="12" fill="${MUTE}">${num(i * bstep)}</text>`;
    else g += `<line x1="${x + w / 2}" x2="${x + w / 2}" y1="${T + ph}" y2="${T + ph + 4}" stroke="${G}"/>`;
    g += `<rect class="bh" x="${L + i * bw}" y="${T}" width="${bw}" height="${ph}" fill="transparent" data-tip="${esc(tips[i] || `Điểm ${num(i * bstep)}: ${v} học sinh`)}"/>`;   // vùng chỉ chuột phủ cả chiều cao cột
  });
  return `<svg class="sv" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">${head(W, title, sub)}${g}<line x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}" stroke="${G}" stroke-width="1.5"/>
    <text x="${W / 2}" y="${H - 10}" text-anchor="middle" font-family="${FONT}" font-size="12.5" fill="${MUTE}">Điểm sau làm tròn (bước ${num(bstep)}, thang 10)</text>
    <text transform="translate(14 ${T + ph / 2}) rotate(-90)" text-anchor="middle" font-family="${FONT}" font-size="12.5" fill="${MUTE}">Số học sinh</text></svg>`;
}

// Biểu đồ đường: nhiều chuỗi theo các bài (nhãn x = Bài 1, Bài 2, …), điểm thang 10.
export function chartLine(n, series, title, sub, notes = []) {
  const W = 720, L = 52, R = 22, T = 74, B = 44, ph = 240, H = T + ph + B + (notes.length ? notes.length * 16 + 10 : 0), pw = W - L - R;
  const X = (i) => (n === 1 ? L + pw / 2 : L + (i / (n - 1)) * pw), Y = (v) => T + ph - (v / 10) * ph;
  let g = '';
  for (let v = 0; v <= 10; v += 2) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${GRID}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-family="${FONT}" font-size="12" fill="${MUTE}">${v}</text>`;
  for (let i = 0; i < n; i++) g += `<text x="${X(i)}" y="${T + ph + 18}" text-anchor="middle" font-family="${FONT}" font-size="12" fill="${MUTE}">Bài ${i + 1}</text>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}" stroke="${G}" stroke-width="1.5"/>`;
  series.forEach((s) => {
    const pts = s.values.map((v, i) => (v == null ? null : [X(i), Y(v), v, i])).filter(Boolean);
    if (pts.length > 1) g += `<polyline fill="none" stroke="${s.color}" stroke-width="${s.width || 3}" ${s.dash ? 'stroke-dasharray="6 5"' : ''} stroke-linejoin="round" points="${pts.map((p) => p[0] + ',' + p[1]).join(' ')}"/>`;
    pts.forEach((p) => { g += `<circle cx="${p[0]}" cy="${p[1]}" r="${s.width > 2 ? 4.5 : 3.5}" fill="#fff" stroke="${s.color}" stroke-width="2.5"/><circle class="pt" cx="${p[0]}" cy="${p[1]}" r="12" fill="transparent" data-tip="${esc(`${s.name}: ${num(p[2])} điểm\n${notes[p[3]] || ''}`.trim())}"/>`; if (s.labels) g += `<text x="${p[0]}" y="${p[1] - 10}" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="700" fill="${s.color}">${num(p[2])}</text>`; });
  });
  let lx = L; const leg = series.map((s) => { const x = lx; lx += 30 + s.name.length * 7.2 + 18; return `<line x1="${x}" x2="${x + 22}" y1="58" y2="58" stroke="${s.color}" stroke-width="3" ${s.dash ? 'stroke-dasharray="6 5"' : ''}/><text x="${x + 28}" y="62" font-family="${FONT}" font-size="12.5" fill="${TX}">${esc(s.name)}</text>`; }).join('');
  const nt = notes.map((t, i) => `<text x="${L}" y="${T + ph + B + 14 + i * 16}" font-family="${FONT}" font-size="11.5" fill="${MUTE}">${esc(cut(t, 100))}</text>`).join('');
  return `<svg class="sv" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">${head(W, title, sub)}${leg}${g}${nt}</svg>`;
}

// Lưu một <svg> thành ảnh PNG.
export function savePng(svgEl, filename) {
  const xml = new XMLSerializer().serializeToString(svgEl);
  const w = Number(svgEl.getAttribute('width')), h = Number(svgEl.getAttribute('height'));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
}
const fig = (svg, name, pre = '', post = '') => `<div class="card">${pre}<div data-fig="${esc(name)}">${svg}</div><div style="margin-top:8px"><button class="btn sm ghost" data-png>Tải ảnh biểu đồ (PNG)</button></div>${post}</div>`;
function tipEl() {
  let t = document.getElementById('sv-tip');
  if (!t) { t = document.createElement('div'); t.id = 'sv-tip'; t.style.cssText = 'position:fixed;z-index:60;pointer-events:none;background:#14532d;color:#fff;padding:8px 11px;border-radius:9px;font-size:13px;line-height:1.5;max-width:280px;box-shadow:0 6px 20px rgba(0,0,0,.28);display:none;white-space:pre-line'; document.body.appendChild(t); }
  return t;
}
// Trỏ chuột (hoặc chạm trên điện thoại) vào cột / điểm của biểu đồ thì hiện chú thích.
function wireTips(el) {
  const t = tipEl();
  const show = (e) => {
    const n = e.target.closest && e.target.closest('[data-tip]');
    if (!n) { t.style.display = 'none'; return; }
    t.textContent = n.getAttribute('data-tip'); t.style.display = 'block';
    const w = t.offsetWidth, h = t.offsetHeight; let x = e.clientX + 14, y = e.clientY + 14;
    if (x + w > innerWidth - 8) x = e.clientX - w - 14; if (y + h > innerHeight - 8) y = e.clientY - h - 14;
    t.style.left = Math.max(8, x) + 'px'; t.style.top = Math.max(8, y) + 'px';
  };
  el.addEventListener('pointermove', show); el.addEventListener('pointerdown', show);
  el.addEventListener('pointerleave', () => (t.style.display = 'none'));
  window.addEventListener('scroll', () => (t.style.display = 'none'), { passive: true });
}
function wire(el) {
  wireTips(el); el.querySelectorAll('[data-png]').forEach((b) => (b.onclick = () => { const f = b.closest('.card').querySelector('[data-fig]'); savePng(f.querySelector('svg'), f.dataset.fig + '.png'); })); }
const tile = (v, l) => `<div class="stat"><b>${v}</b>${l}</div>`;
const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 50) || 'bieu-do';

// Thống kê một đề trong một nhóm: biểu đồ cột phân phối điểm + bảng xếp hạng.
export function renderExam(el, d, o) {
  const s = d.stats, rows = o.order === 'asc' ? [...d.rows].reverse() : d.rows, scope = d.cls.code;
  const counts = bucket(d.rows, o.step), who = counts.map(() => []);
  d.rows.forEach((r) => who[Math.round(roundTo(r.raw10 ?? r.scale10, o.step) / o.step)].push(r));
  const tips = counts.map((v, i) => {
    const lst = who[i].slice(0, 12).map((r) => `• ${r.name} (${num(r.scale10)})`).join('\n') + (who[i].length > 12 ? `\n… và ${who[i].length - 12} bạn khác` : '');
    return `Điểm ${num(i * o.step)}\n${v} học sinh${s.submitted ? ' · ' + num(Math.round((v / s.submitted) * 1000) / 10) + '%' : ''}${v ? '\n' + lst : ''}`;
  });
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px"><div><h2 style="margin:0">${esc(d.exam.title)}</h2><div class="note">${esc(scope)} · mỗi học sinh tính lần làm cao nhất</div></div><button class="btn ghost" data-back>← Quay lại</button></div>
    <div class="stats">${tile(s.submitted + ' / ' + s.students, 'đã nộp')}${tile(s.notYet, 'chưa nộp')}${tile(num(s.avg), 'điểm trung bình')}${tile(num(s.median), 'trung vị')}${tile(num(s.max), 'cao nhất')}${tile(num(s.min), 'thấp nhất')}</div>
    ${s.submitted ? fig(chartBar(counts, o.step, 'Phân phối điểm · ' + d.exam.title, `${scope} · ${s.submitted} học sinh đã nộp · làm tròn bước ${num(o.step)}`, tips), 'phan-phoi-diem-' + slug(d.exam.id + '-' + scope), `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><b>Làm tròn điểm:</b>${[1, 0.5, 0.25].map((x) => `<button class="btn sm ${o.step === x ? '' : 'ghost'}" data-step="${x}">bước ${num(x)}</button>`).join('')}</div>`, `<p class="note" style="margin:8px 0 0">Trỏ chuột vào từng cột để xem mức điểm, số học sinh và tên các bạn (trong ngoặc là điểm thật). Quy tắc làm tròn thông thường: đúng nửa bước trở lên thì làm tròn lên. Ví dụ bước 1: 8,49 → 8 còn 8,5 → 9; bước 0,25: 8,12 → 8 còn 8,13 → 8,25.</p>`) : '<div class="card empty">Chưa có học sinh nào nộp bài.</div>'}
    <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px"><h3 style="margin:0">Bảng xếp hạng (${d.rows.length})</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm ${o.order === 'desc' ? '' : 'ghost'}" data-o="desc">Cao → thấp</button><button class="btn sm ${o.order === 'asc' ? '' : 'ghost'}" data-o="asc">Thấp → cao</button><button class="btn sm" data-xl>Tải Excel</button></div></div>
      <p class="note" style="margin:6px 0 0">Bấm vào tên học sinh để xem biến động điểm theo thời gian.</p>
      <div class="scroll"><table class="res"><thead><tr><th>Hạng</th><th>Họ và tên</th><th>Tài khoản</th><th class="num">Điểm</th><th class="num">Thang 10</th><th class="num">Số lần làm</th><th>Nộp lúc</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.rank}</td><td><button class="lk" data-st="${esc(r.username)}">${esc(r.name)}</button></td><td>${esc(r.username)}</td><td class="num"><b>${num(r.score)}</b> / ${num(r.maxScore)}</td><td class="num">${num(r.scale10)}</td><td class="num">${r.attempts}</td><td>${fmtT(r.submittedAt)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa có bài nộp.</td></tr>'}</tbody></table></div></div>
    <div class="card"><h3 style="margin-top:0">Chưa nộp bài (${d.notYet.length})</h3>${d.notYet.length ? `<div class="scroll"><table class="res"><thead><tr><th>STT</th><th>Họ và tên</th><th>Tài khoản</th></tr></thead><tbody>${d.notYet.map((u, i) => `<tr><td>${i + 1}</td><td><button class="lk" data-st="${esc(u.username)}">${esc(u.name)}</button></td><td>${esc(u.username)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">Tất cả học sinh đã duyệt đều đã nộp.</p>'}</div>`;
  el.querySelector('[data-back]').onclick = o.onBack;
  el.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => o.onOrder(b.dataset.o)));
  el.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => o.onStep(Number(b.dataset.step))));
  el.querySelector('[data-xl]').onclick = (ev) => o.onExcel(ev.target);
  el.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => o.onStudent(b.dataset.st)));
  wire(el);
}

// Xu hướng điểm của cả nhóm qua các bài + danh sách học sinh.
export function renderTrend(el, t, o) {
  const n = t.exams.length;
  const body = n ? fig(chartLine(n, [
    { name: 'Điểm trung bình', color: G2, values: t.exams.map((e) => e.avg), labels: true, width: 3.5 },
    { name: 'Cao nhất', color: '#2563eb', values: t.exams.map((e) => e.max), dash: true, width: 2 },
    { name: 'Thấp nhất', color: '#dc2626', values: t.exams.map((e) => e.min), dash: true, width: 2 },
  ], 'Xu hướng điểm · ' + t.label, 'Điểm thang 10 theo từng bài kiểm tra, theo thời gian', t.exams.map((e, i) => `Bài ${i + 1}: ${e.title} (${fmtD(e.date)})`)), 'xu-huong-' + slug(t.label)) : '<div class="card empty">Chưa có bài nộp nào để vẽ xu hướng.</div>';
  el.innerHTML = `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px"><h3 style="margin:0">Xu hướng điểm · ${esc(t.label)}</h3><button class="btn sm" data-xt>Tải Excel xu hướng</button></div></div>${body}
    ${n ? `<div class="card"><h3 style="margin-top:0">Các bài theo thời gian</h3><div class="scroll"><table class="res"><thead><tr><th>Bài</th><th>Tên đề</th><th>Nộp đầu tiên</th><th class="num">Số nộp</th><th class="num">TB</th><th class="num">Cao nhất</th><th class="num">Thấp nhất</th></tr></thead><tbody>${t.exams.map((e, i) => `<tr><td>${i + 1}</td><td>${esc(e.title)}</td><td>${fmtT(e.date)}</td><td class="num">${e.n}</td><td class="num"><b>${num(e.avg)}</b></td><td class="num">${num(e.max)}</td><td class="num">${num(e.min)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="card"><h3 style="margin-top:0">Học sinh (${t.students.length})</h3><p class="note" style="margin:0 0 6px">Bấm vào tên để xem biến động điểm của học sinh đó theo thời gian.</p><div class="scroll"><table class="res"><thead><tr><th>STT</th><th>Họ và tên</th><th>Tài khoản</th><th class="num">Số bài đã nộp</th><th class="num">TB các bài</th></tr></thead><tbody>
      ${t.students.map((s, i) => { const v = s.points.map((p) => p.scale10); return `<tr><td>${i + 1}</td><td><button class="lk" data-st="${esc(s.username)}">${esc(s.name)}</button></td><td>${esc(s.username)}</td><td class="num">${v.length}${n ? ' / ' + n : ''}</td><td class="num">${v.length ? num(v.reduce((a, b) => a + b, 0) / v.length) : '–'}</td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">Chưa có học sinh nào.</td></tr>'}</tbody></table></div></div>`;
  el.querySelector('[data-xt]').onclick = (ev) => o.onExcel(ev.target);
  el.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => o.onStudent(b.dataset.st)));
  wire(el);
}

// Biến động điểm của một học sinh, kèm đường trung bình nhóm để so sánh.
export function renderStudent(el, t, username, o) {
  const s = t.students.find((x) => x.username === username);
  if (!s) { el.innerHTML = '<div class="card empty">Không thấy học sinh này.</div>'; return; }
  const n = t.exams.length, m = new Map(s.points.map((p) => [p.examId, p]));
  const mine = t.exams.map((e) => (m.has(e.id) ? m.get(e.id).scale10 : null));
  const got = mine.filter((x) => x != null);
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px"><div><h2 style="margin:0">${esc(s.name)}</h2><div class="note">Tài khoản ${esc(s.username)} · ${esc(t.label)}</div></div><button class="btn ghost" data-back>← Quay lại</button></div>
    <div class="stats">${tile(got.length + ' / ' + n, 'bài đã nộp')}${tile(got.length ? num(got.reduce((a, b) => a + b, 0) / got.length) : '–', 'điểm TB (thang 10)')}${tile(got.length ? num(Math.max(...got)) : '–', 'cao nhất')}${tile(got.length ? num(Math.min(...got)) : '–', 'thấp nhất')}</div>
    ${got.length ? fig(chartLine(n, [
      { name: s.name, color: G2, values: mine, labels: true, width: 3.5 },
      { name: 'Trung bình nhóm', color: '#9ca3af', values: t.exams.map((e) => e.avg), dash: true, width: 2 },
    ], 'Biến động điểm · ' + s.name, `${t.label} · điểm thang 10 theo từng bài, theo thời gian`, t.exams.map((e, i) => `Bài ${i + 1}: ${e.title} (${fmtD(e.date)})`)), 'bien-dong-diem-' + slug(s.name)) : '<div class="card empty">Học sinh này chưa nộp bài nào.</div>'}
    <div class="card"><h3 style="margin-top:0">Chi tiết từng bài</h3><div class="scroll"><table class="res"><thead><tr><th>Bài</th><th>Tên đề</th><th>Nộp lúc</th><th class="num">Điểm</th><th class="num">Thang 10</th><th class="num">TB nhóm</th><th class="num">So với nhóm</th></tr></thead><tbody>
    ${t.exams.map((e, i) => { const p = m.get(e.id); return `<tr><td>${i + 1}</td><td>${esc(e.title)}</td><td>${p ? fmtT(p.date) : '<span class="note">chưa nộp</span>'}</td><td class="num">${p ? `<b>${num(p.score)}</b> / ${num(p.maxScore)}` : '–'}</td><td class="num">${p ? num(p.scale10) : '–'}</td><td class="num">${num(e.avg)}</td><td class="num">${p ? (p.scale10 - e.avg >= 0 ? '+' : '') + num(p.scale10 - e.avg) : '–'}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">Chưa có bài nộp.</td></tr>'}</tbody></table></div></div>`;
  el.querySelector('[data-back]').onclick = o.onBack;
  wire(el);
}

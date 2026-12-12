import { isGrade, gradeLow } from '../lib/grades.js';
import { getStore } from '../lib/store.js';
import { send, body, wrap } from '../lib/http.js';
import { encryptPw, pwEquals, makeUserToken, currentUser, publicUser, normClass } from '../lib/user.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export default wrap(async (req, res) => {
  const action = String(req.query?.action || '');
  const store = await getStore();

  if (action === 'me') {
    const u = await currentUser(req, store);
    return u ? send(res, 200, { user: publicUser(u) }) : send(res, 401, { error: 'Chưa đăng nhập.' });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = body(req);

  if (action === 'register') {
    const display = clean(b.username, 40);
    const username = display.toLowerCase();
    const pw = String(b.password ?? '');
    const rawName = clean(b.name, 80), school = clean(b.school, 100), province = clean(b.province, 60);
    const grade = Number(b.grade);
    if (!/^[a-z0-9._@+-]{3,40}$/.test(username)) return send(res, 400, { error: 'Tên đăng nhập gồm 3–40 ký tự: chữ không dấu, số và . _ @ + -' });
    if (pw.length < 4 || pw.length > 40 || /[\u0000-\u001f\u007f]/.test(pw)) return send(res, 400, { error: 'Mật khẩu từ 4 đến 40 ký tự.' });
    const nm = normalizeName(rawName);
    if (nm.error) return send(res, 400, { error: nm.error });
    const name = nm.name;
    if (!isGrade(grade)) return send(res, 400, { error: 'Em chọn khối: lớp 10, 11, 12 hoặc Khoa học tự nhiên.' });
    if (school.length < 2) return send(res, 400, { error: 'Em nhập tên trường.' });
    if (province.length < 2) return send(res, 400, { error: 'Em nhập tỉnh/thành phố.' });
    const classCode = normClass(b.classCode);
    const gradeClasses = (await store.listClasses()).filter((c) => c.grade === grade);
    if (gradeClasses.length) {
      if (!classCode) return send(res, 400, { error: 'Em nhập mã lớp do thầy cung cấp.' });
      if (!gradeClasses.some((c) => c.code === classCode)) return send(res, 400, { error: `Mã lớp "${classCode}" chưa đúng với ${gradeLow(grade)}. Em hỏi lại thầy mã lớp nhé.` });
    }
    const ok = await store.createUser({ username, displayName: display, name, grade, classCode: gradeClasses.length ? classCode : '', status: 'pending', school, province, pwEnc: encryptPw(pw) });
    if (!ok) return send(res, 409, { error: 'Tên đăng nhập này đã có người dùng, em chọn tên khác nhé.' });
    return send(res, 200, { pending: true, message: 'Đã gửi đăng ký. Tài khoản của em đang chờ thầy duyệt; thầy duyệt xong em đăng nhập là làm bài được.' });
  }

  if (action === 'login') {
    const username = clean(b.username, 40).toLowerCase();
    const u = username ? await store.getUser(username) : null;
    if (!u || !pwEquals(u.pwEnc, String(b.password ?? ''))) { await sleep(700); return send(res, 401, { error: 'Sai tên đăng nhập hoặc mật khẩu.' }); }
    if (u.status === 'pending') return send(res, 403, { error: 'Tài khoản của em đang chờ thầy duyệt. Thầy duyệt xong em đăng nhập lại nhé.', pending: true });
    return send(res, 200, { token: makeUserToken(username), user: publicUser(u) });
  }
  return send(res, 404, { error: 'Không có thao tác này.' });
});


// Chuẩn hóa họ tên tiếng Việt: NFC, bỏ khoảng trắng thừa, viết hoa chữ cái đầu mỗi từ.
export function normalizeName(raw) {
  let t = String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!/^[\p{L}' .-]+$/u.test(t)) return { error: 'Họ tên chỉ gồm chữ cái tiếng Việt, không dùng số hay ký hiệu.' };
  const words = t.split(' ').filter(Boolean);
  if (words.length < 2 || words.length > 7 || words.some(w => w.replace(/[^\p{L}]/gu, '').length < 1)) return { error: 'Em nhập họ và tên thật đầy đủ nhé (ít nhất 2 từ).' };
  if (!/[^\u0000-\u007f]/.test(t)) return { error: 'Em nhập họ tên thật bằng tiếng Việt CÓ DẤU nhé (ví dụ: Nguyễn Văn An).' };
  if (!/^[\p{L} ]+$/u.test(t) || words.some(w => w.length > 12)) return { error: 'Họ tên chưa hợp lệ, em kiểm tra lại nhé.' };
  const name = words.map(w => w.charAt(0).toLocaleUpperCase('vi') + w.slice(1).toLocaleLowerCase('vi')).join(' ');
  return { name };
}

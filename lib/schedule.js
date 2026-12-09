// Trạng thái thực tế của đề theo giờ mở/đóng (openAt/closeAt lưu trong JSON đề).
// Đề phải được thầy bấm "Mở" thì lịch mới có hiệu lực; "Khóa" luôn thắng lịch.
export const SUBMIT_GRACE_MS = 5 * 60 * 1000; // học sinh đã vào làm vẫn nộp được 5 phút sau giờ đóng

export function effStatus(r, now = Date.now(), graceMs = 0) {
  if (r.status !== 'open') return 'locked';
  const o = r.openAt ? Date.parse(r.openAt) : NaN;
  const c = r.closeAt ? Date.parse(r.closeAt) : NaN;
  if (!Number.isNaN(o) && now < o) return 'scheduled';
  if (!Number.isNaN(c) && now >= c + graceMs) return 'closed';
  return 'open';
}

const hm = (iso) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
export function statusMessage(st, r) {
  if (st === 'scheduled') return `Bài kiểm tra sẽ mở lúc ${hm(r.openAt)}.`;
  if (st === 'closed') return `Bài kiểm tra đã đóng lúc ${hm(r.closeAt)}.`;
  return 'Bài kiểm tra này đang khóa.';
}

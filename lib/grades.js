// Các khối: 10, 11, 12 và khối Khoa học tự nhiên (mã nội bộ 99).
export const KHTN = 99;
export const GRADES = [10, 11, 12, KHTN];
export const isGrade = (g) => GRADES.includes(Number(g));
export const gradeName = (g) => (Number(g) === KHTN ? 'Khoa học tự nhiên' : 'Lớp ' + g);   // "Lớp 10" / "Khoa học tự nhiên"
export const gradeLow = (g) => (Number(g) === KHTN ? 'khối Khoa học tự nhiên' : 'lớp ' + g);   // dùng giữa câu
export const gradeShort = (g) => (Number(g) === KHTN ? 'KHTN' : g);
// Nhận 10, "11", 99, "KHTN", "khtn"; trả về mã khối hoặc null.
export const parseGrade = (x) => { const s = String(x ?? '').trim().toLowerCase(); if (s === 'khtn') return KHTN; const n = Number(s); return isGrade(n) ? n : null; };

# Bài kiểm tra Sinh học · Thầy Phạm Minh Kiên

Website làm bài kiểm tra trực tuyến: trang học sinh (giao diện xanh lá), trang quản trị `/admin`, chấm điểm ở máy chủ, lưu bài nộp vào Postgres, xuất Excel.

## Cấu trúc
- `public/` trang web: `index.html` (danh sách bài), `exam.html` (làm bài + xem kết quả/lời giải), `admin.html` (quản trị)
- `api/` các hàm máy chủ của Vercel: `exams.js` (công khai), `submit.js` (nộp bài, chấm điểm), `admin.js` (quản trị, xuất Excel)
- `lib/` chấm điểm, kiểm tra đề, đăng nhập, kho dữ liệu
- `exams/` đề mẫu dạng JSON. Đề thật có đáp án nên **không đưa lên GitHub công khai** (đã chặn trong `.gitignore`); thầy thêm đề thật qua trang `/admin`. Đáp án nằm ở máy chủ, không gửi cho học sinh trước khi nộp.

## Đưa lên Vercel
1. Đẩy toàn bộ thư mục này lên một repo GitHub mới. Không đẩy `node_modules` và `.data` (đã có trong `.gitignore`).
2. Trên Vercel: Add New → Project → chọn repo. Framework chọn **Other**, không cần lệnh build.
3. Gắn kho dữ liệu: trong project vào mục **Storage** (hoặc Marketplace) và thêm **Neon (Postgres)**, nối vào project. Vercel sẽ tự thêm biến `DATABASE_URL`. Các bảng tự được tạo ở lần chạy đầu tiên. (Tên mục có thể khác chút tùy giao diện Vercel hiện tại.)
4. Settings → Environment Variables: thêm `ADMIN_PASSWORD` = mật khẩu dài, khó đoán. (Tùy chọn: `ADMIN_SECRET` = một chuỗi ngẫu nhiên khác để ký phiên đăng nhập.)
5. Deploy lại (Redeploy) để các biến có hiệu lực. Mở `https://<tên-miền>/admin`, đăng nhập.

## Dùng hằng ngày
- **Thêm đề:** `/admin` → “+ Thêm đề” → dán JSON hoặc chọn file `.json`. Đề mới luôn ở trạng thái **khóa**.
- **Xem thử:** nút “Xem thử” chấm đủ nhưng không lưu bài nộp, kể cả khi đề đang khóa.
- **Mở bài:** “Mở bài & đưa lên đầu” → đề hiện trên cùng cho học sinh. **Khóa bài:** học sinh không vào làm được nữa. **Đưa lên đầu:** đổi thứ tự ưu tiên giữa các đề đang mở.
- **Kết quả:** “Kết quả” xem bảng; “Tải Excel” gồm các sheet: Tổng hợp, Đáp án đã chọn (tô màu đúng/sai), Điểm từng câu, Thống kê câu hỏi, Theo tỉnh và trường.
- Sau khi chạy thử, dùng “Xóa bài nộp” để làm sạch trước khi mở cho học sinh thật.

## Định dạng đề (JSON)
```json
{
  "id": "kiem-tra-di-truyen-1",
  "title": "Kiểm tra Di truyền 1",
  "description": "Mô tả ngắn (tùy chọn)",
  "tfScale": [0, 0.1, 0.25, 0.5, 1],
  "maxAttempts": 0,
  "questions": [
    { "type": "mcq", "text": "...", "options": ["A","B","C","D"], "answer": "B", "points": 0.25, "explanation": "..." },
    { "type": "tf", "text": "...", "statements": ["a","b","c","d"], "answer": [true,false,true,false], "points": 1, "explanation": ["lời giải ý a","ý b","ý c","ý d"] },
    { "type": "short", "text": "...", "answer": "0,25", "points": 0.25, "explanation": "..." }
  ]
}
```
- `tfScale`: hệ số điểm của câu đúng/sai khi đúng 0, 1, 2, 3, 4 ý (mặc định 0 / 0,1 / 0,25 / 0,5 / 1). **Thầy kiểm tra lại thang điểm này cho đúng với đề của thầy.**
- `short`: đáp án là chuỗi, tối đa 4 ký tự, chỉ gồm chữ số và dấu phẩy (ví dụ `"3000"`, `"0,25"`, `"9"`). Học sinh nhập dấu chấm sẽ bị chặn và nhắc dùng dấu phẩy.
- `maxAttempts`: số lượt làm tối đa cho mỗi học sinh (0 = không giới hạn).
- Trong chữ: `*A*` in nghiêng (ký hiệu gene/allele), `**đậm**`, `^trên^`, `~dưới~`. Có thể thêm `"image": "https://..."` cho câu có hình.

## Chạy thử trên máy
```
npm install
ADMIN_PASSWORD=abc123 npm run dev      # mở http://localhost:3000
```
Khi chạy trên máy mà không có `DATABASE_URL`, dữ liệu lưu tạm trong `.data/` (chỉ để thử, không dùng được trên Vercel).

# Trộn đề thi KBIS

Nhận đề kiểm tra (.docx, .pdf, .txt hoặc dán nội dung), dùng AI nhận diện cấu trúc, dự đoán chuyên đề, dạng bài,
yêu cầu cần đạt, mức độ và điểm, lập ma trận đề, trộn đề và xuất Word.

## Chạy

```bash
bun install
AUTH_DISABLED=true GEMINI_API_KEY=... bun run dev   # phát triển, http://localhost:3000
bun run build && bun run start                      # production, cần đủ biến trong .env.example
```

## Triển khai bằng Coolify

1. Tạo ứng dụng từ kho này, Build Pack **Dockerfile**, cổng **3000**, tên miền `quiz.kbis.edu.vn`.
2. Nhập các biến môi trường trong `.env.example`. Thiếu `APP_URL` thì ứng dụng không khởi động.
3. Kiểm tra sức khỏe: `GET /api/health`.

Ứng dụng không lưu đề thi trên máy chủ, nên không cần ổ đĩa lâu dài.

## Đăng nhập

Chỉ tài khoản Google Workspace có email `@kbis.edu.vn` hoặc tên miền con (`@*.kbis.edu.vn`). Mã nguồn: `server/auth.ts`.

Khi chưa cấu hình Google, email trong `ADMIN_EMAILS` vào được bằng mã dùng một lần ghi ở nhật ký máy chủ
(Coolify, Runtime Logs). Lối này tự tắt khi đã có `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET`.

## Công thức

| Nguồn trong tệp | Cách đổi sang LaTeX |
|---|---|
| Công thức Word (OMML) | `src/utils/math/ommlToLatex.ts` |
| MathType, Equation 3.0 | Đọc dữ liệu gốc bằng [KBIS Math Editor](https://github.com/kbisvn/matheditor) (`src/vendor/kme`) |
| MathType không đọc được, ảnh công thức | AI đọc ảnh |
| Chữ định dạng chỉ số trên/dưới, ký tự ² ₂ | `src/utils/math/scriptRuns.ts` |

Khi xuất Word, LaTeX được ghi thành công thức gốc của Word (`src/utils/math/latexToOmml.ts`), sửa được trong Word.

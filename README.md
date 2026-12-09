# IT4409 Ex3 – Fullstack RBAC

Ứng dụng quản lý người dùng, vai trò và quyền. API Express dùng MongoDB/Mongoose và JWT. Giao diện dùng React CDN và Axios. Backend đọc lại quyền hiệu lực từ CSDL mỗi lần xác thực. Frontend dùng cùng danh mục quyền để hiển thị chức năng.

## Chạy ở local

Yêu cầu Node.js 22 và MongoDB Atlas hoặc MongoDB replica set. Giao dịch MongoDB bảo vệ quy tắc quản trị viên tối cao cuối cùng và tránh ghi đè khi các thao tác RBAC diễn ra đồng thời.

1. Tạo `backend/.env` từ `backend/.env.example`. Điền `MONGODB_URI` cho cluster riêng của Ex3, đặt `JWT_SECRET` ngẫu nhiên dài và đặt bốn mật khẩu seed khác nhau. Database mặc định là `it4409_rbac`, có thể đặt tên khác qua `MONGODB_DB_NAME`. Giữ `.env` ở máy cá nhân.
2. Chạy bằng PowerShell từ thư mục project.

   ```powershell
   cd backend
   npm ci
   npm run seed
   npm start
   ```

3. Mở terminal thứ hai từ thư mục project và chạy `python -m http.server 5500 --directory frontend --bind 127.0.0.1`. Vào [frontend local](http://127.0.0.1:5500). API local có base URL `http://127.0.0.1:3001/api/v1` và kiểm tra kết nối DB qua `/health`.

| Email seed | Vai trò | Biến mật khẩu riêng |
| --- | --- | --- |
| `gv.admin@example.test` | `super-admin` | `SEED_ADMIN_PASSWORD` |
| `gv.manager@example.test` | `user-manager` | `SEED_MANAGER_PASSWORD` |
| `gv.auditor@example.test` | `auditor` | `SEED_AUDITOR_PASSWORD` |
| `gv.member@example.test` | `member` | `SEED_MEMBER_PASSWORD` |

Seed còn tạo một vai trò tùy chỉnh và dữ liệu mẫu. Có thể điền ba biến `SEED_STUDENT_*` để thêm danh tính sinh viên trên môi trường riêng. Seed giữ nguyên các tài khoản đã tồn tại.

## Triển khai

Tách hai project Vercel, chọn Root Directory lần lượt là `backend` và `frontend`. Backend sử dụng preset Express, còn frontend là tệp tĩnh. Đặt `MONGODB_URI`, `JWT_SECRET`, `ACCESS_TOKEN_TTL` và `CORS_ORIGINS` cho backend. `CORS_ORIGINS` là danh sách origin frontend phân tách bằng dấu phẩy, không có đường dẫn hoặc dấu `/` cuối. Cập nhật `productionApi` trong `frontend/config.js` khi đổi host API. Chạy seed một lần trên database được cấu hình cho bản triển khai. Sau khi publish, kiểm tra `/health`, preflight CORS và login.

## Kiểm thử

- Import `postman/Ex3-RBAC-T01-T24.postman_collection.json` và đặt `baseUrl`, `adminPassword`, `managerPassword`, `auditorPassword`, `memberPassword` trong môi trường Postman cá nhân. Chạy cả collection theo thứ tự từ chuẩn bị tới dọn dữ liệu tạm. Dùng database kiểm thử vì các request có tạo và xóa mềm bản ghi thử nghiệm.
- Chạy `npm test` trong `backend` để Newman thực thi cùng collection trên một MongoDB replica set tạm. Nếu `mongod` chưa nằm trên `PATH`, thiết lập `EX3_MONGOD_EXE` trỏ đến file thực thi. Harness chọn cổng loopback trống, seed tài khoản tạm và kiểm tra `/health` cùng preflight cho origin được phép và origin ngoài danh sách.

Mã nguồn dự án này do Codex tạo theo yêu cầu. Đề Ex3 giới hạn việc dùng AI để sinh toàn bộ mã, còn mẫu báo cáo yêu cầu sinh viên tự viết phần phân tích cá nhân.

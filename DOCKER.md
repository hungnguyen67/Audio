# Chạy ứng dụng bằng Docker

Yêu cầu: Docker Desktop và Docker Compose.

1. Tùy chọn, tạo file `.env` ở thư mục gốc để đổi cấu hình mặc định:

   ```dotenv
   MYSQL_ROOT_PASSWORD=thay-bang-mat-khau-manh
   FRONTEND_PORT=50000
   ```

2. Khởi động toàn bộ ứng dụng:

   ```powershell
   docker compose up --build -d
   ```

3. Mở <http://localhost:50000>. Cổng truy cập có thể đổi bằng `FRONTEND_PORT`.

Compose tự khởi tạo MySQL, chạy schema từ `backend/migrations/001_init.sql` trên volume dữ liệu mới, rồi khởi động backend và frontend. Dịch vụ Douyin (kèm Chromium) được tắt mặc định. Dữ liệu MySQL được giữ trong volume `mysql_data` khi container bị dừng hoặc tạo lại.

Khi muốn bật Douyin:

```powershell
docker compose --profile douyin up --build -d
```

Xem log:

```powershell
docker compose logs -f
```

Dừng ứng dụng nhưng giữ dữ liệu:

```powershell
docker compose down
```

Xóa cả dữ liệu MySQL:

```powershell
docker compose down -v
```

Mật khẩu mặc định `123456` chỉ phù hợp chạy thử trên máy cá nhân. Hãy đặt `MYSQL_ROOT_PASSWORD` trong `.env` trước khi sử dụng thực tế. Không thay schema của một volume đã được khởi tạo bằng cách sửa file init: MySQL chỉ chạy các file đó trên volume mới.

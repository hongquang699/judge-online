# Judge Online

Web chấm bài trong mạng LAN: học sinh nộp code, máy chấm chạy trong Docker.

## Cách chạy
1. Cài Docker Desktop (Windows, có WSL2).
2. Trong thư mục dự án, bấm đúp `Mo may chu.cmd`. Lần đầu sẽ dựng image mất vài phút.
3. Cửa sổ hiện địa chỉ để máy khác trong mạng mở và mật khẩu quản trị. Mật khẩu này được tạo một lần và nằm trong file `.env`.

## Cách mở
- Trên máy chủ: http://localhost:3000, đăng nhập `admin` với mật khẩu trong `.env`.
- Máy khác trong cùng mạng: dùng địa chỉ `http://<IP máy chủ>:3000` hiện trên cửa sổ.
- Dừng: đóng cửa sổ, hoặc chạy `docker compose down` trong thư mục dự án.

## Máy chấm phụ (tùy chọn)
Chạy `May cham phu.cmd` trên máy chủ để xuất thư mục `may-cham-phu`, chép sang máy khác rồi bấm đúp `Chay may cham.cmd` ở đó.

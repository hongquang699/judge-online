# Giai đoạn 6: máy chấm phụ trong mạng LAN

Ngày: 2026-12-01. Trạng thái: đã duyệt. Tiếp nối [giai đoạn 4](2026-11-30-cham-test-song-song-design.md).

## Mục đích

Chấm được nhiều bài cùng lúc hơn sức một máy, để bài không phải nằm hàng chờ lâu (yêu cầu của người dùng). Các máy khác trong LAN có Docker
chạy thêm worker và lấy bài từ máy chủ.

## Các hướng đã cân nhắc

- **Nhận hết trên một máy, chạy 12 suất, chạy lại khi quá giờ.** Không cần thêm máy, nhưng sức chấm vẫn là một máy.
- **Nhận hết, chạy 8 suất.** Chỉ đổi cấu hình; bài sát giới hạn dễ quá giờ oan.
- **Máy chấm phụ (người dùng chọn).** Thật sự thêm sức chấm; phải chép đề sang máy khác và mở hàng đợi ra mạng.

Đưa đề sang máy phụ: thư mục chia sẻ Windows (phải cấu hình từng máy, dễ hỏng); tải qua web (thêm thư viện HTTP vào worker, thêm mật khẩu);
**qua Redis (chọn)**: worker đã nối sẵn Redis, không thêm cổng hay thư viện.

## Thiết kế

1. **Hàng đợi:** giữ Redis Streams hiện có. Mỗi worker tự kéo bài khi rảnh nên bài tự chia cho các máy. Máy phụ mất điện hoặc rút mạng thì
   sau khoảng 30 giây bài của nó được máy khác nhận lại (cơ chế đã có ở giai đoạn 1).
2. **Đề:** web gói đề (giới hạn, checker, test) thành một khối, mã băm làm phiên bản, đặt ở khóa `judge:problem:<mã>:<băm>` trong Redis khi gửi bài đầu
   tiên. Job mang thêm `rev`. Worker chưa có phiên bản đó thì tải về và lưu đệm trên đĩa; mọi bài chấm đúng phiên bản đề lúc gửi. Máy chủ cũng đi đường này
   để mọi máy chấm như nhau. Khóa đề tự hết hạn sau 24 giờ không dùng; thiếu thì web đặt lại khi gửi bài.
3. **Bảo mật:** Redis chỉ mở ra LAN khi bật chế độ máy phụ (biến trong `.env`, mặc định tắt). Có mật khẩu ngẫu nhiên, và một tài khoản riêng cho máy phụ chỉ được
   dùng các lệnh và khóa `judge:*` cần thiết. Tài khoản thí sinh và bài đã nộp nằm ở web, không ở máy phụ (trừ code của bài đang chờ và đang chấm).
4. **Máy phụ:** máy chủ xuất thư mục `may-cham-phu/` gồm image worker (khoảng 1,2 GB, nén còn nhỏ hơn), `compose.yml`, `.env` (địa chỉ máy chủ, mật khẩu)
   và `Chay may cham.cmd`. Chép bằng USB sang máy có Docker Desktop rồi bấm đúp; không cần Internet. Không có web, không mở cổng nào trên máy phụ.
5. **Khớp phiên bản:** worker mang mã phiên bản lúc build. Khác máy chủ thì không nhận bài và hiện "cần chép lại" trên trang Máy chủ.
6. **Trang Máy chủ:** bảng máy chấm: tên, đang chấm mấy bài, số suất, tốc độ đo lúc khởi động so với máy chủ, lần cuối liên lạc. Chậm hơn máy chủ quá 15%
   thì cảnh báo: thí sinh chấm ở máy chậm dễ bị quá giờ hơn. Mỗi bài nộp ghi lại tên máy đã chấm.
7. **Cấu hình mỗi máy:** 4 bài, 4 suất như hiện nay, đổi bằng `.env` của từng máy.

## Điều bị coi là thất bại

- Mất bài, hai verdict cuối, hoặc chấm sai phiên bản đề khi máy phụ rớt mạng hay đề đang sửa.
- Chế độ tắt mà Redis vẫn mở ra LAN; máy phụ hoặc thí sinh đọc được dữ liệu không cần.
- Không có máy phụ thì chấm chậm hơn hoặc khác trước.

## Kiểm chứng

Test thất bại trước: đóng/mở gói đề (file rỗng, 30 MB, tên lạ, gói cụt), đổi đề giữa lúc bài đang chờ, khóa đề hết hạn, hai worker chia bài, giết
một worker giữa chừng, tắt Redis, phiên bản lệch, tài khoản máy phụ bị từ chối ngoài quyền, chế độ tắt thì cổng đóng. Giả lập máy phụ bằng
container thứ hai. Đo lại 40 bài nộp cùng lúc với 1 và 2 worker. **Cần người dùng thử với một máy thật thứ hai**: hai container trên cùng máy
không chứng minh được tốc độ tăng thêm.

## Không làm

Tự tìm máy trong mạng, mã hóa TLS, nhân hệ số thời gian theo tốc độ máy, máy phụ không có Docker Desktop, chạy lại bài quá giờ khi máy yên, tự cập nhật image.

## Các quyết định tôi tự đưa ra

Đưa đề qua Redis; chép image bằng USB; ngưỡng cảnh báo 15%; mặc định tắt.

## Rủi ro

- Dữ liệu trong LAN không mã hóa: ai nghe lén được mạng có thể thấy test. Nên dùng mạng dây hoặc Wi-Fi riêng cho buổi thi.
- Máy phụ được tin: ai cầm thư mục `may-cham-phu` có mật khẩu hàng đợi, có thể xem test và gửi kết quả giả. Chỉ để ở máy người quản lý.
- Máy khác loại cho giờ đo khác nhau; chỉ cảnh báo, không tự bù.
- Một máy: khi đông, giờ đo lệch 1,4–1,7 lần vẫn còn (đo ngày 2026-12-01). Chia bớt bài cho máy phụ giảm được phần nào.
- Vẫn có hàng chờ khi số bài vượt tổng số bài các máy nhận cùng lúc; chỉ ngắn hơn.
- Máy phụ chạy container `privileged` để có sandbox, như máy chủ.

## Bổ sung sau khi làm

- **Đổi mục 2:** đề bị sửa khi bài đang chờ hoặc đang chấm thì kết quả theo đề cũ bị bỏ và bài tự chấm lại theo đề mới. Giữ kết quả cũ sẽ ra điểm sai,
  vì test mới có tên khác. (Đây cũng là cách chạy trước giai đoạn 6.)
- Redis không còn gói đề: worker bỏ job, web gửi lại kèm gói trong vòng 30 giây. Máy bị lỗi ghi đĩa không kết luận, để máy khác chấm.
- Kết nối Redis của worker có hạn chờ 20 giây. Thư mục đệm đề xóa lúc khởi động. Đề trên 400 MB báo "Lỗi hệ thống".
- Tài khoản may-phu: đọc gói đề và phiên bản, lấy và xác nhận bài, thêm kết quả, báo mình còn sống; không thêm bài, không đọc kết quả, không lệnh quản trị.
- Bật/tắt bằng `May cham phu.cmd` (ghi `COMPOSE_FILE` trong `.env`), sau đó máy chủ tự mở lại. Có mục đổi mật khẩu khi lộ thư mục.
- Kết quả: web 30/30, Docker 92/92, Rust 17 + 6. Giả lập máy phụ bằng container trên cùng máy: chia bài 19/21 và 13/27; giết máy phụ giữa chừng không mất bài
  (cả lớp xong sau 34 giây); khác phiên bản không nhận bài; cổng Redis đóng khi tắt, mở khi bật, đóng lại khi tắt lại.
- **Chưa thử:** máy thật thứ hai, chạy `may-phu.ps1` và `Chay may cham.cmd` thật (mới kiểm cú pháp), rút dây mạng thật, tốc độ tăng thêm.
- Chưa làm: hai máy phụ trùng tên máy tính ghi đè trạng thái của nhau trên trang Máy chủ (vẫn chấm đúng); xuất lại làm mất `WORKERS`/`SLOTS` đã chỉnh ở máy phụ.

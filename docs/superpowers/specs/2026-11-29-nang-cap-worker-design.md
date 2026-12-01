# Nâng cấp worker chấm bài

Ngày: 2026-11-29. Trạng thái: đã duyệt giai đoạn 1.

## Mục đích

Máy chấm phải nhanh hơn các máy chấm khác và không mắc các lỗi thường gặp của chúng (yêu cầu của người dùng).
"Nhanh hơn" chỉ được kết luận bằng benchmark so với isolate và DMOJ trên cùng máy Linux (giai đoạn 2).

## Các hướng đã cân nhắc

- **Nâng cấp worker hiện có (người dùng chọn):** giữ web và phần lớn sandbox; từng bước kiểm chứng và quay lại được.
- **Viết engine mới:** tự do tối ưu hơn nhưng lâu hơn và phải kiểm chứng bảo mật lại từ đầu.

## Các giai đoạn

| # | Nội dung | Vì sao ở vị trí này |
|---|---|---|
| 1 | An toàn và không mất bài | Nền cho mọi giai đoạn sau |
| 2 | Benchmark, sửa cách đo thời gian và bộ nhớ | Có số rồi mới tối ưu |
| 3 | Cache biên dịch, precompiled header | Đơn giản, dự kiến lợi nhiều với C++ |
| 4 | Sandbox gộp vào worker, ghim lõi, test song song | Thay đổi lớn nhất, cần số đo giai đoạn 2 |
| 5 | Subtask, bài tương tác | Tính năng mới |

Mỗi giai đoạn là một thiết kế riêng. Tài liệu này chi tiết **giai đoạn 1**.

## Giai đoạn 1: thiết kế

### 1. Worker không tin file trong thư mục thí sinh ghi được

- Nơi chứa file trao đổi: `/var/lib/jsandbox/<box>/io/`, chủ là root, quyền 0700, ngoài hệ thống file mà bài nhìn thấy.
- `sandbox` mở sẵn stdin/stdout/stderr trước khi vào namespace và truyền descriptor xuống bài. `--stdin`, `--stdout`,
  `--stderr` nhận đường dẫn phía worker.
- stdin là bản chép của test trong `io/` (0600), chép trước khi bấm giờ. Ban đầu định mở thẳng file test, nhưng đo được
  test 28 MB trên bind mount mất 7,7 giây thực (0,77 giây CPU), làm bài đúng bị "Quá thời gian".
- Worker đọc output và thông báo lỗi từ `io/`, không đọc gì từ `/box`. Nội dung đọc để hiển thị có giới hạn kích thước.

### 2. Không để dữ liệu sót giữa các test

- `/box` là tmpfs 256 MB tạo ở `--init`. Biên dịch được ghi; chạy test thì gắn `/box` **chỉ đọc**.
- `/tmp` vẫn là tmpfs mới cho mỗi lần chạy (đã có, 64 MB).
- Hệ quả: bài không ghi được file trong thư mục hiện tại; đọc/ghi qua stdin/stdout như quy ước hiện tại.

### 3. Checker chạy trong sandbox

- Checker chạy ở box riêng (số box + 1000), 10 giây CPU, 512 MB. Input, output, đáp án và file checker gắn chỉ đọc
  bằng tùy chọn mới `--ro=<nguồn>:<tên trong /box>`.
- Mã thoát như cũ: 0 đúng, 1/2 sai, còn lại là "Lỗi hệ thống". Quá giờ hoặc quá bộ nhớ cũng là "Lỗi hệ thống".
- Biên dịch checker giữ ngoài sandbox vì mã do admin viết.

### 4. Không mất bài khi worker chết

- Thay hai list bằng Redis Streams: `judge:jobs` (group `workers`) và `judge:results:v2` (group `web`). JSON giữ nguyên.
- Worker gửi kết quả xong mới `XACK`. Web ghi DB xong mới `XACK`; khi khởi động đọc lại mục chưa xác nhận.
- Trong lúc chấm, worker gia hạn job mỗi 10 giây. Job không được gia hạn quá 30 giây thì worker khác nhận lại
  bằng `XAUTOCLAIM`. Giao quá 3 lần thì trả "Lỗi hệ thống" và xác nhận.
- Có thể chấm trùng (giao ít nhất một lần). Web chỉ ghi kết quả khi bài còn chờ/đang chấm, nên bản đến sau bị bỏ qua.
  Không thêm cột DB vì chưa có chức năng chấm lại.
- Mục đã xác nhận được xóa (`XDEL`). Job còn trong list cũ: web gửi lại bài đang chờ khi khởi động (đã có).
- Redis bật AOF và volume để giữ hàng đợi khi container khởi động lại.

### 5. Một bài hỏng không làm mất luồng chấm

- Bọc `judge()` bằng `catch_unwind`; panic trả "Lỗi hệ thống" rồi luồng chấm tiếp.
- Nếu `--init` thất bại, dọn box và thử lại một lần.

### 6. Build lặp lại được

- `Dockerfile` chép `Cargo.lock`, build với `--locked`, ghim testlib theo commit kèm checksum.

## Không làm ở giai đoạn 1

Cache biên dịch, gộp sandbox, ghim lõi, chấm song song, đổi seccomp sang allowlist, bỏ `privileged`, bài đọc/ghi file.

## Điều bị coi là thất bại

- Verdict đúng hiện nay bị đổi ở bất kỳ ngôn ngữ nào trong 5 ngôn ngữ.
- Mất bài hoặc bài kẹt "Đang chấm" sau khi worker hay Redis khởi động lại.
- Bài nộp làm worker đọc hoặc ghi file ngoài phạm vi của nó.

## Kiểm chứng

- Test Rust cho tùy chọn sandbox mới, so output, quyết định giao lại.
- Test tích hợp trong Docker: 5 ngôn ngữ × AC/WA/TLE/MLE/RE/CE; hai lần chạy liên tiếp không thấy dữ liệu của nhau;
  `/box` không ghi được khi chạy; worker chỉ nhận output qua descriptor.
- Dừng worker giữa lúc chấm, khởi động lại: bài có đúng một verdict cuối. Làm tương tự với web và Redis.
- `npm test`, typecheck và test Rust đều qua.

## Để người thực hiện quyết định

Cách chia module trong `worker/src`, tên consumer, cách viết test tích hợp.

## Các quyết định tôi tự đưa ra

`/box` 256 MB và chỉ đọc khi chạy; checker 10 giây/512 MB; gia hạn 10 giây, nhận lại sau 30 giây, tối đa 3 lần giao.

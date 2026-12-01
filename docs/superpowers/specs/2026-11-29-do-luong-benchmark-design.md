# Giai đoạn 2: sửa cách đo và benchmark

Ngày: 2026-11-29. Trạng thái: đã duyệt. Tiếp nối [thiết kế nâng cấp worker](2026-11-29-nang-cap-worker-design.md).

## Mục đích

Người dùng muốn máy chấm nhanh hơn các máy chấm khác và không mắc lỗi của chúng. Muốn nói "nhanh hơn" phải có số so sánh;
muốn số đáng tin phải đo đúng trước. Giai đoạn này sửa cách đo rồi dựng benchmark; chưa tối ưu gì.

## Hiện trạng đo được (Docker trên WSL2, 2026-11-29)

| Vấn đề | Số đo |
|---|---|
| Phần dựng sandbox tính vào CPU của bài | Chương trình C rỗng báo 2–6 ms |
| Page cache của file output tính vào bộ nhớ của bài | Bài in 60 MB báo 64 MB |
| Java: `-Xmx` bằng trần cgroup | Giới hạn 256 MB, giữ 200 MB bị "Quá bộ nhớ"; trần 384 MB thì giữ 235 MB chạy được |
| Java: xin mảng lớn hơn heap | Thoát mã 1 → "Lỗi khi chạy" |

## Các hướng đã cân nhắc

- **Giữ cgroup, sửa chỗ đo (người dùng chọn).** Đo được bài nhiều tiến trình. Sandbox phải tự giới hạn output.
- **rusage theo tiến trình.** Ít mã hơn nhưng chỉ lấy tiến trình lớn nhất.
- **Không sửa, chỉ benchmark.** Để nguyên lỗi và làm lệch số so sánh.

## Thiết kế

### 1. Chỉ đo phần của bài

- `sandbox` mở sẵn `cgroup.procs` của box trước khi fork. C ghi `0` vào đó để tự vào cgroup, khi còn là root, ngay trước
  khi đặt rlimit và hạ quyền, rồi đóng descriptor. A và B ở ngoài cgroup.
- `pids.max` bằng đúng `--processes` (bỏ +2).
- Hệ quả phải xử lý: `cgroup.kill` không còn giết A/B. B đặt `PR_SET_PDEATHSIG=SIGKILL`; khi hết giờ hoặc lỗi, `sandbox`
  giết cả cgroup lẫn A. B chết thì kernel giết mọi tiến trình trong namespace.
- Ghi `0` thất bại là lỗi sandbox ("Lỗi hệ thống"); không bao giờ chạy bài ngoài cgroup.

### 2. Output qua ống dẫn

- stdout và stderr của bài là pipe; `sandbox` đọc và ghi ra file trong `io/`. Page cache khi đó tính cho worker.
  Không yêu cầu file (checker) thì vẫn là `/dev/null`.
- Vòng chờ dùng `poll` trên pipe và pidfd với hạn 5 ms, thay cho ngủ 5 ms. CPU và giờ thực vẫn kiểm mỗi 5 ms, kể cả khi
  output chảy liên tục.
- Mỗi luồng quá `--fsize` thì dừng ghi, giết bài, báo tín hiệu 25 (SIGXFSZ): verdict giữ nguyên là "Lỗi khi chạy".
- Pipe để mặc định 64 KB: bộ đệm pipe cũng tính vào bộ nhớ của bài.
- Ghi file thất bại (ví dụ đầy đĩa) là lỗi sandbox, không phải lỗi của bài.

### 3. Java

- `-Xmx` bằng giới hạn đề; trần cgroup bằng giới hạn đề + 128 MB (phần JVM và stack 64 MB).
- Trạng thái RE và stderr có `java.lang.OutOfMemoryError` → "Quá bộ nhớ". Bài tự bắt lỗi rồi thoát 0 vẫn chấm bình thường.
- Bộ nhớ hiển thị là số đo thật nên có thể lớn hơn giới hạn đề.
- Bài Java chạm trần cgroup vẫn là "Quá bộ nhớ".

### 4. Benchmark

- `npm run bench`, mã ở `tests/bench/`, chạy trong Docker với project riêng, không đụng `data/` và hàng đợi thật.
- **Phần A, sandbox:** sandbox này và isolate 2.7 (build từ mã nguồn, ghim phiên bản) trong cùng image. Mỗi bên chạy
  chương trình tĩnh rỗng 200 lần, xen kẽ; ghi trung vị, p95 giờ thực mỗi lần; CPU và bộ nhớ báo về.
- **Phần B, cả bài:** worker qua Redis và DMOJ 4.1.0 (PyPI, ghim phiên bản), một luồng chấm mỗi bên. Cùng image nền nên cùng
  gcc, Python và JDK; cùng cờ biên dịch; bài `sum` với 10 test; C++, Python, Java; 30 bài mỗi ngôn ngữ. Ghi trung vị, p95
  và số bài mỗi giây.
- **Công bằng:** mã mỗi bài nộp có chú thích khác nhau để cache biên dịch của DMOJ không trúng. DMOJ chạy qua dòng lệnh, không
  qua mạng; worker chịu thêm Redis. Bất lợi này ghi trong báo cáo. Mọi bài phải ra verdict đúng, nếu không phép đo bị hủy.
- Báo cáo ghi vào `docs/benchmarks/` kèm CPU, kernel, phiên bản. Bên nào chậm hơn cũng ghi nguyên số.
- Nếu không chạy được DMOJ trong Docker thì báo rõ là chưa so được, không thay bằng số lấy từ nơi khác.

## Không làm

Cache biên dịch, PCH, ghim lõi, gộp sandbox, chấm song song, đổi hiển thị trên web, sửa bản chấm local, Judge0 (dùng isolate).

## Điều bị coi là thất bại

- Verdict đổi ở trường hợp ngoài Java hết bộ nhớ.
- Bài chạy được ngoài giới hạn cgroup, hoặc tiến trình còn sót sau khi `sandbox` kết thúc.
- Báo cáo kết luận "nhanh hơn" khi chưa chạy trên Linux thật.

## Kiểm chứng (viết test thất bại trước)

- Chương trình C rỗng, 20 lần: trung vị CPU báo về ≤ 1 ms.
- In 60 MB: bộ nhớ báo về ≤ 5 MB. C dùng 50 MB: báo 50–56 MB. Một bài tách 2 tiến trình, mỗi tiến trình 50 MB, báo ≥ 95 MB.
- In quá 64 MB vẫn là "Lỗi khi chạy"; in liên tục không dừng kết thúc trong giới hạn.
- Vòng lặp vô hạn, ngủ vô hạn và vượt số tiến trình vẫn đúng verdict; sau đó cgroup và tiến trình của box được dọn hết.
- Java 256 MB: giữ 235 MB là "Đúng"; mảng 2 GB là "Quá bộ nhớ"; bắt `OutOfMemoryError` là "Đúng"; cấp phát mãi là "Quá bộ nhớ".
- 46 test Docker, 12 test web, typecheck và test Rust đều qua.

## Để người thực hiện quyết định

Cách chia hàm trong sandbox, ngôn ngữ của script benchmark, cách gọi DMOJ, định dạng file báo cáo.

## Các quyết định tôi tự đưa ra

Trần Java +128 MB; nhận diện hết heap qua stderr; pipe 64 KB; 200 lần/30 bài; DMOJ lấy bản PyPI 4.1.0 (tag 5.0.0 chưa có trên PyPI);
chạy trước trên WSL2, kết luận tốc độ chờ Linux thật.

## Bổ sung sau khi làm (2026-11-29)

- stdout của bài là pipe nên không seek được: bài dùng `cout.seekp`/`fseek` trên stdout ra output khác trước. Giữ, vì pipe đã duyệt; DMOJ cũng dùng pipe.
- Java in quá 64 MB: nay là "Lỗi khi chạy" (trước JVM bỏ qua SIGXFSZ).
- Vượt số luồng Java (`unable to create native thread`) vẫn là "Lỗi khi chạy".
- sandbox làm subreaper và thu B, nếu không mỗi bài quá giờ để lại một zombie.
- Lỗi dựng sandbox (trừ exec) là "Lỗi hệ thống"; trước đây C lỗi dựng bị báo "Lỗi khi chạy".
- Ngưỡng "trung vị CPU ≤ 1 ms" đổi thành "trung bình không quá cgroup trần + 0,7 ms": ngưỡng tuyệt đối phụ thuộc xung CPU. Đo khi chạy pin: sandbox 1,03 ms, cgroup trần 1,04 ms, isolate 1,28 ms.

# Giai đoạn 3: tăng tốc biên dịch

Ngày: 2026-11-29. Trạng thái: đã duyệt (người dùng hẹn giờ tự chạy, rồi nhắn "tiếp tục"). Tiếp nối [giai đoạn 2](2026-11-29-do-luong-benchmark-design.md).

## Mục đích

Máy chấm nhanh hơn (yêu cầu của người dùng). Với bài nhỏ, phần lớn thời gian là biên dịch: C++ 701 ms, `javac` 291 ms.

## Các hướng đã cân nhắc

- **PCH và tăng tốc `javac`, không cache (người dùng chọn).** Lợi cho mọi bài mới; chủ yếu sửa `Dockerfile`.
- **Thêm cache kết quả biên dịch.** Chỉ lợi khi nộp lại đúng mã cũ; thêm chỗ lưu, giới hạn dung lượng, chống giả mạo.

## Thiết kế

1. **PCH C++:** khi build image, tạo `bits/stdc++.h.gch` ngay cạnh header gốc bằng đúng `g++ -O2 -std=c++17`. GCC tự dùng khi
   include này đứng đầu và không xung đột; ngược lại tự bỏ qua. Lệnh `g++` của worker không đổi.
2. **Đồng bộ cờ:** build image thất bại nếu `g++` với cờ trong `CPP_COMPILE` không dùng PCH (kiểm bằng `-H`).
3. **`javac`:** kho lớp AppCDS tạo khi build image tại `/usr/local/jdk/lib/javac.jsa`; worker thêm
   `-J-XX:SharedArchiveFile=…` và `-J-XX:TieredStopAtLevel=1`, chỉ cho lúc biên dịch. Thiếu hoặc lệch file thì JVM tự chạy
   không có kho.
4. Giới hạn biên dịch (10 giây, 512 MB) và lệnh chạy bài không đổi. Checker dùng `testlib.h` không cần đổi gì.

## Điều bị coi là thất bại

- Verdict đổi ở bất kỳ ngôn ngữ nào, hoặc mã máy C++ khác khi có PCH.
- Bài biên dịch được trước đây nay vượt 512 MB.

## Kiểm chứng

- Test thất bại trước: trong worker, `g++ -H` báo dùng `.gch`; bài C++ nhỏ biên dịch trong sandbox không quá 60% thời gian
  của cùng bài khi đặt một macro làm GCC bỏ PCH; `javac` nạp được kho (`-Xshare:on` không lỗi).
- So mã máy có/không PCH trên các mẫu đã thử (pragma trước/sau, `_GLIBCXX_DEBUG`, `NDEBUG`, include khác đứng trước, `#define` thường).
- Bài C++ nặng template và bài Java lớn vẫn biên dịch trong 512 MB; lỗi biên dịch vẫn hiện thông báo.
- Đủ bộ test Docker, web, Rust, typecheck; chạy lại `npm run bench` và lưu báo cáo mới cạnh báo cáo cũ.

## Không làm

Cache kết quả, đổi linker, AppCDS cho lúc chạy bài (43 → 42 ms), Python, đổi cờ biên dịch.

## Các quyết định tôi tự đưa ra

Đặt PCH cạnh header gốc (không thêm `-I`); chỉ một PCH cho `bits/stdc++.h`; C1 cho `javac`; ngưỡng 60% của test.

## Bổ sung sau khi làm (2026-11-30)

- Cờ cho PCH và kho lớp được đọc thẳng từ `main.rs` lúc build image; đọc không được hoặc không dùng được thì build dừng.
- Bộ nhớ biên dịch trong sandbox (cg-mem, có PCH / không): bài nhỏ 73/189 MB, nặng vừa 223/319 MB, nặng nhất đã thử 374/462 MB. PCH không làm tốn thêm.
- `javac` trong sandbox: khoảng 380 → 220 ms, CPU 0,86 → 0,32 giây, 60 → 39 MB; hơn 1000 lớp nạp từ kho.
- Bài Java lớn (1500 hàm có lambda, khoảng 217 KB) trước đây vượt 10 giây CPU vì luồng C2, nay biên dịch được.
- Thiếu `javac.jsa`: javac chạy bình thường, không in gì. File hỏng: in một dòng `[warning][cds]`, chỉ lộ ra khi bài lỗi biên dịch; chấp nhận vì file nằm trong image và build đã kiểm.
- Image lớn thêm khoảng 130 MB (1,06 → 1,19 GB).
- Chưa so nội dung thông báo lỗi C++ có và không PCH (chỉ verdict).
- Kết quả: Docker 77/77 ba lượt, web 12/12, typecheck sạch, test Rust qua trong build.
- Benchmark: [trước](../../benchmarks/2026-11-29-wsl2.md), [sau](../../benchmarks/2026-11-30-wsl2-gd3.md). Worker C++ 898 → 246 ms, Java 1260 → 954 ms. Python không đổi mã mà 136 → 106 ms, tức máy hôm sau nhanh hơn khoảng 22%, nên đừng tính hết chênh lệch cho giai đoạn này.

# Giai đoạn 5b: bài tương tác

Ngày: 2026-11-30. Trạng thái: **không làm** (người dùng bỏ). Giữ lại để tham khảo.

## Mục đích

Chương trình của thí sinh hỏi đáp qua stdin/stdout với chương trình của người ra đề (interactor), ví dụ đoán số.

## Các hướng đã cân nhắc

- **Nối hai sandbox bằng hai pipe do worker tạo (tôi khuyên, chọn trong thiết kế này).** Mỗi chương trình một box, cách ly, đo giờ và bộ
  nhớ như hiện nay; sandbox chỉ thêm một cờ.
- **Chạy cả hai trong một box.** Không phải sửa cách nối, nhưng interactor (biết đáp án) nằm chung chỗ với bài thí sinh.
- **Worker đứng giữa chép dữ liệu hai chiều.** Ghi lại được hội thoại, nhưng chậm thêm ở mỗi lượt và thêm nhiều mã.

## Thiết kế

1. **Đề:** `problems/<id>/interactor.cpp` viết bằng testlib (`registerInteraction`). Có file này là bài tương tác; `checker.cpp` không dùng.
   Trang sửa đề cho tải lên `interactor.cpp` hoặc `checker.cpp` (hiện phải chép tay), và xóa.
2. **Sandbox:** thêm cờ `--pipe`: chương trình nhận stdin/stdout chính là fd 0 và 1 của tiến trình sandbox. Sandbox và các tiến trình
   trung gian thay hai fd đó bằng `/dev/null` để bên kia thấy hết dữ liệu ngay khi chương trình dừng. Không dùng cờ thì không đổi gì.
3. **Worker:** mỗi test tạo hai pipe, chạy đồng thời bài thí sinh (box của làn) và interactor (box checker của làn), rồi đóng bản của mình.
   Một cặp tính một suất. Interactor chạy `./interactor in /tmp/out ans`, 10 giây CPU, giờ thực bằng của thí sinh cộng 5 giây.
4. **Verdict, theo thứ tự:** sandbox lỗi → "Lỗi hệ thống"; thí sinh quá bộ nhớ; thí sinh quá giờ (CPU hoặc giờ thực, kể cả quên xả
   bộ đệm); interactor lỗi (mã khác 0, 1, 2, quá giờ, quá bộ nhớ) → "Lỗi hệ thống"; thí sinh dừng lỗi **trước** khi interactor dừng →
   "Lỗi khi chạy"; interactor trả 1 hoặc 2 → "Sai kết quả"; thí sinh dừng lỗi → "Lỗi khi chạy"; còn lại "Đúng".
5. **Chi tiết cho thí sinh:** như hiện nay; quá giờ thực mà CPU ít thì ghi thêm "có thể quên xả bộ đệm (flush)".
6. **Chế độ dev không có Docker:** báo "Lỗi hệ thống: bài tương tác chỉ chấm bằng worker".

## Điều bị coi là thất bại

- Bài thường đổi kết quả hoặc chậm đi.
- Một bên treo làm kẹt suất hoặc sót tiến trình; hai bên chờ nhau quá giới hạn giờ thực.
- Bài đúng bị chấm sai vì thứ tự kết thúc.

## Kiểm chứng

Test thất bại trước, trên đề đoán số: C++, Python, Java đúng; đoán sai; hỏi quá số lượt; quên flush; thoát giữa chừng; lặp mãi không đọc;
in mãi không đọc; đóng stdout sớm; interactor lỗi hoặc treo. Mỗi trường hợp: verdict đúng, không sót box/tiến trình/cgroup, bài sau vẫn chấm
được. Chạy 4 bài tương tác nộp dồn, mỗi bài nhiều làn. 20 lượt lặp lại cho bài đúng và bài sai để bắt lỗi thứ tự. Đủ bộ test Docker với 4 và 1 suất.

## Không làm

Ghi lại hội thoại, bài tương tác dạng hàm (grader biên dịch chung), checker chạy sau interactor, ngôn ngữ khác C++ cho interactor.

## Rủi ro

- Phân biệt "Lỗi khi chạy" và "Sai kết quả" dựa vào bên nào dừng trước; khi hai bên dừng gần như cùng lúc, nhãn có thể lẫn nhau,
  nhưng không bao giờ thành "Đúng".
- Đụng sandbox, phần nhạy cảm nhất; chỉ thêm nhánh mới khi có `--pipe`.
- Chưa kiểm tra testlib bản đang ghim khi chạy làm interactor trong sandbox (cần ghi `/tmp/out`).

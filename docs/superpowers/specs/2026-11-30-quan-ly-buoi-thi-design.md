# Giai đoạn 5b: quản lý thí sinh, xóa đề, xuất điểm

Ngày: 2026-11-30. Trạng thái: đã duyệt. Làm sau [subtask](2026-11-30-subtask-design.md). Thay cho
[bài tương tác](2026-11-30-bai-tuong-tac-design.md) (người dùng bỏ).

## Mục đích

Tổ chức được một buổi thi trong mạng LAN: có sẵn tài khoản, xử lý thí sinh quên mật khẩu, dọn đề thừa, lấy bảng điểm ra Excel.

## Thiết kế

1. **Trang Thí sinh** (`/admin/thi-sinh`, chỉ quản trị viên): họ tên, tên đăng nhập, số lần nộp, tổng điểm.
   - **Nhập danh sách:** dán mỗi dòng `Họ tên; tên đăng nhập; mật khẩu`. Thiếu tên đăng nhập thì đặt `ts01`, `ts02`… còn trống; thiếu mật khẩu thì
     sinh ngẫu nhiên 8 ký tự dễ đọc. Có dòng sai thì không tạo tài khoản nào và chỉ rõ dòng. Tạo xong hiện bảng tên đăng nhập và mật khẩu **một lần**
     để in hoặc chép; không lưu mật khẩu dạng đọc được, không đưa lên địa chỉ URL.
   - **Đặt lại mật khẩu:** sinh mật khẩu mới, hiện một lần, đăng xuất các phiên cũ.
   - **Xóa tài khoản:** hỏi xác nhận, xóa cả bài nộp và phiên. Không áp dụng cho tài khoản quản trị.
   - **Cho phép tự đăng ký:** bật/tắt (mặc định bật như hiện nay). Tắt thì trang đăng ký báo liên hệ người quản lý.
2. **Xóa đề:** nút ở trang sửa đề, hỏi xác nhận. Thư mục đề được chuyển vào `problems/.da-xoa/<mã>-<thời điểm>` nên khôi phục được bằng tay.
   Bài nộp cũ giữ trong DB nhưng không tính vào xếp hạng (như hiện nay với đề không còn). Không cho tạo đề mới trùng mã còn bài nộp cũ,
   để điểm cũ không sống lại.
3. **Xuất điểm:** nút ở trang Máy chủ tải `diem.csv`: hạng, họ tên, tên đăng nhập, điểm từng bài, tổng, số lần nộp. UTF-8 có BOM, ngăn bằng `;` và
   dấu phẩy thập phân để Excel tiếng Việt mở đúng. Ô bắt đầu bằng `=`, `+`, `-`, `@` được thêm dấu `'` để Excel không chạy như công thức.

## Điều bị coi là thất bại

Thí sinh vào được các trang hoặc thao tác này; mật khẩu lộ ra URL, log hay DB; xóa nhầm không khôi phục được đề; nhập danh sách dở dang.

## Kiểm chứng

Test thất bại trước cho: nhập danh sách (đủ, thiếu, trùng, sai, trùng trong danh sách, 200 dòng), đặt lại mật khẩu và phiên cũ, xóa tài khoản,
tắt đăng ký, xóa đề và chặn trùng mã, CSV (dấu `;`, dấu nháy, công thức, tiếng Việt). Thử quyền bằng tài khoản thí sinh. Thử trên trình duyệt.

## Không làm

Giờ thi, nhập từ file Excel, gửi mật khẩu qua mạng, nhóm lớp, khôi phục đề trên web, bài tương tác.

## Các quyết định tôi tự đưa ra

Dán danh sách thay vì tải file; xóa tài khoản là xóa hẳn cả bài nộp; đề xóa chuyển vào thư mục ẩn; CSV thay cho `.xlsx`.

## Bổ sung sau khi làm

- Danh sách ngăn cột bằng `;` hoặc tab (dán từ Excel); họ tên có dấu phẩy bị từ chối để mật khẩu không lọt vào họ tên.
- Id người dùng không dùng lại sau khi xóa, và bài nộp mới có số `run` ngẫu nhiên: form cũ hay kết quả muộn không trỏ nhầm sang người khác.
- Tắt ghi tham số Server Action ở bản dev (có mật khẩu). Xóa đề bị hệ điều hành từ chối thì báo lỗi, không mất gì.
- Chưa làm: tên đăng nhập toàn số mất số 0 đầu khi Excel mở CSV.
- Kết quả: web 28/28, Docker 88/88 (trước các sửa sau rà soát, chỉ đụng web), thử trên trình duyệt bằng tài khoản quản trị và thí sinh.

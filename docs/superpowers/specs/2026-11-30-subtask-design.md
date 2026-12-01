# Giai đoạn 5a: subtask

Ngày: 2026-11-30. Trạng thái: đã duyệt. Tiếp nối [giai đoạn 4](2026-11-30-cham-test-song-song-design.md).

## Mục đích

Chia bộ test thành nhóm có điểm riêng: đúng hết test trong nhóm mới được điểm của nhóm. Các nhóm độc lập (người dùng chọn).

## Các hướng đã cân nhắc

- **Tính điểm ở web (chọn).** Máy chấm đã trả kết quả từng test nên worker giữ nguyên.
- **Worker biết nhóm và bỏ qua test còn lại khi nhóm đã hỏng.** Nhanh hơn với bài sai, nhưng thí sinh không thấy đúng bao nhiêu câu.

Khai báo nhóm: ô chữ; cột Nhóm; tự nhận từ zip. **Người dùng chọn cả cột Nhóm và tự nhận từ zip.**

## Thiết kế

1. **Dữ liệu:** `problem.json` thêm `subtasks: [{ "points": 30, "tests": ["1", "2"] }]`. Không có hoặc rỗng thì tính theo trọng số như hiện nay.
2. **Điểm:** tổng `points` của các nhóm mà mọi test đều "Đúng". Điểm tối đa của bài là tổng các nhóm; ô "Điểm tối đa" và trọng số
   không dùng khi có nhóm.
3. **Cột Nhóm:** bảng test thêm ô số nhóm (trống là không thuộc nhóm nào) và một bảng nhỏ nhập điểm từng nhóm. Lưu thì kiểm tra: đã dùng nhóm
   thì mọi test phải thuộc một nhóm, điểm nhóm lớn hơn 0. Bỏ trống hết là bỏ nhóm. Lưu xong tính lại điểm.
4. **Tự nhận từ zip** (chỉ khi thay cả bộ test, và nhận ra từ 2 nhóm trở lên):
   - tên file dạng `1-01`, `1_2`, `2.3`: số đầu là nhóm, áp dụng khi mọi test đều có dạng này;
   - hoặc thư mục: `Nhom1/1.in`, và kiểu Themis `Nhom1/Test01/BAI.INP` (thư mục cha của thư mục test).
   Điểm ban đầu: điểm tối đa của bài chia đều cho các nhóm, người quản lý sửa lại. Không nhận ra thì bỏ nhóm cũ và báo.
5. **Trang kết quả:** bảng nhóm (số câu đúng, điểm đạt / điểm nhóm) phía trên bảng từng câu.
6. **Đổi bộ test:** xóa test thì test đó ra khỏi nhóm, nhóm hết test thì bỏ. Test mới chưa thuộc nhóm nào thì trang sửa đề báo đỏ.

## Điều bị coi là thất bại

Đề không khai nhóm bị đổi điểm; `problem.json` sửa tay sai làm hỏng trang hoặc mất kết quả; zip kiểu cũ bị chia nhóm nhầm.

## Kiểm chứng

Test thất bại trước cho: tính điểm nhóm, lưu cột Nhóm (đúng và sai), nhận nhóm từ zip (cả ba kiểu, zip không nhóm, zip Themis thường),
`problem.json` hỏng, xóa test, tính lại điểm, điểm tối đa trên trang chủ và bảng xếp hạng. Thử trên trình duyệt.

## Không làm

Nhóm phụ thuộc nhóm khác, chia điểm trong nhóm, một test thuộc nhiều nhóm, dừng sớm khi nhóm hỏng.

## Các quyết định tôi tự đưa ra

Mỗi test thuộc đúng một nhóm; quy tắc nhận nhóm ở mục 4; chia đều điểm ban đầu.

## Bổ sung sau khi làm

- Điểm tối đa đã đặt được giữ riêng (`basePoints`): bỏ nhóm thì trở về số đó. Tổng điểm các nhóm không quá 10000.
- Zip: mỗi thư mục chỉ một test (`Test01/01.inp`) không coi là nhóm. Chia đều ra 0 điểm thì không chia nhóm.
- Bài chấm trên bộ test cũ không hiện bảng nhóm cho tới khi chấm lại.
- Chưa làm: lưu cột Nhóm bị lỗi thì các ô vừa nhập mất, phải nhập lại. Zip kiểu `sample/` + `secret/` sẽ được chia thành hai nhóm, người quản lý tự bỏ.

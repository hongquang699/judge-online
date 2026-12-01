# Kế hoạch giai đoạn 4: chấm test song song

> **For agentic workers:** làm theo superpowers:executing-plans, từng bước, TDD.

**Goal:** một bài chạy tối đa `SLOTS` test cùng lúc, tổng số chương trình chạy trên máy không quá `SLOTS`.
**Architecture:** bể suất FIFO dùng chung; mỗi bài có bảng việc (`Board`) cho các làn lấy test; mỗi làn một box riêng.
**Spec:** [2026-11-30-cham-test-song-song-design.md](../specs/2026-11-30-cham-test-song-song-design.md)

## Global Constraints

- `SLOTS` mặc định 4, `WORKERS` mặc định 4; mở làn khi test đầu ≥ 10 ms giờ thực và còn ≥ 2 test; box làn k = bài + 2000 × k.
- Sandbox, định dạng job/kết quả và web không đổi. `worker/src/main.rs` dùng CRLF. Không phải kho git.
- Chỉ test giới hạn, số đo và dọn dẹp.

## Review Focus

1. Lỗi hoặc panic ở một làn: không kẹt suất, không mất verdict, không sót box.
2. Không dựng được làn phụ: làn chính vẫn chấm xong.
3. Kết quả không phụ thuộc thứ tự xong; chi tiết theo test hỏng nhỏ nhất.
4. File chép sang làn phụ: quyền đọc/chạy cho UID khác, không theo symlink, không chép bài khác.
5. Nhiều bài nộp dồn: không bài nào đói suất; heartbeat vẫn chạy khi chờ suất.

## Task 1: bể suất và bảng việc (test Rust)

- [ ] `slots_limit_and_release_on_panic`: 8 luồng, 2 suất → đỉnh đồng thời đúng 2; suất trả lại khi panic.
- [ ] `board_keeps_test_order`: 3 làn, test sau xong trước → kết quả theo vị trí.
- [ ] `board_stops_on_error`: lỗi → không lấy test mới, trả lỗi nhỏ nhất.
- [ ] `board_budget`: hết hạn → các test sau là "Quá thời gian", không chạy.
- [ ] Viết `Slots`, `Board`; qua.

## Task 2: làn trong judge()

- [ ] e2e (đề `many` 8 test, `manycheck` có checker): xong dưới 2,5 giây; thứ tự và chi tiết; Java và checker ở làn phụ; quá giờ/quá bộ nhớ/lỗi dọn sạch; không quá 4 tiến trình; worker bị giết → một verdict.
- [ ] Thất bại trên image cũ (test thời gian), rồi sửa `judge()`; qua.

## Task 3: kiểm chứng

- [ ] Bộ test Docker với `TEST_SLOTS=4` hai lượt, `TEST_SLOTS=1` một lượt (bỏ test thời gian).
- [ ] Model cao rà soát; sửa Critical/Important bằng TDD.
- [ ] `npm run bench` thêm dòng bài chậm; cập nhật spec.

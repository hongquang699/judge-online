# Kế hoạch giai đoạn 3: tăng tốc biên dịch

> **For agentic workers:** làm theo superpowers:executing-plans, từng bước, TDD.

**Goal:** biên dịch C++ và Java nhanh hơn mà verdict và mã máy không đổi.
**Architecture:** PCH và kho lớp javac tạo lúc build image; worker chỉ thêm cờ cho `JAVA_COMPILE`.
**Spec:** [2026-11-29-tang-toc-bien-dich-design.md](../specs/2026-11-29-tang-toc-bien-dich-design.md)

## Global Constraints

- `CPP_COMPILE`, lệnh chạy bài và giới hạn biên dịch (10 giây, 512 MB) không đổi.
- `worker/src/main.rs` dùng CRLF, giữ nguyên. Không phải kho git: không commit, đã sao lưu trong scratchpad.
- Chỉ test giới hạn, số đo và dọn dẹp; không viết test tấn công.
- Không dựng lại stack chính ở localhost:3000 khi chưa hỏi.

## Review Focus

1. Bài có pragma hoặc macro trước include: vẫn biên dịch, cùng mã máy.
2. Bài nặng template gần 512 MB: không chuyển thành lỗi biên dịch.
3. Thiếu hoặc lệch `javac.jsa`: javac vẫn chạy, không in cảnh báo vào thông báo lỗi.
4. Bài Java lỗi cú pháp: thông báo lỗi giữ nguyên, không lẫn dòng của JVM.
5. Đổi cờ trong `CPP_COMPILE` sau này: PCH theo cờ mới hoặc build image thất bại, không chậm đi âm thầm.

## Task 1: PCH C++

**Files:** `worker/Dockerfile`, `tests/docker/worker.e2e.ts`

- [ ] Test `C++ dùng PCH`: `g++` với cờ lấy từ `CPP_COMPILE` trong `main.rs`, thêm `-H`, stderr có dòng `! …/stdc++.h.gch`.
- [ ] Test `PCH làm biên dịch trong sandbox nhanh hơn`: 10 lần xen kẽ, cùng bài có và không `#define NDEBUG` đầu file; trung vị có PCH ≤ 60%.
- [ ] Test `PCH không đổi mã máy`: 8 mẫu; `g++ -S` có PCH và với bản sao header không kèm `.gch` giống hệt.
- [ ] Chạy trên image cũ: thất bại vì chưa có `.gch`.
- [ ] Dockerfile: tạo `.gch` bằng cờ đọc từ `src/main.rs`, rồi kiểm `-H`; không dùng được thì build dừng.
- [ ] Chạy lại: qua.

## Task 2: javac

**Files:** `worker/Dockerfile`, `worker/src/main.rs`, `tests/docker/worker.e2e.ts`

- [ ] Test `javac nạp được kho lớp`: `javac` với cờ trong `JAVA_COMPILE` cộng `-J-Xlog:class+load`, lớp `com.sun.tools.javac` có nguồn `shared objects file (top)`.
- [ ] Test `lỗi biên dịch Java không lẫn dòng của JVM`: `detail` bắt đầu bằng `Main.java:1: error`.
- [ ] Thất bại trên image cũ (test đầu), rồi thêm `javac.jsa` và cờ; chạy lại: qua.

## Task 3: giới hạn và kiểm chứng

- [ ] Test `bài nặng vẫn biên dịch trong 512 MB`: C++ nhiều template và Java vài nghìn phương thức ra "Đúng".
- [ ] Đo đỉnh bộ nhớ biên dịch (cg-mem) có và không PCH, ghi vào spec.
- [ ] `npm run test:docker` ba lần, `npm test`, test Rust (trong build), `npm run typecheck`.
- [ ] Model cao rà soát; sửa lỗi Critical/Important bằng TDD.
- [ ] `npm run bench` → `docs/benchmarks/2026-11-30-wsl2.md`; giữ báo cáo cũ; cập nhật spec.

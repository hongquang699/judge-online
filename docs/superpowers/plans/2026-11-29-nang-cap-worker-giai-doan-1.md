# Nâng cấp worker giai đoạn 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Worker không tin file thí sinh tạo, không mất bài khi có tiến trình chết, và giữ nguyên mọi verdict hiện nay.

**Architecture:** `sandbox` mở sẵn stdin/stdout/stderr phía worker và gắn `/box` chỉ đọc khi chạy test. Checker dùng chính sandbox đó. Hàng đợi chuyển từ Redis list sang Streams có xác nhận.

**Tech Stack:** Rust 2021 (`redis` 0.27, `libc`), Next.js/TypeScript (`redis` 5), Redis 7, Docker Compose. Không thêm dependency.

**Spec:** [2026-11-29-nang-cap-worker-design.md](../specs/2026-11-29-nang-cap-worker-design.md)

## Global Constraints

- `/box`: tmpfs 256 MB, chỉ đọc khi chạy test. `/tmp`: 64 MB, mới mỗi lần chạy (giữ nguyên).
- `io/`: `/var/lib/jsandbox/<box>/io/`, chủ root, quyền 0700.
- Checker: box = số box + 1000, 10 giây CPU, 512 MB.
- Streams: `judge:jobs` (group `workers`), `judge:results:v2` (group `web`). JSON không đổi.
- Gia hạn 10 giây, nhận lại sau 30 giây, tối đa 3 lần giao.
- Verdict tiếng Việt và giới hạn hiện có giữ nguyên.
- Dự án không phải git repo: không có bước commit. Không chạy `docker compose down -v` trên project chính.
- Test Docker luôn dùng `-p judgetest`, không đụng `data/`.

## Review Focus

1. Output không phải UTF-8 hoặc rỗng → "Sai kết quả", không phải "Lỗi hệ thống" (Task 2).
2. Output vượt 64 MB → verdict lỗi bình thường, worker chấm tiếp bài sau (Task 2).
3. Checker chạy mãi → "Lỗi hệ thống" trong 40 giây, worker chấm tiếp (Task 3).
4. Redis chết lúc người dùng nộp → Redis lên lại thì bài được chấm, không cần khởi động lại web (Task 5).
5. Job hoặc kết quả có JSON hỏng → bỏ và xác nhận, không lặp vô hạn (Task 5).

## File Structure

| File | Việc |
|---|---|
| `worker/src/bin/sandbox/main.rs` | Sửa: descriptor mở sẵn, tmpfs `/box`, `--rw`, `--ro` |
| `worker/src/main.rs` | Sửa: dùng `io/`, checker trong sandbox, vòng lặp job |
| `worker/src/queue.rs` | Mới: thao tác Streams và gia hạn |
| `worker/Dockerfile`, `docker-compose.yml` | Sửa: khóa phiên bản, AOF + volume Redis |
| `lib/judge/remote.ts`, `lib/judge/index.ts` | Sửa: Streams, `close()` |
| `lib/judge/results.ts` | Mới: ghi kết quả vào DB |
| `docker-compose.test.yml`, `tests/docker/worker.e2e.ts`, `tests/docker/problems/` | Mới: test tích hợp |
| `tests/web.test.ts` | Sửa: test ghi kết quả |

---

### Task 1: Test tích hợp làm mốc, build lặp lại được

**Files:**
- Create: `docker-compose.test.yml`, `tests/docker/worker.e2e.ts`, `tests/docker/problems/{sum,checked}/`
- Modify: `worker/Dockerfile`, `package.json`

**Interfaces:**
- Produces: `submit(lang: string, code: string, opts?: { problem?: string; timeLimit?: number; memoryLimit?: number }): Promise<{ verdict: string; detail: string }>` trong `worker.e2e.ts`; script `npm run test:docker`.

- [ ] **Step 1:** `docker-compose.test.yml`: mở cổng `6390:6379` cho `redis`, thay volume problems của `worker` bằng `./tests/docker/problems:/problems:ro` (dùng `!override`).
- [ ] **Step 2:** Đề `sum` (2 test: `3 5`→`8`, `1 1`→`2`) và `checked` (một test, `checker.cpp` testlib chấp nhận số nguyên bằng đáp án).
- [ ] **Step 3:** `worker.e2e.ts` dùng `node:test`, chấm theo ma trận: cpp, c, pas, py, java × `Đúng`, `Sai kết quả`, `Quá thời gian`, `Lỗi khi chạy`, và `Lỗi biên dịch` cho ngôn ngữ biên dịch. `Quá bộ nhớ` cho cpp, c, pas, py (Java hết heap vẫn là "Lỗi khi chạy", sửa ở giai đoạn 2). `checked`: một bài đúng, một bài sai.
- [ ] **Step 4:** Script `test:docker`: `node --test tests/docker/worker.e2e.ts`. Đuôi `.e2e.ts` để `npm test` không chạy nó.
- [ ] **Step 5:** `Dockerfile`: chép `Cargo.lock`, thêm `--locked` cho cả test và build; `ADD --checksum=sha256:<băm>` testlib ở URL theo commit. Lấy commit bằng `git ls-remote https://github.com/MikeMirzayanov/testlib HEAD`, băm file bằng `sha256sum`, ghi giá trị thật vào file.
- [ ] **Step 6:** Chạy:
  `docker compose -p judgetest -f docker-compose.yml -f docker-compose.test.yml up -d --build redis worker`, rồi `npm run test:docker`.
  Expected: PASS toàn bộ trên worker chưa sửa. Verdict nào khác kỳ vọng thì ghi lại và báo người dùng, không đổi kỳ vọng âm thầm.

### Task 2: Vào/ra do worker giữ, `/box` chỉ đọc

**Files:**
- Modify: `worker/src/bin/sandbox/main.rs` (`Opts`, `parse_args`, `init`, `cleanup`, `run`, `setup_fs`, `open_std`, `child_c`), `worker/src/main.rs` (`Opts`, `run_box`, `judge`, `check`)
- Test: cùng hai file và `tests/docker/worker.e2e.ts`

**Interfaces:**
- Produces: CLI `--rw` (mặc định `/box` chỉ đọc), `--ro=<nguồn>:<tên>` (lặp được); `--stdin/--stdout/--stderr` là đường dẫn phía worker. `--init` tạo `box/` (tmpfs) và `io/`.
- Produces (worker): `struct Opts { time_sec: f64, mem_kb: u64, processes: u32, rw: bool, ro: Vec<(PathBuf, &'static str)>, stdin: Option<PathBuf>, stdout: Option<PathBuf>, stderr: Option<PathBuf> }`; `run_box(b: &str, o: &Opts, cmd: &[&str]) -> Result<HashMap<String, String>, String>`.
- Produces: `read_limited(path: &Path, max: u64) -> String` (lossy UTF-8).

- [ ] **Step 1: Test đơn vị sandbox (phải đỏ)**

```rust
#[test]
fn parses_rw_and_ro() {
    let o = parse_args(&args("-b 1 --rw --ro=/problems/a/tests/1.in:in --run -- ./main")).unwrap();
    assert!(o.rw);
    assert_eq!(o.ro, [("/problems/a/tests/1.in".to_string(), "in".to_string())]);
    assert!(!parse_args(&args("-b 1 --run -- ./main")).unwrap().rw);
    for bad in ["--ro=/a", "--ro=/a:", "--ro=/a:..", "--ro=/a:x/y", "--ro=rel:x"] {
        assert!(parse_args(&args(&format!("-b 1 {bad} --run -- ./main"))).is_err(), "{bad}");
    }
}
```

- [ ] **Step 2:** Test đơn vị `read_limited`: file 10 byte với `max = 4` trả 4 byte đầu; byte `0xff` không gây lỗi; file thiếu trả chuỗi rỗng.
- [ ] **Step 3:** Test tích hợp trên đề `sum` (phải đỏ trên worker cũ): chương trình thử tạo file trong thư mục hiện tại, in `a+b` nếu bị từ chối và `0` nếu ghi được → `Đúng`. Thêm: output có byte `0xff` → `Sai kết quả`; output rỗng → `Sai kết quả`; output trên 64 MB → `Lỗi khi chạy`, bài nộp kế tiếp vẫn `Đúng`.
- [ ] **Step 4:** Sandbox: `init` gắn tmpfs `size=256m,mode=755` vào `box/` rồi chown, tạo `io/` 0700; `cleanup` và `init` `umount2(MNT_DETACH)` trước khi xóa.
- [ ] **Step 5:** Sandbox: `run` mở ba descriptor (`O_CLOEXEC`; file ghi thêm `O_CREAT|O_TRUNC|O_NOFOLLOW`, 0600) trước `fork`, `child_c` chỉ `dup2`. Lỗi mở trả `status:XX`. Thiếu tùy chọn thì dùng `/dev/null`.
- [ ] **Step 6:** Sandbox: `setup_fs` nhận `&Opts`; gắn `--ro` vào `/box/<tên>` (tạo điểm gắn trước) rồi remount `/box` với `MS_RDONLY` nếu không có `--rw`.
- [ ] **Step 7:** Worker: biên dịch với `rw: true`; chạy test với `rw: false`, stdin là đường dẫn `.in`, stdout/stderr trong `io/`. Bỏ `fs::copy` của `in.txt`. Không còn lệnh đọc nào từ `box/`. Output của bài đọc tối đa 64 MB + 1 byte, stderr và thông báo biên dịch 64 KB; giữ các `truncate` hiện có.
- [ ] **Step 8:** Chạy `docker compose ... up -d --build worker` (lệnh Task 1; build gồm `cargo test`) và `npm run test:docker`. Expected: PASS toàn bộ.

### Task 3: Checker trong sandbox

**Files:**
- Modify: `worker/src/main.rs` (`judge`, `check`, `BoxGuard`)
- Create: `tests/docker/problems/slowcheck/` (checker lặp vô hạn)
- Test: `worker/src/main.rs`, `tests/docker/worker.e2e.ts`

**Interfaces:**
- Consumes: `run_box`, `Opts.ro`, `read_limited` (Task 2).
- Produces: `checker_verdict(meta: &HashMap<String, String>) -> Result<bool, String>`; `check(checker: Option<(&str, &str)>, test: &Path, out_file: &Path) -> Result<bool, String>` với cặp (file checker, số box checker).

- [ ] **Step 1: Test đơn vị (phải đỏ)**

```rust
#[test]
fn checker_exit_codes() {
    let m = |kv: &[(&str, &str)]| kv.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect::<HashMap<_, _>>();
    assert_eq!(checker_verdict(&m(&[("exitcode", "0")])), Ok(true));
    assert_eq!(checker_verdict(&m(&[("exitcode", "1"), ("status", "RE")])), Ok(false));
    assert_eq!(checker_verdict(&m(&[("exitcode", "2"), ("status", "RE")])), Ok(false));
    assert!(checker_verdict(&m(&[("exitcode", "3"), ("status", "RE")])).is_err());
    assert!(checker_verdict(&m(&[("status", "TO")])).is_err());
    assert!(checker_verdict(&m(&[("exitsig", "9"), ("status", "SG")])).is_err());
    assert!(checker_verdict(&m(&[])).is_err());
}
```

- [ ] **Step 2:** Test tích hợp: `slowcheck` → `Lỗi hệ thống` trong 40 giây, bài `sum` kế tiếp → `Đúng`. Ma trận `checked` vẫn đúng.
- [ ] **Step 3:** Chỉ khi đề có checker mới `--init` box checker, có `BoxGuard` riêng. Đặt file output 0644 trước khi gắn. Gắn `--ro`: checker→`checker`, `.in`→`in`, output→`out`, `.out`→`ans`; lệnh `./checker in out ans`; `time_sec: 10.0`, `mem_kb: 512 * 1024`, `processes: 4`. Thông báo lỗi lấy từ stderr trong `io/`, cắt 500 ký tự.
- [ ] **Step 4:** Build lại, `npm run test:docker`. Expected: PASS.

### Task 4: Không mất luồng chấm

**Files:**
- Modify: `worker/src/main.rs`

**Interfaces:**
- Produces: `guarded(f: impl FnOnce() -> Res) -> Res`; `init_box(b: &str) -> Result<PathBuf, String>` (trả thư mục gốc của box).

- [ ] **Step 1: Test đơn vị (phải đỏ)**

```rust
#[test]
fn panic_becomes_system_error() {
    let r = guarded(|| panic!("hỏng"));
    assert_eq!(r.verdict, "Lỗi hệ thống");
    assert_eq!(guarded(|| verdict("Đúng", "", 1, 1)).verdict, "Đúng");
}
```

- [ ] **Step 2:** `guarded` dùng `catch_unwind(AssertUnwindSafe(f))`; `detail` là `"worker gặp lỗi nội bộ"`, nội dung panic chỉ ghi log.
- [ ] **Step 3:** `init_box`: cleanup rồi `--init`; thất bại thì cleanup và thử lại đúng một lần. Dùng cho cả box bài và box checker.
- [ ] **Step 4:** Build lại, `npm run test:docker`. Expected: PASS.

### Task 5: Redis Streams có xác nhận

**Files:**
- Create: `worker/src/queue.rs`, `lib/judge/results.ts`
- Modify: `worker/src/main.rs` (`worker_loop`, `publish`), `lib/judge/remote.ts`, `lib/judge/index.ts`, `docker-compose.yml`
- Test: `worker/src/queue.rs`, `tests/web.test.ts`, `tests/docker/worker.e2e.ts`

**Interfaces:**
- Consumes: `guarded` (Task 4).
- Produces (Rust): `struct Delivery { id: String, payload: String, count: u64 }`; `ensure_group(con) -> RedisResult<()>`; `next(con, consumer: &str) -> RedisResult<Option<Delivery>>`; `finish(con, id: &str) -> RedisResult<()>` (XACK + XDEL); `too_many(count: u64) -> bool`; `struct Heartbeat` (dừng khi drop), `Heartbeat::start(client, consumer, id)`.
- Produces (TS): `applyResult(res: WorkerResult): void` và `type WorkerResult` trong `results.ts`; `connect(url: string): Promise<{ dispatch: (s: Submission) => void; close: () => Promise<void> }>`.

- [ ] **Step 1: Test đơn vị (phải đỏ)** — Rust: `too_many(3) == false`, `too_many(4) == true`. Web:

```ts
test('kết quả chấm: bản cuối đầu tiên thắng', () => {
  const id = Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created) VALUES (1, 'aplusb', 'cpp', '', 0)").run().lastInsertRowid);
  const verdict = () => (db.prepare('SELECT verdict FROM submissions WHERE id = ?').get(id) as { verdict: string }).verdict;
  applyResult({ id, verdict: 'Đang chấm' });
  assert.equal(verdict(), 'Đang chấm');
  applyResult({ id, verdict: 'Đúng', timeMs: 5, memoryKb: 10 });
  applyResult({ id, verdict: 'Sai kết quả' });
  applyResult({ id, verdict: 'Đang chấm' });
  assert.equal(verdict(), 'Đúng');
});
```

- [ ] **Step 2:** `applyResult`: "Đang chấm" chỉ ghi khi bài "Đang chờ"; verdict cuối chỉ ghi khi bài "Đang chờ" hoặc "Đang chấm".
- [ ] **Step 3:** `next`: `XAUTOCLAIM judge:jobs workers <consumer> 30000 0-0 COUNT 1` trước, không có thì `XREADGROUP ... COUNT 1 BLOCK 5000 ... >`. `count` lấy từ `XPENDING`. Trường dữ liệu tên `data`. `ensure_group`: `XGROUP CREATE ... 0 MKSTREAM`, bỏ qua `BUSYGROUP`; gọi lại sau mỗi lần kết nối.
- [ ] **Step 4:** `Heartbeat`: luồng và kết nối riêng, mỗi 10 giây `XCLAIM judge:jobs workers <consumer> 0 <id> JUSTID` (không tăng số lần giao).
- [ ] **Step 5:** `worker_loop`: `too_many` → gửi "Lỗi hệ thống" với `detail` "bài làm worker dừng nhiều lần", `finish`; JSON hỏng → log, `finish`; bình thường → heartbeat, `guarded(judge)`, gửi kết quả, `finish`. `publish` trả `RedisResult<()>`; gửi lỗi thì không `finish`, kết nối lại. Consumer: `<hostname>-<box>`.
- [ ] **Step 6:** `remote.ts`: `XADD judge:jobs`; đọc group `web`, consumer `web`, từ `0` (mục chưa xác nhận) rồi `>`; `applyResult` xong mới `XACK` + `XDEL`; JSON hỏng → log, xác nhận; lỗi DB hoặc Redis → chờ 1 giây, tạo lại group, đọc lại từ `0`. Gửi lại bài đang chờ khi khởi động và mỗi lần Redis kết nối lại. `index.ts` dùng `dispatch` từ kết quả mới.
- [ ] **Step 7:** `docker-compose.yml`: Redis chạy `redis-server --appendonly yes --appendfsync always`, volume `redis-data:/data`.
- [ ] **Step 8:** Chuyển `submit` của e2e sang Streams. Test tích hợp, mỗi test dùng `DB_FILE` tạm:
  - `docker compose -p judgetest kill worker` khi bài đang chạy, rồi `up -d worker` → đúng một verdict cuối trong 90 giây.
  - `kill redis` rồi `up -d redis` khi còn job chờ → mọi job có verdict.
  - Redis tắt lúc gọi `dispatch`, bật lại → bài được chấm, không gọi lại `connect`.
  - `close()` khi còn kết quả chưa xác nhận, `connect` lại → kết quả vào DB.
  - Job JSON hỏng → `XPENDING` về 0, bài sau `Đúng`.
- [ ] **Step 9:** Chạy `npm test`, `npm run typecheck`, build lại, `npm run test:docker`. Expected: PASS.

### Task 6: Kiểm chứng cuối

- [ ] **Step 1:** Chạy lại từ đầu: build `--no-cache` cho worker, `npm test`, `npm run typecheck`, `npm run test:docker`. Expected: PASS toàn bộ.
- [ ] **Step 2:** Dọn: `docker compose -p judgetest -f docker-compose.yml -f docker-compose.test.yml down -v` (chỉ project test).
- [ ] **Step 3:** Chạy bản chính `docker compose up -d --build`, nộp một bài C++ và một bài Java qua web. Expected: `Đúng`; bài nộp cũ còn nguyên.
- [ ] **Step 4:** Cập nhật chú thích đầu `worker/src/main.rs`, `worker/src/bin/sandbox/main.rs` và `lib/judge/remote.ts` theo hợp đồng mới.

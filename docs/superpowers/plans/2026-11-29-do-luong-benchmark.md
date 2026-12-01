# Đo đúng và benchmark (giai đoạn 2) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thời gian và bộ nhớ báo về chỉ tính phần của bài, Java không bị loại oan, và có benchmark lặp lại được với isolate và DMOJ.

**Architecture:** C tự vào cgroup qua descriptor mở sẵn, A/B ở ngoài. stdout/stderr là pipe do `sandbox` đọc rồi ghi ra `io/`. Benchmark là script Node điều khiển image Docker riêng có cả ba máy chấm.

**Tech Stack:** Rust 2021 (`libc`), Node 26 + `redis` (đã có), Docker, isolate 2.7, DMOJ 4.1.0 (chỉ trong image benchmark). Không thêm dependency cho sản phẩm.

**Spec:** [2026-11-29-do-luong-benchmark-design.md](../specs/2026-11-29-do-luong-benchmark-design.md)

## Global Constraints

- `pids.max` = đúng `--processes`. Ghi `0` vào `cgroup.procs` thất bại → lỗi sandbox, không chạy bài.
- Pipe để mặc định 64 KB. Mỗi luồng vượt `--fsize` → `exitsig:25`, `status:SG`.
- Java: `-Xmx` = giới hạn đề; trần cgroup = giới hạn đề + 128 MB.
- Verdict chỉ được đổi ở trường hợp Java hết bộ nhớ.
- isolate tag v2.7, commit `8f185bb37f3f23e29b33b0c7727c91c13429abe3`; DMOJ `dmoj==4.1.0`.
- Không phải git repo: không commit; sao lưu file gốc vào scratchpad trước Task 1. `worker/src/main.rs` là CRLF, giữ nguyên.
- Test Docker dùng `-p judgetest`; benchmark dùng `-p judgebench`. Không đụng `data/`, không `down -v` project chính.
- Không viết test thử thoát sandbox; chỉ test giới hạn, dọn dẹp và số đo.

## Review Focus

1. Bài in liên tục không dừng → kết thúc trong giới hạn, không treo `sandbox` (Task 2).
2. Bài thoát nhưng để lại tiến trình con giữ stdout → `sandbox` vẫn kết thúc, không chờ EOF mãi (Task 2).
3. Bài in đúng 64 MB → không bị coi là quá giới hạn (Task 2).
4. Bài quá giờ → không còn tiến trình của box và cgroup nào sót (Task 1).
5. Bài Java thoát lỗi khác mà không hết bộ nhớ vẫn là "Lỗi khi chạy" (Task 3).

## File Structure

| File | Việc |
|---|---|
| `worker/src/bin/sandbox/main.rs` | Sửa: vào cgroup, giết A, poll, pipe |
| `worker/src/main.rs` | Sửa: trần Java, nhận diện hết heap |
| `tests/docker/worker.e2e.ts` | Sửa: test số đo, dọn dẹp, Java |
| `tests/bench/Dockerfile` | Mới: image có worker, isolate, DMOJ |
| `tests/bench/compose.yml` | Mới: Redis + container benchmark, project `judgebench` |
| `tests/bench/bench.ts`, `tests/bench/dmoj.py` | Mới: đo và viết báo cáo |
| `docs/benchmarks/*.md` | Mới: báo cáo |
| `package.json` | Sửa: script `bench` |

---

### Task 1: Chỉ đo phần của bài

**Files:** Modify `worker/src/bin/sandbox/main.rs` (`setup_cgroup`, `run`, `child_a`, `child_b`, `child_c`); Test `tests/docker/worker.e2e.ts`

**Interfaces:**
- Produces: `setup_cgroup(&Opts) -> Result<(PathBuf, File), String>` (File là `cgroup.procs` mở ghi); `child_c(o, fds, cg_fd, er_w)`; test helper `leftovers(): string` (chuỗi rỗng nếu sạch).

- [ ] **Step 1: Viết test**

```ts
const leftovers = () => execFileSync('docker', ['compose', '-p', 'judgetest', '-f', 'docker-compose.yml', '-f', 'docker-compose.test.yml', 'exec', '-T', 'worker', 'sh', '-c',
  'ls -d /sys/fs/cgroup/sandbox/box-* 2>/dev/null; grep -lE "^Uid:.1[0-9]{5}" /proc/[0-9]*/status 2>/dev/null; true'], { encoding: 'utf8' }).trim();

test('CPU báo về không gồm phần dựng sandbox', { timeout: 120_000 }, async () => {
  const ms: number[] = [];
  for (let i = 0; i < 20; i++) ms.push((await submit('c', CODE.c['Sai kết quả'])).timeMs);
  assert.ok(ms.sort((a, b) => a - b)[10] <= 1, ms.join(' '));
});
test('giới hạn tiến trình giữ nguyên: 4 tiến trình cả bài', { timeout: 60_000 }, async () => {
  const r = await submit('py', [
    'import os, time', 'a, b = map(int, input().split())', 'n = 0',
    'try:', '    while n < 20:', '        if os.fork() == 0: time.sleep(60)', '        n += 1',
    'except OSError: pass', 'print(a + b if n == 3 else n)'].join('\n'));
  assert.equal(r.verdict, 'Đúng', r.detail);
  await until(() => leftovers() === '', 5_000, 'còn sót: ' + leftovers());
});
test('ngủ mãi và quá giờ → quá thời gian, dọn sạch', { timeout: 60_000 }, async () => {
  for (const code of ['import time\ntime.sleep(1000)', 'while True: pass']) {
    const r = await submit('py', code);
    assert.equal(r.verdict, 'Quá thời gian', r.detail);
  }
  await until(() => leftovers() === '', 5_000, 'còn sót: ' + leftovers());
});
```

Đặt ba test này sau định nghĩa `until`.

- [ ] **Step 2: Chạy để thấy thất bại**

Run: `docker compose -p judgetest -f docker-compose.yml -f docker-compose.test.yml up -d --build redis worker` rồi `npm run test:docker`
Expected: "CPU báo về" FAIL (trung vị 2–6). Hai test còn lại PASS: chống hồi quy.

- [ ] **Step 3: Sửa sandbox**

- `setup_cgroup` mở `cgroup.procs` để ghi (O_CLOEXEC mặc định), bỏ `+ 2`.
- `run`: bỏ bước ghi pid của A; A vẫn chờ `go`. Vòng chờ kết thúc khi A đã được thu **và** `st_r` EOF; sau khi quá giờ, mỗi vòng 5 ms lặp lại `kill_cgroup` + `kill(A, SIGKILL)` (C có thể vào cgroup sau lần giết đầu). Mọi đường trả lỗi sau fork cũng giết cgroup và A. `st_r`, `er_r` đọc không chặn trong vòng chờ.
- `child_b`: dòng đầu `prctl(PR_SET_PDEATHSIG, SIGKILL)`, lỗi thì `die`.
- `child_c`: dòng đầu ghi `"0"` vào `cg_fd`, khác 1 byte thì `die(er_w, "vào cgroup")`, rồi đóng.
- Sửa chú thích đầu file về cấu trúc tiến trình.

- [ ] **Step 4: Chạy lại**

Run: build lại worker, `npm run test:docker`
Expected: tất cả PASS (49).

---

### Task 2: Output qua pipe

**Files:** Modify `worker/src/bin/sandbox/main.rs` (`run`, `Outcome`, `decide`); Test cùng file và `tests/docker/worker.e2e.ts`

**Interfaces:**
- Consumes: vòng chờ của Task 1.
- Produces: `Outcome { timed_out, oom, output_limit: bool, child_status, setup_error }`; `decide` trả `exitsig:25, status:SG, message:"Output limit exceeded"` khi `output_limit` (sau `timed_out`, trước `oom`).

- [ ] **Step 1: Viết test**

Rust, trong `decides_verdicts` (helper `outcome` đặt `output_limit: false`):
```rust
let (m, code) = decide(&Outcome { output_limit: true, ..outcome(false, false, "sig 9", "") });
assert!(m.contains(&("exitsig", "25".into())) && m.contains(&("status", "SG".into())) && code == 1);
```
E2E:
```ts
const out = (mb: number) => `#include<cstdio>\n#include<cstring>\nstatic char b[1<<20];\nint main(){memset(b,32,sizeof b);for(int i=0;i<${mb};i++)fwrite(b,1,sizeof b,stdout);}`;
const alloc = (mb: number) => `#include<cstdio>\n#include<cstdlib>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);long n=${mb}l<<20;volatile char*p=(char*)malloc(n);for(long i=0;i<n;i+=4096)p[i]=1;printf("%lld",a+b);}`;

test('bộ nhớ không gồm file output', { timeout: 60_000 }, async () => {
  const r = await submit('cpp', out(60), { timeLimit: 5000 });
  assert.equal(r.verdict, 'Sai kết quả', r.detail);
  assert.ok(r.memoryKb <= 5 * 1024, String(r.memoryKb));
});
test('bộ nhớ bài dùng 50 MB', { timeout: 60_000 }, async () => {
  const r = await submit('cpp', alloc(50));
  assert.equal(r.verdict, 'Đúng', r.detail);
  assert.ok(r.memoryKb >= 50 * 1024 && r.memoryKb <= 56 * 1024, String(r.memoryKb));
});
test('bộ nhớ cộng cả tiến trình con', { timeout: 60_000 }, async () => {
  const r = await submit('py', [
    'import os, time', 'a, b = map(int, input().split())', 'p = os.fork()', 'x = bytearray(b"1") * (50 << 20)',
    'time.sleep(0.5)', 'if p == 0: os._exit(0)', 'os.wait()', 'print(a + b)'].join('\n'), { memoryLimit: 256 });
  assert.equal(r.verdict, 'Đúng', r.detail);
  assert.ok(r.memoryKb >= 95 * 1024, String(r.memoryKb));
});
test('in đúng 64 MB không bị coi là quá giới hạn', { timeout: 60_000 }, async () => {
  assert.equal((await submit('cpp', out(64), { timeLimit: 5000 })).verdict, 'Sai kết quả');
});
test('in mãi không dừng → lỗi khi chạy, dọn sạch', { timeout: 60_000 }, async () => {
  for (const fd of ['stdout', 'stderr']) {
    const r = await submit('cpp', `#include<cstdio>\n#include<cstring>\nstatic char b[1<<16];\nint main(){memset(b,49,sizeof b);for(;;)fwrite(b,1,sizeof b,${fd});}`, { timeLimit: 5000 });
    assert.equal(r.verdict, 'Lỗi khi chạy', r.detail);
  }
  await until(() => leftovers() === '', 5_000, 'còn sót: ' + leftovers());
});
test('tiến trình con giữ stdout không làm treo', { timeout: 30_000 }, async () => {
  const start = Date.now();
  const r = await submit('py', 'import os, time\na, b = map(int, input().split())\nif os.fork() == 0: time.sleep(20)\nprint(a + b)');
  assert.equal(r.verdict, 'Đúng', r.detail);
  assert.ok(Date.now() - start < 10_000);
});
```

- [ ] **Step 2: Chạy để thấy thất bại**

Expected: Rust không biên dịch được (thiếu `output_limit`); "không gồm file output" FAIL (~64000 KB). Các test e2e khác PASS: chống hồi quy.

- [ ] **Step 3: Sửa sandbox**

- Khi có `--stdout`/`--stderr`: mở file như cũ (`open_std`), tạo `pipe2(O_CLOEXEC)`, đưa đầu ghi cho C; đầu đọc không chặn. Không có file thì giữ `/dev/null`.
- `run`: `poll` trên pidfd của A, `st_r`, hai đầu đọc; hạn 5 ms. Mỗi vòng đọc tối đa 1 MB mỗi luồng rồi kiểm giờ. Ghi tối đa `fsize_kb * 1024` byte; byte vượt thêm → `output_limit`, giết như quá giờ. Lỗi ghi file → `Err` ("ghi output: …").
- Sau khi A chết và `st_r` EOF: đọc nốt pipe đến EOF (namespace đã chết nên không còn ai giữ đầu ghi).
- `pidfd_open` qua `libc::syscall(SYS_pidfd_open)`; lỗi thì trả `Err`.

- [ ] **Step 4: Chạy lại**

Expected: cargo test và `npm run test:docker` PASS (55). Test sẵn có "output quá 64 MB" vẫn "Lỗi khi chạy".

---

### Task 3: Java

**Files:** Modify `worker/src/main.rs` (`judge`); Test cùng file và `tests/docker/worker.e2e.ts`

**Interfaces:**
- Produces: `const JAVA_EXTRA_MB: u64 = 128`; `fn java_oom(lang: &str, status: &str, stderr: &str) -> bool`.

- [ ] **Step 1: Viết test**

```rust
#[test]
fn detects_java_heap_oom() {
    let e = "Exception in thread \"main\" java.lang.OutOfMemoryError: Java heap space";
    assert!(java_oom("java", "RE", e));
    assert!(!java_oom("java", "SG", e));
    assert!(!java_oom("cpp", "RE", e));
    assert!(!java_oom("java", "RE", "java.lang.ArithmeticException"));
}
```
```ts
const J = (body: string) => `import java.util.*;public class Main{public static void main(String[] z){Scanner s=new Scanner(System.in);long a=s.nextLong(),b=s.nextLong();${body}}}`;
const JAVA: [string, string, string][] = [
  ['giữ 235 MB', 'Đúng', 'byte[][] x=new byte[235][];for(int i=0;i<235;i++){x[i]=new byte[1<<20];Arrays.fill(x[i],(byte)1);}System.out.println(a+b+x[9][9]-1);'],
  ['mảng 2 GB', 'Quá bộ nhớ', 'long[] x=new long[1<<28];System.out.println(x.length);'],
  ['tự bắt OutOfMemoryError', 'Đúng', 'try{long[] x=new long[1<<28];System.out.println(x.length);}catch(OutOfMemoryError e){System.out.println(a+b);}'],
  ['cấp phát mãi', 'Quá bộ nhớ', 'List<long[]> l=new ArrayList<>();while(true)l.add(new long[1<<17]);'],
  ['lỗi khác', 'Lỗi khi chạy', 'System.out.println(a/(b-b));'],
];
for (const [name, want, body] of JAVA) test(`java ${name} → ${want}`, { timeout: 60_000 }, async () => {
  const r = await submit('java', J(body), { memoryLimit: 256, timeLimit: 3000 });
  assert.equal(r.verdict, want, r.detail);
});
```

- [ ] **Step 2: Chạy để thấy thất bại**

Expected: "giữ 235 MB" FAIL (Quá bộ nhớ), "mảng 2 GB" FAIL (Lỗi khi chạy); Rust thiếu `java_oom`.

- [ ] **Step 3: Sửa `judge`**

Trần `cap_kb` = `(ml + JAVA_EXTRA_MB) * 1024` với Java, `ml * 1024` với ngôn ngữ khác; dùng cho cả `mem_kb` và so sánh `kb >`. Nhánh `"RE" | "SG"`: nếu `java_oom` thì "Quá bộ nhớ".

- [ ] **Step 4: Chạy lại**

Expected: PASS (60).

---

### Task 4: Benchmark sandbox với isolate

**Files:** Create `tests/bench/Dockerfile`, `tests/bench/compose.yml`, `tests/bench/bench.ts`; Modify `package.json`

**Interfaces:**
- Produces: `npm run bench` (`node tests/bench/bench.ts`); `stats(xs: number[]): { median: number; p95: number }`; service `bench` có `sandbox`, `isolate`, `/v/bin/dmoj-cli`.

- [ ] **Step 1: Viết image và compose**

`FROM judgeonline-worker`; cài `git make gcc pkg-config libcap-dev libsystemd-dev libseccomp-dev python3-dev python3-venv python3-pip`; clone isolate v2.7 và kiểm commit; config `box_root=/var/local/lib/isolate`, `lock_root=/run/isolate/locks`, `cg_root=/sys/fs/cgroup/isolate`, `first_uid=first_gid=60000`, `num_boxes=100`; venv `/v` với `dmoj==4.1.0`; user `judge`. Compose: `redis` và `bench` (privileged, `cgroup: private`, `WORKERS=1`, entrypoint của worker; thêm `cg_root` của isolate với `+memory +pids +cpuset`). Trước khi đo, `bench.ts` build lại image worker để đo đúng mã hiện tại.

- [ ] **Step 2: Viết phần A của `bench.ts`**

Biên dịch tĩnh `int main(){return 0;}`; 200 cặp chạy xen kẽ trong một vòng lặp bash dùng `EPOCHREALTIME` (cùng 256 MB, 4 tiến trình, có meta, stdout ra file); thêm bài in 60 MB và cấp 50 MB, mỗi bên 5 lần lấy trung vị. Assert: mọi lần chạy `exitcode:0`; `stats([1,2,3,4])` = `{median: 2.5, p95: 4}`.

- [ ] **Step 3: Chạy**

Run: `npm run bench`
Expected: bảng có đủ giá trị cho cả hai bên, không `NaN`.

---

### Task 5: Benchmark cả bài với DMOJ và báo cáo

**Files:** Create `tests/bench/dmoj.py`; Modify `tests/bench/bench.ts`; Create `docs/benchmarks/2026-11-29-wsl2.md` (do script viết)

**Interfaces:**
- Consumes: `stats`, service `bench`.
- Produces: `dmoj.py <lang> <n>` in một dòng JSON `{"ms":[...], "ac": true}`.

- [ ] **Step 1: Viết `dmoj.py` và phần B**

Giữ một tiến trình `dmoj-cli` (user `judge`, `PYTHONUNBUFFERED=1`), đo từ lúc gửi `submit` đến dòng `Done grading`; đếm đủ 10 dòng `AC`. Bỏ bài đầu (khởi động) ở cả hai bên. 30 bài mỗi ngôn ngữ CPP17/PY3/JAVA, mỗi bài một chú thích khác. Worker: XADD đến lúc nhận verdict cuối, phải là "Đúng". Cờ biên dịch DMOJ sửa thành đúng cờ của worker trong image benchmark; ghi vào báo cáo nếu không sửa được. Hai bên chạy lần lượt, không cùng lúc. Bài `sum` 10 test sinh khi build image.

- [ ] **Step 2: Viết báo cáo**

Báo cáo gồm: CPU, kernel, phiên bản, bảng A, bảng B, các bất lợi (Redis; cờ JVM khác nhau; khác biệt cách cô lập), và câu cố định khi kernel chứa `microsoft`: "Đo trên WSL2: chưa đủ để kết luận bên nào nhanh hơn."

- [ ] **Step 3: Chạy**

Run: `npm run bench`
Expected: mọi bài đúng, file báo cáo được tạo. DMOJ không chạy được → báo cáo ghi "chưa so được" và script thoát mã 1.

---

### Task 6: Kiểm tra cuối

- [ ] **Step 1:** Run: `npm test`, `npm run typecheck`, `npm run test:docker` (chạy 3 lần vì có ngưỡng số đo). Expected: 12/12, sạch, 60/60 cả ba lần.
- [ ] **Step 2:** Reviewer mới đọc toàn bộ thay đổi so với bản sao lưu; sửa Critical/Important theo TDD.
- [ ] **Step 3:** Build lại và bật stack chính; dọn project `judgetest` và `judgebench`. Expected: `http://localhost:3000` trả 200, dữ liệu chính không đổi.

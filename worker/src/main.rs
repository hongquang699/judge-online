//! Worker chấm bài (Rust): lấy job từ Redis, chạy trong sandbox Rust (src/bin/sandbox.rs), chấm bằng checker C++ (testlib)
//! hoặc so token, rồi trả kết quả về Redis.
//!
//! Hợp đồng với web (Redis Streams, JSON nằm ở trường "data"):
//!   judge:jobs        (web XADD, group workers)  {"id":1,"problem":"aplusb","lang":"cpp","code":"...","timeLimit":1000,"memoryLimit":256,"run":0,"rev":"<hex>"}
//!   judge:results:v2  (worker XADD, group web)   {"id":1,"verdict":"Đúng","detail":"3/3 test","timeMs":12,"memoryKb":3400,"tests":[{"name":"1","verdict":"Đúng","timeMs":12,"memoryKb":3400}]}
//! Sinh test: job {"kind":"gen","token":"<hex>",...} cùng hàng đợi (xem gen.rs), kết quả ghi vào khóa judge:gen:<token>.
//! rev: phiên bản đề ở khóa judge:problem:<mã>:<rev> (xem bundle.rs); không có thì đọc PROBLEMS_DIR.
//! Mỗi máy báo mình ở judge:worker:<tên máy>; máy chủ đặt judge:version, máy phụ (HELPER) khác phiên bản thì không nhận bài.
//! run: lần chấm của bài (tăng khi "Chấm lại"), worker trả lại nguyên văn để web bỏ kết quả của lần chấm cũ.
//! Chạy hết mọi test: verdict chung là của test hỏng đầu tiên, thời gian và bộ nhớ là lớn nhất; web tính điểm từ "tests".
//! Giao ít nhất một lần: xác nhận sau khi xử lý xong, nên một bài có thể được chấm và báo kết quả hơn một lần.
//! verdict "Đang chấm" là trạng thái trung gian; các verdict cuối giống bản chấm local trong lib/judge/local.ts.

mod bundle;
mod gen;
mod queue;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::SeqCst};
use std::sync::{Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, UNIX_EPOCH};
use std::{env, fs, thread};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    id: i64,
    problem: String,
    lang: String,
    code: String,
    #[serde(default)]
    time_limit: u64, // ms
    #[serde(default)]
    memory_limit: u64, // MB
    #[serde(default)]
    run: i64,
    #[serde(default)]
    rev: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Res {
    id: i64,
    run: i64,
    rev: String,
    machine: String,
    verdict: String,
    detail: String,
    time_ms: u64,
    memory_kb: u64,
    tests: Vec<TestRes>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct TestRes {
    name: String,
    verdict: String,
    time_ms: u64,
    memory_kb: u64,
}

const OUTPUT_MAX: u64 = (64 << 20) + 1; // hơn giới hạn --fsize 1 byte
const CHECKER_BOX: usize = 1000; // box của checker = box bài + 1000
// Tổng giờ thực dành cho các test quá giờ của một bài: hết thì các test sau tính là quá giờ, không chạy nữa.
const TLE_BUDGET_MS: u64 = 60_000;
const OK: &str = "Đúng";
const TLE: &str = "Quá thời gian";
const LANE_BOX: usize = 2000; // box của làn k = box bài + 2000 × k
const MAX_LANES: usize = 5; // box lớn nhất sandbox nhận là 9999
const HOLD_MS: u64 = 500; // giữ suất qua biên dịch và các test liên tiếp tới mức này: bài nhanh chỉ xếp hàng một lần
const LANE_MIN_MS: u64 = 10; // test đầu nhanh hơn mức này thì mở thêm làn không bõ công dựng box
const JAVA_EXTRA_MB: u64 = 128; // phần JVM ngoài heap, gồm cả stack 64 MB
const MSG_MAX: u64 = 64 << 10;
const BOX_DIR: &str = "/var/lib/jsandbox"; // khớp ROOT_DIR của sandbox
const CHECKER_DIR: &str = "/tmp/checkers";
const SANDBOX: &str = "sandbox"; // file chạy build từ src/bin/sandbox.rs
static CHECKER_LOCK: Mutex<()> = Mutex::new(());

const CPP_COMPILE: &[&str] = &["/usr/bin/g++", "-O2", "-std=c++17", "-o", "main", "main.cpp"];
const CPP_RUN: &[&str] = &["./main"];
const C_COMPILE: &[&str] = &["/usr/bin/gcc", "-O2", "-std=c11", "-o", "main", "main.c", "-lm"];
// -n: bỏ /etc/fpc.cfg nên tự chỉ đường dẫn unit; -XS: liên kết tĩnh.
const PAS_COMPILE: &[&str] = &["/usr/local/fpc/ppcx64", "-n", "-O2", "-XS", "-Fu/usr/local/fpc/units/x86_64-linux/*", "-omain", "main.pas"];
const PY_RUN: &[&str] = &["/usr/bin/python3", "main.py"];
// JVM trong sandbox không thấy cgroup (không mount /sys) → tự đặt heap; {XMX} được thay bằng giới hạn bộ nhớ của đề.
const JAVA_COMPILE: &[&str] = &["/usr/local/jdk/bin/javac", "-J-Xmx256m", "-J-XX:+UseSerialGC", "-J-XX:-UsePerfData", "-J-XX:SharedArchiveFile=/usr/local/jdk/lib/javac.jsa", "-J-XX:TieredStopAtLevel=1", "-encoding", "UTF-8", "Main.java"];
const JAVA_RUN: &[&str] = &["/usr/local/jdk/bin/java", "{XMX}", "-Xss64m", "-XX:+UseSerialGC", "-XX:-UsePerfData", "-cp", ".", "Main"];

/// (tên file, lệnh biên dịch nếu có, lệnh chạy)
fn lang(name: &str) -> Option<(&'static str, Option<&'static [&'static str]>, &'static [&'static str])> {
    match name {
        "cpp" => Some(("main.cpp", Some(CPP_COMPILE), CPP_RUN)),
        "c" => Some(("main.c", Some(C_COMPILE), CPP_RUN)),
        "pas" => Some(("main.pas", Some(PAS_COMPILE), CPP_RUN)),
        "py" => Some(("main.py", None, PY_RUN)),
        "java" => Some(("Main.java", Some(JAVA_COMPILE), JAVA_RUN)),
        _ => None,
    }
}

fn env_or(k: &str, def: &str) -> String {
    env::var(k).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| def.to_string())
}

fn main() {
    let addr = env_or("REDIS_ADDR", "redis:6379");
    let workers: usize = env_or("WORKERS", "4").parse().unwrap_or(1).max(1);
    fs::create_dir_all(CHECKER_DIR).ok();
    // Box của lần chạy trước bị giết giữa chừng (mount đã mất theo container).
    for e in fs::read_dir(BOX_DIR).into_iter().flatten().flatten() {
        fs::remove_dir_all(e.path()).ok();
    }
    fs::remove_dir_all(bundle::CACHE_DIR).ok(); // mất điện có thể để lại file cụt
    fs::create_dir_all(bundle::CACHE_DIR).ok();
    let auth = match env_or("REDIS_PASSWORD", "") {
        p if p.is_empty() => String::new(),
        p => format!("{}:{p}@", env_or("REDIS_USER", "")),
    };
    let client = redis::Client::open(format!("redis://{auth}{addr}/")).expect("REDIS_ADDR, REDIS_USER hoặc REDIS_PASSWORD không hợp lệ");
    let reporter = client.clone();
    let speed = speed();
    thread::spawn(move || report(reporter, workers, speed));
    eprintln!("worker: {workers} bài, {} suất chạy, problems={}", slot_count(), env_or("PROBLEMS_DIR", "/problems"));

    // Mỗi luồng giữ riêng một box sandbox nên các bài chấm song song không đụng nhau.
    let handles: Vec<_> = (0..workers)
        .map(|b| {
            let client = client.clone();
            thread::spawn(move || worker_loop(b, client))
        })
        .collect();
    for h in handles {
        h.join().ok();
    }
}

fn machine() -> &'static str {
    static NAME: OnceLock<String> = OnceLock::new();
    NAME.get_or_init(|| {
        let host = || fs::read_to_string("/etc/hostname").unwrap_or_default();
        let name: String = env_or("MACHINE", host().trim()).chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).take(40).collect();
        if name.is_empty() { "may".into() } else { name }
    })
}

/// Phiên bản worker và trình biên dịch, ghi lúc dựng image.
fn version() -> &'static str {
    static V: OnceLock<String> = OnceLock::new();
    V.get_or_init(|| fs::read_to_string("/etc/judge-version").unwrap_or_default().trim().to_string())
}

fn helper() -> bool {
    !env_or("HELPER", "").is_empty()
}

/// Tốc độ CPU một luồng (số lớn là nhanh), chỉ để so các máy với nhau.
fn speed() -> u64 {
    let run = || {
        let start = Instant::now();
        let mut x = 1u64;
        for i in 0..30_000_000u64 {
            x = std::hint::black_box(x.wrapping_mul(6364136223846793005).wrapping_add(i) ^ (x >> 29));
        }
        std::hint::black_box(x);
        start.elapsed().as_micros() as u64
    };
    1_000_000_000 / (0..5).map(|_| run()).min().unwrap_or(1).max(1)
}

static BUSY: AtomicUsize = AtomicUsize::new(0);

struct Busy;
impl Busy {
    fn start() -> Busy {
        BUSY.fetch_add(1, SeqCst);
        Busy
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.fetch_sub(1, SeqCst);
    }
}

/// Báo máy này còn sống mỗi 5 giây; hết 15 giây không báo thì web coi là mất.
fn report(client: redis::Client, workers: usize, speed: u64) {
    loop {
        let r = queue::connect(&client).and_then(|mut con| loop {
            if !helper() {
                redis::cmd("SET").arg("judge:version").arg(version()).query::<()>(&mut con)?;
            }
            let info = serde_json::json!({ "name": machine(), "helper": helper(), "workers": workers, "slots": slot_count(), "busy": BUSY.load(SeqCst), "speed": speed, "version": version() });
            redis::cmd("SET").arg(format!("judge:worker:{}", machine())).arg(info.to_string()).arg("EX").arg(15).query::<()>(&mut con)?;
            thread::sleep(Duration::from_secs(5));
        });
        let r: redis::RedisResult<()> = r;
        if let Err(e) = r {
            eprintln!("báo máy chấm: {e}");
        }
        thread::sleep(Duration::from_secs(2));
    }
}

fn worker_loop(box_id: usize, client: redis::Client) {
    let host = fs::read_to_string("/etc/hostname").unwrap_or_default();
    let consumer = format!("{}-{box_id}", host.trim());
    loop {
        if let Err(e) = serve(box_id, &client, &consumer) {
            eprintln!("box {box_id}: redis: {e}");
            thread::sleep(Duration::from_secs(1));
        }
    }
}

/// Chấm liên tục trên một kết nối; chỉ trả về khi Redis lỗi. Job chưa finish sẽ được giao lại.
fn serve(box_id: usize, client: &redis::Client, consumer: &str) -> redis::RedisResult<()> {
    let mut con = queue::connect(client)?;
    queue::ensure_group(&mut con)?;
    loop {
        if helper() && redis::cmd("GET").arg("judge:version").query::<Option<String>>(&mut con)?.as_deref() != Some(version()) {
            thread::sleep(Duration::from_secs(5)); // image khác máy chủ: chấm có thể khác, không nhận bài
            continue;
        }
        let Some(d) = queue::next(&mut con, consumer)? else { continue };
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&d.payload) {
            if v["kind"] == "gen" {
                gen::serve(box_id, &mut con, v, d.count, || queue::Heartbeat::start(client.clone(), consumer.to_string(), d.id.clone()))?;
                queue::finish(&mut con, &d.id)?;
                continue;
            }
        }
        let job: Job = match serde_json::from_str(&d.payload) {
            Ok(j) => j,
            Err(e) => {
                eprintln!("box {box_id}: job hỏng: {e}");
                // Biết là bài nào thì phải báo, nếu không bài kẹt ở "Đang chờ".
                let v = serde_json::from_str::<serde_json::Value>(&d.payload).unwrap_or_default();
                if let Some(id) = v["id"].as_i64() {
                    publish(&mut con, &Res { id, run: v["run"].as_i64().unwrap_or(0), ..sys_err("job không hợp lệ") })?;
                }
                queue::finish(&mut con, &d.id)?;
                continue;
            }
        };
        let mut res = if queue::too_many(d.count) {
            sys_err("bài làm worker dừng nhiều lần")
        } else {
            let _alive = queue::Heartbeat::start(client.clone(), consumer.to_string(), d.id.clone());
            let _busy = Busy::start();
            publish(&mut con, &Res { id: job.id, run: job.run, verdict: "Đang chấm".into(), ..Default::default() })?;
            let dir = if job.rev.is_empty() {
                Ok(Path::new(&env_or("PROBLEMS_DIR", "/problems")).join(&job.problem))
            } else {
                bundle::dir(Path::new(bundle::CACHE_DIR), &job.problem, &job.rev, || redis::cmd("GET").arg(bundle::key(&job.problem, &job.rev)).query::<Option<Vec<u8>>>(&mut con))?
            };
            match dir {
                Ok(dir) => guarded(|| judge(box_id, &job, &dir)),
                Err(e) if e == bundle::MISSING => {
                    queue::finish(&mut con, &d.id)?;
                    continue;
                }
                Err(e) if e.starts_with(bundle::DISK) => {
                    eprintln!("box {box_id}: {e}"); // không xác nhận: máy khác nhận lại
                    thread::sleep(Duration::from_secs(10));
                    continue;
                }
                Err(e) => sys_err(e),
            }
        };
        res.id = job.id;
        res.run = job.run;
        res.machine = machine().into();
        res.rev = job.rev.clone();
        publish(&mut con, &res)?;
        queue::finish(&mut con, &d.id)?;
        eprintln!("box {box_id}: #{} {} {}", job.id, res.verdict, res.detail.lines().next().unwrap_or(""));
    }
}

fn publish(con: &mut redis::Connection, r: &Res) -> redis::RedisResult<()> {
    let s = serde_json::to_string(r).expect("serialize");
    redis::cmd("XADD").arg("judge:results:v2").arg("*").arg("data").arg(s).query(con)
}

fn sys_err(msg: impl Into<String>) -> Res {
    Res { verdict: "Lỗi hệ thống".into(), detail: msg.into(), ..Default::default() }
}

fn verdict(v: &str, detail: impl Into<String>, time_ms: u64, memory_kb: u64) -> Res {
    Res { verdict: v.into(), detail: detail.into(), time_ms, memory_kb, ..Default::default() }
}

/// Một bài làm judge() panic không được kéo theo luồng chấm (panic hook mặc định đã ghi log).
fn guarded(f: impl FnOnce() -> Res) -> Res {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| sys_err("worker gặp lỗi nội bộ"))
}

/// Dọn rồi dựng box, thử lại một lần nếu lỗi; trả thư mục gốc của box.
fn init_box(b: &str) -> Result<PathBuf, String> {
    let try_once = || {
        Command::new(SANDBOX).args(["-b", b, "--cleanup"]).status().ok();
        match Command::new(SANDBOX).args(["-b", b, "--init"]).output() {
            Ok(o) if o.status.success() => Ok(PathBuf::from(String::from_utf8_lossy(&o.stdout).trim())),
            Ok(o) => Err(format!("sandbox --init: {}", String::from_utf8_lossy(&o.stderr))),
            Err(e) => Err(format!("sandbox --init: {e}")),
        }
    };
    try_once().or_else(|_| try_once())
}

/// Checker đã biên dịch và box riêng để chạy nó.
struct Checker {
    bin: PathBuf,
    box_id: String,
    root: PathBuf,
}

/// Dọn box sandbox khi ra khỏi hàm judge, kể cả khi return sớm.
struct BoxGuard(String);
impl Drop for BoxGuard {
    fn drop(&mut self) {
        Command::new(SANDBOX).args(["-b", &self.0, "--cleanup"]).status().ok();
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn slot_count() -> usize {
    env_or("SLOTS", "4").parse().unwrap_or(4).max(1)
}

/// Bể suất chạy dùng chung: giới hạn số chương trình chạy cùng lúc. Chia theo bài, không theo làn:
/// bài đang giữ ít suất hơn được trước, bằng nhau thì theo thứ tự đến.
struct Slots {
    state: Mutex<SlotState>,
    changed: Condvar,
}

struct SlotState {
    free: usize,
    next: u64,
    waiting: Vec<(usize, u64)>, // (bài, thứ tự đến)
    held: HashMap<usize, usize>,
}

struct Slot<'a>(&'a Slots, usize);

impl Slots {
    fn new(n: usize) -> Self {
        Slots { state: Mutex::new(SlotState { free: n, next: 0, waiting: vec![], held: HashMap::new() }), changed: Condvar::new() }
    }
    fn take(&self, job: usize) -> Slot<'_> {
        let mut st = lock(&self.state);
        let me = (job, st.next);
        st.next += 1;
        st.waiting.push(me);
        loop {
            let first = st.waiting.iter().copied().min_by_key(|(job, seq)| (st.held.get(job).copied().unwrap_or(0), *seq));
            if st.free > 0 && first == Some(me) {
                st.free -= 1;
                st.waiting.retain(|w| *w != me);
                *st.held.entry(job).or_default() += 1;
                self.changed.notify_all(); // còn suất thì người kế tiếp vào luôn
                return Slot(self, job);
            }
            st = self.changed.wait(st).unwrap_or_else(PoisonError::into_inner);
        }
    }
}

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        let mut st = lock(&self.0.state);
        st.free += 1;
        if let Some(n) = st.held.get_mut(&self.1) {
            *n -= 1;
            if *n == 0 {
                st.held.remove(&self.1);
            }
        }
        self.0.changed.notify_all();
    }
}

fn slots() -> &'static Slots {
    static SLOTS: OnceLock<Slots> = OnceLock::new();
    SLOTS.get_or_init(|| Slots::new(slot_count()))
}

/// Suất đang giữ của một làn. Phải trả trước khi chờ làn khác, nếu không các bài có thể giữ suất chờ nhau.
#[derive(Default)]
struct Turn(Option<(Slot<'static>, Instant)>);

impl Turn {
    fn begin(&mut self, job: usize) {
        if self.0.as_ref().map_or(true, |(_, since)| since.elapsed() >= Duration::from_millis(HOLD_MS)) {
            self.0 = None; // trả suất rồi mới xếp hàng lại
            self.0 = Some((slots().take(job), Instant::now()));
        }
    }
}

/// Kết quả một test.
struct Done {
    verdict: &'static str,
    msg: String, // chi tiết khi lỗi
    time_ms: u64,
    memory_kb: u64,
    wall_ms: u64,
}

/// Bảng việc của một bài: các làn lấy test theo thứ tự, kết quả ghi theo vị trí nên không phụ thuộc test nào xong trước.
struct Board {
    n: usize,
    budget_ms: u64,
    next: AtomicUsize,
    stop: AtomicBool,
    tle_ms: AtomicU64,
    done: Mutex<Vec<Option<Done>>>,
    err: Mutex<Option<(usize, String)>>,
}

impl Board {
    fn new(n: usize, budget_ms: u64) -> Self {
        Board {
            n,
            budget_ms,
            next: AtomicUsize::new(0),
            stop: AtomicBool::new(false),
            tle_ms: AtomicU64::new(0),
            done: Mutex::new((0..n).map(|_| None).collect()),
            err: Mutex::new(None),
        }
    }

    /// Một làn: chạy tối đa `limit` test, dừng khi hết test hoặc có lỗi hệ thống.
    fn lane(&self, limit: usize, mut run: impl FnMut(usize) -> Result<Done, String>) {
        for _ in 0..limit {
            if self.stop.load(SeqCst) {
                return;
            }
            let i = self.next.fetch_add(1, SeqCst);
            if i >= self.n {
                return;
            }
            let r = if self.tle_ms.load(SeqCst) >= self.budget_ms {
                Ok(Done { verdict: TLE, msg: String::new(), time_ms: 0, memory_kb: 0, wall_ms: 0 })
            } else {
                run(i)
            };
            match r {
                Ok(d) => {
                    if d.verdict == TLE {
                        self.tle_ms.fetch_add(d.wall_ms, SeqCst);
                    }
                    lock(&self.done)[i] = Some(d);
                }
                Err(e) => {
                    self.stop.store(true, SeqCst);
                    let mut err = lock(&self.err);
                    if err.as_ref().map_or(true, |(j, _)| i < *j) {
                        *err = Some((i, e));
                    }
                }
            }
        }
    }

    /// Số làn phụ nên mở sau test đầu.
    fn extra_lanes(&self, slots: usize) -> usize {
        let left = self.n.saturating_sub(1);
        let slow = lock(&self.done)[0].as_ref().is_some_and(|d| d.wall_ms >= LANE_MIN_MS);
        if slow && left >= 2 { left.min(slots).min(MAX_LANES) - 1 } else { 0 }
    }

    /// Kết quả cả bài: verdict và chi tiết theo test hỏng đầu tiên.
    fn finish(self, names: impl Iterator<Item = String>) -> Res {
        if let Some((_, e)) = self.err.into_inner().unwrap_or_else(PoisonError::into_inner) {
            return sys_err(e);
        }
        let done: Option<Vec<Done>> = self.done.into_inner().unwrap_or_else(PoisonError::into_inner).into_iter().collect();
        let Some(done) = done else { return sys_err("thiếu kết quả test") };
        let msg = done.iter().enumerate().find(|(_, d)| d.verdict != OK).map_or(String::new(), |(i, d)| format!("\ntest {}{}", i + 1, d.msg));
        let tests = names.zip(done).map(|(name, d)| TestRes { name, verdict: d.verdict.into(), time_ms: d.time_ms, memory_kb: d.memory_kb }).collect();
        summarize(tests, &msg)
    }
}

/// Box của một làn; tự dọn khi bỏ.
struct Lane {
    b: String,
    root: PathBuf,
    checker: Option<Checker>,
    _guards: Vec<BoxGuard>,
}

fn open_lane(box_id: usize, checker_bin: Option<&str>) -> Result<Lane, String> {
    let b = box_id.to_string();
    let mut guards = vec![BoxGuard(b.clone())];
    let root = init_box(&b)?;
    let checker = match checker_bin {
        None => None,
        Some(bin) => {
            let box_id = (box_id + CHECKER_BOX).to_string();
            guards.push(BoxGuard(box_id.clone()));
            let root = init_box(&box_id).map_err(|e| format!("checker: {e}"))?;
            Some(Checker { bin: bin.into(), box_id, root })
        }
    };
    Ok(Lane { b, root, checker, _guards: guards })
}

/// Chép file đã biên dịch sang box của làn khác: chỉ file thường (không theo symlink), cho UID khác đọc và chạy được.
fn copy_files(from: &Path, to: &Path) -> std::io::Result<()> {
    for e in fs::read_dir(from)? {
        let e = e?;
        if e.file_type()?.is_file() {
            let dst = to.join(e.file_name());
            fs::copy(e.path(), &dst)?;
            fs::set_permissions(&dst, fs::Permissions::from_mode(0o755))?;
        }
    }
    Ok(())
}

/// Những gì mọi test của một bài dùng chung.
struct Runner<'a> {
    job: usize, // để chia suất giữa các bài
    problem: &'a str,
    tests: &'a [PathBuf],
    cmd: Vec<&'a str>,
    java: bool,
    time_ms: u64,
    cap_kb: u64,
}

impl Runner<'_> {
    fn run(&self, lane: &Lane, turn: &mut Turn, i: usize) -> Result<Done, String> {
        turn.begin(self.job);
        let t = &self.tests[i];
        let at = format!("test {}", i + 1);
        let io = lane.root.join("io");
        let (in_file, out_file, err_file) = (io.join("in.txt"), io.join("out.txt"), io.join("err.txt"));
        copy_private(&with_ext(t, "in"), &in_file).map_err(|e| format!("đọc {at}: {e}"))?;
        // Như Themis: bài đọc được <MÃ>.INP và ghi <MÃ>.OUT ngay thư mục chạy; không ghi file thì lấy stdout.
        fs::set_permissions(&in_file, fs::Permissions::from_mode(0o644)).map_err(|e| format!("{at}: {e}"))?;
        let box_dir = lane.root.join("box");
        let out_name = format!("{}.out", self.problem);
        remove_named(&box_dir, &out_name).map_err(|e| format!("{at}: xóa file output cũ: {e}"))?;
        let opts = Opts {
            time_sec: self.time_ms as f64 / 1000.0,
            mem_kb: self.cap_kb,
            processes: if self.java { 64 } else { 4 }, // JVM cần nhiều luồng (GC, JIT...)
            rw: true, // để bài tạo được file output
            ro: vec![(in_file.clone(), format!("{}.INP", self.problem.to_uppercase())), (in_file.clone(), format!("{}.inp", self.problem))],
            stdin: Some(in_file),
            stdout: Some(out_file.clone()),
            stderr: Some(err_file.clone()),
        };
        let m = run_box(&lane.b, &opts, &self.cmd).map_err(|e| format!("chạy {at}: {e}"))?;
        let get = |k: &str| m.get(k).map(String::as_str).unwrap_or("");
        let ms = |k: &str| (get(k).parse::<f64>().unwrap_or(0.0) * 1000.0) as u64;
        let kb = get("cg-mem").parse::<u64>().unwrap_or(0);
        let (verdict, msg) = match get("status") {
            _ if get("cg-oom-killed") == "1" || kb > self.cap_kb => ("Quá bộ nhớ", String::new()),
            "TO" => (TLE, String::new()),
            st @ ("RE" | "SG") => {
                let err = read_limited(&err_file, MSG_MAX);
                if java_oom(self.java, st, &err) {
                    ("Quá bộ nhớ", String::new())
                } else {
                    ("Lỗi khi chạy", truncate(&format!("\n{}\n{err}", get("message")), 1000))
                }
            }
            "" => match check(lane.checker.as_ref(), t, &find_named(&box_dir, &out_name).unwrap_or(out_file)) {
                Ok(true) => (OK, String::new()),
                Ok(false) => ("Sai kết quả", String::new()),
                Err(e) => return Err(format!("{at}: checker: {e}")),
            },
            s => return Err(format!("{at}: sandbox status {s} {}", get("message"))),
        };
        Ok(Done { verdict, msg, time_ms: ms("time"), memory_kb: kb, wall_ms: ms("time-wall") })
    }
}

fn judge(box_id: usize, job: &Job, pdir: &Path) -> Res {
    let Some((file, compile, run)) = lang(&job.lang) else {
        return sys_err(format!("ngôn ngữ không hỗ trợ: {}", job.lang));
    };
    if job.problem.is_empty() || job.problem.contains(['/', '\\', '.']) {
        return sys_err("mã bài không hợp lệ");
    }
    let tests = list_tests(&pdir.join("tests"));
    if tests.is_empty() {
        return sys_err("Bài chưa có test.");
    }
    let tl = if job.time_limit == 0 { 1000 } else { job.time_limit };
    // JVM khởi động chậm và cần JIT → Java được gấp đôi thời gian (khớp timeFactor ở lib/judge/languages.ts).
    let tl = if job.lang == "java" { tl * 2 } else { tl };
    let ml = if job.memory_limit == 0 { 256 } else { job.memory_limit };

    let checker = match prepare_checker(pdir, box_id) {
        Ok(c) => c,
        Err(e) => return sys_err(format!("checker: {e}")),
    };

    let main = match open_lane(box_id, checker.as_deref()) {
        Ok(l) => l,
        Err(e) => return sys_err(e),
    };
    let mut turn = Turn::default();
    let box_dir = main.root.join("box");
    if let Err(e) = fs::write(box_dir.join(file), &job.code) {
        return sys_err(format!("ghi code: {e}"));
    }

    if let Some(cmd) = compile {
        turn.begin(box_id);
        if let Err(r) = compile_box(&main, cmd) {
            return r;
        }
    }

    let cap_kb = (if job.lang == "java" { ml + JAVA_EXTRA_MB } else { ml }) * 1024;
    let xmx = format!("-Xmx{ml}m");
    let run: Vec<&str> = run.iter().map(|a| if *a == "{XMX}" { xmx.as_str() } else { a }).collect();
    let runner = Runner { job: box_id, problem: &job.problem, tests: &tests, cmd: run, java: job.lang == "java", time_ms: tl, cap_kb };
    let board = Board::new(tests.len(), TLE_BUDGET_MS);
    board.lane(1, |i| runner.run(&main, &mut turn, i));
    let extra = board.extra_lanes(slot_count());
    thread::scope(|s| {
        for k in 1..=extra {
            let (board, runner, checker, box_dir) = (&board, &runner, checker.as_deref(), &box_dir);
            let spawned = thread::Builder::new().spawn_scoped(s, move || {
                let lane = open_lane(box_id + LANE_BOX * k, checker)
                    .and_then(|l| copy_files(box_dir, &l.root.join("box")).map(|()| l).map_err(|e| format!("chép file: {e}")));
                match lane {
                    Ok(l) => {
                        let mut turn = Turn::default();
                        board.lane(usize::MAX, |i| runner.run(&l, &mut turn, i));
                    }
                    Err(e) => eprintln!("box {box_id}: bỏ làn {k}: {e}"), // làn chính vẫn chấm nốt
                }
            });
            if let Err(e) = spawned {
                eprintln!("box {box_id}: bỏ làn {k}: {e}");
            }
        }
        let mut turn = turn; // trả suất trước khi scope chờ các làn phụ
        board.lane(usize::MAX, |i| runner.run(&main, &mut turn, i));
    });
    board.finish(tests.iter().map(|t| t.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
}

/// Biên dịch trong box của làn; Err là kết quả trả ngay (lỗi biên dịch hoặc lỗi hệ thống).
fn compile_box(lane: &Lane, cmd: &[&str]) -> Result<(), Res> {
    let (out_file, err_file) = (lane.root.join("io/out.txt"), lane.root.join("io/err.txt"));
    let opts = Opts {
        time_sec: 10.0,
        mem_kb: 512 * 1024,
        processes: 64,
        rw: true,
        ro: vec![],
        stdin: None,
        stdout: Some(out_file.clone()),
        stderr: Some(err_file.clone()),
    };
    let m = run_box(&lane.b, &opts, cmd).map_err(|e| sys_err(format!("biên dịch: {e}")))?;
    if failed(&m) {
        // Free Pascal in lỗi ra stdout, gcc/javac ra stderr → gộp cả hai.
        let msg = [&out_file, &err_file].map(|f| read_limited(f, MSG_MAX)).concat();
        return Err(verdict("Lỗi biên dịch", truncate(&msg, 2000), 0, 0));
    }
    Ok(())
}

fn failed(meta: &HashMap<String, String>) -> bool {
    meta.contains_key("status") || meta.get("exitcode").map(String::as_str) != Some("0")
}

/// Kết quả cả bài từ kết quả từng test.
fn summarize(tests: Vec<TestRes>, first_msg: &str) -> Res {
    let passed = tests.iter().filter(|t| t.verdict == OK).count();
    let v = tests.iter().find(|t| t.verdict != OK).map_or(OK, |t| t.verdict.as_str()).to_string();
    let max = |f: fn(&TestRes) -> u64| tests.iter().map(f).max().unwrap_or(0);
    let (ms, kb) = (max(|t| t.time_ms), max(|t| t.memory_kb));
    let detail = format!("{passed}/{} test{first_msg}", tests.len());
    Res { tests, ..verdict(&v, detail, ms, kb) }
}

/// Hết heap không chạm trần cgroup: JVM ném OutOfMemoryError rồi thoát mã 1.
fn java_oom(java: bool, status: &str, stderr: &str) -> bool {
    // Vượt số luồng cũng là OutOfMemoryError nhưng không phải hết heap.
    java && status == "RE" && stderr.contains("java.lang.OutOfMemoryError") && !stderr.contains("unable to create native thread")
}

struct Opts {
    time_sec: f64,
    mem_kb: u64,
    processes: u32,
    rw: bool,
    ro: Vec<(PathBuf, String)>,
    stdin: Option<PathBuf>,
    stdout: Option<PathBuf>,
    stderr: Option<PathBuf>,
}

/// Chạy cmd trong box sandbox, trả về file meta dạng map (status, time, cg-mem, exitcode...).
fn run_box(b: &str, o: &Opts, cmd: &[&str]) -> Result<HashMap<String, String>, String> {
    let meta = format!("/tmp/meta-{b}.txt");
    fs::remove_file(&meta).ok();
    let mut args = vec![
        "-b".to_string(), b.into(), format!("--meta={meta}"),
        format!("--time={:.3}", o.time_sec), format!("--wall-time={:.3}", o.time_sec * 3.0 + 1.0),
        format!("--mem={}", o.mem_kb), format!("--processes={}", o.processes),
        "--fsize=65536".into(), "--env=PATH=/usr/bin:/bin".into(), "--env=HOME=/box".into(),
    ];
    for (flag, v) in [("--stdin=", &o.stdin), ("--stdout=", &o.stdout), ("--stderr=", &o.stderr)] {
        if let Some(v) = v {
            args.push(format!("{flag}{}", v.display()));
        }
    }
    args.extend(o.ro.iter().map(|(src, name)| format!("--ro={}:{name}", src.display())));
    if o.rw {
        args.push("--rw".into());
    }
    args.push("--run".into());
    args.push("--".into());
    args.extend(cmd.iter().map(|s| s.to_string()));
    // Mã thoát khác 0 là bình thường khi bài lỗi; trạng thái thật nằm trong file meta.
    Command::new(SANDBOX).args(&args).status().map_err(|e| e.to_string())?;
    let raw = fs::read_to_string(&meta).map_err(|e| format!("không có file meta: {e}"))?;
    Ok(raw.lines().filter_map(|l| l.split_once(':')).map(|(k, v)| (k.to_string(), v.to_string())).collect())
}

/// Đường dẫn không đuôi của các test (…/tests/1, …/tests/2), sắp theo số.
fn list_tests(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<(u64, PathBuf)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            (p.extension()? == "in").then(|| {
                let stem = p.file_stem().unwrap().to_string_lossy().to_string();
                (stem.parse().unwrap_or(u64::MAX), p.with_extension(""))
            })
        })
        .collect();
    v.sort();
    v.into_iter().map(|(_, p)| p).collect()
}

fn with_ext(p: &Path, ext: &str) -> PathBuf {
    PathBuf::from(format!("{}.{ext}", p.display()))
}

/// Biên dịch problems/<id>/checker.cpp (nếu có) với testlib, cache theo thời điểm sửa file.
/// Biên dịch ngoài sandbox vì mã do admin viết; chạy trong sandbox vì nó đọc output của thí sinh.
fn prepare_checker(pdir: &Path, job: usize) -> Result<Option<String>, String> {
    let src = pdir.join("checker.cpp");
    let Ok(meta) = fs::metadata(&src) else { return Ok(None) };
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    let name = pdir.file_name().unwrap_or_default().to_string_lossy();
    let bin = format!("{CHECKER_DIR}/{name}-{mtime}");
    let _lock = CHECKER_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if Path::new(&bin).exists() {
        return Ok(Some(bin));
    }
    let testlib = env_or("TESTLIB_DIR", "/opt/testlib");
    let _slot = slots().take(job); // sau CHECKER_LOCK: không ai giữ suất mà chờ khóa này
    let out = Command::new("g++")
        .args(["-O2", "-std=c++17", "-I", &testlib, "-o", &bin])
        .arg(&src)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(truncate(&String::from_utf8_lossy(&out.stderr), 1000));
    }
    Ok(Some(bin))
}

/// Exit 0 = đúng, 1/2 = sai (chuẩn testlib); còn lại, kể cả quá giờ/bộ nhớ, là lỗi của checker.
fn checker_verdict(meta: &HashMap<String, String>) -> Result<bool, String> {
    match meta.get("exitcode").map(String::as_str) {
        Some("0") => Ok(true),
        Some("1" | "2") => Ok(false),
        _ => Err(meta.get("message").cloned().unwrap_or_default()),
    }
}

/// Có checker: chạy theo chuẩn testlib (checker in out ans) trong sandbox. Không có: so từng token.
fn check(checker: Option<&Checker>, test: &Path, out_file: &Path) -> Result<bool, String> {
    let ans = with_ext(test, "out");
    if let Some(c) = checker {
        // UID của box checker phải đọc được output (io/ vẫn chỉ root vào được).
        fs::set_permissions(out_file, fs::Permissions::from_mode(0o644)).map_err(|e| e.to_string())?;
        let err_file = c.root.join("io/err.txt");
        let opts = Opts {
            time_sec: 10.0,
            mem_kb: 512 * 1024,
            processes: 4,
            rw: false,
            ro: [(c.bin.clone(), "checker"), (with_ext(test, "in"), "in"), (out_file.to_path_buf(), "out"), (ans, "ans")].map(|(p, n)| (p, n.into())).into(),
            stdin: None,
            stdout: None,
            stderr: Some(err_file.clone()),
        };
        let meta = run_box(&c.box_id, &opts, &["./checker", "in", "out", "ans"])?;
        return checker_verdict(&meta).map_err(|e| truncate(&format!("{e} {}", read_limited(&err_file, MSG_MAX)), 500));
    }
    let got = read_limited(out_file, OUTPUT_MAX);
    let want = fs::read_to_string(&ans).map_err(|e| e.to_string())?;
    Ok(got.split_whitespace().eq(want.split_whitespace()))
}

/// File thường trong dir có tên khớp name, không phân biệt hoa thường (Themis chạy trên Windows).
fn find_named(dir: &Path, name: &str) -> Option<PathBuf> {
    fs::read_dir(dir).ok()?.flatten()
        .find(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(name) && e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
}

fn remove_named(dir: &Path, name: &str) -> std::io::Result<()> {
    while let Some(p) = find_named(dir, name) {
        fs::remove_file(p)?;
    }
    Ok(())
}

/// Chép test vào io/ (chỉ root đọc ghi) trước khi bấm giờ: đọc thẳng từ /problems có thể rất chậm (bind mount, đĩa mạng).
fn copy_private(src: &Path, dst: &Path) -> std::io::Result<u64> {
    let mut to = fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(dst)?;
    std::io::copy(&mut fs::File::open(src)?, &mut to)
}

/// Đọc tối đa max byte; byte không phải UTF-8 thành ký tự thay thế, file thiếu thành chuỗi rỗng.
fn read_limited(path: &Path, max: u64) -> String {
    let mut buf = Vec::new();
    if let Ok(f) = fs::File::open(path) {
        f.take(max).read_to_end(&mut buf).ok();
    }
    String::from_utf8_lossy(&buf).into_owned()
}

fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_compare_ignores_whitespace() {
        let dir = env::temp_dir().join("jw-test");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("1.out"), "8\n").unwrap();
        fs::write(dir.join("got.txt"), "  8 \n\n").unwrap();
        assert!(check(None, &dir.join("1"), &dir.join("got.txt")).unwrap());
        fs::write(dir.join("got.txt"), "9").unwrap();
        assert!(!check(None, &dir.join("1"), &dir.join("got.txt")).unwrap());
    }

    #[test]
    fn summary_counts_all_tests_and_uses_first_failure() {
        let t = |v: &str, ms, kb| TestRes { name: "x".into(), verdict: v.into(), time_ms: ms, memory_kb: kb };
        let r = summarize(vec![t(OK, 5, 9), t("Quá thời gian", 30, 1), t(OK, 1, 2), t("Sai kết quả", 2, 2)], "\ntest 2");
        assert_eq!((r.verdict.as_str(), r.detail.as_str(), r.time_ms, r.memory_kb, r.tests.len()), ("Quá thời gian", "2/4 test\ntest 2", 30, 9, 4));
        assert_eq!(summarize(vec![t(OK, 1, 1)], "").verdict, OK);
    }

    fn done(verdict: &'static str, wall_ms: u64) -> Done {
        Done { verdict, msg: String::new(), time_ms: wall_ms, memory_kb: 1, wall_ms }
    }
    fn names(n: usize) -> impl Iterator<Item = String> {
        (1..=n).map(|i| i.to_string())
    }

    #[test]
    fn slots_limit_and_release_on_panic() {
        let (slots, now, peak) = (Slots::new(2), AtomicUsize::new(0), AtomicUsize::new(0));
        thread::scope(|s| {
            for k in 0..8 {
                let (slots, now, peak) = (&slots, &now, &peak);
                s.spawn(move || {
                    let r = catch_unwind(AssertUnwindSafe(|| {
                        let _slot = slots.take(k);
                        peak.fetch_max(now.fetch_add(1, SeqCst) + 1, SeqCst);
                        thread::sleep(Duration::from_millis(20));
                        now.fetch_sub(1, SeqCst);
                        assert!(k % 2 == 0, "cố ý");
                    }));
                    assert_eq!(r.is_ok(), k % 2 == 0);
                });
            }
        });
        assert_eq!(peak.load(SeqCst), 2);
        let _all = (slots.take(0), slots.take(0)); // không suất nào bị mất
    }

    #[test]
    fn slots_shared_by_job_not_by_lane() {
        let (slots, order) = (Slots::new(2), Mutex::new(Vec::new()));
        let (a, b) = (slots.take(1), slots.take(1));
        thread::scope(|s| {
            for (k, job) in [1, 1, 1, 2, 2].into_iter().enumerate() {
                let (slots, order) = (&slots, &order);
                s.spawn(move || {
                    let _slot = slots.take(job);
                    lock(order).push(job);
                    thread::sleep(Duration::from_millis(30));
                });
                while lock(&slots.state).waiting.len() <= k { // vào hàng theo thứ tự này
                    thread::yield_now();
                }
            }
            drop(a);
            while lock(&order).is_empty() {
                thread::yield_now();
            }
            drop(b);
        });
        assert_eq!(lock(&order)[0], 2, "bài chưa có suất nào được trước dù đến sau");
        assert_eq!(lock(&order).len(), 5);
        assert!(lock(&slots.state).held.is_empty());
    }

    #[test]
    fn board_keeps_test_order() {
        let b = Board::new(9, u64::MAX);
        let run = |i: usize| {
            thread::sleep(Duration::from_millis(5 * (9 - i as u64)));
            Ok(done(if i == 2 || i == 5 { "Sai kết quả" } else { OK }, i as u64))
        };
        thread::scope(|s| (0..3).for_each(|_| { s.spawn(|| b.lane(usize::MAX, run)); }));
        let r = b.finish(names(9));
        assert_eq!((r.verdict.as_str(), r.detail.as_str(), r.time_ms), ("Sai kết quả", "7/9 test\ntest 3", 8));
        assert_eq!(r.tests.iter().map(|t| t.time_ms).collect::<Vec<_>>(), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    }

    #[test]
    fn board_stops_on_error() {
        let (b, ran) = (Board::new(100, u64::MAX), AtomicUsize::new(0));
        let run = |i: usize| {
            ran.fetch_add(1, SeqCst);
            thread::sleep(Duration::from_millis(if i == 1 { 30 } else { 10 }));
            if i == 1 || i == 2 { Err(format!("lỗi {i}")) } else { Ok(done(OK, 1)) }
        };
        thread::scope(|s| (0..3).for_each(|_| { s.spawn(|| b.lane(usize::MAX, run)); }));
        assert!(ran.load(SeqCst) < 10);
        let r = b.finish(names(100));
        assert_eq!((r.verdict.as_str(), r.detail.as_str(), r.tests.len()), ("Lỗi hệ thống", "lỗi 1", 0));
    }

    #[test]
    fn board_budget() {
        let (b, ran) = (Board::new(5, 10), AtomicUsize::new(0));
        b.lane(usize::MAX, |i| { ran.fetch_add(1, SeqCst); Ok(done(if i == 0 { OK } else { TLE }, 6)) });
        assert_eq!(ran.load(SeqCst), 3); // đúng, quá giờ 6 ms, quá giờ 12 ms, rồi hết hạn
        let r = b.finish(names(5));
        assert_eq!(r.tests.iter().map(|t| t.verdict.as_str()).collect::<Vec<_>>(), [OK, TLE, TLE, TLE, TLE]);
    }

    #[test]
    fn extra_lanes_only_for_slow_tests() {
        let lanes = |n, wall, slots| {
            let b = Board::new(n, u64::MAX);
            b.lane(1, |_| Ok(done(OK, wall)));
            b.extra_lanes(slots)
        };
        assert_eq!([lanes(1, 500, 4), lanes(2, 500, 4), lanes(3, 500, 4), lanes(20, 500, 4), lanes(20, 9, 4), lanes(20, 500, 1)], [0, 0, 1, 3, 0, 0]);
        let b = Board::new(20, u64::MAX);
        b.lane(1, |_| Err("x".into()));
        assert_eq!(b.extra_lanes(4), 0);
    }

    #[test]
    fn tests_sorted_numerically() {
        let dir = env::temp_dir().join("jw-list");
        fs::create_dir_all(&dir).unwrap();
        for n in ["10", "2", "1"] {
            fs::write(dir.join(format!("{n}.in")), "").unwrap();
        }
        let names: Vec<_> = list_tests(&dir).iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect();
        assert_eq!(names, ["1", "2", "10"]);
    }

    #[test]
    fn read_limited_caps_and_tolerates() {
        let f = env::temp_dir().join("jw-limited.txt");
        fs::write(&f, b"0123456789").unwrap();
        assert_eq!(read_limited(&f, 4), "0123");
        fs::write(&f, [b'a', 0xff]).unwrap();
        assert_eq!(read_limited(&f, 10), format!("a{}", char::REPLACEMENT_CHARACTER));
        assert_eq!(read_limited(Path::new("/khong-co"), 10), "");
    }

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

    #[test]
    fn detects_java_heap_oom() {
        let e = "Exception in thread \"main\" java.lang.OutOfMemoryError: Java heap space";
        assert!(java_oom(true, "RE", e));
        assert!(!java_oom(true, "SG", e));
        assert!(!java_oom(false, "RE", e));
        assert!(!java_oom(true, "RE", "java.lang.ArithmeticException"));
        assert!(!java_oom(true, "RE", "java.lang.OutOfMemoryError: unable to create native thread: possibly out of memory"));
    }

    #[test]
    fn panic_becomes_system_error() {
        let r = guarded(|| panic!("hỏng"));
        assert_eq!(r.verdict, "Lỗi hệ thống");
        assert_eq!(guarded(|| verdict("Đúng", "", 1, 1)).verdict, "Đúng");
    }

    #[test]
    fn job_json_matches_web() {
        let j: Job = serde_json::from_str(r#"{"id":1,"problem":"aplusb","lang":"cpp","code":"x","timeLimit":1000,"memoryLimit":256}"#).unwrap();
        assert_eq!((j.time_limit, j.memory_limit, j.run), (1000, 256, 0));
        let r = serde_json::to_string(&Res { id: 1, verdict: "Đúng".into(), time_ms: 5, ..Default::default() }).unwrap();
        assert!(r.contains("\"timeMs\":5") && r.contains("\"memoryKb\":0"));
    }
}

//! sandbox — chạy code thí sinh cách ly, thay cho isolate. Cần chạy bằng root (container privileged) trên Linux có cgroup v2.
//!
//!   sandbox -b <box> --init                  tạo /var/lib/jsandbox/<box>/ gồm box/ (tmpfs 256 MB, thuộc UID của box) và io/ (chỉ root); in ra đường dẫn
//!   sandbox -b <box> --cleanup               xoá box và cgroup
//!   sandbox -b <box> [tuỳ chọn] --run -- <lệnh...>
//!       --meta=FILE      ghi kết quả dạng key:value (giống isolate: time, time-wall, cg-mem, max-rss, exitcode, exitsig, status, message, killed, cg-oom-killed)
//!       --time=SEC       giới hạn thời gian CPU       --wall-time=SEC  giới hạn thời gian thực (mặc định 3*time+1)
//!       --mem=KB         giới hạn bộ nhớ (cgroup)     --processes=N    số tiến trình/luồng tối đa
//!       --fsize=KB       kích thước file tối đa      --env=K=V        biến môi trường (chỉ những biến được truyền)
//!       --stdin= --stdout= --stderr=  file phía worker (ngoài sandbox), mở sẵn rồi truyền descriptor cho bài
//!       --rw             cho ghi vào /box (chỉ dùng khi biên dịch)   --ro=FILE:TÊN   gắn FILE chỉ đọc thành /box/TÊN
//!
//! Cách ly: namespace mount/PID/network/IPC/UTS; hệ thống file riêng (pivot_root): /usr, /bin, /lib, /box chỉ đọc (/box ghi được nếu --rw),
//! /tmp tmpfs, /dev chỉ có null/zero/random/urandom, /proc riêng, không có /etc; cgroup v2 giới hạn bộ nhớ + số tiến trình
//! và đo CPU; UID riêng cho mỗi box, no_new_privs, rlimit (fsize, cpu, nofile, core);
//! bộ lọc syscall seccomp (xem seccomp.rs) cài ngay trước execve.
//!
//! Cấu trúc tiến trình:  sandbox (đo, giới hạn) → A (unshare) → B (PID 1 của namespace, dựng fs) → C (vào cgroup, hạ quyền, exec bài).
//! Chỉ C ở trong cgroup nên số đo không gồm phần dựng sandbox. A chết thì B chết theo (PDEATHSIG).
//! stdout/stderr của bài là pipe, sandbox ghi ra file: page cache của file không tính vào bộ nhớ của bài.
//! B không chạy bài trực tiếp vì PID 1 bỏ qua tín hiệu mặc định; khi B thoát, kernel giết mọi tiến trình còn lại trong namespace.

mod seccomp;

use std::ffi::CString;
use std::io::{Error as OsError, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::fs::{symlink, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use std::{env, fs, process, ptr, thread};

const ROOT_DIR: &str = "/var/lib/jsandbox";
const FIRST_UID: u32 = 100_000;
const TICK: Duration = Duration::from_millis(5);
const DEVICES: [&str; 4] = ["null", "zero", "random", "urandom"];

#[derive(Debug, Default, PartialEq, Clone, Copy)]
enum Action {
    #[default]
    None,
    Init,
    Cleanup,
    Run,
}

#[derive(Debug, Default)]
struct Opts {
    box_id: u32,
    action: Action,
    meta: Option<String>,
    time: f64,
    wall_time: f64,
    mem_kb: u64,
    processes: u64,
    fsize_kb: u64,
    rw: bool,
    ro: Vec<(String, String)>,
    env: Vec<String>,
    stdin: Option<String>,
    stdout: Option<String>,
    stderr: Option<String>,
    cmd: Vec<String>,
}

fn parse_args(args: &[String]) -> Result<Opts, String> {
    let mut o = Opts { time: 1.0, mem_kb: 256 * 1024, processes: 1, fsize_kb: 65536, ..Default::default() };
    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        match a {
            "--" => {
                o.cmd = args[i + 1..].to_vec();
                break;
            }
            "--init" => o.action = Action::Init,
            "--cleanup" => o.action = Action::Cleanup,
            "--run" => o.action = Action::Run,
            "--rw" => o.rw = true,
            "-b" => {
                i += 1;
                let v = args.get(i).ok_or_else(|| "-b cần số box".to_string())?;
                o.box_id = v.parse().map_err(|_| format!("box không hợp lệ: {v}"))?;
            }
            _ => {
                let (k, v) = a.split_once('=').ok_or_else(|| format!("tham số lạ: {a}"))?;
                let num = || v.parse::<f64>().ok().filter(|x| x.is_finite() && *x >= 0.0).ok_or_else(|| format!("giá trị không hợp lệ: {a}"));
                match k {
                    "--meta" => o.meta = Some(v.into()),
                    "--time" => o.time = num()?,
                    "--wall-time" => o.wall_time = num()?,
                    "--mem" => o.mem_kb = num()? as u64,
                    "--processes" => o.processes = num()? as u64,
                    "--fsize" => o.fsize_kb = num()? as u64,
                    "--env" => o.env.push(v.into()),
                    "--ro" => {
                        let (src, name) = v.rsplit_once(':').ok_or_else(|| format!("giá trị không hợp lệ: {a}"))?;
                        if !src.starts_with('/') || matches!(name, "" | "." | "..") || name.contains('/') {
                            return Err(format!("giá trị không hợp lệ: {a}"));
                        }
                        o.ro.push((src.into(), name.into()));
                    }
                    "--stdin" => o.stdin = Some(v.into()),
                    "--stdout" => o.stdout = Some(v.into()),
                    "--stderr" => o.stderr = Some(v.into()),
                    _ => return Err(format!("tham số lạ: {a}")),
                }
            }
        }
        i += 1;
    }
    if o.box_id > 9999 {
        return Err("box phải ≤ 9999".into());
    }
    if o.action == Action::None {
        return Err("cần --init, --cleanup hoặc --run".into());
    }
    if o.action == Action::Run && o.cmd.is_empty() {
        return Err("thiếu lệnh sau --".into());
    }
    if o.mem_kb == 0 || o.processes == 0 {
        return Err("--mem và --processes phải > 0".into());
    }
    if o.wall_time <= 0.0 {
        o.wall_time = o.time * 3.0 + 1.0;
    }
    Ok(o)
}

fn box_root(b: u32) -> PathBuf {
    Path::new(ROOT_DIR).join(b.to_string())
}
fn cgroup_dir(b: u32) -> PathBuf {
    let root = env::var("SANDBOX_CG_ROOT").unwrap_or_else(|_| "/sys/fs/cgroup/sandbox".into());
    Path::new(&root).join(format!("box-{b}"))
}
fn uid_of(b: u32) -> u32 {
    FIRST_UID + b
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let o = match parse_args(&args) {
        Ok(o) => o,
        Err(e) => {
            eprintln!("sandbox: {e}");
            process::exit(2);
        }
    };
    let res = match o.action {
        Action::Init => init(&o),
        Action::Cleanup => cleanup(&o),
        Action::Run => run(&o),
        Action::None => unreachable!(),
    };
    match res {
        Ok(code) => process::exit(code),
        Err(e) => {
            eprintln!("sandbox: {e}");
            if o.action == Action::Run {
                write_meta(&o, &[("status", "XX".into()), ("message", e)]);
            }
            process::exit(2);
        }
    }
}

// ---------- --init / --cleanup ----------

fn init(o: &Opts) -> Result<i32, String> {
    let root = box_root(o.box_id);
    remove_box(&root);
    let (bx, io) = (root.join("box"), root.join("io"));
    for d in [&bx, &io, &root.join("root")] {
        mkdir(d)?;
    }
    fs::set_permissions(&io, fs::Permissions::from_mode(0o700)).map_err(|e| format!("chmod io: {e}"))?;
    let uid = uid_of(o.box_id);
    let data = format!("size=256m,mode=755,uid={uid},gid={uid}");
    mount(Some("tmpfs"), &bx, Some("tmpfs"), libc::MS_NOSUID | libc::MS_NODEV, Some(&data))?;
    println!("{}", root.display());
    Ok(0)
}

fn cleanup(o: &Opts) -> Result<i32, String> {
    let cg = cgroup_dir(o.box_id);
    if cg.exists() {
        kill_cgroup(&cg);
        remove_cgroup(&cg);
    }
    remove_box(&box_root(o.box_id));
    Ok(0)
}

/// Tháo tmpfs /box (kể cả khi bị gắn chồng do lần trước dừng đột ngột) rồi xoá thư mục của box.
fn remove_box(root: &Path) {
    if let Ok(bx) = cstr(&root.join("box").to_string_lossy()) {
        while unsafe { libc::umount2(bx.as_ptr(), libc::MNT_DETACH) } == 0 {}
    }
    let _ = fs::remove_dir_all(root);
}

// ---------- cgroup v2 ----------

/// Trả thư mục cgroup và cgroup.procs mở sẵn để C tự vào (sau pivot_root không còn thấy cgroupfs).
fn setup_cgroup(o: &Opts) -> Result<(PathBuf, fs::File), String> {
    let cg = cgroup_dir(o.box_id);
    if cg.exists() {
        kill_cgroup(&cg);
        remove_cgroup(&cg);
    }
    fs::create_dir(&cg).map_err(|e| format!("tạo cgroup {}: {e}", cg.display()))?;
    let w = |f: &str, v: String| fs::write(cg.join(f), v).map_err(|e| format!("ghi {f}: {e}"));
    w("memory.max", (o.mem_kb * 1024).to_string())?;
    let _ = w("memory.swap.max", "0".into()); // không có swap thì file này không tồn tại
    w("pids.max", o.processes.to_string())?;
    let procs = fs::OpenOptions::new().write(true).open(cg.join("cgroup.procs")).map_err(|e| format!("mở cgroup.procs: {e}"))?;
    Ok((cg, procs))
}

fn kill_cgroup(cg: &Path) {
    if fs::write(cg.join("cgroup.kill"), "1").is_ok() {
        return;
    }
    // Kernel cũ (< 5.14) không có cgroup.kill.
    for pid in fs::read_to_string(cg.join("cgroup.procs")).unwrap_or_default().lines() {
        if let Ok(p) = pid.trim().parse::<i32>() {
            unsafe { libc::kill(p, libc::SIGKILL) };
        }
    }
}

fn remove_cgroup(cg: &Path) {
    // Tiến trình bị kill cần chút thời gian để thoát hẳn khỏi cgroup.
    for _ in 0..100 {
        if fs::remove_dir(cg).is_ok() || !cg.exists() {
            return;
        }
        thread::sleep(Duration::from_millis(10));
    }
}

fn cpu_seconds(cg: &Path) -> f64 {
    let stat = fs::read_to_string(cg.join("cpu.stat")).unwrap_or_default();
    stat.lines()
        .find_map(|l| l.strip_prefix("usage_usec "))
        .and_then(|v| v.trim().parse::<f64>().ok())
        .map_or(0.0, |us| us / 1e6)
}

fn oom_killed(cg: &Path) -> bool {
    let ev = fs::read_to_string(cg.join("memory.events")).unwrap_or_default();
    ev.lines().find_map(|l| l.strip_prefix("oom_kill ")).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0) > 0
}

// ---------- --run ----------

fn pipe() -> Result<(i32, i32), String> {
    let mut fds = [0; 2];
    if unsafe { libc::pipe2(fds.as_mut_ptr(), libc::O_CLOEXEC) } != 0 {
        return Err(format!("pipe: {}", OsError::last_os_error()));
    }
    Ok((fds[0], fds[1]))
}

fn read_fd(fd: i32) -> String {
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        let n = unsafe { libc::read(fd, buf.as_mut_ptr().cast(), buf.len()) };
        if n <= 0 {
            break;
        }
        out.extend_from_slice(&buf[..n as usize]);
    }
    unsafe { libc::close(fd) };
    String::from_utf8_lossy(&out).into_owned()
}

/// Bài đang chạy; ra khỏi hàm giữa chừng thì giết và thu dọn hết.
struct Running<'a> {
    cg: &'a Path,
    pid: i32,
    reaped: bool,
}
impl Running<'_> {
    fn kill(&self) {
        kill_cgroup(self.cg);
        if !self.reaped {
            unsafe { libc::kill(self.pid, libc::SIGKILL) };
        }
    }
}
impl Drop for Running<'_> {
    /// Giết và thu đến khi không còn con nào: A bị giết trước thì B về tay sandbox (subreaper),
    /// không thu thì thành zombie của worker.
    fn drop(&mut self) {
        loop {
            match unsafe { libc::waitpid(-1, ptr::null_mut(), libc::WNOHANG) } {
                0 => {
                    self.kill();
                    thread::sleep(TICK);
                }
                r if r == self.pid => self.reaped = true,
                r if r < 0 && OsError::last_os_error().raw_os_error() != Some(libc::EINTR) => return, // ECHILD
                _ => {}
            }
        }
    }
}

/// Đầu đọc pipe stdout/stderr của bài và file nhận.
struct Drain {
    pipe: Option<fs::File>,
    file: fs::File,
    left: u64,
    over: bool,
}
impl Drain {
    /// Đọc tối đa 1 MB mỗi lần để không quên kiểm giờ. Quá giới hạn thì vẫn đọc nhưng bỏ.
    fn pump(&mut self, buf: &mut [u8]) -> Result<(), String> {
        for _ in 0..16 {
            let Some(p) = &mut self.pipe else { return Ok(()) };
            match p.read(buf) {
                Ok(0) => self.pipe = None,
                Ok(n) => {
                    let k = n.min(self.left as usize);
                    self.file.write_all(&buf[..k]).map_err(|e| format!("ghi output: {e}"))?;
                    self.left -= k as u64;
                    self.over |= n > k;
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => return Ok(()),
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Err(e) => return Err(format!("đọc output: {e}")),
            }
        }
        Ok(())
    }
}

fn nonblocking(fd: i32) -> Result<(), String> {
    if unsafe { libc::fcntl(fd, libc::F_SETFL, libc::O_NONBLOCK) } != 0 {
        return Err(format!("fcntl: {}", OsError::last_os_error()));
    }
    Ok(())
}

fn run(o: &Opts) -> Result<i32, String> {
    let root = box_root(o.box_id);
    if !root.join("box").is_dir() {
        return Err("box chưa được --init".into());
    }
    // Mở sẵn bằng quyền của worker, ở ngoài nơi bài ghi được; bài chỉ nhận descriptor.
    let mut child_files = vec![open_std(o.stdin.as_deref(), false)?];
    let mut drains = Vec::new();
    for path in [&o.stdout, &o.stderr] {
        let file = open_std(path.as_deref(), true)?;
        if path.is_none() {
            child_files.push(file); // /dev/null
            continue;
        }
        let (r, w) = pipe()?;
        let (r, w) = unsafe { (fs::File::from_raw_fd(r), fs::File::from_raw_fd(w)) };
        nonblocking(r.as_raw_fd())?;
        child_files.push(w);
        drains.push(Drain { pipe: Some(r), file, left: o.fsize_kb * 1024, over: false });
    }
    let fds = [child_files[0].as_raw_fd(), child_files[1].as_raw_fd(), child_files[2].as_raw_fd()];
    let (cg, procs) = setup_cgroup(o)?;
    if unsafe { libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) } != 0 {
        return Err(format!("subreaper: {}", OsError::last_os_error()));
    }
    let (go_r, go_w) = pipe()?; // sandbox → A: bắt đầu
    let (st_r, st_w) = pipe()?; // B → sandbox: "exit N" / "sig N" của bài
    let (er_r, er_w) = pipe()?; // A/B/C → sandbox: lỗi khi dựng sandbox

    let pid = unsafe { libc::fork() };
    if pid < 0 {
        return Err(format!("fork: {}", OsError::last_os_error()));
    }
    if pid == 0 {
        unsafe {
            libc::close(go_w);
            libc::close(st_r);
            libc::close(er_r);
        }
        child_a(o, &root, fds, procs.as_raw_fd(), go_r, st_w, er_w);
    }
    let mut running = Running { cg: &cg, pid, reaped: false };
    drop(child_files); // còn giữ đầu ghi thì pipe không bao giờ EOF
    drop(procs);
    unsafe {
        libc::close(go_r);
        libc::close(st_w);
        libc::close(er_w);
    }

    let pidfd = unsafe { libc::syscall(libc::SYS_pidfd_open, pid, 0) } as i32;
    if pidfd < 0 {
        return Err(format!("pidfd_open: {}", OsError::last_os_error()));
    }
    nonblocking(st_r)?;
    let mut status_pipe = Some(unsafe { fs::File::from_raw_fd(st_r) });
    let mut child_status = Vec::new();
    let start = Instant::now();
    unsafe {
        libc::write(go_w, b"x".as_ptr().cast(), 1);
        libc::close(go_w);
    }

    let mut status = 0;
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    let (mut timed_out, mut output_limit) = (false, false);
    let mut last_check = start;
    let mut buf = [0u8; 65536];
    while !running.reaped || status_pipe.is_some() || drains.iter().any(|d| d.pipe.is_some()) {
        let fd_of = |f: &Option<fs::File>| f.as_ref().map_or(-1, |f| f.as_raw_fd()); // poll bỏ qua fd âm
        let mut polls: Vec<libc::pollfd> = [if running.reaped { -1 } else { pidfd }, fd_of(&status_pipe)]
            .into_iter()
            .chain(drains.iter().map(|d| fd_of(&d.pipe)))
            .map(|fd| libc::pollfd { fd, events: libc::POLLIN, revents: 0 })
            .collect();
        unsafe { libc::poll(polls.as_mut_ptr(), polls.len() as libc::nfds_t, TICK.as_millis() as i32) };

        if let Some(p) = &mut status_pipe {
            match p.read(&mut buf) {
                Ok(0) => status_pipe = None,
                Ok(n) => child_status.extend_from_slice(&buf[..n]),
                Err(_) => {} // chưa có gì; lỗi khác thì hết giờ thực sẽ dừng
            }
        }
        for d in &mut drains {
            d.pump(&mut buf)?;
        }
        if !running.reaped {
            let r = unsafe { libc::wait4(pid, &mut status, libc::WNOHANG, &mut usage) };
            if r < 0 && OsError::last_os_error().raw_os_error() != Some(libc::EINTR) {
                return Err(format!("wait4: {}", OsError::last_os_error()));
            }
            running.reaped = r == pid;
        }
        if last_check.elapsed() >= TICK {
            last_check = Instant::now();
            output_limit |= drains.iter().any(|d| d.over);
            timed_out |= !output_limit && (cpu_seconds(&cg) > o.time || start.elapsed().as_secs_f64() > o.wall_time);
            if timed_out || output_limit {
                running.kill(); // lặp lại mỗi nhịp: C có thể vào cgroup ngay sau lần giết trước
            }
        }
    }
    output_limit |= drains.iter().any(|d| d.over);
    let wall = start.elapsed().as_secs_f64();
    drop(running);
    kill_cgroup(&cg); // dọn tiến trình còn sót (nếu có)
    let cpu = cpu_seconds(&cg);
    let peak_kb = fs::read_to_string(cg.join("memory.peak")).ok().and_then(|s| s.trim().parse::<u64>().ok()).map(|b| b / 1024);
    let outcome = Outcome {
        timed_out: timed_out || (!output_limit && cpu > o.time),
        output_limit,
        oom: oom_killed(&cg),
        child_status: String::from_utf8_lossy(&child_status).into_owned(),
        setup_error: read_fd(er_r),
    };
    remove_cgroup(&cg);

    let (mut meta, code) = decide(&outcome);
    meta.insert(0, ("time", format!("{cpu:.3}")));
    meta.insert(1, ("time-wall", format!("{wall:.3}")));
    meta.insert(2, ("max-rss", usage.ru_maxrss.to_string()));
    meta.insert(3, ("cg-mem", peak_kb.unwrap_or(usage.ru_maxrss as u64).to_string()));
    write_meta(o, &meta);
    let msg = meta.iter().find(|(k, _)| *k == "message").map_or("OK".to_string(), |(_, v)| v.clone());
    eprintln!("{msg} ({cpu:.3} sec cpu, {wall:.3} sec wall)");
    Ok(code)
}

struct Outcome {
    timed_out: bool,
    output_limit: bool,
    oom: bool,
    child_status: String,
    setup_error: String,
}

/// Quy kết quả về các khóa meta kiểu isolate. Trả về (meta, mã thoát của sandbox: 0 OK, 1 bài lỗi, 2 lỗi sandbox).
fn decide(o: &Outcome) -> (Vec<(&'static str, String)>, i32) {
    let s = |v: &str| v.to_string();
    if o.timed_out {
        return (vec![("killed", s("1")), ("status", s("TO")), ("message", s("Time limit exceeded"))], 1);
    }
    if o.output_limit {
        return (vec![("exitsig", s("25")), ("status", s("SG")), ("message", s("Output limit exceeded"))], 1); // 25 = SIGXFSZ
    }
    if o.oom {
        return (vec![("cg-oom-killed", s("1")), ("exitsig", s("9")), ("status", s("SG")), ("message", s("Out of memory"))], 1);
    }
    // C lỗi khi dựng sandbox cũng thoát với "exit 127". Không exec được bài thì vẫn là lỗi của bài.
    let err = o.setup_error.trim();
    if !err.is_empty() && !err.starts_with("exec ") {
        return (vec![("status", s("XX")), ("message", s(err))], 2);
    }
    let st = o.child_status.trim();
    if let Some(code) = st.strip_prefix("exit ") {
        return if code == "0" {
            (vec![("exitcode", s("0"))], 0)
        } else {
            (vec![("exitcode", s(code)), ("status", s("RE")), ("message", format!("Exited with error status {code}"))], 1)
        };
    }
    if let Some(sig) = st.strip_prefix("sig ") {
        return (vec![("exitsig", s(sig)), ("status", s("SG")), ("message", format!("Caught fatal signal {sig}"))], 1);
    }
    (vec![("status", s("XX")), ("message", if err.is_empty() { s("sandbox thoát bất thường") } else { s(err) })], 2)
}

fn write_meta(o: &Opts, meta: &[(&str, String)]) {
    if let Some(path) = &o.meta {
        let body: String = meta.iter().map(|(k, v)| format!("{k}:{}\n", v.replace('\n', " "))).collect();
        if let Err(e) = fs::write(path, body) {
            eprintln!("sandbox: ghi meta {path}: {e}");
        }
    }
}

// ---------- Các tiến trình con (chỉ dùng syscall, không trả về) ----------

fn die(fd: i32, what: &str) -> ! {
    let msg = format!("{what}: {}", OsError::last_os_error());
    unsafe {
        libc::write(fd, msg.as_ptr().cast(), msg.len());
        libc::_exit(127)
    }
}
fn die_msg(fd: i32, msg: &str) -> ! {
    unsafe {
        libc::write(fd, msg.as_ptr().cast(), msg.len());
        libc::_exit(127)
    }
}

/// A: chờ lệnh bắt đầu, tạo namespace mới, sinh B (PID 1 trong namespace) và chờ B.
fn child_a(o: &Opts, root: &Path, fds: [i32; 3], cg_fd: i32, go_r: i32, st_w: i32, er_w: i32) -> ! {
    let mut b = [0u8; 1];
    unsafe {
        libc::read(go_r, b.as_mut_ptr().cast(), 1);
        libc::close(go_r);
    }
    let flags = libc::CLONE_NEWNS | libc::CLONE_NEWPID | libc::CLONE_NEWNET | libc::CLONE_NEWIPC | libc::CLONE_NEWUTS;
    if unsafe { libc::unshare(flags) } != 0 {
        die(er_w, "unshare");
    }
    let pid = unsafe { libc::fork() };
    if pid < 0 {
        die(er_w, "fork B");
    }
    if pid == 0 {
        child_b(o, root, fds, cg_fd, st_w, er_w);
    }
    unsafe {
        libc::close(st_w);
        libc::close(er_w);
        let mut s = 0;
        while libc::waitpid(pid, &mut s, 0) < 0 && OsError::last_os_error().raw_os_error() == Some(libc::EINTR) {}
        libc::_exit(0)
    }
}

/// B: PID 1 trong namespace. Dựng hệ thống file riêng, sinh C chạy bài, báo trạng thái thoát của C.
fn child_b(o: &Opts, root: &Path, fds: [i32; 3], cg_fd: i32, st_w: i32, er_w: i32) -> ! {
    // B ở ngoài cgroup nên cgroup.kill không giết được; A bị giết thì B phải chết theo.
    if unsafe { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) } != 0 {
        die(er_w, "pdeathsig");
    }
    if let Err(e) = setup_fs(o, root) {
        die_msg(er_w, &e);
    }
    let pid = unsafe { libc::fork() };
    if pid < 0 {
        die(er_w, "fork C");
    }
    if pid == 0 {
        child_c(o, fds, cg_fd, er_w);
    }
    let mut status = 0;
    loop {
        // PID 1 phải dọn cả tiến trình mồ côi do bài sinh ra.
        let r = unsafe { libc::waitpid(-1, &mut status, 0) };
        if r == pid {
            break;
        }
        if r < 0 && OsError::last_os_error().raw_os_error() != Some(libc::EINTR) {
            die(er_w, "waitpid C");
        }
    }
    let msg = if libc::WIFEXITED(status) {
        format!("exit {}", libc::WEXITSTATUS(status))
    } else if libc::WIFSIGNALED(status) {
        format!("sig {}", libc::WTERMSIG(status))
    } else {
        "exit 0".to_string()
    };
    unsafe {
        libc::write(st_w, msg.as_ptr().cast(), msg.len());
        libc::_exit(0)
    }
}

fn cstr(s: &str) -> Result<CString, String> {
    CString::new(s).map_err(|_| format!("chuỗi chứa NUL: {s:?}"))
}

fn mount(src: Option<&str>, dst: &Path, fstype: Option<&str>, flags: libc::c_ulong, data: Option<&str>) -> Result<(), String> {
    let src_c = src.map(cstr).transpose()?;
    let dst_c = cstr(&dst.to_string_lossy())?;
    let fs_c = fstype.map(cstr).transpose()?;
    let data_c = data.map(cstr).transpose()?;
    let r = unsafe {
        libc::mount(
            src_c.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
            dst_c.as_ptr(),
            fs_c.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
            flags,
            data_c.as_ref().map_or(ptr::null(), |s| s.as_ptr().cast()),
        )
    };
    if r != 0 {
        return Err(format!("mount {} -> {}: {}", src.unwrap_or("-"), dst.display(), OsError::last_os_error()));
    }
    Ok(())
}

fn bind_ro(src: &str, dst: &Path) -> Result<(), String> {
    mount(Some(src), dst, None, libc::MS_BIND | libc::MS_REC, None)?;
    mount(None, dst, None, libc::MS_BIND | libc::MS_REMOUNT | libc::MS_RDONLY | libc::MS_NOSUID, None)
}

fn mkdir(p: &Path) -> Result<(), String> {
    fs::create_dir_all(p).map_err(|e| format!("mkdir {}: {e}", p.display()))
}

/// Dựng / mới cho bài: tmpfs chỉ đọc chứa các thư mục được phép, rồi pivot_root vào đó.
fn setup_fs(o: &Opts, root: &Path) -> Result<(), String> {
    let r = root.join("root");
    // Không để mount trong sandbox lan ra ngoài (và ngược lại).
    mount(None, Path::new("/"), None, libc::MS_REC | libc::MS_PRIVATE, None)?;
    mount(Some("tmpfs"), &r, Some("tmpfs"), libc::MS_NOSUID, Some("size=1m,mode=755"))?;

    mkdir(&r.join("usr"))?;
    bind_ro("/usr", &r.join("usr"))?;
    // Debian gộp /usr: /bin, /lib... là symlink vào usr/ → tạo lại symlink; nếu là thư mục thật thì bind chỉ đọc.
    for d in ["bin", "sbin", "lib", "lib32", "lib64", "libx32"] {
        let host = Path::new("/").join(d);
        let Ok(md) = fs::symlink_metadata(&host) else { continue };
        if md.file_type().is_symlink() {
            let target = fs::read_link(&host).map_err(|e| format!("readlink {}: {e}", host.display()))?;
            symlink(&target, r.join(d)).map_err(|e| format!("symlink {d}: {e}"))?;
        } else if md.is_dir() {
            mkdir(&r.join(d))?;
            bind_ro(&host.to_string_lossy(), &r.join(d))?;
        }
    }

    mkdir(&r.join("box"))?;
    mount(Some(&root.join("box").to_string_lossy()), &r.join("box"), None, libc::MS_BIND, None)?;
    for (src, name) in &o.ro {
        let dst = r.join("box").join(name);
        let f = fs::OpenOptions::new().write(true).create(true).truncate(false).custom_flags(libc::O_NOFOLLOW).open(&dst);
        f.map_err(|e| format!("tạo {}: {e}", dst.display()))?;
        bind_ro(src, &dst)?;
    }
    let ro = if o.rw { 0 } else { libc::MS_RDONLY };
    mount(None, &r.join("box"), None, libc::MS_BIND | libc::MS_REMOUNT | libc::MS_NOSUID | libc::MS_NODEV | ro, None)?;

    mkdir(&r.join("dev"))?;
    for d in DEVICES {
        let dst = r.join("dev").join(d);
        fs::write(&dst, b"").map_err(|e| format!("tạo {}: {e}", dst.display()))?;
        mount(Some(&format!("/dev/{d}")), &dst, None, libc::MS_BIND, None)?;
    }

    mkdir(&r.join("tmp"))?;
    mount(Some("tmpfs"), &r.join("tmp"), Some("tmpfs"), libc::MS_NOSUID | libc::MS_NODEV, Some("size=64m,mode=1777"))?;

    mkdir(&r.join("proc"))?;
    mount(Some("proc"), &r.join("proc"), Some("proc"), libc::MS_NOSUID | libc::MS_NODEV | libc::MS_NOEXEC, None)?;

    // pivot_root rồi tháo hẳn / cũ: bài không còn đường nào nhìn thấy hệ thống file của worker.
    let old = r.join(".old");
    mkdir(&old)?;
    let (rc, oc) = (cstr(&r.to_string_lossy())?, cstr(&old.to_string_lossy())?);
    if unsafe { libc::syscall(libc::SYS_pivot_root, rc.as_ptr(), oc.as_ptr()) } != 0 {
        return Err(format!("pivot_root: {}", OsError::last_os_error()));
    }
    env::set_current_dir("/").map_err(|e| format!("chdir /: {e}"))?;
    let old_c = cstr("/.old")?;
    if unsafe { libc::umount2(old_c.as_ptr(), libc::MNT_DETACH) } != 0 {
        return Err(format!("umount /.old: {}", OsError::last_os_error()));
    }
    fs::remove_dir("/.old").map_err(|e| format!("rmdir /.old: {e}"))?;
    mount(None, Path::new("/"), None, libc::MS_REMOUNT | libc::MS_RDONLY | libc::MS_NOSUID, None)
}

fn set_limit(res: libc::__rlimit_resource_t, soft: u64, hard: u64, er_w: i32) {
    let rl = libc::rlimit { rlim_cur: soft, rlim_max: hard };
    if unsafe { libc::setrlimit(res, &rl) } != 0 {
        die(er_w, "setrlimit");
    }
}

/// std tự đặt O_CLOEXEC; dup2 ở child_c bỏ cờ đó cho đúng ba descriptor chuẩn.
fn open_std(path: Option<&str>, write: bool) -> Result<fs::File, String> {
    let p = path.unwrap_or("/dev/null");
    let mut opt = fs::OpenOptions::new();
    if write {
        opt.write(true).create(true).truncate(true).mode(0o600).custom_flags(libc::O_NOFOLLOW);
    } else {
        opt.read(true);
    }
    opt.open(p).map_err(|e| format!("mở {p}: {e}"))
}

/// C: vào cgroup, đặt rlimit, hạ quyền xuống UID của box, gắn stdin/stdout/stderr đã mở sẵn rồi exec bài.
fn child_c(o: &Opts, fds: [i32; 3], cg_fd: i32, er_w: i32) -> ! {
    // "0" = tiến trình đang ghi. Từ đây mới tính giờ và bộ nhớ của bài.
    unsafe {
        if libc::write(cg_fd, b"0".as_ptr().cast(), 1) != 1 {
            die(er_w, "vào cgroup");
        }
        libc::close(cg_fd);
    }
    let cpu = o.time.ceil() as u64 + 1; // lưới an toàn; giới hạn chính là cgroup cpu.stat ở tiến trình cha
    set_limit(libc::RLIMIT_CPU, cpu, cpu + 1, er_w);
    set_limit(libc::RLIMIT_FSIZE, o.fsize_kb * 1024, o.fsize_kb * 1024, er_w);
    set_limit(libc::RLIMIT_CORE, 0, 0, er_w);
    set_limit(libc::RLIMIT_NOFILE, 64, 64, er_w);
    set_limit(libc::RLIMIT_STACK, o.mem_kb * 1024, o.mem_kb * 1024, er_w); // stack được dùng tới giới hạn bộ nhớ

    let uid = uid_of(o.box_id);
    unsafe {
        if libc::setgroups(0, ptr::null()) != 0 {
            die(er_w, "setgroups");
        }
        if libc::setresgid(uid, uid, uid) != 0 {
            die(er_w, "setresgid");
        }
        if libc::setresuid(uid, uid, uid) != 0 {
            die(er_w, "setresuid");
        }
        if libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0 {
            die(er_w, "no_new_privs");
        }
    }
    if env::set_current_dir("/box").is_err() {
        die(er_w, "chdir /box");
    }
    for (target, fd) in fds.into_iter().enumerate() {
        if unsafe { libc::dup2(fd, target as i32) } < 0 {
            die(er_w, "dup2");
        }
    }

    let argv: Vec<CString> = o.cmd.iter().map(|s| cstr(s).unwrap_or_else(|e| die_msg(er_w, &e))).collect();
    let envp: Vec<CString> = o.env.iter().map(|s| cstr(s).unwrap_or_else(|e| die_msg(er_w, &e))).collect();
    let mut argv_p: Vec<*const libc::c_char> = argv.iter().map(|s| s.as_ptr()).collect();
    let mut envp_p: Vec<*const libc::c_char> = envp.iter().map(|s| s.as_ptr()).collect();
    argv_p.push(ptr::null());
    envp_p.push(ptr::null());
    // Cài cuối cùng: từ đây chỉ còn execve, và bộ lọc theo bài cùng mọi tiến trình con của nó.
    if let Err(e) = seccomp::install(libc::EPERM as u32) {
        die_msg(er_w, &e);
    }
    unsafe { libc::execve(argv[0].as_ptr(), argv_p.as_ptr(), envp_p.as_ptr()) };
    die(er_w, &format!("exec {}", o.cmd[0]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(s: &str) -> Vec<String> {
        s.split_whitespace().map(String::from).collect()
    }

    #[test]
    fn parses_run_options() {
        let o = parse_args(&args("-b 3 --meta=/tmp/m --time=1.5 --mem=65536 --processes=4 --fsize=100 --env=PATH=/usr/bin --stdin=in.txt --stdout=out.txt --run -- ./main arg")).unwrap();
        assert_eq!(o.box_id, 3);
        assert_eq!(o.action, Action::Run);
        assert_eq!((o.time, o.wall_time, o.mem_kb, o.processes, o.fsize_kb), (1.5, 5.5, 65536, 4, 100));
        assert_eq!(o.env, ["PATH=/usr/bin"]);
        assert_eq!(o.cmd, ["./main", "arg"]);
    }

    #[test]
    fn rejects_bad_args() {
        assert!(parse_args(&args("-b 1")).is_err()); // thiếu hành động
        assert!(parse_args(&args("-b 1 --run")).is_err()); // thiếu lệnh
        assert!(parse_args(&args("-b x --init")).is_err());
        assert!(parse_args(&args("--time=-1 --init")).is_err());
        assert!(parse_args(&args("--bogus --init")).is_err());
    }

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

    fn outcome(timed_out: bool, oom: bool, st: &str, err: &str) -> Outcome {
        Outcome { timed_out, output_limit: false, oom, child_status: st.into(), setup_error: err.into() }
    }
    fn status_of(o: &Outcome) -> (Option<String>, i32) {
        let (m, code) = decide(o);
        (m.into_iter().find(|(k, _)| *k == "status").map(|(_, v)| v), code)
    }

    #[test]
    fn decides_verdicts() {
        assert_eq!(status_of(&outcome(false, false, "exit 0", "")), (None, 0));
        assert_eq!(status_of(&outcome(false, false, "exit 3", "")), (Some("RE".into()), 1));
        assert_eq!(status_of(&outcome(false, false, "sig 11", "")), (Some("SG".into()), 1));
        assert_eq!(status_of(&outcome(true, false, "", "")), (Some("TO".into()), 1)); // bị kill trước khi B kịp báo
        assert_eq!(status_of(&outcome(false, true, "sig 9", "")), (Some("SG".into()), 1));
        assert_eq!(status_of(&outcome(false, false, "", "exec ./main: No such file")), (Some("XX".into()), 2));
        let (m, code) = decide(&Outcome { output_limit: true, ..outcome(false, false, "sig 9", "") });
        assert!(m.contains(&("exitsig", "25".into())) && m.contains(&("status", "SG".into())) && code == 1);
        assert_eq!(status_of(&outcome(false, false, "exit 127", "vào cgroup: x")), (Some("XX".into()), 2));
        assert_eq!(status_of(&outcome(false, false, "exit 127", "exec ./main: x")), (Some("RE".into()), 1));
        let (m, _) = decide(&outcome(false, false, "exit 0", ""));
        assert!(m.contains(&("exitcode", "0".into())));
    }
}

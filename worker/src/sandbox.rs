//! Gọi chương trình sandbox: dựng, dọn box và chạy lệnh trong box.

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

pub const BOX_DIR: &str = "/var/lib/jsandbox"; // khớp ROOT_DIR của sandbox
const SANDBOX: &str = "sandbox"; // file chạy build từ src/bin/sandbox/

/// Dọn rồi dựng box, thử lại một lần nếu lỗi; trả thư mục gốc của box.
pub fn init_box(b: &str) -> Result<PathBuf, String> {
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

/// Dọn box sandbox khi ra khỏi hàm judge, kể cả khi return sớm.
pub struct BoxGuard(pub String);
impl Drop for BoxGuard {
    fn drop(&mut self) {
        Command::new(SANDBOX).args(["-b", &self.0, "--cleanup"]).status().ok();
    }
}

pub fn failed(meta: &HashMap<String, String>) -> bool {
    meta.contains_key("status") || meta.get("exitcode").map(String::as_str) != Some("0")
}

pub struct Opts {
    pub time_sec: f64,
    pub mem_kb: u64,
    pub processes: u32,
    pub rw: bool,
    pub ro: Vec<(PathBuf, String)>,
    pub stdin: Option<PathBuf>,
    pub stdout: Option<PathBuf>,
    pub stderr: Option<PathBuf>,
}

/// Chạy cmd trong box sandbox, trả về file meta dạng map (status, time, cg-mem, exitcode...).
pub fn run_box(b: &str, o: &Opts, cmd: &[&str]) -> Result<HashMap<String, String>, String> {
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

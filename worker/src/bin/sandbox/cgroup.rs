//! cgroup v2: giới hạn và đo bộ nhớ, CPU, số tiến trình.

use crate::args::Opts;
use std::path::{Path, PathBuf};
use std::time::Duration;
use std::{env, fs, thread};

pub fn cgroup_dir(b: u32) -> PathBuf {
    let root = env::var("SANDBOX_CG_ROOT").unwrap_or_else(|_| "/sys/fs/cgroup/sandbox".into());
    Path::new(&root).join(format!("box-{b}"))
}

/// Trả thư mục cgroup và cgroup.procs mở sẵn để C tự vào (sau pivot_root không còn thấy cgroupfs).
pub fn setup_cgroup(o: &Opts) -> Result<(PathBuf, fs::File), String> {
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

pub fn kill_cgroup(cg: &Path) {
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

pub fn remove_cgroup(cg: &Path) {
    // Tiến trình bị kill cần chút thời gian để thoát hẳn khỏi cgroup.
    for _ in 0..100 {
        if fs::remove_dir(cg).is_ok() || !cg.exists() {
            return;
        }
        thread::sleep(Duration::from_millis(10));
    }
}

pub fn cpu_seconds(cg: &Path) -> f64 {
    let stat = fs::read_to_string(cg.join("cpu.stat")).unwrap_or_default();
    stat.lines()
        .find_map(|l| l.strip_prefix("usage_usec "))
        .and_then(|v| v.trim().parse::<f64>().ok())
        .map_or(0.0, |us| us / 1e6)
}

pub fn oom_killed(cg: &Path) -> bool {
    let ev = fs::read_to_string(cg.join("memory.events")).unwrap_or_default();
    ev.lines().find_map(|l| l.strip_prefix("oom_kill ")).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0) > 0
}

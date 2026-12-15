//! So output: bằng checker của đề (testlib) hoặc so từng token.

use crate::files::{read_limited, truncate, with_ext, MSG_MAX, OUTPUT_MAX};
use crate::sandbox::{run_box, Opts};
use crate::settings::env_or;
use crate::slots::slots;
use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

pub const CHECKER_DIR: &str = "/tmp/checkers";
static CHECKER_LOCK: Mutex<()> = Mutex::new(());

/// Checker đã biên dịch và box riêng để chạy nó.
pub struct Checker {
    pub bin: PathBuf,
    pub box_id: String,
    pub root: PathBuf,
}

/// Biên dịch problems/<id>/checker.cpp (nếu có) với testlib, cache theo thời điểm sửa file.
/// Biên dịch ngoài sandbox vì mã do admin viết; chạy trong sandbox vì nó đọc output của thí sinh.
pub fn prepare_checker(pdir: &Path, job: usize) -> Result<Option<String>, String> {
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
pub fn check(checker: Option<&Checker>, test: &Path, out_file: &Path) -> Result<bool, String> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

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
}

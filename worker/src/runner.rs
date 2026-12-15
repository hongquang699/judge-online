//! Chạy bài trên một test và quy ra kết quả.

use crate::board::Done;
use crate::checker::check;
use crate::files::{copy_private, find_named, read_limited, remove_named, truncate, with_ext, MSG_MAX};
use crate::lane::Lane;
use crate::result::{OK, TLE};
use crate::sandbox::{run_box, Opts};
use crate::slots::Turn;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

/// Những gì mọi test của một bài dùng chung.
pub struct Runner<'a> {
    pub job: usize, // để chia suất giữa các bài
    pub problem: &'a str,
    pub tests: &'a [PathBuf],
    pub cmd: Vec<&'a str>,
    pub java: bool,
    pub time_ms: u64,
    pub cap_kb: u64,
}

impl Runner<'_> {
    pub fn run(&self, lane: &Lane, turn: &mut Turn, i: usize) -> Result<Done, String> {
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

/// Hết heap không chạm trần cgroup: JVM ném OutOfMemoryError rồi thoát mã 1.
fn java_oom(java: bool, status: &str, stderr: &str) -> bool {
    // Vượt số luồng cũng là OutOfMemoryError nhưng không phải hết heap.
    java && status == "RE" && stderr.contains("java.lang.OutOfMemoryError") && !stderr.contains("unable to create native thread")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_java_heap_oom() {
        let e = "Exception in thread \"main\" java.lang.OutOfMemoryError: Java heap space";
        assert!(java_oom(true, "RE", e));
        assert!(!java_oom(true, "SG", e));
        assert!(!java_oom(false, "RE", e));
        assert!(!java_oom(true, "RE", "java.lang.ArithmeticException"));
        assert!(!java_oom(true, "RE", "java.lang.OutOfMemoryError: unable to create native thread: possibly out of memory"));
    }
}

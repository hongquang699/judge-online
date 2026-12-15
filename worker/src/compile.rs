//! Biên dịch bài nộp.

use crate::files::{read_limited, truncate, MSG_MAX};
use crate::job::Res;
use crate::lane::Lane;
use crate::result::{sys_err, verdict};
use crate::sandbox::{failed, run_box, Opts};

/// Biên dịch trong box của làn; Err là kết quả trả ngay (lỗi biên dịch hoặc lỗi hệ thống).
pub fn compile_box(lane: &Lane, cmd: &[&str]) -> Result<(), Res> {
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

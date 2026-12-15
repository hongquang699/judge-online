//! Quy kết quả chạy về file meta.

use crate::args::Opts;
use std::fs;

pub struct Outcome {
    pub timed_out: bool,
    pub output_limit: bool,
    pub oom: bool,
    pub child_status: String,
    pub setup_error: String,
}

/// Quy kết quả về các khóa meta kiểu isolate. Trả về (meta, mã thoát của sandbox: 0 OK, 1 bài lỗi, 2 lỗi sandbox).
pub fn decide(o: &Outcome) -> (Vec<(&'static str, String)>, i32) {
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

pub fn write_meta(o: &Opts, meta: &[(&str, String)]) {
    if let Some(path) = &o.meta {
        let body: String = meta.iter().map(|(k, v)| format!("{k}:{}\n", v.replace('\n', " "))).collect();
        if let Err(e) = fs::write(path, body) {
            eprintln!("sandbox: ghi meta {path}: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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

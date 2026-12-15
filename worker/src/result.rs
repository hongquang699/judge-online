//! Dựng kết quả của một bài.

use crate::job::{Res, TestRes};

pub const OK: &str = "Đúng";
pub const TLE: &str = "Quá thời gian";

pub fn sys_err(msg: impl Into<String>) -> Res {
    Res { verdict: "Lỗi hệ thống".into(), detail: msg.into(), ..Default::default() }
}

pub fn verdict(v: &str, detail: impl Into<String>, time_ms: u64, memory_kb: u64) -> Res {
    Res { verdict: v.into(), detail: detail.into(), time_ms, memory_kb, ..Default::default() }
}

/// Kết quả cả bài từ kết quả từng test.
pub fn summarize(tests: Vec<TestRes>, first_msg: &str) -> Res {
    let passed = tests.iter().filter(|t| t.verdict == OK).count();
    let v = tests.iter().find(|t| t.verdict != OK).map_or(OK, |t| t.verdict.as_str()).to_string();
    let max = |f: fn(&TestRes) -> u64| tests.iter().map(f).max().unwrap_or(0);
    let (ms, kb) = (max(|t| t.time_ms), max(|t| t.memory_kb));
    let detail = format!("{passed}/{} test{first_msg}", tests.len());
    Res { tests, ..verdict(&v, detail, ms, kb) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summary_counts_all_tests_and_uses_first_failure() {
        let t = |v: &str, ms, kb| TestRes { name: "x".into(), verdict: v.into(), time_ms: ms, memory_kb: kb };
        let r = summarize(vec![t(OK, 5, 9), t("Quá thời gian", 30, 1), t(OK, 1, 2), t("Sai kết quả", 2, 2)], "\ntest 2");
        assert_eq!((r.verdict.as_str(), r.detail.as_str(), r.time_ms, r.memory_kb, r.tests.len()), ("Quá thời gian", "2/4 test\ntest 2", 30, 9, 4));
        assert_eq!(summarize(vec![t(OK, 1, 1)], "").verdict, OK);
    }
}

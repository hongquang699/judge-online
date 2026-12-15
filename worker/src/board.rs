//! Chia các test của một bài cho các làn và gom kết quả.

use crate::job::{Res, TestRes};
use crate::result::{summarize, sys_err, OK, TLE};
use crate::slots::lock;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::SeqCst};
use std::sync::{Mutex, PoisonError};

const MAX_LANES: usize = 5; // box lớn nhất sandbox nhận là 9999
const LANE_MIN_MS: u64 = 10; // test đầu nhanh hơn mức này thì mở thêm làn không bõ công dựng box

/// Kết quả một test.
pub struct Done {
    pub verdict: &'static str,
    pub msg: String, // chi tiết khi lỗi
    pub time_ms: u64,
    pub memory_kb: u64,
    pub wall_ms: u64,
}

/// Bảng việc của một bài: các làn lấy test theo thứ tự, kết quả ghi theo vị trí nên không phụ thuộc test nào xong trước.
pub struct Board {
    n: usize,
    budget_ms: u64,
    next: AtomicUsize,
    stop: AtomicBool,
    tle_ms: AtomicU64,
    done: Mutex<Vec<Option<Done>>>,
    err: Mutex<Option<(usize, String)>>,
}

impl Board {
    pub fn new(n: usize, budget_ms: u64) -> Self {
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
    pub fn lane(&self, limit: usize, mut run: impl FnMut(usize) -> Result<Done, String>) {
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
    pub fn extra_lanes(&self, slots: usize) -> usize {
        let left = self.n.saturating_sub(1);
        let slow = lock(&self.done)[0].as_ref().is_some_and(|d| d.wall_ms >= LANE_MIN_MS);
        if slow && left >= 2 { left.min(slots).min(MAX_LANES) - 1 } else { 0 }
    }

    /// Kết quả cả bài: verdict và chi tiết theo test hỏng đầu tiên.
    pub fn finish(self, names: impl Iterator<Item = String>) -> Res {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;
    use std::time::Duration;

    fn done(verdict: &'static str, wall_ms: u64) -> Done {
        Done { verdict, msg: String::new(), time_ms: wall_ms, memory_kb: 1, wall_ms }
    }
    fn names(n: usize) -> impl Iterator<Item = String> {
        (1..=n).map(|i| i.to_string())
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
}

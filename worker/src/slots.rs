//! Suất chạy: giới hạn số chương trình chạy cùng lúc, chia đều giữa các bài.

use crate::settings::env_or;
use std::collections::HashMap;
use std::sync::{Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

const HOLD_MS: u64 = 500; // giữ suất qua biên dịch và các test liên tiếp tới mức này: bài nhanh chỉ xếp hàng một lần

pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn slot_count() -> usize {
    env_or("SLOTS", "4").parse().unwrap_or(4).max(1)
}

/// Bể suất chạy dùng chung: giới hạn số chương trình chạy cùng lúc. Chia theo bài, không theo làn:
/// bài đang giữ ít suất hơn được trước, bằng nhau thì theo thứ tự đến.
pub struct Slots {
    state: Mutex<SlotState>,
    changed: Condvar,
}

struct SlotState {
    free: usize,
    next: u64,
    waiting: Vec<(usize, u64)>, // (bài, thứ tự đến)
    held: HashMap<usize, usize>,
}

pub struct Slot<'a>(&'a Slots, usize);

impl Slots {
    fn new(n: usize) -> Self {
        Slots { state: Mutex::new(SlotState { free: n, next: 0, waiting: vec![], held: HashMap::new() }), changed: Condvar::new() }
    }
    pub fn take(&self, job: usize) -> Slot<'_> {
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

pub fn slots() -> &'static Slots {
    static SLOTS: OnceLock<Slots> = OnceLock::new();
    SLOTS.get_or_init(|| Slots::new(slot_count()))
}

/// Suất đang giữ của một làn. Phải trả trước khi chờ làn khác, nếu không các bài có thể giữ suất chờ nhau.
#[derive(Default)]
pub struct Turn(Option<(Slot<'static>, Instant)>);

impl Turn {
    pub fn begin(&mut self, job: usize) {
        if self.0.as_ref().map_or(true, |(_, since)| since.elapsed() >= Duration::from_millis(HOLD_MS)) {
            self.0 = None; // trả suất rồi mới xếp hàng lại
            self.0 = Some((slots().take(job), Instant::now()));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::panic::{catch_unwind, AssertUnwindSafe};
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
    use std::thread;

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
}

//! Báo máy này còn sống và số bài đang chấm.

use crate::machine::{helper, machine, version};
use crate::queue;
use crate::slots::slot_count;
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::thread;
use std::time::Duration;

static BUSY: AtomicUsize = AtomicUsize::new(0);

pub struct Busy;
impl Busy {
    pub fn start() -> Busy {
        BUSY.fetch_add(1, SeqCst);
        Busy
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.fetch_sub(1, SeqCst);
    }
}

/// Báo máy này còn sống mỗi 5 giây; hết 15 giây không báo thì web coi là mất.
pub fn report(client: redis::Client, workers: usize, speed: u64) {
    loop {
        let r = queue::connect(&client).and_then(|mut con| loop {
            if !helper() {
                redis::cmd("SET").arg("judge:version").arg(version()).query::<()>(&mut con)?;
            }
            let info = serde_json::json!({ "name": machine(), "helper": helper(), "workers": workers, "slots": slot_count(), "busy": BUSY.load(SeqCst), "speed": speed, "version": version() });
            redis::cmd("SET").arg(format!("judge:worker:{}", machine())).arg(info.to_string()).arg("EX").arg(15).query::<()>(&mut con)?;
            thread::sleep(Duration::from_secs(5));
        });
        let r: redis::RedisResult<()> = r;
        if let Err(e) = r {
            eprintln!("báo máy chấm: {e}");
        }
        thread::sleep(Duration::from_secs(2));
    }
}

//! Worker chấm bài (Rust): lấy job từ Redis, chạy trong sandbox Rust (src/bin/sandbox/), chấm bằng checker C++ (testlib)
//! hoặc so token, rồi trả kết quả về Redis.
//!
//! Hợp đồng với web (Redis Streams, JSON nằm ở trường "data"):
//!   judge:jobs        (web XADD, group workers)  {"id":1,"problem":"aplusb","lang":"cpp","code":"...","timeLimit":1000,"memoryLimit":256,"run":0,"rev":"<hex>"}
//!   judge:results:v2  (worker XADD, group web)   {"id":1,"verdict":"Đúng","detail":"3/3 test","timeMs":12,"memoryKb":3400,"tests":[{"name":"1","verdict":"Đúng","timeMs":12,"memoryKb":3400}]}
//! Sinh test: job {"kind":"gen","token":"<hex>",...} cùng hàng đợi (xem gen.rs), kết quả ghi vào khóa judge:gen:<token>.
//! rev: phiên bản đề ở khóa judge:problem:<mã>:<rev> (xem bundle.rs); không có thì đọc PROBLEMS_DIR.
//! Mỗi máy báo mình ở judge:worker:<tên máy>; máy chủ đặt judge:version, máy phụ (HELPER) khác phiên bản thì không nhận bài.
//! run: lần chấm của bài (tăng khi "Chấm lại"), worker trả lại nguyên văn để web bỏ kết quả của lần chấm cũ.
//! Chạy hết mọi test: verdict chung là của test hỏng đầu tiên, thời gian và bộ nhớ là lớn nhất; web tính điểm từ "tests".
//! Giao ít nhất một lần: xác nhận sau khi xử lý xong, nên một bài có thể được chấm và báo kết quả hơn một lần.
//! verdict "Đang chấm" là trạng thái trung gian; các verdict cuối giống bản chấm local trong lib/judge/local.ts.

mod board;
mod bundle;
mod checker;
mod compile;
mod files;
mod gen;
mod job;
mod judge;
mod lane;
mod languages;
mod machine;
mod queue;
mod report;
mod result;
mod runner;
mod sandbox;
mod serve;
mod settings;
mod slots;

use checker::CHECKER_DIR;
use sandbox::BOX_DIR;
use settings::env_or;
use slots::slot_count;
use std::{fs, thread};

fn main() {
    let addr = env_or("REDIS_ADDR", "redis:6379");
    let workers: usize = env_or("WORKERS", "4").parse().unwrap_or(1).max(1);
    fs::create_dir_all(CHECKER_DIR).ok();
    // Box của lần chạy trước bị giết giữa chừng (mount đã mất theo container).
    for e in fs::read_dir(BOX_DIR).into_iter().flatten().flatten() {
        fs::remove_dir_all(e.path()).ok();
    }
    fs::remove_dir_all(bundle::CACHE_DIR).ok(); // mất điện có thể để lại file cụt
    fs::create_dir_all(bundle::CACHE_DIR).ok();
    let auth = match env_or("REDIS_PASSWORD", "") {
        p if p.is_empty() => String::new(),
        p => format!("{}:{p}@", env_or("REDIS_USER", "")),
    };
    let client = redis::Client::open(format!("redis://{auth}{addr}/")).expect("REDIS_ADDR, REDIS_USER hoặc REDIS_PASSWORD không hợp lệ");
    let reporter = client.clone();
    let speed = machine::speed();
    thread::spawn(move || report::report(reporter, workers, speed));
    eprintln!("worker: {workers} bài, {} suất chạy, problems={}", slot_count(), env_or("PROBLEMS_DIR", "/problems"));

    // Mỗi luồng giữ riêng một box sandbox nên các bài chấm song song không đụng nhau.
    let handles: Vec<_> = (0..workers)
        .map(|b| {
            let client = client.clone();
            thread::spawn(move || serve::worker_loop(b, client))
        })
        .collect();
    for h in handles {
        h.join().ok();
    }
}

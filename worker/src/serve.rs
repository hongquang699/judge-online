//! Vòng lặp nhận bài từ hàng đợi, chấm và gửi kết quả.

use crate::job::{Job, Res};
use crate::judge::judge;
use crate::machine::{helper, machine, version};
use crate::report::Busy;
use crate::result::sys_err;
use crate::settings::env_or;
use crate::{bundle, gen, queue};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::time::Duration;
use std::{fs, thread};

pub fn worker_loop(box_id: usize, client: redis::Client) {
    let host = fs::read_to_string("/etc/hostname").unwrap_or_default();
    let consumer = format!("{}-{box_id}", host.trim());
    loop {
        if let Err(e) = serve(box_id, &client, &consumer) {
            eprintln!("box {box_id}: redis: {e}");
            thread::sleep(Duration::from_secs(1));
        }
    }
}

/// Chấm liên tục trên một kết nối; chỉ trả về khi Redis lỗi. Job chưa finish sẽ được giao lại.
fn serve(box_id: usize, client: &redis::Client, consumer: &str) -> redis::RedisResult<()> {
    let mut con = queue::connect(client)?;
    queue::ensure_group(&mut con)?;
    loop {
        if helper() && redis::cmd("GET").arg("judge:version").query::<Option<String>>(&mut con)?.as_deref() != Some(version()) {
            thread::sleep(Duration::from_secs(5)); // image khác máy chủ: chấm có thể khác, không nhận bài
            continue;
        }
        let Some(d) = queue::next(&mut con, consumer)? else { continue };
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&d.payload) {
            if v["kind"] == "gen" {
                gen::serve(box_id, &mut con, v, d.count, || queue::Heartbeat::start(client.clone(), consumer.to_string(), d.id.clone()))?;
                queue::finish(&mut con, &d.id)?;
                continue;
            }
        }
        let job: Job = match serde_json::from_str(&d.payload) {
            Ok(j) => j,
            Err(e) => {
                eprintln!("box {box_id}: job hỏng: {e}");
                // Biết là bài nào thì phải báo, nếu không bài kẹt ở "Đang chờ".
                let v = serde_json::from_str::<serde_json::Value>(&d.payload).unwrap_or_default();
                if let Some(id) = v["id"].as_i64() {
                    publish(&mut con, &Res { id, run: v["run"].as_i64().unwrap_or(0), ..sys_err("job không hợp lệ") })?;
                }
                queue::finish(&mut con, &d.id)?;
                continue;
            }
        };
        let mut res = if queue::too_many(d.count) {
            sys_err("bài làm worker dừng nhiều lần")
        } else {
            let _alive = queue::Heartbeat::start(client.clone(), consumer.to_string(), d.id.clone());
            let _busy = Busy::start();
            publish(&mut con, &Res { id: job.id, run: job.run, verdict: "Đang chấm".into(), ..Default::default() })?;
            let dir = if job.rev.is_empty() {
                Ok(Path::new(&env_or("PROBLEMS_DIR", "/problems")).join(&job.problem))
            } else {
                bundle::dir(Path::new(bundle::CACHE_DIR), &job.problem, &job.rev, || redis::cmd("GET").arg(bundle::key(&job.problem, &job.rev)).query::<Option<Vec<u8>>>(&mut con))?
            };
            match dir {
                Ok(dir) => guarded(|| judge(box_id, &job, &dir)),
                Err(e) if e == bundle::MISSING => {
                    queue::finish(&mut con, &d.id)?;
                    continue;
                }
                Err(e) if e.starts_with(bundle::DISK) => {
                    eprintln!("box {box_id}: {e}"); // không xác nhận: máy khác nhận lại
                    thread::sleep(Duration::from_secs(10));
                    continue;
                }
                Err(e) => sys_err(e),
            }
        };
        res.id = job.id;
        res.run = job.run;
        res.machine = machine().into();
        res.rev = job.rev.clone();
        publish(&mut con, &res)?;
        queue::finish(&mut con, &d.id)?;
        eprintln!("box {box_id}: #{} {} {}", job.id, res.verdict, res.detail.lines().next().unwrap_or(""));
    }
}

fn publish(con: &mut redis::Connection, r: &Res) -> redis::RedisResult<()> {
    let s = serde_json::to_string(r).expect("serialize");
    redis::cmd("XADD").arg("judge:results:v2").arg("*").arg("data").arg(s).query(con)
}

/// Một bài làm judge() panic không được kéo theo luồng chấm (panic hook mặc định đã ghi log).
fn guarded(f: impl FnOnce() -> Res) -> Res {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| sys_err("worker gặp lỗi nội bộ"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::result::verdict;

    #[test]
    fn panic_becomes_system_error() {
        let r = guarded(|| panic!("hỏng"));
        assert_eq!(r.verdict, "Lỗi hệ thống");
        assert_eq!(guarded(|| verdict("Đúng", "", 1, 1)).verdict, "Đúng");
    }
}

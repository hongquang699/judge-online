//! Hàng đợi Redis Streams. Job chỉ được xác nhận sau khi gửi kết quả; worker chết thì job được giao lại sau IDLE_MS.

use redis::streams::{StreamId, StreamPendingCountReply, StreamRangeReply, StreamReadReply};
use redis::{cmd, Client, Connection, RedisResult};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

const JOBS: &str = "judge:jobs";
const GROUP: &str = "workers";
const IDLE_MS: u64 = 30_000;
const HEARTBEAT: Duration = Duration::from_secs(10);
const MAX_DELIVERIES: u64 = 3;

pub struct Delivery {
    pub id: String,
    pub payload: String,
    pub count: u64,
}

pub fn too_many(count: u64) -> bool {
    count > MAX_DELIVERIES
}

/// Kết nối có hạn chờ: máy chủ mất điện thì không treo mãi (lệnh chờ lâu nhất là BLOCK 5 giây).
pub fn connect(client: &Client) -> RedisResult<Connection> {
    let con = client.get_connection_with_timeout(Duration::from_secs(10))?;
    con.set_read_timeout(Some(Duration::from_secs(20)))?;
    con.set_write_timeout(Some(Duration::from_secs(20)))?;
    Ok(con)
}

pub fn ensure_group(con: &mut Connection) -> RedisResult<()> {
    match cmd("XGROUP").arg("CREATE").arg(JOBS).arg(GROUP).arg("0").arg("MKSTREAM").query::<()>(con) {
        Err(e) if e.code() == Some("BUSYGROUP") => Ok(()),
        r => r,
    }
}

/// Job bị bỏ dở trước, rồi mới tới job mới; None nếu chưa có gì trong 5 giây.
pub fn next(con: &mut Connection, consumer: &str) -> RedisResult<Option<Delivery>> {
    let (_, stale, _): (String, StreamRangeReply, Vec<String>) =
        cmd("XAUTOCLAIM").arg(JOBS).arg(GROUP).arg(consumer).arg(IDLE_MS).arg("0-0").arg("COUNT").arg(1).query(con)?;
    if let Some(e) = stale.ids.into_iter().next() {
        let p: StreamPendingCountReply = cmd("XPENDING").arg(JOBS).arg(GROUP).arg(&e.id).arg(&e.id).arg(1).query(con)?;
        let count = p.ids.first().map_or(1, |x| x.times_delivered as u64);
        return Ok(Some(delivery(e, count)));
    }
    let fresh: Option<StreamReadReply> = cmd("XREADGROUP")
        .arg("GROUP").arg(GROUP).arg(consumer)
        .arg("COUNT").arg(1).arg("BLOCK").arg(5000)
        .arg("STREAMS").arg(JOBS).arg(">")
        .query(con)?;
    let entry = fresh.and_then(|r| r.keys.into_iter().next()).and_then(|k| k.ids.into_iter().next());
    Ok(entry.map(|e| delivery(e, 1)))
}

fn delivery(e: StreamId, count: u64) -> Delivery {
    Delivery { payload: e.get("data").unwrap_or_default(), id: e.id, count }
}

/// Xác nhận và xoá job.
pub fn finish(con: &mut Connection, id: &str) -> RedisResult<()> {
    redis::pipe().atomic().cmd("XACK").arg(JOBS).arg(GROUP).arg(id).ignore().cmd("XDEL").arg(JOBS).arg(id).ignore().query(con)
}

/// Gia hạn job trong lúc chấm để worker khác không nhận lại; dừng khi drop.
pub struct Heartbeat(#[allow(dead_code)] Sender<()>);

impl Heartbeat {
    pub fn start(client: Client, consumer: String, id: String) -> Heartbeat {
        let (tx, rx) = channel::<()>();
        thread::spawn(move || {
            while let Err(RecvTimeoutError::Timeout) = rx.recv_timeout(HEARTBEAT) {
                // Kết nối mới mỗi lần: 10 giây một lệnh, đổi lại tự phục hồi khi Redis khởi động lại. JUSTID không tăng số lần giao.
                let r = connect(&client).and_then(|mut con| {
                    cmd("XCLAIM").arg(JOBS).arg(GROUP).arg(&consumer).arg(0).arg(&id).arg("JUSTID").query::<Vec<String>>(&mut con)
                });
                if let Err(e) = r {
                    eprintln!("gia hạn job {id}: {e}");
                }
            }
        });
        Heartbeat(tx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_deliveries_allowed() {
        assert!(!too_many(3));
        assert!(too_many(4));
    }
}

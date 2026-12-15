//! Sinh test: với mỗi dòng tham số, chạy gen.py (do admin hoặc AI viết) trong sandbox ra input, rồi lời giải mẫu ra output.
//! Web gửi job {"kind":"gen",...} vào judge:jobs (lib/judge/remote.ts); kết quả ghi vào khóa judge:gen:<token>, hết hạn sau 1 giờ.

use crate::compile::compile_box;
use crate::files::{find_named, read_limited, remove_named, truncate, MSG_MAX, OUTPUT_MAX};
use crate::lane::open_lane;
use crate::languages::{lang, JAVA_EXTRA_MB};
use crate::queue;
use crate::report::Busy;
use crate::sandbox::{failed, run_box, Opts};
use crate::slots::Turn;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;

/// Job sinh test (web gửi lên judge:jobs với "kind":"gen"): với mỗi dòng tham số, chạy gen.py ra input rồi lời giải mẫu ra output.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GenJob {
    problem: String,
    lang: String,
    code: String,
    gen: String,
    args: Vec<Vec<String>>,
    #[serde(default)]
    memory_limit: u64,
}

/// Ghi vào khóa judge:gen:<token>: {"error":"..."} hoặc {"tests":[{"input","output","timeMs"}]}.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GenTest {
    input: String,
    output: String,
    time_ms: u64,
}

const GEN_MAX_TESTS: usize = 50;
const GEN_MAX_BYTES: usize = 50 << 20; // cả bộ test nằm trong một giá trị Redis và một trang web
const GEN_SEC: f64 = 10.0; // cho mỗi lần chạy gen.py hoặc lời giải mẫu; web báo test nào lời giải chạy quá giới hạn của đề

fn generate(box_id: usize, g: &GenJob) -> Result<Vec<GenTest>, String> {
    let (file, compile, run) = lang(&g.lang).ok_or_else(|| format!("ngôn ngữ không hỗ trợ: {}", g.lang))?;
    if g.problem.is_empty() || g.problem.contains(['/', '\\', '.']) {
        return Err("mã bài không hợp lệ".into());
    }
    if g.args.is_empty() || g.args.len() > GEN_MAX_TESTS {
        return Err(format!("cần từ 1 đến {GEN_MAX_TESTS} dòng tham số"));
    }
    let lane = open_lane(box_id, None)?;
    let box_dir = lane.root.join("box");
    let io = lane.root.join("io");
    let (in_file, out_file, err_file) = (io.join("in.txt"), io.join("out.txt"), io.join("err.txt"));
    fs::write(box_dir.join(file), &g.code).map_err(|e| format!("ghi code: {e}"))?;
    fs::write(box_dir.join("gen.py"), &g.gen).map_err(|e| format!("ghi gen.py: {e}"))?;
    let mut turn = Turn::default();
    if let Some(cmd) = compile {
        turn.begin(box_id);
        compile_box(&lane, cmd).map_err(|r| format!("lời giải mẫu: {}\n{}", r.verdict, r.detail))?;
    }
    let ml = if g.memory_limit == 0 { 256 } else { g.memory_limit };
    let xmx = format!("-Xmx{ml}m");
    let run: Vec<&str> = run.iter().map(|a| if *a == "{XMX}" { xmx.as_str() } else { a }).collect();
    let java = g.lang == "java";
    let out_name = format!("{}.out", g.problem);
    let opts = |mem_mb: u64, processes: u32, stdin: Option<PathBuf>, ro: Vec<(PathBuf, String)>| Opts {
        time_sec: GEN_SEC,
        mem_kb: mem_mb * 1024,
        processes,
        rw: true,
        ro,
        stdin,
        stdout: Some(out_file.clone()),
        stderr: Some(err_file.clone()),
    };
    let why = |m: &HashMap<String, String>| {
        let status = m.get("status").map_or("mã thoát khác 0", |s| if s == "TO" { "quá 10 giây" } else { s.as_str() });
        truncate(&format!("{status} {}\n{}", m.get("message").map_or("", String::as_str), read_limited(&err_file, MSG_MAX)), 1500)
    };
    let mut tests = Vec::new();
    let mut total = 0;
    for (i, a) in g.args.iter().enumerate() {
        let at = format!("test {} ({})", i + 1, a.join(" "));
        let mut cmd = vec!["/usr/bin/python3", "gen.py"];
        cmd.extend(a.iter().map(String::as_str));
        turn.begin(box_id);
        let m = run_box(&lane.b, &opts(512, 4, None, vec![]), &cmd)?;
        if failed(&m) {
            return Err(format!("{at}: chương trình sinh input lỗi: {}", why(&m)));
        }
        let input = read_limited(&out_file, OUTPUT_MAX);
        fs::rename(&out_file, &in_file).map_err(|e| format!("{at}: {e}"))?;
        fs::set_permissions(&in_file, fs::Permissions::from_mode(0o644)).map_err(|e| format!("{at}: {e}"))?;
        remove_named(&box_dir, &out_name).map_err(|e| format!("{at}: xóa file output cũ: {e}"))?;
        // Như khi chấm: lời giải đọc stdin hoặc <MÃ>.INP, ghi stdout hoặc <MÃ>.OUT.
        let ro = vec![(in_file.clone(), format!("{}.INP", g.problem.to_uppercase())), (in_file.clone(), format!("{}.inp", g.problem))];
        let cap = if java { ml + JAVA_EXTRA_MB } else { ml };
        turn.begin(box_id);
        let m = run_box(&lane.b, &opts(cap, if java { 64 } else { 4 }, Some(in_file.clone()), ro), &run)?;
        if failed(&m) || m.get("cg-oom-killed").map(String::as_str) == Some("1") {
            return Err(format!("{at}: lời giải mẫu lỗi: {}", why(&m)));
        }
        let output = read_limited(&find_named(&box_dir, &out_name).unwrap_or(out_file.clone()), OUTPUT_MAX);
        total += input.len() + output.len();
        if total > GEN_MAX_BYTES {
            return Err(format!("{at}: cả bộ test vượt {} MB, hãy giảm kích thước", GEN_MAX_BYTES >> 20));
        }
        let time_ms = (m.get("time").and_then(|t| t.parse::<f64>().ok()).unwrap_or(0.0) * 1000.0) as u64;
        tests.push(GenTest { input, output, time_ms });
    }
    Ok(tests)
}

/// Chạy job sinh test và ghi kết quả; lỗi Redis trả về để serve() kết nối lại.
pub fn serve(box_id: usize, con: &mut redis::Connection, payload: serde_json::Value, count: u64, alive: impl FnOnce() -> queue::Heartbeat) -> redis::RedisResult<()> {
    let token = payload["token"].as_str().unwrap_or_default().to_string();
    if token.is_empty() || token.len() > 64 {
        eprintln!("box {box_id}: job sinh test không có token");
        return Ok(());
    }
    let body = if queue::too_many(count) {
        serde_json::json!({ "error": "worker dừng nhiều lần khi sinh test" })
    } else {
        let _alive = alive();
        let _busy = Busy::start();
        let r = match serde_json::from_value::<GenJob>(payload) {
            Ok(g) => catch_unwind(AssertUnwindSafe(|| generate(box_id, &g))).unwrap_or_else(|_| Err("worker gặp lỗi nội bộ".into())),
            Err(e) => Err(format!("job sinh test không hợp lệ: {e}")),
        };
        match r {
            Ok(tests) => serde_json::json!({ "tests": tests }),
            Err(e) => serde_json::json!({ "error": e }),
        }
    };
    eprintln!("box {box_id}: sinh test {token}: {}", body.get("error").and_then(|e| e.as_str()).unwrap_or("xong"));
    redis::cmd("SET").arg(format!("judge:gen:{token}")).arg(body.to_string()).arg("EX").arg(3600).query(con)
}

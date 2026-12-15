//! Chấm một bài: biên dịch, chạy mọi test trên một hoặc nhiều làn.

use crate::board::Board;
use crate::checker::prepare_checker;
use crate::compile::compile_box;
use crate::files::list_tests;
use crate::job::{Job, Res};
use crate::lane::{copy_files, open_lane, LANE_BOX};
use crate::languages::{lang, JAVA_EXTRA_MB};
use crate::result::sys_err;
use crate::runner::Runner;
use crate::slots::{slot_count, Turn};
use std::path::Path;
use std::{fs, thread};

// Tổng giờ thực dành cho các test quá giờ của một bài: hết thì các test sau tính là quá giờ, không chạy nữa.
const TLE_BUDGET_MS: u64 = 60_000;

pub fn judge(box_id: usize, job: &Job, pdir: &Path) -> Res {
    let Some((file, compile, run)) = lang(&job.lang) else {
        return sys_err(format!("ngôn ngữ không hỗ trợ: {}", job.lang));
    };
    if job.problem.is_empty() || job.problem.contains(['/', '\\', '.']) {
        return sys_err("mã bài không hợp lệ");
    }
    let tests = list_tests(&pdir.join("tests"));
    if tests.is_empty() {
        return sys_err("Bài chưa có test.");
    }
    let tl = if job.time_limit == 0 { 1000 } else { job.time_limit };
    // JVM khởi động chậm và cần JIT → Java được gấp đôi thời gian (khớp timeFactor ở lib/judge/languages.ts).
    let tl = if job.lang == "java" { tl * 2 } else { tl };
    let ml = if job.memory_limit == 0 { 256 } else { job.memory_limit };

    let checker = match prepare_checker(pdir, box_id) {
        Ok(c) => c,
        Err(e) => return sys_err(format!("checker: {e}")),
    };

    let main = match open_lane(box_id, checker.as_deref()) {
        Ok(l) => l,
        Err(e) => return sys_err(e),
    };
    let mut turn = Turn::default();
    let box_dir = main.root.join("box");
    if let Err(e) = fs::write(box_dir.join(file), &job.code) {
        return sys_err(format!("ghi code: {e}"));
    }

    if let Some(cmd) = compile {
        turn.begin(box_id);
        if let Err(r) = compile_box(&main, cmd) {
            return r;
        }
    }

    let cap_kb = (if job.lang == "java" { ml + JAVA_EXTRA_MB } else { ml }) * 1024;
    let xmx = format!("-Xmx{ml}m");
    let run: Vec<&str> = run.iter().map(|a| if *a == "{XMX}" { xmx.as_str() } else { a }).collect();
    let runner = Runner { job: box_id, problem: &job.problem, tests: &tests, cmd: run, java: job.lang == "java", time_ms: tl, cap_kb };
    let board = Board::new(tests.len(), TLE_BUDGET_MS);
    board.lane(1, |i| runner.run(&main, &mut turn, i));
    let extra = board.extra_lanes(slot_count());
    thread::scope(|s| {
        for k in 1..=extra {
            let (board, runner, checker, box_dir) = (&board, &runner, checker.as_deref(), &box_dir);
            let spawned = thread::Builder::new().spawn_scoped(s, move || {
                let lane = open_lane(box_id + LANE_BOX * k, checker)
                    .and_then(|l| copy_files(box_dir, &l.root.join("box")).map(|()| l).map_err(|e| format!("chép file: {e}")));
                match lane {
                    Ok(l) => {
                        let mut turn = Turn::default();
                        board.lane(usize::MAX, |i| runner.run(&l, &mut turn, i));
                    }
                    Err(e) => eprintln!("box {box_id}: bỏ làn {k}: {e}"), // làn chính vẫn chấm nốt
                }
            });
            if let Err(e) = spawned {
                eprintln!("box {box_id}: bỏ làn {k}: {e}");
            }
        }
        let mut turn = turn; // trả suất trước khi scope chờ các làn phụ
        board.lane(usize::MAX, |i| runner.run(&main, &mut turn, i));
    });
    board.finish(tests.iter().map(|t| t.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
}

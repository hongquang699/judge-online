//! --run: chạy bài, canh giờ, đo và ghi kết quả.

use crate::args::Opts;
use crate::boxdir::box_root;
use crate::cgroup::{cpu_seconds, kill_cgroup, oom_killed, remove_cgroup, setup_cgroup};
use crate::child::child_a;
use crate::outcome::{decide, write_meta, Outcome};
use crate::pipes::{nonblocking, open_std, pipe, read_fd, Drain};
use crate::running::{Running, TICK};
use std::fs;
use std::io::{Error as OsError, Read};
use std::os::fd::{AsRawFd, FromRawFd};
use std::time::Instant;

pub fn run(o: &Opts) -> Result<i32, String> {
    let root = box_root(o.box_id);
    if !root.join("box").is_dir() {
        return Err("box chưa được --init".into());
    }
    // Mở sẵn bằng quyền của worker, ở ngoài nơi bài ghi được; bài chỉ nhận descriptor.
    let mut child_files = vec![open_std(o.stdin.as_deref(), false)?];
    let mut drains = Vec::new();
    for path in [&o.stdout, &o.stderr] {
        let file = open_std(path.as_deref(), true)?;
        if path.is_none() {
            child_files.push(file); // /dev/null
            continue;
        }
        let (r, w) = pipe()?;
        let (r, w) = unsafe { (fs::File::from_raw_fd(r), fs::File::from_raw_fd(w)) };
        nonblocking(r.as_raw_fd())?;
        child_files.push(w);
        drains.push(Drain { pipe: Some(r), file, left: o.fsize_kb * 1024, over: false });
    }
    let fds = [child_files[0].as_raw_fd(), child_files[1].as_raw_fd(), child_files[2].as_raw_fd()];
    let (cg, procs) = setup_cgroup(o)?;
    if unsafe { libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) } != 0 {
        return Err(format!("subreaper: {}", OsError::last_os_error()));
    }
    let (go_r, go_w) = pipe()?; // sandbox → A: bắt đầu
    let (st_r, st_w) = pipe()?; // B → sandbox: "exit N" / "sig N" của bài
    let (er_r, er_w) = pipe()?; // A/B/C → sandbox: lỗi khi dựng sandbox

    let pid = unsafe { libc::fork() };
    if pid < 0 {
        return Err(format!("fork: {}", OsError::last_os_error()));
    }
    if pid == 0 {
        unsafe {
            libc::close(go_w);
            libc::close(st_r);
            libc::close(er_r);
        }
        child_a(o, &root, fds, procs.as_raw_fd(), go_r, st_w, er_w);
    }
    let mut running = Running { cg: &cg, pid, reaped: false };
    drop(child_files); // còn giữ đầu ghi thì pipe không bao giờ EOF
    drop(procs);
    unsafe {
        libc::close(go_r);
        libc::close(st_w);
        libc::close(er_w);
    }

    let pidfd = unsafe { libc::syscall(libc::SYS_pidfd_open, pid, 0) } as i32;
    if pidfd < 0 {
        return Err(format!("pidfd_open: {}", OsError::last_os_error()));
    }
    nonblocking(st_r)?;
    let mut status_pipe = Some(unsafe { fs::File::from_raw_fd(st_r) });
    let mut child_status = Vec::new();
    let start = Instant::now();
    unsafe {
        libc::write(go_w, b"x".as_ptr().cast(), 1);
        libc::close(go_w);
    }

    let mut status = 0;
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    let (mut timed_out, mut output_limit) = (false, false);
    let mut last_check = start;
    let mut buf = [0u8; 65536];
    while !running.reaped || status_pipe.is_some() || drains.iter().any(|d| d.pipe.is_some()) {
        let fd_of = |f: &Option<fs::File>| f.as_ref().map_or(-1, |f| f.as_raw_fd()); // poll bỏ qua fd âm
        let mut polls: Vec<libc::pollfd> = [if running.reaped { -1 } else { pidfd }, fd_of(&status_pipe)]
            .into_iter()
            .chain(drains.iter().map(|d| fd_of(&d.pipe)))
            .map(|fd| libc::pollfd { fd, events: libc::POLLIN, revents: 0 })
            .collect();
        unsafe { libc::poll(polls.as_mut_ptr(), polls.len() as libc::nfds_t, TICK.as_millis() as i32) };

        if let Some(p) = &mut status_pipe {
            match p.read(&mut buf) {
                Ok(0) => status_pipe = None,
                Ok(n) => child_status.extend_from_slice(&buf[..n]),
                Err(_) => {} // chưa có gì; lỗi khác thì hết giờ thực sẽ dừng
            }
        }
        for d in &mut drains {
            d.pump(&mut buf)?;
        }
        if !running.reaped {
            let r = unsafe { libc::wait4(pid, &mut status, libc::WNOHANG, &mut usage) };
            if r < 0 && OsError::last_os_error().raw_os_error() != Some(libc::EINTR) {
                return Err(format!("wait4: {}", OsError::last_os_error()));
            }
            running.reaped = r == pid;
        }
        if last_check.elapsed() >= TICK {
            last_check = Instant::now();
            output_limit |= drains.iter().any(|d| d.over);
            timed_out |= !output_limit && (cpu_seconds(&cg) > o.time || start.elapsed().as_secs_f64() > o.wall_time);
            if timed_out || output_limit {
                running.kill(); // lặp lại mỗi nhịp: C có thể vào cgroup ngay sau lần giết trước
            }
        }
    }
    output_limit |= drains.iter().any(|d| d.over);
    let wall = start.elapsed().as_secs_f64();
    drop(running);
    kill_cgroup(&cg); // dọn tiến trình còn sót (nếu có)
    let cpu = cpu_seconds(&cg);
    let peak_kb = fs::read_to_string(cg.join("memory.peak")).ok().and_then(|s| s.trim().parse::<u64>().ok()).map(|b| b / 1024);
    let outcome = Outcome {
        timed_out: timed_out || (!output_limit && cpu > o.time),
        output_limit,
        oom: oom_killed(&cg),
        child_status: String::from_utf8_lossy(&child_status).into_owned(),
        setup_error: read_fd(er_r),
    };
    remove_cgroup(&cg);

    let (mut meta, code) = decide(&outcome);
    meta.insert(0, ("time", format!("{cpu:.3}")));
    meta.insert(1, ("time-wall", format!("{wall:.3}")));
    meta.insert(2, ("max-rss", usage.ru_maxrss.to_string()));
    meta.insert(3, ("cg-mem", peak_kb.unwrap_or(usage.ru_maxrss as u64).to_string()));
    write_meta(o, &meta);
    let msg = meta.iter().find(|(k, _)| *k == "message").map_or("OK".to_string(), |(_, v)| v.clone());
    eprintln!("{msg} ({cpu:.3} sec cpu, {wall:.3} sec wall)");
    Ok(code)
}

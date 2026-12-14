//! sandbox — chạy code thí sinh cách ly, thay cho isolate. Cần chạy bằng root (container privileged) trên Linux có cgroup v2.
//!
//!   sandbox -b <box> --init                  tạo /var/lib/jsandbox/<box>/ gồm box/ (tmpfs 256 MB, thuộc UID của box) và io/ (chỉ root); in ra đường dẫn
//!   sandbox -b <box> --cleanup               xoá box và cgroup
//!   sandbox -b <box> [tuỳ chọn] --run -- <lệnh...>
//!       --meta=FILE      ghi kết quả dạng key:value (giống isolate: time, time-wall, cg-mem, max-rss, exitcode, exitsig, status, message, killed, cg-oom-killed)
//!       --time=SEC       giới hạn thời gian CPU       --wall-time=SEC  giới hạn thời gian thực (mặc định 3*time+1)
//!       --mem=KB         giới hạn bộ nhớ (cgroup)     --processes=N    số tiến trình/luồng tối đa
//!       --fsize=KB       kích thước file tối đa      --env=K=V        biến môi trường (chỉ những biến được truyền)
//!       --stdin= --stdout= --stderr=  file phía worker (ngoài sandbox), mở sẵn rồi truyền descriptor cho bài
//!       --rw             cho ghi vào /box (chỉ dùng khi biên dịch)   --ro=FILE:TÊN   gắn FILE chỉ đọc thành /box/TÊN
//!
//! Cách ly: namespace mount/PID/network/IPC/UTS; hệ thống file riêng (pivot_root): /usr, /bin, /lib, /box chỉ đọc (/box ghi được nếu --rw),
//! /tmp tmpfs, /dev chỉ có null/zero/random/urandom, /proc riêng, không có /etc; cgroup v2 giới hạn bộ nhớ + số tiến trình
//! và đo CPU; UID riêng cho mỗi box, no_new_privs, rlimit (fsize, cpu, nofile, core);
//! bộ lọc syscall seccomp (xem seccomp.rs) cài ngay trước execve.
//!
//! Cấu trúc tiến trình:  sandbox (đo, giới hạn) → A (unshare) → B (PID 1 của namespace, dựng fs) → C (vào cgroup, hạ quyền, exec bài).
//! Chỉ C ở trong cgroup nên số đo không gồm phần dựng sandbox. A chết thì B chết theo (PDEATHSIG).
//! stdout/stderr của bài là pipe, sandbox ghi ra file: page cache của file không tính vào bộ nhớ của bài.
//! B không chạy bài trực tiếp vì PID 1 bỏ qua tín hiệu mặc định; khi B thoát, kernel giết mọi tiến trình còn lại trong namespace.

mod args;
mod boxdir;
mod cgroup;
mod child;
mod mounts;
mod outcome;
mod pipes;
mod run;
mod running;
mod seccomp;

use args::{parse_args, Action};
use boxdir::{cleanup, init};
use outcome::write_meta;
use run::run;
use std::{env, process};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let o = match parse_args(&args) {
        Ok(o) => o,
        Err(e) => {
            eprintln!("sandbox: {e}");
            process::exit(2);
        }
    };
    let res = match o.action {
        Action::Init => init(&o),
        Action::Cleanup => cleanup(&o),
        Action::Run => run(&o),
        Action::None => unreachable!(),
    };
    match res {
        Ok(code) => process::exit(code),
        Err(e) => {
            eprintln!("sandbox: {e}");
            if o.action == Action::Run {
                write_meta(&o, &[("status", "XX".into()), ("message", e)]);
            }
            process::exit(2);
        }
    }
}

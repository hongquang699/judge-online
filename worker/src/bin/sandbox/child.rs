//! Các tiến trình con A, B, C (chỉ dùng syscall, không trả về).

use crate::args::Opts;
use crate::boxdir::uid_of;
use crate::mounts::{cstr, setup_fs};
use crate::seccomp;
use std::ffi::CString;
use std::io::Error as OsError;
use std::path::Path;
use std::{env, ptr};

fn die(fd: i32, what: &str) -> ! {
    let msg = format!("{what}: {}", OsError::last_os_error());
    unsafe {
        libc::write(fd, msg.as_ptr().cast(), msg.len());
        libc::_exit(127)
    }
}
fn die_msg(fd: i32, msg: &str) -> ! {
    unsafe {
        libc::write(fd, msg.as_ptr().cast(), msg.len());
        libc::_exit(127)
    }
}

/// A: chờ lệnh bắt đầu, tạo namespace mới, sinh B (PID 1 trong namespace) và chờ B.
pub fn child_a(o: &Opts, root: &Path, fds: [i32; 3], cg_fd: i32, go_r: i32, st_w: i32, er_w: i32) -> ! {
    let mut b = [0u8; 1];
    unsafe {
        libc::read(go_r, b.as_mut_ptr().cast(), 1);
        libc::close(go_r);
    }
    let flags = libc::CLONE_NEWNS | libc::CLONE_NEWPID | libc::CLONE_NEWNET | libc::CLONE_NEWIPC | libc::CLONE_NEWUTS;
    if unsafe { libc::unshare(flags) } != 0 {
        die(er_w, "unshare");
    }
    let pid = unsafe { libc::fork() };
    if pid < 0 {
        die(er_w, "fork B");
    }
    if pid == 0 {
        child_b(o, root, fds, cg_fd, st_w, er_w);
    }
    unsafe {
        libc::close(st_w);
        libc::close(er_w);
        let mut s = 0;
        while libc::waitpid(pid, &mut s, 0) < 0 && OsError::last_os_error().raw_os_error() == Some(libc::EINTR) {}
        libc::_exit(0)
    }
}

/// B: PID 1 trong namespace. Dựng hệ thống file riêng, sinh C chạy bài, báo trạng thái thoát của C.
fn child_b(o: &Opts, root: &Path, fds: [i32; 3], cg_fd: i32, st_w: i32, er_w: i32) -> ! {
    // B ở ngoài cgroup nên cgroup.kill không giết được; A bị giết thì B phải chết theo.
    if unsafe { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) } != 0 {
        die(er_w, "pdeathsig");
    }
    if let Err(e) = setup_fs(o, root) {
        die_msg(er_w, &e);
    }
    let pid = unsafe { libc::fork() };
    if pid < 0 {
        die(er_w, "fork C");
    }
    if pid == 0 {
        child_c(o, fds, cg_fd, er_w);
    }
    let mut status = 0;
    loop {
        // PID 1 phải dọn cả tiến trình mồ côi do bài sinh ra.
        let r = unsafe { libc::waitpid(-1, &mut status, 0) };
        if r == pid {
            break;
        }
        if r < 0 && OsError::last_os_error().raw_os_error() != Some(libc::EINTR) {
            die(er_w, "waitpid C");
        }
    }
    let msg = if libc::WIFEXITED(status) {
        format!("exit {}", libc::WEXITSTATUS(status))
    } else if libc::WIFSIGNALED(status) {
        format!("sig {}", libc::WTERMSIG(status))
    } else {
        "exit 0".to_string()
    };
    unsafe {
        libc::write(st_w, msg.as_ptr().cast(), msg.len());
        libc::_exit(0)
    }
}

fn set_limit(res: libc::__rlimit_resource_t, soft: u64, hard: u64, er_w: i32) {
    let rl = libc::rlimit { rlim_cur: soft, rlim_max: hard };
    if unsafe { libc::setrlimit(res, &rl) } != 0 {
        die(er_w, "setrlimit");
    }
}

/// C: vào cgroup, đặt rlimit, hạ quyền xuống UID của box, gắn stdin/stdout/stderr đã mở sẵn rồi exec bài.
fn child_c(o: &Opts, fds: [i32; 3], cg_fd: i32, er_w: i32) -> ! {
    // "0" = tiến trình đang ghi. Từ đây mới tính giờ và bộ nhớ của bài.
    unsafe {
        if libc::write(cg_fd, b"0".as_ptr().cast(), 1) != 1 {
            die(er_w, "vào cgroup");
        }
        libc::close(cg_fd);
    }
    let cpu = o.time.ceil() as u64 + 1; // lưới an toàn; giới hạn chính là cgroup cpu.stat ở tiến trình cha
    set_limit(libc::RLIMIT_CPU, cpu, cpu + 1, er_w);
    set_limit(libc::RLIMIT_FSIZE, o.fsize_kb * 1024, o.fsize_kb * 1024, er_w);
    set_limit(libc::RLIMIT_CORE, 0, 0, er_w);
    set_limit(libc::RLIMIT_NOFILE, 64, 64, er_w);
    set_limit(libc::RLIMIT_STACK, o.mem_kb * 1024, o.mem_kb * 1024, er_w); // stack được dùng tới giới hạn bộ nhớ

    let uid = uid_of(o.box_id);
    unsafe {
        if libc::setgroups(0, ptr::null()) != 0 {
            die(er_w, "setgroups");
        }
        if libc::setresgid(uid, uid, uid) != 0 {
            die(er_w, "setresgid");
        }
        if libc::setresuid(uid, uid, uid) != 0 {
            die(er_w, "setresuid");
        }
        if libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0 {
            die(er_w, "no_new_privs");
        }
    }
    if env::set_current_dir("/box").is_err() {
        die(er_w, "chdir /box");
    }
    for (target, fd) in fds.into_iter().enumerate() {
        if unsafe { libc::dup2(fd, target as i32) } < 0 {
            die(er_w, "dup2");
        }
    }

    let argv: Vec<CString> = o.cmd.iter().map(|s| cstr(s).unwrap_or_else(|e| die_msg(er_w, &e))).collect();
    let envp: Vec<CString> = o.env.iter().map(|s| cstr(s).unwrap_or_else(|e| die_msg(er_w, &e))).collect();
    let mut argv_p: Vec<*const libc::c_char> = argv.iter().map(|s| s.as_ptr()).collect();
    let mut envp_p: Vec<*const libc::c_char> = envp.iter().map(|s| s.as_ptr()).collect();
    argv_p.push(ptr::null());
    envp_p.push(ptr::null());
    // Cài cuối cùng: từ đây chỉ còn execve, và bộ lọc theo bài cùng mọi tiến trình con của nó.
    if let Err(e) = seccomp::install(libc::EPERM as u32) {
        die_msg(er_w, &e);
    }
    unsafe { libc::execve(argv[0].as_ptr(), argv_p.as_ptr(), envp_p.as_ptr()) };
    die(er_w, &format!("exec {}", o.cmd[0]))
}

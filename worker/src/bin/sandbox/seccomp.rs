//! Bộ lọc syscall seccomp (BPF) cho bài thí sinh — dạng denylist.
//!
//! Không dùng allowlist vì trình biên dịch (g++, cc1plus, as, ld) cũng chạy trong sandbox và cần rất nhiều syscall.
//! Thay vào đó chặn những syscall có thể dùng để thoát sandbox, tấn công kernel hoặc ảnh hưởng máy chủ:
//!   - sai kiến trúc (i386 qua int 0x80, x32 ABI): giết tiến trình — cách kinh điển để lách bộ lọc
//!   - mount/namespace/chroot, clone có cờ tạo namespace, ptrace, io_uring (đi vòng qua seccomp), bpf, perf,
//!     userfaultfd, module kernel, kexec, reboot, swap, keyring, chỉnh giờ hệ thống...: trả EPERM
//!   - clone3: trả ENOSYS (không đọc được cờ qua con trỏ) để glibc tự quay về clone, vốn được kiểm tra cờ

use std::io::Error as OsError;

// Hằng số BPF / seccomp (linux/filter.h, linux/seccomp.h, linux/audit.h).
const BPF_LD_W_ABS: u16 = 0x00 | 0x00 | 0x20;
const BPF_JMP_JEQ_K: u16 = 0x05 | 0x10 | 0x00;
const BPF_JMP_JGE_K: u16 = 0x05 | 0x30 | 0x00;
const BPF_JMP_JSET_K: u16 = 0x05 | 0x40 | 0x00;
const BPF_RET_K: u16 = 0x06 | 0x00;
const RET_KILL_PROCESS: u32 = 0x8000_0000;
const RET_ERRNO: u32 = 0x0005_0000;
const RET_ALLOW: u32 = 0x7fff_0000;
const OFF_NR: u32 = 0; // offsetof(struct seccomp_data, nr)
const OFF_ARCH: u32 = 4; // offsetof(struct seccomp_data, arch)
const OFF_ARG0_LO: u32 = 16; // nửa thấp của args[0] (little-endian)
const PR_SET_SECCOMP: libc::c_int = 22;
const SECCOMP_MODE_FILTER: libc::c_ulong = 2;

#[cfg(target_arch = "x86_64")]
const AUDIT_ARCH: u32 = 0xC000_003E;
#[cfg(target_arch = "aarch64")]
const AUDIT_ARCH: u32 = 0xC000_00B7;
#[cfg(target_arch = "x86_64")]
const X32_SYSCALL_BIT: u32 = 0x4000_0000;

const NS_FLAGS: u32 = (libc::CLONE_NEWNS
    | libc::CLONE_NEWCGROUP
    | libc::CLONE_NEWUTS
    | libc::CLONE_NEWIPC
    | libc::CLONE_NEWUSER
    | libc::CLONE_NEWPID
    | libc::CLONE_NEWNET) as u32;

/// Syscall bị chặn (trả `deny_errno`) trên mọi kiến trúc.
fn denied_common() -> Vec<libc::c_long> {
    vec![
        libc::SYS_mount, libc::SYS_umount2, libc::SYS_pivot_root, libc::SYS_chroot,
        libc::SYS_unshare, libc::SYS_setns,
        libc::SYS_open_tree, libc::SYS_move_mount, libc::SYS_fsopen, libc::SYS_fsconfig,
        libc::SYS_fsmount, libc::SYS_fspick, libc::SYS_mount_setattr,
        libc::SYS_ptrace, libc::SYS_process_vm_readv, libc::SYS_process_vm_writev, libc::SYS_pidfd_getfd,
        libc::SYS_io_uring_setup, libc::SYS_io_uring_enter, libc::SYS_io_uring_register,
        libc::SYS_bpf, libc::SYS_perf_event_open, libc::SYS_userfaultfd, libc::SYS_fanotify_init,
        libc::SYS_init_module, libc::SYS_finit_module, libc::SYS_delete_module,
        libc::SYS_kexec_load, libc::SYS_kexec_file_load, libc::SYS_reboot,
        libc::SYS_swapon, libc::SYS_swapoff, libc::SYS_acct, libc::SYS_quotactl, libc::SYS_syslog,
        libc::SYS_keyctl, libc::SYS_add_key, libc::SYS_request_key,
        libc::SYS_open_by_handle_at, libc::SYS_name_to_handle_at, libc::SYS_lookup_dcookie,
        libc::SYS_settimeofday, libc::SYS_clock_settime, libc::SYS_adjtimex, libc::SYS_clock_adjtime,
        libc::SYS_sethostname, libc::SYS_setdomainname, libc::SYS_vhangup,
    ]
}

#[cfg(target_arch = "x86_64")]
fn denied_arch() -> Vec<libc::c_long> {
    vec![libc::SYS_iopl, libc::SYS_ioperm, libc::SYS_uselib]
}
#[cfg(not(target_arch = "x86_64"))]
fn denied_arch() -> Vec<libc::c_long> {
    vec![]
}

fn stmt(code: u16, k: u32) -> libc::sock_filter {
    libc::sock_filter { code, jt: 0, jf: 0, k }
}
fn jump(code: u16, k: u32, jt: u8, jf: u8) -> libc::sock_filter {
    libc::sock_filter { code, jt, jf, k }
}

/// Dựng chương trình BPF. `deny_errno` là errno trả cho syscall bị chặn (EPERM khi chạy thật; test dùng errno khác để phân biệt).
pub fn build_filter(deny_errno: u32) -> Vec<libc::sock_filter> {
    let deny = RET_ERRNO | (deny_errno & 0xffff);
    let mut p = vec![
        // Sai kiến trúc → giết ngay (số syscall của kiến trúc khác không khớp danh sách bên dưới).
        stmt(BPF_LD_W_ABS, OFF_ARCH),
        jump(BPF_JMP_JEQ_K, AUDIT_ARCH, 1, 0),
        stmt(BPF_RET_K, RET_KILL_PROCESS),
        stmt(BPF_LD_W_ABS, OFF_NR),
    ];
    #[cfg(target_arch = "x86_64")]
    p.extend([jump(BPF_JMP_JGE_K, X32_SYSCALL_BIT, 0, 1), stmt(BPF_RET_K, RET_KILL_PROCESS)]);

    p.extend([jump(BPF_JMP_JEQ_K, libc::SYS_clone3 as u32, 0, 1), stmt(BPF_RET_K, RET_ERRNO | libc::ENOSYS as u32)]);
    for nr in denied_common().into_iter().chain(denied_arch()) {
        p.extend([jump(BPF_JMP_JEQ_K, nr as u32, 0, 1), stmt(BPF_RET_K, deny)]);
    }
    // clone(flags, ...): chặn nếu flags có cờ tạo namespace; fork/thread bình thường vẫn chạy.
    p.extend([
        jump(BPF_JMP_JEQ_K, libc::SYS_clone as u32, 0, 3),
        stmt(BPF_LD_W_ABS, OFF_ARG0_LO),
        jump(BPF_JMP_JSET_K, NS_FLAGS, 0, 1),
        stmt(BPF_RET_K, deny),
        stmt(BPF_RET_K, RET_ALLOW),
    ]);
    p
}

/// Cài bộ lọc cho tiến trình hiện tại (và mọi tiến trình con). Cần no_new_privs hoặc CAP_SYS_ADMIN.
pub fn install(deny_errno: u32) -> Result<(), String> {
    let mut prog = build_filter(deny_errno);
    let fprog = libc::sock_fprog { len: prog.len() as u16, filter: prog.as_mut_ptr() };
    let r = unsafe { libc::prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &fprog as *const libc::sock_fprog as libc::c_ulong, 0, 0) };
    if r != 0 {
        return Err(format!("seccomp: {}", OsError::last_os_error()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_fits_kernel_limit_and_jumps_stay_in_range() {
        let p = build_filter(libc::EPERM as u32);
        assert!(p.len() < 4096, "BPF tối đa 4096 lệnh");
        for (i, ins) in p.iter().enumerate() {
            if ins.code & 0x07 == 0x05 {
                assert!(i + 1 + (ins.jt.max(ins.jf) as usize) < p.len(), "lệnh nhảy {i} ra ngoài chương trình");
            }
        }
        assert_eq!(p.last().unwrap().k, RET_ALLOW);
    }

    /// Cài bộ lọc thật trong một tiến trình con (để không ảnh hưởng tiến trình test) rồi thử syscall.
    /// Dùng errno EXDEV cho syscall bị chặn để phân biệt với lỗi do thiếu quyền hay do seccomp của Docker.
    #[test]
    fn blocks_dangerous_syscalls_but_allows_normal_ones() {
        let pid = unsafe { libc::fork() };
        assert!(pid >= 0);
        if pid == 0 {
            let errno = || OsError::last_os_error().raw_os_error().unwrap_or(0);
            let code = unsafe {
                if libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0 || install(libc::EXDEV as u32).is_err() {
                    10
                } else if libc::unshare(libc::CLONE_NEWNS) != -1 || errno() != libc::EXDEV {
                    11
                } else if libc::syscall(libc::SYS_mount, 0, 0, 0, 0, 0) != -1 || errno() != libc::EXDEV {
                    12
                } else if libc::syscall(libc::SYS_clone, libc::CLONE_NEWPID as libc::c_ulong | libc::SIGCHLD as libc::c_ulong, 0, 0, 0, 0) != -1 || errno() != libc::EXDEV {
                    13
                } else if libc::syscall(libc::SYS_clone3, 0, 0) != -1 || errno() != libc::ENOSYS {
                    14
                } else if libc::syscall(libc::SYS_io_uring_setup, 1, 0) != -1 || errno() != libc::EXDEV {
                    15
                } else if libc::getpid() <= 0 {
                    16
                } else {
                    // fork thường vẫn phải chạy được.
                    let c = libc::fork();
                    if c == 0 {
                        libc::_exit(0);
                    }
                    let mut s = 0;
                    if c < 0 || libc::waitpid(c, &mut s, 0) != c || !libc::WIFEXITED(s) { 17 } else { 0 }
                }
            };
            unsafe { libc::_exit(code) };
        }
        let mut status = 0;
        unsafe { libc::waitpid(pid, &mut status, 0) };
        assert!(libc::WIFEXITED(status), "tiến trình test bị giết: {status}");
        assert_eq!(libc::WEXITSTATUS(status), 0, "mã lỗi = bước kiểm tra thất bại");
    }
}

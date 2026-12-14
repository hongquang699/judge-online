//! Giữ bài đang chạy, bảo đảm giết và thu dọn.

use crate::cgroup::kill_cgroup;
use std::io::Error as OsError;
use std::path::Path;
use std::time::Duration;
use std::{ptr, thread};

pub const TICK: Duration = Duration::from_millis(5);

/// Bài đang chạy; ra khỏi hàm giữa chừng thì giết và thu dọn hết.
pub struct Running<'a> {
    pub cg: &'a Path,
    pub pid: i32,
    pub reaped: bool,
}
impl Running<'_> {
    pub fn kill(&self) {
        kill_cgroup(self.cg);
        if !self.reaped {
            unsafe { libc::kill(self.pid, libc::SIGKILL) };
        }
    }
}
impl Drop for Running<'_> {
    /// Giết và thu đến khi không còn con nào: A bị giết trước thì B về tay sandbox (subreaper),
    /// không thu thì thành zombie của worker.
    fn drop(&mut self) {
        loop {
            match unsafe { libc::waitpid(-1, ptr::null_mut(), libc::WNOHANG) } {
                0 => {
                    self.kill();
                    thread::sleep(TICK);
                }
                r if r == self.pid => self.reaped = true,
                r if r < 0 && OsError::last_os_error().raw_os_error() != Some(libc::EINTR) => return, // ECHILD
                _ => {}
            }
        }
    }
}

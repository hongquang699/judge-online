//! stdin/stdout/stderr của bài và các pipe nội bộ.

use std::fs;
use std::io::{Error as OsError, Read, Write};
use std::os::unix::fs::OpenOptionsExt;

pub fn pipe() -> Result<(i32, i32), String> {
    let mut fds = [0; 2];
    if unsafe { libc::pipe2(fds.as_mut_ptr(), libc::O_CLOEXEC) } != 0 {
        return Err(format!("pipe: {}", OsError::last_os_error()));
    }
    Ok((fds[0], fds[1]))
}

pub fn read_fd(fd: i32) -> String {
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        let n = unsafe { libc::read(fd, buf.as_mut_ptr().cast(), buf.len()) };
        if n <= 0 {
            break;
        }
        out.extend_from_slice(&buf[..n as usize]);
    }
    unsafe { libc::close(fd) };
    String::from_utf8_lossy(&out).into_owned()
}

/// Đầu đọc pipe stdout/stderr của bài và file nhận.
pub struct Drain {
    pub pipe: Option<fs::File>,
    pub file: fs::File,
    pub left: u64,
    pub over: bool,
}
impl Drain {
    /// Đọc tối đa 1 MB mỗi lần để không quên kiểm giờ. Quá giới hạn thì vẫn đọc nhưng bỏ.
    pub fn pump(&mut self, buf: &mut [u8]) -> Result<(), String> {
        for _ in 0..16 {
            let Some(p) = &mut self.pipe else { return Ok(()) };
            match p.read(buf) {
                Ok(0) => self.pipe = None,
                Ok(n) => {
                    let k = n.min(self.left as usize);
                    self.file.write_all(&buf[..k]).map_err(|e| format!("ghi output: {e}"))?;
                    self.left -= k as u64;
                    self.over |= n > k;
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => return Ok(()),
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Err(e) => return Err(format!("đọc output: {e}")),
            }
        }
        Ok(())
    }
}

pub fn nonblocking(fd: i32) -> Result<(), String> {
    if unsafe { libc::fcntl(fd, libc::F_SETFL, libc::O_NONBLOCK) } != 0 {
        return Err(format!("fcntl: {}", OsError::last_os_error()));
    }
    Ok(())
}

/// std tự đặt O_CLOEXEC; dup2 ở child_c bỏ cờ đó cho đúng ba descriptor chuẩn.
pub fn open_std(path: Option<&str>, write: bool) -> Result<fs::File, String> {
    let p = path.unwrap_or("/dev/null");
    let mut opt = fs::OpenOptions::new();
    if write {
        opt.write(true).create(true).truncate(true).mode(0o600).custom_flags(libc::O_NOFOLLOW);
    } else {
        opt.read(true);
    }
    opt.open(p).map_err(|e| format!("mở {p}: {e}"))
}

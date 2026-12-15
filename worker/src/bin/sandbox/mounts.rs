//! Dựng hệ thống file riêng cho bài.

use crate::args::Opts;
use std::ffi::CString;
use std::io::Error as OsError;
use std::os::unix::fs::{symlink, OpenOptionsExt};
use std::path::Path;
use std::{env, fs, ptr};

const DEVICES: [&str; 4] = ["null", "zero", "random", "urandom"];

pub fn cstr(s: &str) -> Result<CString, String> {
    CString::new(s).map_err(|_| format!("chuỗi chứa NUL: {s:?}"))
}

pub fn mount(src: Option<&str>, dst: &Path, fstype: Option<&str>, flags: libc::c_ulong, data: Option<&str>) -> Result<(), String> {
    let src_c = src.map(cstr).transpose()?;
    let dst_c = cstr(&dst.to_string_lossy())?;
    let fs_c = fstype.map(cstr).transpose()?;
    let data_c = data.map(cstr).transpose()?;
    let r = unsafe {
        libc::mount(
            src_c.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
            dst_c.as_ptr(),
            fs_c.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
            flags,
            data_c.as_ref().map_or(ptr::null(), |s| s.as_ptr().cast()),
        )
    };
    if r != 0 {
        return Err(format!("mount {} -> {}: {}", src.unwrap_or("-"), dst.display(), OsError::last_os_error()));
    }
    Ok(())
}

fn bind_ro(src: &str, dst: &Path) -> Result<(), String> {
    mount(Some(src), dst, None, libc::MS_BIND | libc::MS_REC, None)?;
    mount(None, dst, None, libc::MS_BIND | libc::MS_REMOUNT | libc::MS_RDONLY | libc::MS_NOSUID, None)
}

pub fn mkdir(p: &Path) -> Result<(), String> {
    fs::create_dir_all(p).map_err(|e| format!("mkdir {}: {e}", p.display()))
}

/// Dựng / mới cho bài: tmpfs chỉ đọc chứa các thư mục được phép, rồi pivot_root vào đó.
pub fn setup_fs(o: &Opts, root: &Path) -> Result<(), String> {
    let r = root.join("root");
    // Không để mount trong sandbox lan ra ngoài (và ngược lại).
    mount(None, Path::new("/"), None, libc::MS_REC | libc::MS_PRIVATE, None)?;
    mount(Some("tmpfs"), &r, Some("tmpfs"), libc::MS_NOSUID, Some("size=1m,mode=755"))?;

    mkdir(&r.join("usr"))?;
    bind_ro("/usr", &r.join("usr"))?;
    // Debian gộp /usr: /bin, /lib... là symlink vào usr/ → tạo lại symlink; nếu là thư mục thật thì bind chỉ đọc.
    for d in ["bin", "sbin", "lib", "lib32", "lib64", "libx32"] {
        let host = Path::new("/").join(d);
        let Ok(md) = fs::symlink_metadata(&host) else { continue };
        if md.file_type().is_symlink() {
            let target = fs::read_link(&host).map_err(|e| format!("readlink {}: {e}", host.display()))?;
            symlink(&target, r.join(d)).map_err(|e| format!("symlink {d}: {e}"))?;
        } else if md.is_dir() {
            mkdir(&r.join(d))?;
            bind_ro(&host.to_string_lossy(), &r.join(d))?;
        }
    }

    mkdir(&r.join("box"))?;
    mount(Some(&root.join("box").to_string_lossy()), &r.join("box"), None, libc::MS_BIND, None)?;
    for (src, name) in &o.ro {
        let dst = r.join("box").join(name);
        let f = fs::OpenOptions::new().write(true).create(true).truncate(false).custom_flags(libc::O_NOFOLLOW).open(&dst);
        f.map_err(|e| format!("tạo {}: {e}", dst.display()))?;
        bind_ro(src, &dst)?;
    }
    let ro = if o.rw { 0 } else { libc::MS_RDONLY };
    mount(None, &r.join("box"), None, libc::MS_BIND | libc::MS_REMOUNT | libc::MS_NOSUID | libc::MS_NODEV | ro, None)?;

    mkdir(&r.join("dev"))?;
    for d in DEVICES {
        let dst = r.join("dev").join(d);
        fs::write(&dst, b"").map_err(|e| format!("tạo {}: {e}", dst.display()))?;
        mount(Some(&format!("/dev/{d}")), &dst, None, libc::MS_BIND, None)?;
    }

    mkdir(&r.join("tmp"))?;
    mount(Some("tmpfs"), &r.join("tmp"), Some("tmpfs"), libc::MS_NOSUID | libc::MS_NODEV, Some("size=64m,mode=1777"))?;

    mkdir(&r.join("proc"))?;
    mount(Some("proc"), &r.join("proc"), Some("proc"), libc::MS_NOSUID | libc::MS_NODEV | libc::MS_NOEXEC, None)?;

    // pivot_root rồi tháo hẳn / cũ: bài không còn đường nào nhìn thấy hệ thống file của worker.
    let old = r.join(".old");
    mkdir(&old)?;
    let (rc, oc) = (cstr(&r.to_string_lossy())?, cstr(&old.to_string_lossy())?);
    if unsafe { libc::syscall(libc::SYS_pivot_root, rc.as_ptr(), oc.as_ptr()) } != 0 {
        return Err(format!("pivot_root: {}", OsError::last_os_error()));
    }
    env::set_current_dir("/").map_err(|e| format!("chdir /: {e}"))?;
    let old_c = cstr("/.old")?;
    if unsafe { libc::umount2(old_c.as_ptr(), libc::MNT_DETACH) } != 0 {
        return Err(format!("umount /.old: {}", OsError::last_os_error()));
    }
    fs::remove_dir("/.old").map_err(|e| format!("rmdir /.old: {e}"))?;
    mount(None, Path::new("/"), None, libc::MS_REMOUNT | libc::MS_RDONLY | libc::MS_NOSUID, None)
}

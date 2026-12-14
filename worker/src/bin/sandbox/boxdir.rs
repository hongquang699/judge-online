//! --init / --cleanup: thư mục, UID của box.

use crate::args::Opts;
use crate::cgroup::{cgroup_dir, kill_cgroup, remove_cgroup};
use crate::mounts::{cstr, mkdir, mount};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

const ROOT_DIR: &str = "/var/lib/jsandbox";
const FIRST_UID: u32 = 100_000;

pub fn box_root(b: u32) -> PathBuf {
    Path::new(ROOT_DIR).join(b.to_string())
}

pub fn uid_of(b: u32) -> u32 {
    FIRST_UID + b
}

pub fn init(o: &Opts) -> Result<i32, String> {
    let root = box_root(o.box_id);
    remove_box(&root);
    let (bx, io) = (root.join("box"), root.join("io"));
    for d in [&bx, &io, &root.join("root")] {
        mkdir(d)?;
    }
    fs::set_permissions(&io, fs::Permissions::from_mode(0o700)).map_err(|e| format!("chmod io: {e}"))?;
    let uid = uid_of(o.box_id);
    let data = format!("size=256m,mode=755,uid={uid},gid={uid}");
    mount(Some("tmpfs"), &bx, Some("tmpfs"), libc::MS_NOSUID | libc::MS_NODEV, Some(&data))?;
    println!("{}", root.display());
    Ok(0)
}

pub fn cleanup(o: &Opts) -> Result<i32, String> {
    let cg = cgroup_dir(o.box_id);
    if cg.exists() {
        kill_cgroup(&cg);
        remove_cgroup(&cg);
    }
    remove_box(&box_root(o.box_id));
    Ok(0)
}

/// Tháo tmpfs /box (kể cả khi bị gắn chồng do lần trước dừng đột ngột) rồi xoá thư mục của box.
fn remove_box(root: &Path) {
    if let Ok(bx) = cstr(&root.join("box").to_string_lossy()) {
        while unsafe { libc::umount2(bx.as_ptr(), libc::MNT_DETACH) } == 0 {}
    }
    let _ = fs::remove_dir_all(root);
}

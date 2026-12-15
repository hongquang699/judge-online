//! Làn chấm: mỗi làn có box riêng (và box của checker nếu đề có checker).

use crate::checker::Checker;
use crate::sandbox::{init_box, BoxGuard};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

const CHECKER_BOX: usize = 1000; // box của checker = box bài + 1000
pub const LANE_BOX: usize = 2000; // box của làn k = box bài + 2000 × k

/// Box của một làn; tự dọn khi bỏ.
pub struct Lane {
    pub b: String,
    pub root: PathBuf,
    pub checker: Option<Checker>,
    _guards: Vec<BoxGuard>,
}

pub fn open_lane(box_id: usize, checker_bin: Option<&str>) -> Result<Lane, String> {
    let b = box_id.to_string();
    let mut guards = vec![BoxGuard(b.clone())];
    let root = init_box(&b)?;
    let checker = match checker_bin {
        None => None,
        Some(bin) => {
            let box_id = (box_id + CHECKER_BOX).to_string();
            guards.push(BoxGuard(box_id.clone()));
            let root = init_box(&box_id).map_err(|e| format!("checker: {e}"))?;
            Some(Checker { bin: bin.into(), box_id, root })
        }
    };
    Ok(Lane { b, root, checker, _guards: guards })
}

/// Chép file đã biên dịch sang box của làn khác: chỉ file thường (không theo symlink), cho UID khác đọc và chạy được.
pub fn copy_files(from: &Path, to: &Path) -> std::io::Result<()> {
    for e in fs::read_dir(from)? {
        let e = e?;
        if e.file_type()?.is_file() {
            let dst = to.join(e.file_name());
            fs::copy(e.path(), &dst)?;
            fs::set_permissions(&dst, fs::Permissions::from_mode(0o755))?;
        }
    }
    Ok(())
}

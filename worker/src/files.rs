//! Đọc, chép file test và output.

use std::fs;
use std::io::Read;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

pub const OUTPUT_MAX: u64 = (64 << 20) + 1; // hơn giới hạn --fsize 1 byte
pub const MSG_MAX: u64 = 64 << 10;

/// Đường dẫn không đuôi của các test (…/tests/1, …/tests/2), sắp theo số.
pub fn list_tests(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<(u64, PathBuf)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            (p.extension()? == "in").then(|| {
                let stem = p.file_stem().unwrap().to_string_lossy().to_string();
                (stem.parse().unwrap_or(u64::MAX), p.with_extension(""))
            })
        })
        .collect();
    v.sort();
    v.into_iter().map(|(_, p)| p).collect()
}

pub fn with_ext(p: &Path, ext: &str) -> PathBuf {
    PathBuf::from(format!("{}.{ext}", p.display()))
}

/// File thường trong dir có tên khớp name, không phân biệt hoa thường (Themis chạy trên Windows).
pub fn find_named(dir: &Path, name: &str) -> Option<PathBuf> {
    fs::read_dir(dir).ok()?.flatten()
        .find(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(name) && e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
}

pub fn remove_named(dir: &Path, name: &str) -> std::io::Result<()> {
    while let Some(p) = find_named(dir, name) {
        fs::remove_file(p)?;
    }
    Ok(())
}

/// Chép test vào io/ (chỉ root đọc ghi) trước khi bấm giờ: đọc thẳng từ /problems có thể rất chậm (bind mount, đĩa mạng).
pub fn copy_private(src: &Path, dst: &Path) -> std::io::Result<u64> {
    let mut to = fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(dst)?;
    std::io::copy(&mut fs::File::open(src)?, &mut to)
}

/// Đọc tối đa max byte; byte không phải UTF-8 thành ký tự thay thế, file thiếu thành chuỗi rỗng.
pub fn read_limited(path: &Path, max: u64) -> String {
    let mut buf = Vec::new();
    if let Ok(f) = fs::File::open(path) {
        f.take(max).read_to_end(&mut buf).ok();
    }
    String::from_utf8_lossy(&buf).into_owned()
}

pub fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    #[test]
    fn tests_sorted_numerically() {
        let dir = env::temp_dir().join("jw-list");
        fs::create_dir_all(&dir).unwrap();
        for n in ["10", "2", "1"] {
            fs::write(dir.join(format!("{n}.in")), "").unwrap();
        }
        let names: Vec<_> = list_tests(&dir).iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect();
        assert_eq!(names, ["1", "2", "10"]);
    }

    #[test]
    fn read_limited_caps_and_tolerates() {
        let f = env::temp_dir().join("jw-limited.txt");
        fs::write(&f, b"0123456789").unwrap();
        assert_eq!(read_limited(&f, 4), "0123");
        fs::write(&f, [b'a', 0xff]).unwrap();
        assert_eq!(read_limited(&f, 10), format!("a{}", char::REPLACEMENT_CHARACTER));
        assert_eq!(read_limited(Path::new("/khong-co"), 10), "");
    }
}

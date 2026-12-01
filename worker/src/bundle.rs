//! Gói đề do web đóng (lib/judge/bundle.ts), lưu đệm trên đĩa theo phiên bản.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

/// Redis không còn gói: bỏ job, web sẽ gửi lại kèm gói.
pub const MISSING: &str = "không còn gói đề";
/// Lỗi ghi đĩa của máy này: để máy khác chấm.
pub const DISK: &str = "đĩa: ";
pub const CACHE_DIR: &str = "/var/lib/jproblems";
const KEEP_OLD: Duration = Duration::from_secs(3600); // phiên bản cũ có thể còn bài đang chấm
static LOCK: Mutex<()> = Mutex::new(());

/// Mã bài và phiên bản hợp lệ (nằm trong tên khóa và đường dẫn).
pub fn valid(problem: &str, rev: &str) -> bool {
    let ok = |s: &str, f: fn(char) -> bool| !s.is_empty() && s.len() <= 64 && s.chars().all(f);
    ok(problem, |c| c.is_ascii_alphanumeric() || c == '_' || c == '-') && ok(rev, |c| c.is_ascii_hexdigit())
}

pub fn key(problem: &str, rev: &str) -> String {
    format!("judge:problem:{problem}:{rev}")
}

/// Thư mục đề đúng phiên bản; tải bằng `fetch` nếu chưa có. Err là lỗi của Redis (bài được giao lại), Ok(Err) là lỗi của gói.
pub fn dir<E>(root: &Path, problem: &str, rev: &str, fetch: impl FnOnce() -> Result<Option<Vec<u8>>, E>) -> Result<Result<PathBuf, String>, E> {
    if !valid(problem, rev) {
        return Ok(Err("mã bài không hợp lệ".into()));
    }
    let path = root.join(format!("{problem}@{rev}"));
    let _lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if path.is_dir() {
        fs::File::open(&path).and_then(|f| f.set_modified(SystemTime::now())).ok(); // drop_old tính theo lần dùng cuối
        return Ok(Ok(path));
    }
    let Some(data) = fetch()? else { return Ok(Err(MISSING.into())) };
    let tmp = root.join("dang-tai");
    let r = fs::remove_dir_all(&tmp)
        .or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) })
        .map_err(disk)
        .and_then(|()| unpack(&data, &tmp))
        .and_then(|()| fs::rename(&tmp, &path).map_err(disk));
    if r.is_ok() {
        drop_old(root, problem, &path);
    }
    Ok(r.map(|()| path).map_err(|e| if e.starts_with(DISK) { e } else { format!("gói đề: {e}") }))
}

fn disk(e: std::io::Error) -> String {
    format!("{DISK}{e}")
}

fn drop_old(root: &Path, problem: &str, keep: &Path) {
    let prefix = format!("{problem}@");
    for e in fs::read_dir(root).into_iter().flatten().flatten() {
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d > KEEP_OLD);
        if old && e.path() != keep && e.file_name().to_string_lossy().starts_with(&prefix) {
            fs::remove_dir_all(e.path()).ok();
        }
    }
}

fn name_ok(name: &str) -> bool {
    let test = |s: &str| {
        s.rsplit_once('.').is_some_and(|(stem, ext)| {
            matches!(ext, "in" | "out") && !stem.is_empty() && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        })
    };
    name == "checker.cpp" || name.strip_prefix("tests/").is_some_and(test)
}

fn unpack(data: &[u8], dir: &Path) -> Result<(), String> {
    let mut rest = data.strip_prefix(b"JB1\n").ok_or("sai định dạng")?;
    let mut take = |n: usize| -> Result<&[u8], String> {
        if rest.len() < n {
            return Err("bị cụt".into());
        }
        let (a, b) = rest.split_at(n);
        rest = b;
        Ok(a)
    };
    let mut files = Vec::new();
    loop {
        let len = match take(4) {
            Ok(b) => u32::from_le_bytes(b.try_into().unwrap()) as usize,
            Err(_) => break,
        };
        let name = std::str::from_utf8(take(len)?).map_err(|_| "tên file hỏng")?;
        if !name_ok(name) {
            return Err(format!("tên file không hợp lệ: {name:?}"));
        }
        let size = u32::from_le_bytes(take(4)?.try_into().unwrap()) as usize;
        files.push((name, take(size)?));
    }
    if !rest.is_empty() {
        return Err("bị cụt".into());
    }
    fs::create_dir_all(dir.join("tests")).map_err(disk)?;
    for (name, bytes) in files {
        fs::write(dir.join(name), bytes).map_err(disk)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pack(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut v = b"JB1\n".to_vec();
        for (n, d) in files {
            v.extend((n.len() as u32).to_le_bytes());
            v.extend(n.as_bytes());
            v.extend((d.len() as u32).to_le_bytes());
            v.extend(*d);
        }
        v
    }
    fn root(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("jbundle-{name}"));
        fs::remove_dir_all(&d).ok();
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn unpacks_once_per_revision() {
        let r = root("ok");
        let big = vec![b'7'; 5 << 20];
        let data = pack(&[("checker.cpp", b"int main(){}"), ("tests/1.in", b""), ("tests/1.out", &big)]);
        let d = dir::<()>(&r, "sum", "ab12", || Ok(Some(data.clone()))).unwrap().unwrap();
        assert_eq!(fs::read(d.join("tests/1.out")).unwrap(), big);
        assert_eq!(fs::read(d.join("tests/1.in")).unwrap(), b"");
        assert_eq!(dir::<()>(&r, "sum", "ab12", || panic!("đã có, không tải lại")).unwrap().unwrap(), d);
        assert_ne!(dir::<()>(&r, "sum", "cd34", || Ok(Some(pack(&[])))).unwrap().unwrap(), d);
        assert_eq!(dir(&r, "sum", "ef56", || Err("redis")).unwrap_err(), "redis");
        assert_eq!(dir::<()>(&r, "sum", "ef56", || Ok(None)).unwrap().unwrap_err(), MISSING);
        // Bản cũ vừa dùng thì không bị xóa khi có bản mới.
        let hour = SystemTime::now() - KEEP_OLD * 2;
        fs::File::open(&d).unwrap().set_modified(hour).unwrap();
        fs::File::open(r.join("sum@cd34")).unwrap().set_modified(hour).unwrap();
        dir::<()>(&r, "sum", "ab12", || panic!()).unwrap().unwrap();
        dir::<()>(&r, "sum", "aaaa", || Ok(Some(pack(&[])))).unwrap().unwrap();
        assert!(d.is_dir() && !r.join("sum@cd34").exists());
    }

    #[test]
    fn rejects_bad_bundles() {
        let r = root("bad");
        let good = pack(&[("tests/1.in", b"abc")]);
        for (why, data) in [("rỗng", vec![]), ("lạ", b"PK".to_vec()), ("cụt nội dung", good[..good.len() - 1].to_vec()), ("cụt độ dài", [&good[..], &[1, 2]].concat()), ("quá dài", [b"JB1\n".to_vec(), vec![255; 4]].concat())] {
            assert!(dir::<()>(&r, "sum", "ab", || Ok(Some(data))).unwrap().is_err(), "{why}");
        }
        for name in ["../x", "tests/../x.in", "/etc/x", "tests/a/b.in", "tests/.in", "tests/1.sh", "checker.h", "", "tests/a\\b.in"] {
            assert!(dir::<()>(&r, "sum", "ab", || Ok(Some(pack(&[(name, b"x")])))).unwrap().is_err(), "{name}");
        }
        for (p, v) in [("../a", "ab"), ("a", "../x"), ("a", ""), ("", "ab"), ("a/b", "ab"), ("a", "xyz")] {
            assert!(dir::<()>(&r, p, v, || panic!("không được tải")).unwrap().is_err(), "{p} {v}");
        }
        assert!(!r.join("sum@ab").exists());
    }
}

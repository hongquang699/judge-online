//! Thông tin máy chấm: tên, phiên bản, máy phụ, tốc độ CPU.

use crate::settings::env_or;
use std::fs;
use std::sync::OnceLock;
use std::time::Instant;

pub fn machine() -> &'static str {
    static NAME: OnceLock<String> = OnceLock::new();
    NAME.get_or_init(|| {
        let host = || fs::read_to_string("/etc/hostname").unwrap_or_default();
        let name: String = env_or("MACHINE", host().trim()).chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).take(40).collect();
        if name.is_empty() { "may".into() } else { name }
    })
}

/// Phiên bản worker và trình biên dịch, ghi lúc dựng image.
pub fn version() -> &'static str {
    static V: OnceLock<String> = OnceLock::new();
    V.get_or_init(|| fs::read_to_string("/etc/judge-version").unwrap_or_default().trim().to_string())
}

pub fn helper() -> bool {
    !env_or("HELPER", "").is_empty()
}

/// Tốc độ CPU một luồng (số lớn là nhanh), chỉ để so các máy với nhau.
pub fn speed() -> u64 {
    let run = || {
        let start = Instant::now();
        let mut x = 1u64;
        for i in 0..30_000_000u64 {
            x = std::hint::black_box(x.wrapping_mul(6364136223846793005).wrapping_add(i) ^ (x >> 29));
        }
        std::hint::black_box(x);
        start.elapsed().as_micros() as u64
    };
    1_000_000_000 / (0..5).map(|_| run()).min().unwrap_or(1).max(1)
}

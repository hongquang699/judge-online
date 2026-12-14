//! Cấu hình lấy từ biến môi trường.

use std::env;

pub fn env_or(k: &str, def: &str) -> String {
    env::var(k).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| def.to_string())
}

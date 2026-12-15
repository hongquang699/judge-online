//! Dữ liệu trao đổi với web: job nhận vào và kết quả trả về (hợp đồng ở đầu main.rs).

use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: i64,
    pub problem: String,
    pub lang: String,
    pub code: String,
    #[serde(default)]
    pub time_limit: u64, // ms
    #[serde(default)]
    pub memory_limit: u64, // MB
    #[serde(default)]
    pub run: i64,
    #[serde(default)]
    pub rev: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Res {
    pub id: i64,
    pub run: i64,
    pub rev: String,
    pub machine: String,
    pub verdict: String,
    pub detail: String,
    pub time_ms: u64,
    pub memory_kb: u64,
    pub tests: Vec<TestRes>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TestRes {
    pub name: String,
    pub verdict: String,
    pub time_ms: u64,
    pub memory_kb: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_json_matches_web() {
        let j: Job = serde_json::from_str(r#"{"id":1,"problem":"aplusb","lang":"cpp","code":"x","timeLimit":1000,"memoryLimit":256}"#).unwrap();
        assert_eq!((j.time_limit, j.memory_limit, j.run), (1000, 256, 0));
        let r = serde_json::to_string(&Res { id: 1, verdict: "Đúng".into(), time_ms: 5, ..Default::default() }).unwrap();
        assert!(r.contains("\"timeMs\":5") && r.contains("\"memoryKb\":0"));
    }
}

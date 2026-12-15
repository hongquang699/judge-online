//! Lệnh biên dịch và chạy từng ngôn ngữ. worker/Dockerfile và tests/docker/worker.e2e.ts đọc cờ từ file này:
//! mỗi lệnh giữ trên một dòng, dạng `const TÊN: &[&str] = &[...];`.

pub const JAVA_EXTRA_MB: u64 = 128; // phần JVM ngoài heap, gồm cả stack 64 MB

const CPP_COMPILE: &[&str] = &["/usr/bin/g++", "-O2", "-std=c++17", "-o", "main", "main.cpp"];
const CPP_RUN: &[&str] = &["./main"];
const C_COMPILE: &[&str] = &["/usr/bin/gcc", "-O2", "-std=c11", "-o", "main", "main.c", "-lm"];
// -n: bỏ /etc/fpc.cfg nên tự chỉ đường dẫn unit; -XS: liên kết tĩnh.
const PAS_COMPILE: &[&str] = &["/usr/local/fpc/ppcx64", "-n", "-O2", "-XS", "-Fu/usr/local/fpc/units/x86_64-linux/*", "-omain", "main.pas"];
const PY_RUN: &[&str] = &["/usr/bin/python3", "main.py"];
// JVM trong sandbox không thấy cgroup (không mount /sys) → tự đặt heap; {XMX} được thay bằng giới hạn bộ nhớ của đề.
const JAVA_COMPILE: &[&str] = &["/usr/local/jdk/bin/javac", "-J-Xmx256m", "-J-XX:+UseSerialGC", "-J-XX:-UsePerfData", "-J-XX:SharedArchiveFile=/usr/local/jdk/lib/javac.jsa", "-J-XX:TieredStopAtLevel=1", "-encoding", "UTF-8", "Main.java"];
const JAVA_RUN: &[&str] = &["/usr/local/jdk/bin/java", "{XMX}", "-Xss64m", "-XX:+UseSerialGC", "-XX:-UsePerfData", "-cp", ".", "Main"];

/// (tên file, lệnh biên dịch nếu có, lệnh chạy)
pub fn lang(name: &str) -> Option<(&'static str, Option<&'static [&'static str]>, &'static [&'static str])> {
    match name {
        "cpp" => Some(("main.cpp", Some(CPP_COMPILE), CPP_RUN)),
        "c" => Some(("main.c", Some(C_COMPILE), CPP_RUN)),
        "pas" => Some(("main.pas", Some(PAS_COMPILE), CPP_RUN)),
        "py" => Some(("main.py", None, PY_RUN)),
        "java" => Some(("Main.java", Some(JAVA_COMPILE), JAVA_RUN)),
        _ => None,
    }
}

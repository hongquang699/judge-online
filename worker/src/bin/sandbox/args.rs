//! Đọc tham số dòng lệnh.

#[derive(Debug, Default, PartialEq, Clone, Copy)]
pub enum Action {
    #[default]
    None,
    Init,
    Cleanup,
    Run,
}

#[derive(Debug, Default)]
pub struct Opts {
    pub box_id: u32,
    pub action: Action,
    pub meta: Option<String>,
    pub time: f64,
    pub wall_time: f64,
    pub mem_kb: u64,
    pub processes: u64,
    pub fsize_kb: u64,
    pub rw: bool,
    pub ro: Vec<(String, String)>,
    pub env: Vec<String>,
    pub stdin: Option<String>,
    pub stdout: Option<String>,
    pub stderr: Option<String>,
    pub cmd: Vec<String>,
}

pub fn parse_args(args: &[String]) -> Result<Opts, String> {
    let mut o = Opts { time: 1.0, mem_kb: 256 * 1024, processes: 1, fsize_kb: 65536, ..Default::default() };
    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        match a {
            "--" => {
                o.cmd = args[i + 1..].to_vec();
                break;
            }
            "--init" => o.action = Action::Init,
            "--cleanup" => o.action = Action::Cleanup,
            "--run" => o.action = Action::Run,
            "--rw" => o.rw = true,
            "-b" => {
                i += 1;
                let v = args.get(i).ok_or_else(|| "-b cần số box".to_string())?;
                o.box_id = v.parse().map_err(|_| format!("box không hợp lệ: {v}"))?;
            }
            _ => {
                let (k, v) = a.split_once('=').ok_or_else(|| format!("tham số lạ: {a}"))?;
                let num = || v.parse::<f64>().ok().filter(|x| x.is_finite() && *x >= 0.0).ok_or_else(|| format!("giá trị không hợp lệ: {a}"));
                match k {
                    "--meta" => o.meta = Some(v.into()),
                    "--time" => o.time = num()?,
                    "--wall-time" => o.wall_time = num()?,
                    "--mem" => o.mem_kb = num()? as u64,
                    "--processes" => o.processes = num()? as u64,
                    "--fsize" => o.fsize_kb = num()? as u64,
                    "--env" => o.env.push(v.into()),
                    "--ro" => {
                        let (src, name) = v.rsplit_once(':').ok_or_else(|| format!("giá trị không hợp lệ: {a}"))?;
                        if !src.starts_with('/') || matches!(name, "" | "." | "..") || name.contains('/') {
                            return Err(format!("giá trị không hợp lệ: {a}"));
                        }
                        o.ro.push((src.into(), name.into()));
                    }
                    "--stdin" => o.stdin = Some(v.into()),
                    "--stdout" => o.stdout = Some(v.into()),
                    "--stderr" => o.stderr = Some(v.into()),
                    _ => return Err(format!("tham số lạ: {a}")),
                }
            }
        }
        i += 1;
    }
    if o.box_id > 9999 {
        return Err("box phải ≤ 9999".into());
    }
    if o.action == Action::None {
        return Err("cần --init, --cleanup hoặc --run".into());
    }
    if o.action == Action::Run && o.cmd.is_empty() {
        return Err("thiếu lệnh sau --".into());
    }
    if o.mem_kb == 0 || o.processes == 0 {
        return Err("--mem và --processes phải > 0".into());
    }
    if o.wall_time <= 0.0 {
        o.wall_time = o.time * 3.0 + 1.0;
    }
    Ok(o)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(s: &str) -> Vec<String> {
        s.split_whitespace().map(String::from).collect()
    }

    #[test]
    fn parses_run_options() {
        let o = parse_args(&args("-b 3 --meta=/tmp/m --time=1.5 --mem=65536 --processes=4 --fsize=100 --env=PATH=/usr/bin --stdin=in.txt --stdout=out.txt --run -- ./main arg")).unwrap();
        assert_eq!(o.box_id, 3);
        assert_eq!(o.action, Action::Run);
        assert_eq!((o.time, o.wall_time, o.mem_kb, o.processes, o.fsize_kb), (1.5, 5.5, 65536, 4, 100));
        assert_eq!(o.env, ["PATH=/usr/bin"]);
        assert_eq!(o.cmd, ["./main", "arg"]);
    }

    #[test]
    fn rejects_bad_args() {
        assert!(parse_args(&args("-b 1")).is_err()); // thiếu hành động
        assert!(parse_args(&args("-b 1 --run")).is_err()); // thiếu lệnh
        assert!(parse_args(&args("-b x --init")).is_err());
        assert!(parse_args(&args("--time=-1 --init")).is_err());
        assert!(parse_args(&args("--bogus --init")).is_err());
    }

    #[test]
    fn parses_rw_and_ro() {
        let o = parse_args(&args("-b 1 --rw --ro=/problems/a/tests/1.in:in --run -- ./main")).unwrap();
        assert!(o.rw);
        assert_eq!(o.ro, [("/problems/a/tests/1.in".to_string(), "in".to_string())]);
        assert!(!parse_args(&args("-b 1 --run -- ./main")).unwrap().rw);
        for bad in ["--ro=/a", "--ro=/a:", "--ro=/a:..", "--ro=/a:x/y", "--ro=rel:x"] {
            assert!(parse_args(&args(&format!("-b 1 {bad} --run -- ./main"))).is_err(), "{bad}");
        }
    }
}

// Benchmark: sandbox này với isolate (phần A) và cả quy trình chấm của worker với DMOJ (phần B). Chạy: npm run bench
// Cần Docker; dùng project riêng judgebench, không đụng data/ và hàng đợi thật.
import assert from 'node:assert/strict';
import { execFileSync, type ExecFileSyncOptions } from 'node:child_process';
import fs from 'node:fs';
import { createClient } from 'redis';

// Trung vị và p95 (hạng gần nhất).
export function stats(xs: number[]): { median: number; p95: number } {
  const s = [...xs].sort((a, b) => a - b), n = s.length;
  return { median: n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2, p95: s[Math.ceil(n * 95 / 100) - 1] };
}
assert.deepEqual(stats([1, 2, 3, 4]), { median: 2.5, p95: 4 });

const SLEEP = 'máy ngủ hoặc quá tải, bỏ kết quả';
const MAX_MS = 30_000; // một bài chấm quá lâu → máy ngủ hoặc quá tải
const JOBS = 'judge:jobs', RESULTS = 'judge:results:v2';
const LANGS = [['cpp', 'CPP17', 'C++17'], ['py', 'PY3', 'Python 3'], ['java', 'JAVA', 'Java']] as const;
const dc = (args: string[], o: ExecFileSyncOptions = {}) =>
  execFileSync('docker', ['compose', '-p', 'judgebench', '-f', 'tests/bench/compose.yml', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...o }) as string;
const inBench = (cmd: string) => {
  try { return dc(['exec', '-T', 'bench', 'bash', '-c', cmd]).trim() || 'không rõ'; } catch { return 'không rõ'; }
};

// ---------- Phần A: sandbox với isolate ----------

function partA() {
  const rows = dc(['exec', '-T', 'bench', 'bash', '/bench/sandbox.sh'], { timeout: 900_000 }).trim().split('\n').map(l => l.split(' '));
  assert.ok(rows.every(r => r.length === 5), 'dòng đo sandbox sai dạng');
  const col = (who: string, prog: string, c: number, k = 1) => {
    const xs = rows.filter(r => r[0] === who && r[1] === prog).map(r => Number(r[c]) * k);
    assert.equal(xs.length, prog === 'nop' ? 200 : 5, `${who} ${prog}: thiếu mẫu`);
    return xs;
  };
  return ['ours', 'isolate'].map(who => {
    const wall = stats(col(who, 'nop', 2, 1 / 1000));
    const mem = (p: string) => stats(col(who, 'mem-' + p, 4)).median;
    return [who === 'ours' ? 'sandbox này' : 'isolate 2.7', f(wall.median), f(wall.p95), f(stats(col(who, 'nop', 3, 1000)).median), f(mem('nop')), f(mem('out60')), f(mem('mem50'))];
  });
}

// ---------- Phần B: worker qua Redis ----------

type Res = { id: number; verdict: string; detail: string };
type Reply = { messages: { id: string; message: { data: string } }[] }[] | null;
const redis = createClient({ url: 'redis://127.0.0.1:6391' });
redis.on('error', () => {});
let lastId = '0';
let nextId = 1_000_000;
let tagN = 0;
const code = (lang: string) => { // bài cộng hai số; chú thích khác nhau mỗi bài
  const c = `${Date.now()}-${tagN++}`;
  if (lang === 'py') return `a, b = map(int, input().split())\nprint(a + b)\n# ${c}`;
  if (lang === 'cpp') return `#include<bits/stdc++.h>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}\n// ${c}`;
  return `import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);System.out.println(s.nextLong()+s.nextLong());}}\n// ${c}`;
};
const job = (lang: string, src = code(lang)) => {
  const id = nextId++;
  return { id, data: JSON.stringify({ id, problem: 'sum', lang, code: src, timeLimit: 2000, memoryLimit: 256 }) };
};

// Chờ verdict cuối của các bài; mỗi bài phải "Đúng", và không bài nào được để quá MAX_MS kể từ bài trước.
async function finals(ids: number[]) {
  const left = new Set(ids);
  for (let last = Date.now(); left.size; ) {
    const r = (await redis.xRead({ key: RESULTS, id: lastId }, { COUNT: 100, BLOCK: 1000 })) as Reply;
    for (const m of r?.[0]?.messages ?? []) {
      lastId = m.id;
      const res = JSON.parse(m.message.data) as Res;
      if (!left.has(res.id) || res.verdict === 'Đang chấm') continue;
      assert.equal(res.verdict, 'Đúng', `bài ${res.id}: ${res.detail}`);
      left.delete(res.id);
      last = Date.now();
    }
    if (Date.now() - last > MAX_MS) throw new Error(SLEEP);
  }
}

async function timed(n: number, make: () => ReturnType<typeof job>) { // bỏ lần đầu
  const ms: number[] = [];
  for (let i = 0; i <= n; i++) {
    const j = make();
    const t0 = performance.now();
    await redis.xAdd(JOBS, '*', { data: j.data });
    await finals([j.id]);
    ms.push(performance.now() - t0);
  }
  return ms.slice(1);
}

// Mỗi test ngủ 0,3 giây: cho thấy số test chạy song song mà không phụ thuộc xung CPU.
const slow = () => job('py', `import time\na, b = map(int, input().split())\ntime.sleep(0.3)\nprint(a + b)\n# ${tagN++}`);

async function worker(lang: string) {
  const ms = await timed(30, () => job(lang));
  const jobs = Array.from({ length: 30 }, () => job(lang));
  const t0 = performance.now();
  await Promise.all(jobs.map(j => redis.xAdd(JOBS, '*', { data: j.data })));
  await finals(jobs.map(j => j.id));
  return { ms, perSec: 30 / ((performance.now() - t0) / 1000) };
}

function dmoj(lang: string): number[] {
  try {
    const out = dc(['exec', '-T', '--user', 'judge', '-e', 'PYTHONUNBUFFERED=1', '-e', 'HOME=/home/judge', 'bench', 'python3', '/bench/dmoj.py', lang, '31'],
      { timeout: 1_800_000, stdio: ['ignore', 'pipe', 'pipe'] });
    const j = JSON.parse(out.trim().split('\n').pop()!) as { ms: number[]; ac: boolean };
    assert.ok(j.ac && j.ms.length === 30, 'DMOJ trả thiếu bài');
    return j.ms;
  } catch (e) {
    const err = e as { status?: number; stderr?: string; message: string };
    if (err.status === 3) throw new Error(SLEEP);
    throw new Error((err.stderr ?? err.message).trim().split('\n').pop() || err.message);
  }
}

// ---------- Báo cáo ----------

function f(x: number) {
  assert.ok(Number.isFinite(x), 'NaN trong số đo');
  return x.toFixed(2);
}
const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => '---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n');

async function main() {
  try {
    execFileSync('docker', ['build', '-t', 'judgebench-worker', './worker'], { stdio: 'inherit' }); // đo đúng mã hiện tại
    dc(['up', '-d', '--build']);
    const a = partA();

    await redis.connect();
    for (const end = Date.now() + 60_000; ; await new Promise(ok => setTimeout(ok, 500))) { // chờ worker tạo group
      if (await redis.xInfoGroups(JOBS).then(g => g.length > 0, () => false)) break;
      assert.ok(Date.now() < end, 'worker không lên');
    }
    lastId = (await redis.xRevRange(RESULTS, '+', '-', { COUNT: 1 }))[0]?.id ?? '0';
    const w: Record<string, Awaited<ReturnType<typeof worker>>> = {};
    for (const [lang] of LANGS) w[lang] = await worker(lang);

    const slowMs = stats(await timed(5, slow)).median;

    // DMOJ chạy sau khi worker xong hẳn, không chạy cùng lúc.
    const d: Record<string, number[]> = {};
    let dmojErr = '';
    for (const [lang, name] of LANGS.map(l => [l[0], l[1]])) {
      if (dmojErr) break;
      try { d[lang] = dmoj(name); } catch (e) { if ((e as Error).message === SLEEP) throw e; dmojErr = (e as Error).message; }
    }

    const kernel = inBench('uname -r');
    const b = LANGS.map(([lang, , label]) => {
      const ws = stats(w[lang].ms);
      const ds = d[lang] && stats(d[lang]);
      return [label, f(ws.median), f(ws.p95), f(w[lang].perSec),
        ...(ds ? [f(ds.median), f(ds.p95), f(d[lang].length / (d[lang].reduce((x, y) => x + y, 0) / 1000))] : Array(3).fill('chưa so được')) as string[]];
    });
    const report = `# Benchmark ${new Date().toLocaleDateString('sv')}

- CPU: ${inBench('grep -m1 "model name" /proc/cpuinfo | cut -d: -f2')}
- Kernel: ${kernel}
- gcc: ${inBench('gcc --version | head -1')}; Python: ${inBench('python3 --version')}; Java: ${inBench('/usr/local/jdk/bin/java -version 2>&1 | head -1')}
- isolate: ${inBench('isolate --version | head -1')}; DMOJ: ${inBench('/v/bin/pip show dmoj | sed -n "s/^Version: //p"')}
- Nguồn điện: ${inBench('cat /sys/class/power_supply/*/online /sys/class/power_supply/*/status 2>/dev/null | head -2 | tr "\\n" " "')}
${/microsoft/i.test(kernel) ? '\nĐo trên WSL2: chưa đủ để kết luận bên nào nhanh hơn.\n' : ''}
## A. Sandbox (chương trình rỗng, 200 lần xen kẽ; bộ nhớ theo cg-mem, KB)

${table(['Bên', 'Giờ thực trung vị (ms)', 'p95 (ms)', 'CPU báo về trung vị (ms)', 'Bộ nhớ nop', 'Bộ nhớ out60', 'Bộ nhớ mem50'], a)}

## B. Cả bài \`sum\` (10 test, 30 bài mỗi ngôn ngữ, ms mỗi bài)

${table(['Ngôn ngữ', 'Worker trung vị', 'Worker p95', 'Worker bài/s', 'DMOJ trung vị', 'DMOJ p95', 'DMOJ bài/s'], b)}

Bài chậm (10 test, mỗi test ngủ 0,3 giây; chạy lần lượt là hơn 3000 ms): worker ${f(slowMs)} ms.
${dmojErr ? `\nDMOJ: chưa so được. Lỗi: ${dmojErr}\n` : ''}
## Điều cần lưu ý

- Worker chịu thêm Redis (appendfsync always) trong mỗi bài; DMOJ chạy qua dòng lệnh, không qua mạng.
- Cờ JVM của hai bên khác nhau.
- Cơ chế cách ly khác nhau (sandbox này dùng namespace và cgroup riêng, isolate 2.7 dùng cơ chế của nó).
- Bộ nhớ: trung vị 5 lần, isolate được dựng lại box trước mỗi lần vì đỉnh cộng dồn từ --init.
- Lệnh biên dịch C++ của DMOJ được sửa thành g++ -O2 -std=c++17 như worker.
- Worker nhận một bài mỗi lần, nhưng chạy tối đa 4 test song song khi test đầu tốn từ 10 ms (Java; C++ và Python thường không); DMOJ chạy từng test. Hai bên chạy lần lượt, không cùng lúc.
- Bài/s của worker đo bằng 30 bài gửi cùng lúc; bài/s của DMOJ là 30 chia tổng thời gian 30 bài nộp tuần tự.
- DMOJ chạy chung image nên cũng hưởng PCH của worker: C++ của DMOJ ở đây nhanh hơn DMOJ cài bình thường.
- Báo cáo chỉ ghi số đo, không kết luận bên nào nhanh hơn.
`;
    assert.ok(!report.includes('NaN'), 'NaN trong báo cáo');
    const file = `docs/benchmarks/${new Date().toLocaleDateString('sv')}-${/microsoft/i.test(kernel) ? 'wsl2' : 'linux'}.md`;
    fs.mkdirSync('docs/benchmarks', { recursive: true });
    fs.writeFileSync(file, report);
    console.log(report);
    if (dmojErr) process.exitCode = 1;
  } finally {
    redis.destroy();
    try { dc(['down', '-v']); } catch {}
  }
}

if (import.meta.main) main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });

// Test tích hợp: chấm thật qua Redis và worker trong Docker (xem docker-compose.test.yml). Chạy: npm run test:docker
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from 'redis';

process.env.DB_FILE = path.join(os.tmpdir(), `judge-e2e-${Date.now()}.db`);
process.env.PROBLEMS_DIR = path.resolve('tests/docker/problems');
const { db } = await import('../../lib/db.ts');
const { connect } = await import('../../lib/judge/remote.ts');

const JOBS = 'judge:jobs', RESULTS = 'judge:results:v2';
const compose = (...args: string[]) =>
  execFileSync('docker', ['compose', '-p', 'judgetest', '-f', 'docker-compose.yml', '-f', 'docker-compose.test.yml', ...args], { stdio: 'ignore' });
const sleep = (ms: number) => new Promise(ok => setTimeout(ok, ms));

const URL = 'redis://127.0.0.1:6390';
type Res = { id: number; verdict: string; detail: string; timeMs: number; memoryKb: number; tests: { name: string; verdict: string }[] };
type SubmitOpts = { problem?: string; timeLimit?: number; memoryLimit?: number };

const pub = createClient({ url: URL });
const sub = pub.duplicate();
for (const c of [pub, sub]) c.on('error', () => {});
const waiting = new Map<number, (r: Res) => void>();
const finals = new Map<number, number>(); // số verdict cuối nhận được theo bài
const FIRST_ID = 1_000_000; // không trùng id bài trong DB tạm
let nextId = FIRST_ID;
let lastId = '0';
let closing = false;

async function readResults() {
  while (!closing) {
    try {
      const r = (await sub.xRead({ key: RESULTS, id: lastId }, { COUNT: 1, BLOCK: 1000 })) as { messages: { id: string; message: { data: string } }[] }[] | null;
      const m = r?.[0]?.messages[0];
      if (!m) continue;
      lastId = m.id;
      const res = JSON.parse(m.message.data) as Res;
      if (res.id < FIRST_ID) continue;
      if (res.verdict !== 'Đang chấm') {
        finals.set(res.id, (finals.get(res.id) ?? 0) + 1);
        waiting.get(res.id)?.(res);
        waiting.delete(res.id);
      }
      await pub.xDel(RESULTS, m.id);
    } catch {
      await new Promise(ok => setTimeout(ok, 200));
    }
  }
}

async function submit(lang: string, code: string, opts: SubmitOpts = {}): Promise<Res> {
  const id = nextId++;
  const done = new Promise<Res>(ok => waiting.set(id, ok));
  await pub.xAdd(JOBS, '*', { data: JSON.stringify({ id, problem: 'sum', lang, code, timeLimit: 1000, memoryLimit: 128, ...opts }) });
  return done;
}

before(async () => {
  await Promise.all([pub.connect(), sub.connect()]);
  await pub.flushAll(); // Redis riêng của project judgetest
  void readResults();
});
after(async () => {
  closing = true;
  pub.destroy();
  sub.destroy();
});

// Mã mẫu theo ngôn ngữ; ma trận này là mốc: verdict không được đổi khi nâng cấp worker.
const CODE: Record<string, Record<string, string>> = {
  cpp: {
    'Đúng': '#include<bits/stdc++.h>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}',
    'Sai kết quả': '#include<iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a-b;}',
    'Quá thời gian': 'int main(){volatile int x=0;for(;;)x=x+1;}',
    'Lỗi khi chạy': 'int main(){return 3;}',
    'Lỗi biên dịch': 'int main(){ loi cu phap }',
    'Quá bộ nhớ': '#include<cstdlib>\n#include<cstring>\nint main(){for(;;){char*p=(char*)malloc(1<<20);memset(p,1,1<<20);}}',
  },
  c: {
    'Đúng': '#include<stdio.h>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);printf("%lld",a+b);return 0;}',
    'Sai kết quả': '#include<stdio.h>\nint main(){printf("0");return 0;}',
    'Quá thời gian': 'int main(){volatile int x=0;for(;;)x=x+1;}',
    'Lỗi khi chạy': 'int main(){return 3;}',
    'Lỗi biên dịch': 'int main(){ loi cu phap }',
    'Quá bộ nhớ': '#include<stdlib.h>\n#include<string.h>\nint main(){for(;;){char*p=malloc(1<<20);memset(p,1,1<<20);}}',
  },
  pas: {
    'Đúng': 'var a,b:int64;\nbegin\n  read(a,b);\n  write(a+b);\nend.',
    'Sai kết quả': 'begin\n  write(0);\nend.',
    'Quá thời gian': 'var x:int64;\nbegin\n  x:=0;\n  while true do x:=x+1;\nend.',
    'Lỗi khi chạy': 'begin\n  halt(3);\nend.',
    'Lỗi biên dịch': 'begin loi cu phap end.',
    'Quá bộ nhớ': 'var p:pointer;\nbegin\n  while true do begin\n    getmem(p,1048576);\n    fillchar(p^,1048576,1);\n  end;\nend.',
  },
  py: {
    'Đúng': 'a, b = map(int, input().split())\nprint(a + b)',
    'Sai kết quả': 'print(0)',
    'Quá thời gian': 'while True: pass',
    'Lỗi khi chạy': 'raise SystemExit(3)',
    'Quá bộ nhớ': 'a = []\nwhile True: a.append(bytearray(b"1" * (1 << 20)))',
  },
  java: {
    'Đúng': 'import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);System.out.println(s.nextLong()+s.nextLong());}}',
    'Sai kết quả': 'public class Main{public static void main(String[] x){System.out.println(0);}}',
    'Quá thời gian': 'public class Main{public static void main(String[] x){long i=0;while(true){i++;if(i<0)System.out.println(i);}}}',
    'Lỗi khi chạy': 'public class Main{public static void main(String[] x){System.exit(3);}}',
    'Lỗi biên dịch': 'public class Main { loi cu phap }',
  },
};
for (const [lang, cases] of Object.entries(CODE)) {
  for (const [want, code] of Object.entries(cases)) {
    test(`${lang} → ${want}`, { timeout: 60_000 }, async () => {
      const r = await submit(lang, code);
      assert.equal(r.verdict, want, r.detail);
    });
  }
}

test('checker: đúng', { timeout: 60_000 }, async () => {
  const r = await submit('py', 'print(sum(map(int, input().split())))', { problem: 'checked' });
  assert.equal(r.verdict, 'Đúng', r.detail);
});
test('checker: sai', { timeout: 60_000 }, async () => {
  const r = await submit('py', 'print(0)', { problem: 'checked' });
  assert.equal(r.verdict, 'Sai kết quả', r.detail);
});

test('như Themis: đọc MÃ.INP, ghi MÃ.OUT (hoa hay thường đều được)', { timeout: 60_000 }, async () => {
  for (const [inp, out] of [['SUM.INP', 'SUM.OUT'], ['sum.inp', 'Sum.out']]) {
    const r = await submit('py', `a, b = map(int, open("${inp}").read().split())\nopen("${out}", "w").write(str(a + b))\nprint(0)`);
    assert.equal(r.verdict, 'Đúng', `${inp}: ${r.detail}`);
  }
  // File output của test trước bị xóa: test sau không ghi thì lấy stdout.
  const r = await submit('py', 'a, b = map(int, input().split())\nprint(a + b)');
  assert.equal(r.verdict, 'Đúng', r.detail);
});
test('output không phải UTF-8 → sai kết quả', { timeout: 60_000 }, async () => {
  const r = await submit('py', 'import sys\nsys.stdout.buffer.write(bytes([255, 254]))');
  assert.equal(r.verdict, 'Sai kết quả', r.detail);
});
test('output rỗng → sai kết quả', { timeout: 60_000 }, async () => {
  const r = await submit('py', 'pass');
  assert.equal(r.verdict, 'Sai kết quả', r.detail);
});
test('output quá 64 MB → lỗi khi chạy, bài sau vẫn chấm được', { timeout: 60_000 }, async () => {
  const big = await submit('cpp', '#include<cstdio>\n#include<cstring>\nstatic char b[1<<20];\nint main(){memset(b,49,sizeof b);for(int i=0;i<80;i++)fwrite(b,1,sizeof b,stdout);}', { timeLimit: 5000 });
  assert.equal(big.verdict, 'Lỗi khi chạy', big.detail);
  const next = await submit('cpp', CODE.cpp['Đúng']);
  assert.equal(next.verdict, 'Đúng', next.detail);
});

test('checker chạy mãi → lỗi hệ thống trong 40 giây, bài sau vẫn chấm được', { timeout: 60_000 }, async () => {
  const start = Date.now();
  const r = await submit('py', 'print(8)', { problem: 'slowcheck' });
  assert.equal(r.verdict, 'Lỗi hệ thống', r.detail);
  assert.ok(Date.now() - start < 40_000);
  const next = await submit('cpp', CODE.cpp['Đúng']);
  assert.equal(next.verdict, 'Đúng', next.detail);
});

// ---------- Hàng đợi: không mất bài ----------

const SUM = 'a, b = map(int, input().split())\nprint(a + b)';
const pending = async () => ((await pub.xPending(JOBS, 'workers')) as { pending: number }).pending;
async function until(cond: () => boolean | Promise<boolean>, ms: number, what: string) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await cond()) return;
  assert.fail(what);
}
const addSubmission = (problem = 'sum') =>
  Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created) VALUES (1, ?, 'py', ?, 0)").run(problem, SUM).lastInsertRowid);
// Bỏ dữ liệu của test trước; chờ Redis nhận ra kết nối cũ đã đóng để nó không nhận mất mục mới.
async function clean() {
  db.prepare('DELETE FROM submissions').run();
  await sleep(1000);
  await until(async () => (await pub.xLen(JOBS)) === 0, 60_000, 'còn job của test trước');
}
const load = (id: number) => db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as never as import('../../lib/db.ts').Submission;

test('job JSON hỏng bị bỏ, không kẹt hàng đợi', { timeout: 60_000 }, async () => {
  await pub.xAdd(JOBS, '*', { data: 'không phải json' });
  const r = await submit('py', SUM);
  assert.equal(r.verdict, 'Đúng', r.detail);
  await until(async () => (await pending()) === 0 && (await pub.xLen(JOBS)) === 0, 10_000, 'còn job chưa xác nhận');
});

test('worker bị giết giữa lúc chấm → đúng một verdict cuối', { timeout: 120_000 }, async () => {
  const id = nextId;
  const done = submit('py', 'while True: pass', { timeLimit: 10_000 });
  await sleep(1500);
  compose('kill', 'worker');
  assert.equal(finals.get(id), undefined, 'worker chấm xong trước khi bị giết');
  assert.equal(await pending(), 1);
  compose('up', '-d', 'worker');
  const start = Date.now();
  assert.equal((await done).verdict, 'Quá thời gian');
  assert.ok(Date.now() - start < 90_000);
  await sleep(3000);
  assert.equal(finals.get(id), 1);
});

test('Redis bị giết khi còn job chờ → mọi job có verdict', { timeout: 120_000 }, async () => {
  const all = [];
  for (let i = 0; i < 6; i++) all.push(submit('py', 'import time\ntime.sleep(0.5)\n' + SUM));
  await sleep(700);
  compose('kill', 'redis');
  compose('up', '-d', 'redis');
  for (const r of await Promise.all(all)) assert.equal(r.verdict, 'Đúng', r.detail);
});

test('web: nộp lúc Redis tắt vẫn được chấm khi Redis bật lại', { timeout: 120_000 }, async () => {
  await clean();
  const web = await connect(URL);
  try {
    compose('kill', 'redis');
    const id = addSubmission();
    web.dispatch(load(id));
    await sleep(1000);
    compose('up', '-d', 'redis');
    await until(() => load(id).verdict === 'Đúng', 90_000, 'bài không được chấm');
  } finally {
    await web.close();
  }
});

test('web: kết quả đã giao nhưng chưa xác nhận được ghi khi web bật lại', { timeout: 60_000 }, async () => {
  await clean();
  const id = addSubmission();
  await pub.xAdd(RESULTS, '*', { data: JSON.stringify({ id, verdict: 'Sai kết quả', detail: 'từ lần trước' }) });
  await pub.xGroupCreate(RESULTS, 'web', '0', { MKSTREAM: true }).catch(() => {});
  await pub.xReadGroup('web', 'web', { key: RESULTS, id: '>' }, { COUNT: 100 });
  const web = await connect(URL);
  try {
    // Bài này chấm lại sẽ ra "Đúng"; "Sai kết quả" chỉ có thể đến từ mục chưa xác nhận.
    await until(() => load(id).detail === 'từ lần trước', 20_000, 'mất kết quả: ' + load(id).verdict);
  } finally {
    await web.close();
  }
});

test('web: mục đang chờ xác nhận bị xóa khỏi stream không làm kẹt bộ đọc', { timeout: 60_000 }, async () => {
  await clean();
  await pub.xAdd(RESULTS, '*', { data: '{"id":1}' }); // id nhỏ: bộ đọc của test bỏ qua
  const r = (await pub.xReadGroup('web', 'web', { key: RESULTS, id: '>' }, { COUNT: 100 })) as { messages: { id: string }[] }[];
  for (const m of r[0].messages) await pub.xDel(RESULTS, m.id);
  const id = addSubmission();
  const web = await connect(URL);
  try {
    await until(() => load(id).verdict === 'Đúng', 20_000, 'bộ đọc bị kẹt');
  } finally {
    await web.close();
  }
});

test('web: một đề hỏng không chặn bài của người khác', { timeout: 60_000 }, async () => {
  await clean();
  const bad = addSubmission('broken'), good = addSubmission();
  const web = await connect(URL);
  try {
    await until(() => load(good).verdict === 'Đúng', 20_000, 'bài sau không được gửi');
  } finally {
    await web.close();
    db.prepare('DELETE FROM submissions WHERE id = ?').run(bad);
  }
});

test('web: Redis kết nối lại không nhân đôi hàng đợi', { timeout: 120_000 }, async () => {
  await clean();
  compose('kill', 'worker');
  const web = await connect(URL);
  try {
    const ids = [addSubmission(), addSubmission(), addSubmission()];
    for (const id of ids) web.dispatch(load(id));
    await until(async () => (await pub.xLen(JOBS)) === 3, 5_000, 'chưa gửi đủ job');
    compose('kill', 'redis');
    compose('up', '-d', 'redis');
    await sleep(6000);
    assert.equal(await pub.xLen(JOBS), 3);
    compose('up', '-d', 'worker');
    await until(() => ids.every(id => load(id).verdict === 'Đúng'), 60_000, 'có bài không được chấm');
  } finally {
    compose('up', '-d', 'worker');
    await web.close();
  }
});

test('web: hàng đợi bị xóa sạch thì bài đang chờ được gửi lại', { timeout: 120_000 }, async () => {
  await clean();
  compose('kill', 'worker');
  const web = await connect(URL);
  try {
    const id = addSubmission();
    web.dispatch(load(id));
    await until(async () => (await pub.xLen(JOBS)) === 1, 5_000, 'chưa gửi job');
    await pub.flushAll();
    compose('up', '-d', 'worker');
    await until(() => load(id).verdict === 'Đúng', 90_000, 'bài kẹt ở Đang chờ');
  } finally {
    compose('up', '-d', 'worker');
    await web.close();
  }
});

test('giới hạn không hợp lệ → lỗi hệ thống, không kẹt', { timeout: 30_000 }, async () => {
  const r = await submit('py', SUM, { timeLimit: 1000.5 });
  assert.equal(r.verdict, 'Lỗi hệ thống', r.detail);
});

test('test lớn (28 MB) không bị tính giờ đọc đĩa', { timeout: 120_000 }, async () => {
  const dir = 'tests/docker/problems/big/tests';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/1.in', '123456\n'.repeat(4_000_000));
  fs.writeFileSync(dir + '/1.out', '4000000\n');
  try {
    const code = '#include<cstdio>\nint main(){int c,n=0;while((c=getchar_unlocked())!=EOF)n+=c==10;printf("%d",n);}';
    const r = await submit('cpp', code, { problem: 'big' });
    assert.equal(r.verdict, 'Đúng', r.detail);
  } finally {
    fs.rmSync('tests/docker/problems/big', { recursive: true });
  }
});

// ---------- Số đo, giới hạn và dọn dẹp ----------

const inWorker = (cmd: string) => execFileSync('docker', ['compose', '-p', 'judgetest', '-f', 'docker-compose.yml', '-f', 'docker-compose.test.yml', 'exec', '-T', 'worker', 'sh', '-c', cmd], { encoding: 'utf8' }).trim();
// cgroup, tiến trình của bài (UID 1xxxxx), zombie và tiến trình sandbox (A, B chạy bằng root).
const LEFT = 'ls -d /sys/fs/cgroup/sandbox/box-* 2>/dev/null; grep -lE "^Uid:.1[0-9]{5}|^State:.Z" /proc/[0-9]*/status 2>/dev/null; grep -lx sandbox /proc/[0-9]*/comm 2>/dev/null; true';
const leftovers = () => inWorker(LEFT);
async function clear() {
  await until(() => leftovers() === '' && inWorker('ls -A /var/lib/jsandbox') === '', 5_000, 'còn sót box, cgroup hoặc tiến trình');
}

// So với cùng chương trình chạy trong cgroup trần ngay lúc đó: ngưỡng tuyệt đối trượt khi CPU giảm xung (chạy pin).
const CPU_SH = [
  'B=/var/lib/jsandbox/601; sandbox -b 601 --init >/dev/null; mkdir -p /sys/fs/cgroup/ref',
  'printf "int main(){return 0;}" > /tmp/n601.c; gcc -O2 -o $B/box/n /tmp/n601.c; cp $B/box/n /tmp/n601',
  'for i in $(seq 40); do sandbox -b 601 --meta=/tmp/m601 --time=2 --processes=4 --run -- ./n 2>/dev/null; sed -n "s/^time:/ours /p" /tmp/m601',
  'a=$(sed -n "s/^usage_usec //p" /sys/fs/cgroup/ref/cpu.stat)',
  'sh -c "echo 0 > /sys/fs/cgroup/ref/cgroup.procs; exec /tmp/n601"',
  'b=$(sed -n "s/^usage_usec //p" /sys/fs/cgroup/ref/cpu.stat); echo "bare $a $b"; done',
  'sandbox -b 601 --cleanup; rmdir /sys/fs/cgroup/ref',
].join('\n');
test('CPU báo về không gồm phần dựng sandbox', { timeout: 60_000 }, () => {
  const rows = inWorker(CPU_SH).split('\n').map(l => l.split(' '));
  const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
  const ours = mean(rows.filter(r => r[0] === 'ours').map(r => Number(r[1]) * 1000));
  const bare = mean(rows.filter(r => r[0] === 'bare').map(r => (Number(r[2]) - Number(r[1])) / 1000));
  assert.ok(ours <= bare + 0.7, `sandbox ${ours} ms, cgroup trần ${bare} ms`);
});
test('giới hạn tiến trình giữ nguyên: 4 tiến trình cả bài', { timeout: 60_000 }, async () => {
  const r = await submit('py', [
    'import os, time', 'a, b = map(int, input().split())', 'n = 0',
    'try:', '    while n < 20:', '        if os.fork() == 0: time.sleep(60)', '        n += 1',
    'except OSError: pass', 'print(a + b if n == 3 else n)'].join('\n'));
  assert.equal(r.verdict, 'Đúng', r.detail);
  await clear();
});
test('ngủ mãi và quá giờ → quá thời gian, dọn sạch', { timeout: 60_000 }, async () => {
  for (const code of ['import time\ntime.sleep(1000)', 'while True: pass']) {
    const r = await submit('py', code);
    assert.equal(r.verdict, 'Quá thời gian', r.detail);
  }
  await clear();
});

const out = (mb: number) => `#include<cstdio>\n#include<cstring>\nstatic char b[1<<20];\nint main(){memset(b,32,sizeof b);for(int i=0;i<${mb};i++)fwrite(b,1,sizeof b,stdout);}`;
const alloc = (mb: number) => `#include<cstdio>\n#include<cstdlib>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);long n=${mb}l<<20;volatile char*p=(char*)malloc(n);for(long i=0;i<n;i+=4096)p[i]=1;printf("%lld",a+b);}`;

test('sandbox tự dọn khi quá giờ, không cần --cleanup', { timeout: 60_000 }, async () => {
  const left = inWorker([
    'sandbox -b 600 --init >/dev/null',
    'sandbox -b 600 --meta=/tmp/m600 --time=1 --wall-time=1 --processes=4 --run -- /usr/bin/python3 -c "import os,time;os.fork();time.sleep(60)" 2>/dev/null',
    'grep ^status /tmp/m600', LEFT, 'sandbox -b 600 --cleanup'].join('; '));
  assert.equal(left, 'status:TO');
});
test('bộ nhớ không gồm file output', { timeout: 60_000 }, async () => {
  const r = await submit('cpp', out(60), { timeLimit: 5000 });
  assert.equal(r.verdict, 'Sai kết quả', r.detail);
  assert.ok(r.memoryKb <= 5 * 1024, String(r.memoryKb));
});
test('bộ nhớ bài dùng 50 MB', { timeout: 60_000 }, async () => {
  const r = await submit('cpp', alloc(50));
  assert.equal(r.verdict, 'Đúng', r.detail);
  assert.ok(r.memoryKb >= 50 * 1024 && r.memoryKb <= 56 * 1024, String(r.memoryKb));
});
test('bộ nhớ cộng cả tiến trình con', { timeout: 60_000 }, async () => {
  const r = await submit('py', [
    'import os, time', 'a, b = map(int, input().split())', 'p = os.fork()', 'x = bytearray(b"1") * (50 << 20)',
    'time.sleep(0.5)', 'if p == 0: os._exit(0)', 'os.wait()', 'print(a + b)'].join('\n'), { memoryLimit: 256 });
  assert.equal(r.verdict, 'Đúng', r.detail);
  assert.ok(r.memoryKb >= 95 * 1024, String(r.memoryKb));
});
test('in đúng 64 MB không bị coi là quá giới hạn', { timeout: 60_000 }, async () => {
  assert.equal((await submit('cpp', out(64), { timeLimit: 5000 })).verdict, 'Sai kết quả');
});
test('in mãi không dừng → lỗi khi chạy, dọn sạch', { timeout: 60_000 }, async () => {
  for (const fd of ['stdout', 'stderr']) {
    const r = await submit('cpp', `#include<cstdio>\n#include<cstring>\nstatic char b[1<<16];\nint main(){memset(b,49,sizeof b);for(;;)fwrite(b,1,sizeof b,${fd});}`, { timeLimit: 5000 });
    assert.equal(r.verdict, 'Lỗi khi chạy', r.detail);
  }
  await clear();
});
test('tiến trình con giữ stdout không làm treo', { timeout: 30_000 }, async () => {
  const start = Date.now();
  const r = await submit('py', 'import os, time\na, b = map(int, input().split())\nif os.fork() == 0: time.sleep(20)\nprint(a + b)');
  assert.equal(r.verdict, 'Đúng', r.detail);
  assert.ok(Date.now() - start < 10_000);
});

const J = (body: string) => `import java.util.*;public class Main{public static void main(String[] z){Scanner s=new Scanner(System.in);long a=s.nextLong(),b=s.nextLong();${body}}}`;
const JAVA: [string, string, string][] = [
  ['giữ 235 MB', 'Đúng', 'byte[][] x=new byte[235][];for(int i=0;i<235;i++){x[i]=new byte[1<<20];Arrays.fill(x[i],(byte)1);}System.out.println(a+b+x[9][9]-1);'],
  ['mảng 2 GB', 'Quá bộ nhớ', 'long[] x=new long[1<<28];System.out.println(x.length);'],
  ['tự bắt OutOfMemoryError', 'Đúng', 'try{long[] x=new long[1<<28];System.out.println(x.length);}catch(OutOfMemoryError e){System.out.println(a+b);}'],
  ['cấp phát mãi', 'Quá bộ nhớ', 'List<long[]> l=new ArrayList<>();while(true)l.add(new long[1<<17]);'],
  ['lỗi khác', 'Lỗi khi chạy', 'System.out.println(a/(b-b));'],
];
for (const [name, want, body] of JAVA) test(`java ${name} → ${want}`, { timeout: 60_000 }, async () => {
  const r = await submit('java', J(body), { memoryLimit: 256, timeLimit: 3000 });
  assert.equal(r.verdict, want, r.detail);
});

// ---------- Kết quả từng test ----------

test('chạy hết mọi test và báo kết quả từng test', { timeout: 60_000 }, async () => {
  const good = await submit('py', SUM);
  assert.deepEqual([good.verdict, good.detail, good.tests.map(t => t.name)], ['Đúng', '2/2 test', ['1', '2']]);
  // Đúng test 2, sai test 1: bài cũ dừng ở test 1 nên không biết test 2.
  const first = fs.readFileSync('tests/docker/problems/sum/tests/1.in', 'utf8').trim();
  const r = await submit('py', `s = input()\na, b = map(int, s.split())\nprint(a + b + (s.strip() == ${JSON.stringify(first)}))`);
  assert.deepEqual(r.tests.map(t => [t.name, t.verdict]), [['1', 'Sai kết quả'], ['2', 'Đúng']]);
  assert.deepEqual([r.verdict, r.detail], ['Sai kết quả', '1/2 test\ntest 1']);
});
test('trả lại số lần chấm của job', { timeout: 60_000 }, async () => {
  const r = await submit('py', SUM, { run: 7 } as never);
  assert.equal((r as Res & { run: number }).run, 7);
});
test('lỗi biên dịch không có kết quả từng test', { timeout: 60_000 }, async () => {
  assert.deepEqual((await submit('cpp', 'loi')).tests, []);
});

// ---------- Test song song (đề many, manycheck: 8 test, test i có input "i 1") ----------

const PARALLEL = Number(process.env.TEST_SLOTS ?? 4) === 4;
const MANY = { problem: 'many', timeLimit: 2000, memoryLimit: 128 };
const py = (body: string) => `import sys, time\na, b = map(int, input().split())\n${body}`;
test('8 test ngủ 0,5 giây xong dưới 2,5 giây', { timeout: 60_000, skip: !PARALLEL }, async () => {
  await submit('py', SUM); // worker có thể còn đang nối lại sau khi dọn Redis
  const start = Date.now();
  const r = await submit('py', py('time.sleep(0.5)\nprint(a + b)'), MANY);
  assert.deepEqual([r.verdict, r.detail], ['Đúng', '8/8 test']);
  assert.ok(Date.now() - start < 2500, `${Date.now() - start} ms`);
});
test('kết quả theo thứ tự test dù test sau xong trước', { timeout: 60_000 }, async () => {
  const r = await submit('py', py('time.sleep((9 - a) * 0.1)\nprint(a + b + (a in (3, 6)))'), MANY);
  assert.deepEqual([r.verdict, r.detail], ['Sai kết quả', '6/8 test\ntest 3']);
  assert.deepEqual(r.tests.map(t => `${t.name} ${t.verdict}`), [1, 2, 3, 4, 5, 6, 7, 8].map(i => `${i} ${i === 3 || i === 6 ? 'Sai kết quả' : 'Đúng'}`));
});
test('làn phụ: lỗi, quá bộ nhớ, quá giờ đúng test và dọn sạch', { timeout: 60_000 }, async () => {
  const r = await submit('py', py('time.sleep(0.05)\nif a == 4: sys.exit(3)\nif a == 5:\n    x = []\n    while True: x.append(bytearray(b"1" * (1 << 20)))\nif a == 6:\n    while True: pass\nprint(a + b)'), MANY);
  assert.deepEqual(r.tests.map(t => t.verdict), ['Đúng', 'Đúng', 'Đúng', 'Lỗi khi chạy', 'Quá bộ nhớ', 'Quá thời gian', 'Đúng', 'Đúng']);
  assert.match(r.detail, /^5\/8 test\ntest 4\n/);
  await clear();
});
test('làn phụ: Java nhiều class', { timeout: 60_000 }, async () => {
  const r = await submit('java', 'import java.util.*;public class Main{static class K{long f(long x){return x;}}interface F{long g(long x);}public static void main(String[] z)throws Exception{Scanner s=new Scanner(System.in);F f=x->new K().f(x);System.out.println(f.g(s.nextLong())+s.nextLong());}}', MANY);
  assert.deepEqual([r.verdict, r.detail], ['Đúng', '8/8 test']);
});
test('làn phụ: checker', { timeout: 60_000 }, async () => {
  const code = (v: string) => `#include<iostream>\n#include<unistd.h>\nint main(){long long a,b;std::cin>>a>>b;usleep(50000);std::cout<<(${v});}`;
  assert.equal((await submit('cpp', code('a+b'), { ...MANY, problem: 'manycheck' })).detail, '8/8 test');
  assert.equal((await submit('cpp', code('a==5?0:a+b'), { ...MANY, problem: 'manycheck' })).detail, '7/8 test\ntest 5');
  const bad = await submit('cpp', code('a==4?-999:a+b'), { ...MANY, problem: 'manycheck' });
  assert.equal(bad.verdict, 'Lỗi hệ thống', bad.detail);
  assert.match(bad.detail, /test 4/);
  assert.equal((await submit('cpp', code('a+b'), MANY)).detail, '8/8 test');
  await clear();
});
test('4 bài nộp dồn: không quá 4 chương trình chạy cùng lúc, bài nào cũng xong', { timeout: 60_000, skip: !PARALLEL }, async () => {
  const all = [1, 2, 3, 4].map(() => submit('py', py('time.sleep(0.5)\nprint(a + b)'), MANY));
  await sleep(800);
  const counts = inWorker('for i in $(seq 25); do grep -l "^Uid:.1[0-9][0-9][0-9][0-9][0-9]" /proc/[0-9]*/status 2>/dev/null | wc -l; sleep 0.1; done').split('\n').map(Number);
  assert.equal(Math.max(...counts), 4, counts.join(' '));
  for (const r of await Promise.all(all)) assert.equal(r.detail, '8/8 test');
  await clear();
});
test('bài nhanh không phải chờ lại sau từng test khi máy đang bận bài chậm', { timeout: 60_000, skip: !PARALLEL }, async () => {
  const slow = [1, 2, 3].map(() => submit('py', py('time.sleep(2)\nprint(a + b)'), MANY));
  await sleep(3000); // các làn phụ đã mở
  const start = Date.now();
  assert.equal((await submit('cpp', CODE.cpp['Đúng'], MANY)).detail, '8/8 test');
  const ms = Date.now() - start;
  await Promise.all(slow);
  assert.ok(ms < 7500, `${ms} ms`);
  await clear();
});
test('worker bị giết khi đang chạy nhiều làn → đúng một verdict cuối', { timeout: 120_000 }, async () => {
  const id = nextId;
  const done = submit('py', py('time.sleep(0.05 if a == 1 else 4)\nprint(a + b)'), { ...MANY, timeLimit: 3000 });
  await sleep(2000);
  if (PARALLEL) assert.equal(Number(inWorker('ls -d /sys/fs/cgroup/sandbox/box-* | wc -l')), 4, 'phải đang chạy 4 làn');
  compose('kill', 'worker');
  assert.equal(finals.get(id), undefined);
  compose('up', '-d', 'worker');
  assert.equal((await done).detail, '8/8 test');
  await sleep(2000);
  assert.equal(finals.get(id), 1);
  await clear();
});

// ---------- Gói đề qua Redis, báo máy chấm ----------

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const pack = (files: Record<string, string>) => Buffer.concat([Buffer.from('JB1\n'), ...Object.entries(files).flatMap(([n, d]) => [u32(n.length), Buffer.from(n), u32(Buffer.byteLength(d)), Buffer.from(d)])]);
test('gói đề: chấm theo đúng phiên bản trong job, không theo /problems', { timeout: 60_000 }, async () => {
  const t = Date.now().toString(16), [A, B] = [`${t}aa`, `${t}bb`]; // phiên bản mới, worker chưa có trên đĩa
  await pub.set(`judge:problem:sum:${A}`, pack({ 'tests/1.in': '1 2\n', 'tests/1.out': '30\n' }));
  await pub.set(`judge:problem:sum:${B}`, pack({ 'tests/1.in': '1 2\n', 'tests/1.out': '3\n', 'tests/7.in': '2 2\n', 'tests/7.out': '4\n' }));
  const at = (rev: string) => submit('py', SUM, { rev } as never);
  assert.deepEqual([(await at(A)).verdict, (await at(B)).detail, (await at(A)).verdict], ['Sai kết quả', '2/2 test', 'Sai kết quả']);
  await pub.del(`judge:problem:sum:${B}`);
  assert.equal((await at(B)).detail, '2/2 test', 'đã có trên đĩa thì không tải lại');
});
test('gói đề: hỏng hoặc mã lạ → lỗi hệ thống, bài sau vẫn chấm được', { timeout: 60_000 }, async () => {
  await pub.set('judge:problem:sum:bb11', 'rác');
  for (const rev of ['bb11', '../x']) {
    const r = await submit('py', SUM, { rev } as never);
    assert.equal(r.verdict, 'Lỗi hệ thống', rev);
  }
  assert.equal((await submit('py', SUM)).verdict, 'Đúng');
});
test('gói đề không còn: bài rời hàng đợi, web gửi lại kèm gói mới', { timeout: 90_000 }, async () => {
  await clean();
  const id = addSubmission('sum');
  await pub.xAdd(JOBS, '*', { data: JSON.stringify({ id, problem: 'sum', lang: 'py', code: SUM, timeLimit: 1000, memoryLimit: 128, run: 0, rev: 'cc99' }) });
  const web = await connect(URL);
  try {
    await until(() => load(id).verdict === 'Đúng', 60_000, 'bài không được gửi lại');
  } finally {
    await web.close();
  }
});
test('web gửi gói đề, kết quả ghi tên máy chấm', { timeout: 60_000 }, async () => {
  await clean();
  const id = addSubmission('checked'), web = await connect(URL);
  try {
    await until(() => load(id).verdict !== 'Đang chờ' && load(id).verdict !== 'Đang chấm', 30_000, 'chưa chấm xong');
    const list = await web.machines();
    assert.equal(list.length, 1);
    assert.equal(load(id).machine, list[0].name);
    assert.ok(!list[0].helper && list[0].current && list[0].speed > 0 && list[0].workers === 4, JSON.stringify(list));
    const keys = await pub.keys('judge:problem:checked:*');
    assert.equal(keys.length, 1);
    assert.ok(await pub.ttl(keys[0]) > 80_000);
  } finally {
    await web.close();
  }
});

// ---------- Tốc độ biên dịch ----------

// Lệnh thật của worker, đọc từ mã nguồn để test không lệch cờ.
const workerCmd = (name: string) => {
  const list = fs.readFileSync('worker/src/languages.rs', 'utf8').match(new RegExp(`const ${name}:.*&\\[(.*)\\];`))![1];
  return (JSON.parse(`[${list}]`) as string[]).join(' ');
};
const CXX = workerCmd('CPP_COMPILE').replace(' -o main main.cpp', '');
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
// Ghi file vào container qua base64 để khỏi lo dấu nháy.
const put = (file: string, text: string) => `echo ${Buffer.from(text).toString('base64')} | base64 -d > ${file}`;
const STD = '#include <bits/stdc++.h>\n';
const BODY = 'using namespace std;\nint a[1000];\nint main(){int n;cin>>n;long long s=0;for(int i=0;i<1000;i++)a[i]=i*n;map<string,vector<int>>m;for(int i=0;i<1000;i++){s+=a[i];m[to_string(i)].push_back(a[i]);}sort(a,a+1000);cout<<s<<" "<<m.size();}\n';
const SMALL = STD + 'int main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}\n';
const PRAGMA = '#pragma GCC optimize("O3,unroll-loops")\n#pragma GCC target("avx2,bmi,popcnt")\n';
// [tên, GCC có dùng PCH không, mã]
const CPP_FORMS: [string, boolean, string][] = [
  ['thường', true, STD + BODY],
  ['pragma trước', false, PRAGMA + STD + BODY],
  ['pragma sau', true, STD + PRAGMA + BODY],
  ['immintrin và pb_ds sau', true, STD + PRAGMA + '#include <immintrin.h>\n#include <ext/pb_ds/assoc_container.hpp>\n' + BODY],
  ['_GLIBCXX_DEBUG', false, '#define _GLIBCXX_DEBUG\n' + STD + BODY],
  ['NDEBUG', false, '#define NDEBUG\n' + STD + BODY],
  ['include khác trước', false, '#include <iostream>\n' + STD + BODY],
  ['define MOD trước', true, '#define MOD 998244353\n' + STD + BODY],
  ['define int sau', true, STD + '#define int long long\n' + BODY.replace('int main', 'signed main')],
];
const gch = (code: string) => inWorker(`${put('/tmp/p3.cpp', code)}; ${CXX} -H -c -o /dev/null /tmp/p3.cpp 2>&1 | grep -c '^! .*stdc++.h.gch'; true`);
// Biên dịch trong sandbox như worker, box 602.
const inBox = (cmd: string) => `sandbox -b 602 --meta=/tmp/m602 --time=10 --mem=524288 --processes=64 --fsize=65536 --env=PATH=/usr/bin:/bin --env=HOME=/box --rw --stdout=$B/io/out --run -- ${cmd}`;
const box602 = (lines: string[]) => inWorker(['B=/var/lib/jsandbox/602; sandbox -b 602 --init >/dev/null; trap "sandbox -b 602 --cleanup" EXIT', ...lines].join('\n'));

for (const [name, used, code] of CPP_FORMS) test(`PCH không đổi mã máy: ${name}`, { timeout: 60_000 }, () => {
  assert.equal(gch(code), used ? '1' : '0');
  assert.equal(inWorker([
    'mkdir -p /tmp/nopch/bits', 'cp /usr/include/x86_64-linux-gnu/c++/*/bits/stdc++.h /tmp/nopch/bits/', 'cd /tmp', put('p3.cpp', code),
    `${CXX} -S -o p3a.s p3.cpp && ${CXX} -I /tmp/nopch -S -o p3b.s p3.cpp && cmp p3a.s p3b.s && echo same`].join('; ')), 'same');
});
test('PCH: biên dịch C++ trong sandbox không quá 60% khi không có', { timeout: 120_000 }, () => {
  const t = comparePch(SMALL, 10, 'time-wall');
  assert.ok(t.pch <= 0.6 * t.plain, `có PCH ${t.pch} s, không ${t.plain} s`);
});
test('PCH không làm bài C++ nặng tốn thêm bộ nhớ', { timeout: 120_000 }, () => {
  const kb = comparePch(HEAVY_CPP, 3, 'cg-mem');
  assert.ok(kb.pch <= kb.plain, `có PCH ${kb.pch} KB, không ${kb.plain} KB`);
});
// Trung vị của một số đo khi biên dịch xen kẽ có và không PCH (NDEBUG làm GCC bỏ PCH).
function comparePch(code: string, times: number, key: string) {
  const compile = (f: string) => `cp /tmp/${f}.cpp $B/box/main.cpp; ${inBox(workerCmd('CPP_COMPILE'))} 2>/dev/null || exit 1; sed -n "s/^${key}:/${f} /p" /tmp/m602`;
  const rows = box602([put('/tmp/pch.cpp', code), put('/tmp/plain.cpp', '#define NDEBUG\n' + code),
    `for i in $(seq ${times}); do ${compile('pch')}; ${compile('plain')}; done`]).split('\n').map(l => l.split(' '));
  assert.equal(rows.length, 2 * times);
  const of = (f: string) => median(rows.filter(r => r[0] === f).map(r => Number(r[1])));
  return { pch: of('pch'), plain: of('plain') };
}
test('javac trong sandbox nạp được kho lớp', { timeout: 60_000 }, () => {
  const n = box602([put('$B/box/Main.java', CODE.java['Đúng']),
    `${inBox(workerCmd('JAVA_COMPILE').replace('javac ', 'javac -J-Xlog:class+load '))} 2>/dev/null; grep -c 'com.sun.tools.javac.*source: shared objects file (top)' $B/io/out; true`]);
  assert.ok(Number(n) > 300, n);
});
test('thiếu kho lớp thì javac vẫn biên dịch, không in gì', { timeout: 60_000 }, () => {
  assert.equal(inWorker(['mkdir -p /tmp/j3 && cd /tmp/j3', put('Main.java', CODE.java['Đúng']),
    `${workerCmd('JAVA_COMPILE').replace('javac.jsa', 'khong-co.jsa')} 2>&1 && test -f Main.class && echo ok`].join('; ')), 'ok');
});
test('lỗi biên dịch Java không lẫn dòng của JVM', { timeout: 60_000 }, async () => {
  const r = await submit('java', CODE.java['Lỗi biên dịch']);
  assert.equal(r.verdict, 'Lỗi biên dịch');
  assert.match(r.detail, /^Main\.java:1: error/);
});

// Bài nặng phải biên dịch được như trước trong 10 giây và 512 MB.
const HEAVY_CPP = `${STD}using namespace std;
template<int N> struct V{map<string,array<vector<int>,N>> m;unordered_map<long long,set<pair<int,V<N-1>*>>> u;
long long f(long long x){m[to_string(x)][0].push_back(N);u[x].insert({N,nullptr});return V<N-1>().f(x)+(long long)(m.size()-u.size());}};
template<> struct V<0>{long long f(long long x){return x;}};
int main(){long long a,b;cin>>a>>b;regex r("-?[0-9]+");if(!regex_match(to_string(a),r))return 1;cout<<V<12>().f(a)+b;}`;
const HEAVY_JAVA = `import java.util.*;import java.util.stream.*;public class Main{
${Array.from({ length: 1500 }, (_, i) => `static long f${i}(long x){List<Long> l=new ArrayList<>();for(long i=0;i<3;i++)l.add(x+i);return l.stream().map(y->y*${i}).mapToLong(y->y).sum();}`).join('\n')}
public static void main(String[] z){Scanner s=new Scanner(System.in);System.out.println(s.nextLong()+s.nextLong());}}`;
test('bài C++ nặng vẫn biên dịch được', { timeout: 60_000 }, async () => {
  const r = await submit('cpp', HEAVY_CPP);
  assert.equal(r.verdict, 'Đúng', r.detail);
});
test('bài Java lớn vẫn biên dịch được', { timeout: 60_000 }, async () => {
  const r = await submit('java', HEAVY_JAVA, { timeLimit: 5000 });
  assert.equal(r.verdict, 'Đúng', r.detail);
});

// ---------- Sinh test (job "gen"): gen.py ra input, lời giải mẫu ra output, đều trong sandbox ----------

async function generate(job: object): Promise<{ error?: string; tests?: { input: string; output: string; timeMs: number }[] }> {
  const token = Math.random().toString(16).slice(2).padEnd(32, '0'), key = `judge:gen:${token}`;
  await pub.set(key, '', { expiration: { type: 'EX', value: 600 } });
  await pub.xAdd(JOBS, '*', { data: JSON.stringify({ kind: 'gen', token, problem: 'sum', memoryLimit: 128, ...job }) });
  await until(async () => !!(await pub.get(key)), 90_000, 'chưa có kết quả sinh test');
  return JSON.parse((await pub.get(key))!);
}
const GEN = 'import sys, random\nrandom.seed(int(sys.argv[1]))\nn = int(sys.argv[2])\nprint(n, random.randint(1, 9))';

test('sinh test: input từ gen.py, output từ lời giải mẫu C++ và kiểu Themis', { timeout: 120_000 }, async () => {
  const cpp = '#include <cstdio>\nint main(){long long a,b;scanf("%lld %lld",&a,&b);printf("%lld",a+b);}';
  const r = await generate({ lang: 'cpp', code: cpp, gen: GEN, args: [['1', '3'], ['2', '100']] });
  assert.equal(r.error, undefined);
  for (const t of r.tests!) {
    const [a, b] = t.input.split(/\s+/).map(Number);
    assert.equal(Number(t.output), a + b, t.input);
  }
  assert.equal(r.tests![0].input.split(' ')[0], '3');
  const themis = await generate({ lang: 'py', code: 'a, b = map(int, open("SUM.INP").read().split())\nopen("sum.out", "w").write(str(a * b))', gen: GEN, args: [['1', '4']] });
  const [a, b] = themis.tests![0].input.split(/\s+/).map(Number);
  assert.equal(themis.tests![0].output, String(a * b));
});

test('sinh test: gen.py lỗi, lời giải mẫu lỗi biên dịch hoặc chạy mãi → báo lỗi, không kẹt', { timeout: 120_000 }, async () => {
  assert.match((await generate({ lang: 'py', code: SUM, gen: 'raise SystemExit(3)', args: [['1']] })).error!, /test 1 \(1\): chương trình sinh input lỗi/);
  assert.match((await generate({ lang: 'cpp', code: 'int main( {', gen: GEN, args: [['1', '1']] })).error!, /lời giải mẫu: Lỗi biên dịch/);
  assert.match((await generate({ lang: 'py', code: 'while True: pass', gen: GEN, args: [['1', '1']] })).error!, /lời giải mẫu lỗi: quá 10 giây/);
  const r = await submit('py', SUM);
  assert.equal(r.verdict, 'Đúng', 'chấm bài vẫn chạy sau job sinh test');
});

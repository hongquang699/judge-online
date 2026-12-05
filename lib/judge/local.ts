// Chấm ngay trong tiến trình web (chế độ dev, khi không có REDIS_URL).
// shortcut: chạy code thí sinh trực tiếp, KHÔNG có sandbox (chỉ giới hạn thời gian), bỏ qua checker.cpp và giới hạn bộ nhớ —
// chỉ dùng trên máy dev; chạy bằng Docker để chấm qua worker Rust + sandbox.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { db, type Submission } from '../db.ts';
import { loadProblem } from '../problems.ts';
import { WORK_DIR } from '../config.ts';
import type { TestResult } from '../score.ts';
import { LANGS, type Lang } from './languages.ts';
import { applyResult } from './results.ts';

export type Result = { verdict: string; detail: string; ms: number; tests?: TestResult[] };
export type Proc = { code: number | null; out: string; err: string; killed: boolean; ms: number };

export function runProc(cmd: string | null, args: string[], cwd: string, input: Buffer | string, timeout: number): Promise<Proc> {
  return new Promise(resolve => {
    const start = process.hrtime.bigint();
    // Đường dẫn chỉ biết lúc chạy (thư mục tạm của bài nộp) → báo Turbopack đừng lần theo khi đóng gói.
    const child = spawn(/*turbopackIgnore: true*/ cmd ?? path.join(cwd, 'main.exe'), args, { cwd, windowsHide: true });
    let out = '', err = '', killed = false;
    const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, timeout);
    child.stdout.on('data', d => { out += d; if (out.length > 1 << 24) child.kill('SIGKILL'); });
    child.stderr.on('data', d => { if (err.length < 1 << 16) err += d; });
    child.on('error', e => { err += e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, out, err, killed, ms: Number((process.hrtime.bigint() - start) / 1000000n) });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Như Themis: có <MÃ>.INP để đọc, ghi <MÃ>.OUT thì lấy file đó thay cho stdout. */
export async function runThemis(dir: string, problem: string, lang: Lang, input: Buffer, timeout: number): Promise<{ r: Proc; got: string }> {
  const outFile = () => fs.readdirSync(dir).find(f => f.toLowerCase() === `${problem}.out`);
  for (let f; (f = outFile());) fs.rmSync(path.join(dir, f));
  for (const f of [`${problem.toUpperCase()}.INP`, `${problem}.inp`]) fs.writeFileSync(path.join(dir, f), input);
  const r = await runProc(lang.run[0], lang.run[1], dir, input, timeout);
  const f = outFile();
  return { r, got: f ? fs.readFileSync(path.join(dir, f), 'utf8') : r.out };
}

// So sánh bỏ qua khác biệt khoảng trắng.
export const sameOutput = (a: string, b: string) => a.trim().split(/\s+/).join(' ') === b.trim().split(/\s+/).join(' ');

export async function judge(sub: Pick<Submission, 'id' | 'problem' | 'lang' | 'code'> | { id: string; problem: string; lang: string; code: string }): Promise<Result> {
  const p = loadProblem(sub.problem), lang = LANGS[sub.lang];
  if (!lang) return { verdict: 'Lỗi hệ thống', detail: `Ngôn ngữ không hỗ trợ: ${sub.lang}`, ms: 0 };
  if (!p || !p.tests.length) return { verdict: 'Lỗi hệ thống', detail: 'Bài chưa có test.', ms: 0 };
  const dir = path.join(WORK_DIR, String(sub.id));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, lang.file), sub.code);
  try {
    if (lang.compile) {
      const c = await runProc(lang.compile[0], lang.compile[1], dir, '', 30000);
      if (c.code !== 0) return { verdict: 'Lỗi biên dịch', detail: (c.err || c.out).slice(0, 2000), ms: 0 };
    }
    const tl = p.timeLimit * (lang.timeFactor ?? 1);
    const tests: TestResult[] = [];
    let firstMsg = '';
    for (let i = 0; i < p.tests.length; i++) {
      const t = p.tests[i];
      const { r, got } = await runThemis(dir, sub.problem, lang, fs.readFileSync(t.input), tl + 500);
      const verdict = r.killed || r.ms > tl ? 'Quá thời gian' : r.code !== 0 ? 'Lỗi khi chạy'
        : sameOutput(got, fs.readFileSync(t.output, 'utf8')) ? 'Đúng' : 'Sai kết quả';
      if (verdict !== 'Đúng') firstMsg ||= `\ntest ${i + 1}${verdict === 'Lỗi khi chạy' ? `\n${r.err.slice(0, 1000)}` : ''}`;
      tests.push({ name: t.name, verdict, timeMs: r.ms, memoryKb: 0 });
    }
    const passed = tests.filter(t => t.verdict === 'Đúng').length;
    return {
      verdict: tests.find(t => t.verdict !== 'Đúng')?.verdict ?? 'Đúng', tests,
      detail: `${passed}/${tests.length} test${firstMsg}`, ms: Math.max(...tests.map(t => t.timeMs)),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Hàng đợi chấm lần lượt từng bài để đo thời gian ổn định hơn.
let judging = false;
export async function pump(): Promise<void> {
  if (judging) return;
  judging = true;
  try {
    let sub: Submission | undefined;
    while ((sub = db.prepare("SELECT * FROM submissions WHERE verdict IN ('Đang chờ', 'Đang chấm') ORDER BY id LIMIT 1").get() as Submission | undefined)) {
      db.prepare("UPDATE submissions SET verdict = 'Đang chấm' WHERE id = ?").run(sub.id);
      let res: Result;
      try { res = await judge(sub); } catch (e) { res = { verdict: 'Lỗi hệ thống', detail: String((e as Error).message), ms: 0 }; }
      applyResult({ id: sub.id, run: sub.run, verdict: res.verdict, detail: res.detail, timeMs: res.ms, tests: res.tests });
    }
  } finally { judging = false; }
}

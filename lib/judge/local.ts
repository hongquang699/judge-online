// Chấm ngay trong tiến trình web (chế độ dev, khi không có REDIS_URL).
// shortcut: chạy code thí sinh trực tiếp, KHÔNG có sandbox (chỉ giới hạn thời gian), bỏ qua checker.cpp và giới hạn bộ nhớ —
// chỉ dùng trên máy dev; chạy bằng Docker để chấm qua worker Rust + sandbox.
import fs from 'node:fs';
import path from 'node:path';
import type { Submission } from '../db.ts';
import { loadProblem } from '../problems/load.ts';
import { WORK_DIR } from '../config.ts';
import type { TestResult } from '../score/results.ts';
import { LANGS } from './languages.ts';
import { runProc, runThemis } from './run.ts';

export type Result = { verdict: string; detail: string; ms: number; tests?: TestResult[] };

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

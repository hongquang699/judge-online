// Sinh test: chương trình sinh input (Python) chạy với từng dòng tham số, lời giải mẫu chạy trên input đó ra output.
// Bản nháp lưu ở problems/<id>/testgen.json: không nằm trong gói đề gửi máy chấm, thí sinh không xem được.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { PROBLEM_ID } from '../problems/types.ts';
import { LANGS } from '../judge/languages.ts';

export type GenSetup = { lang: string; code: string; gen: string; args: string };
export type GenJob = { token: string; problem: string; lang: string; code: string; gen: string; args: string[][]; memoryLimit: number };
export type GenTest = { input: string; output: string; timeMs: number };
export type GenResult = { error: string } | { tests: GenTest[] };

export const GEN_TOKEN = /^[0-9a-f]{32}$/;
export const MAX_GEN_TESTS = 50; // khớp GEN_MAX_TESTS trong worker/src/gen.rs
const MAX_CODE = 64000;

const setupFile = (id: string) => {
  if (!PROBLEM_ID.test(id)) throw new Error('mã bài không hợp lệ');
  return path.join(PROBLEMS_DIR, id, 'testgen.json');
};

export function loadGenSetup(id: string): GenSetup {
  const s = { lang: 'cpp', code: '', gen: '', args: '' };
  try {
    const v = JSON.parse(fs.readFileSync(setupFile(id), 'utf8')) as Partial<GenSetup>;
    for (const k of ['lang', 'code', 'gen', 'args'] as const) if (typeof v[k] === 'string') s[k] = v[k];
  } catch { /* chưa có bản nháp */ }
  return s;
}

export function saveGenSetup(id: string, s: GenSetup): void {
  fs.writeFileSync(setupFile(id), JSON.stringify(s, null, 2));
}

/** Lỗi để báo admin, hoặc tham số của từng test (mỗi dòng một test, tách theo khoảng trắng). */
export function checkGenSetup(s: GenSetup): string | string[][] {
  if (!Object.hasOwn(LANGS, s.lang)) return 'Chọn ngôn ngữ của lời giải mẫu.';
  if (!s.code.trim()) return 'Dán lời giải mẫu.';
  if (!s.gen.trim()) return 'Dán chương trình sinh input (Python) hoặc bấm nhờ AI viết.';
  if (s.code.length > MAX_CODE || s.gen.length > MAX_CODE) return 'Mỗi chương trình tối đa 64 KB.';
  const lines = s.args.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > MAX_GEN_TESTS) return `Cần từ 1 đến ${MAX_GEN_TESTS} dòng tham số (mỗi dòng một test).`;
  if (lines.some(l => l.length > 200)) return 'Mỗi dòng tham số tối đa 200 ký tự.';
  return lines.map(l => l.split(/\s+/));
}

export const newGenToken = () => crypto.randomBytes(16).toString('hex');

/** Kết quả worker ghi ở judge:gen:<token>. */
export function parseGenResult(raw: string): GenResult {
  try {
    const v = JSON.parse(raw) as { error?: unknown; tests?: unknown };
    if (typeof v.error === 'string') return { error: v.error };
    if (Array.isArray(v.tests) && v.tests.every(t => typeof t?.input === 'string' && typeof t?.output === 'string')) {
      return { tests: (v.tests as GenTest[]).map(t => ({ input: t.input, output: t.output, timeMs: Number(t.timeMs) || 0 })) };
    }
  } catch { /* rơi xuống dưới */ }
  return { error: 'kết quả sinh test hỏng' };
}

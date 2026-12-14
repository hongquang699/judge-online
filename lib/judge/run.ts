// Chạy một chương trình trên máy này, không sandbox (chế độ dev; xem local.ts).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Lang } from './languages.ts';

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

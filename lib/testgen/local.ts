// Sinh test ở chế độ dev (không có REDIS_URL): như worker (worker/src/gen.rs) nhưng không sandbox, giống chấm local.
import fs from 'node:fs';
import path from 'node:path';
import { WORK_DIR } from '../config.ts';
import { LANGS } from '../judge/languages.ts';
import { runProc, runThemis, type Proc } from '../judge/local.ts';
import type { GenJob, GenResult, GenTest } from './setup.ts';

export async function generate(job: GenJob): Promise<GenResult> {
  const lang = LANGS[job.lang];
  if (!lang) return { error: `ngôn ngữ không hỗ trợ: ${job.lang}` };
  const dir = path.join(WORK_DIR, `gen-${job.token}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, lang.file), job.code);
  fs.writeFileSync(path.join(dir, 'gen.py'), job.gen);
  try {
    if (lang.compile) {
      const c = await runProc(lang.compile[0], lang.compile[1], dir, '', 30000);
      if (c.code !== 0) return { error: `lời giải mẫu: Lỗi biên dịch\n${(c.err || c.out).slice(0, 2000)}` };
    }
    const why = (r: Proc) => (r.killed ? 'quá 10 giây' : `mã thoát ${r.code}`) + `\n${r.err.slice(0, 1000)}`;
    const tests: GenTest[] = [];
    for (const [i, a] of job.args.entries()) {
      const at = `test ${i + 1} (${a.join(' ')})`;
      const g = await runProc(LANGS.py.run[0], ['gen.py', ...a], dir, '', 10000);
      if (g.killed || g.code !== 0) return { error: `${at}: chương trình sinh input lỗi: ${why(g)}` };
      const { r, got } = await runThemis(dir, job.problem, lang, Buffer.from(g.out), 10000);
      if (r.killed || r.code !== 0) return { error: `${at}: lời giải mẫu lỗi: ${why(r)}` };
      tests.push({ input: g.out, output: got, timeMs: r.ms });
    }
    return { tests };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// AI chạy local (Ollama) viết chương trình sinh input từ đề bài. AI KHÔNG viết output: output do lời giải mẫu chạy ra (lib/testgen/setup.ts).
// Ollama chạy ngoài Docker trên máy chủ (dùng được card đồ họa); web trong Docker gọi qua host.docker.internal.
import { db } from '../db.ts';

export const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:14b';
const TIMEOUT_MS = 10 * 60_000; // 14B chạy CPU có thể mất vài phút

// Công tắc AI, mặc định tắt. Tắt: không gọi AI nữa, hủy yêu cầu đang chạy và gỡ mô hình khỏi RAM để máy chấm có đủ tài nguyên.
export const aiEnabled = () => (db.prepare("SELECT value FROM settings WHERE key = 'ai'").get() as { value: string } | undefined)?.value === 'on';

const running = new Set<AbortController>();

export async function setAi(on: boolean): Promise<void> {
  db.prepare("INSERT INTO settings (key, value) VALUES ('ai', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(on ? 'on' : 'off');
  if (on) return;
  for (const c of running) c.abort(new Error('AI vừa bị tắt'));
  // Prompt rỗng + keep_alive 0: Ollama gỡ mô hình khỏi bộ nhớ. Ollama không chạy thì coi như đã tắt.
  await fetch(`${OLLAMA_URL}/api/generate`, { method: 'POST', body: JSON.stringify({ model: OLLAMA_MODEL, keep_alive: 0 }), signal: AbortSignal.timeout(10_000) })
    .catch(() => {});
}

/** Mô hình có đang nằm trong RAM không; null nếu không hỏi được Ollama (chưa chạy). */
export async function aiLoaded(): Promise<boolean | null> {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/ps`, { signal: AbortSignal.timeout(2000) });
    const { models } = await r.json() as { models?: { name: string }[] };
    return !!models?.some(m => m.name === OLLAMA_MODEL);
  } catch {
    return null;
  }
}

const prompt = (statement: string) => `You write test data generators for a programming contest problem.

Problem statement:
<<<
${statement.slice(0, 20000)}
>>>

Write a Python 3 program (standard library only) that prints exactly ONE valid input for this problem to stdout, in the exact input format of the statement.
- sys.argv[1] is an integer seed: call random.seed(int(sys.argv[1])) first.
- Further command-line arguments are up to you (for example the size n, or a mode such as "max" or "equal"); describe them in a comment at the top.
- Every value must respect every constraint in the statement. Never print anything else.
- It must finish in a few seconds even for the largest allowed input (build output with "\\n".join, write once).

Then list 10 to 20 argument lines, one per test: a few tiny cases, edge cases (minimum values, all equal, already sorted...), random medium cases, and several cases at the maximum constraints. Each line starts with a different seed.

Answer with exactly two code blocks and nothing else:
\`\`\`python
<the generator>
\`\`\`
\`\`\`text
<argument lines, e.g. "1 5">
\`\`\``;

/** Tách chương trình sinh input và các dòng tham số từ câu trả lời của AI. */
export function parseSuggestion(text: string): { gen: string; args: string } {
  const blocks = [...text.matchAll(/```([\w+-]*)[^\n]*\n([\s\S]*?)```/g)].map(m => ({ lang: m[1].toLowerCase(), body: m[2].trim() }));
  const gen = blocks.find(b => b.lang === 'python' || b.lang === 'py')?.body ?? blocks[0]?.body;
  if (!gen) throw new Error('AI không trả về chương trình, thử lại hoặc viết tay.');
  const args = blocks.find(b => b.body !== gen)?.body ?? '1';
  return { gen, args: args.split('\n').map(l => l.replace(/^(?:[-*]|\d+[.)])\s+/, '').trim()).filter(Boolean).join('\n') };
}

export async function suggestGenerator(statement: string): Promise<{ gen: string; args: string }> {
  if (!aiEnabled()) throw new Error('AI đang tắt, bật AI ở mục này trước.');
  const ctl = new AbortController();
  running.add(ctl);
  try {
    let res: Response;
    try {
      res = await fetch(`${OLLAMA_URL}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: OLLAMA_MODEL, prompt: prompt(statement), stream: false, options: { temperature: 0.2, num_ctx: 8192 } }),
        signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
    } catch (e) {
      if (ctl.signal.aborted) throw new Error('AI vừa bị tắt, đã hủy yêu cầu.');
      throw new Error(`Không gọi được AI ở ${OLLAMA_URL} (${(e as Error).message}). Kiểm tra Ollama đang chạy và đã tải mô hình ${OLLAMA_MODEL}.`);
    }
    if (!res.ok) throw new Error(`AI báo lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const { response } = await res.json() as { response?: string };
    return parseSuggestion(response ?? '');
  } finally {
    running.delete(ctl);
  }
}

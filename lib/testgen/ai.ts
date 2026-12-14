// Công tắc và trạng thái của AI chạy local (Ollama).
// Ollama chạy ngoài Docker trên máy chủ (dùng được card đồ họa); web trong Docker gọi qua host.docker.internal.
import { db } from '../db.ts';

export const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:14b';

// Công tắc AI, mặc định tắt. Tắt: không gọi AI nữa, hủy yêu cầu đang chạy và gỡ mô hình khỏi RAM để máy chấm có đủ tài nguyên.
export const aiEnabled = () => (db.prepare("SELECT value FROM settings WHERE key = 'ai'").get() as { value: string } | undefined)?.value === 'on';

export const running = new Set<AbortController>(); // yêu cầu đang chạy, tắt AI thì hủy hết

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

// Ghi kết quả từ worker vào DB. Worker giao ít nhất một lần nên kết quả có thể đến trùng: bản cuối đầu tiên thắng.
import { db } from '../db.ts';
import { loadProblem } from '../problems/load.ts';
import { bundle } from './bundle.ts';
import { scoreOf } from '../score/total.ts';
import type { TestResult } from '../score/results.ts';

export type WorkerResult = { id: number; run?: number; verdict: string; detail?: string; timeMs?: number; memoryKb?: number; tests?: TestResult[]; machine?: string; rev?: string };

/** null nếu không phải kết quả hợp lệ. */
export function parseResult(data: string | undefined): WorkerResult | null {
  try {
    const r = JSON.parse(data ?? '') as WorkerResult | null;
    return r && Number.isSafeInteger(r.id) && Number.isSafeInteger(r.run ?? 0) && typeof r.verdict === 'string' ? r : null;
  } catch {
    return null;
  }
}

/** true nếu bài phải gửi chấm lại: đề đã đổi sau khi gửi nên kết quả không khớp bộ test hiện tại. */
export function applyResult(res: WorkerResult): boolean {
  if (res.verdict === 'Đang chấm') {
    db.prepare("UPDATE submissions SET verdict = ? WHERE id = ? AND run = ? AND verdict = 'Đang chờ'").run(res.verdict, res.id, res.run ?? 0);
    return false;
  }
  if (res.rev && stale(res.id, res.rev)) {
    return db.prepare("UPDATE submissions SET run = run + 1, verdict = 'Đang chờ' WHERE id = ? AND run = ? AND verdict IN ('Đang chờ', 'Đang chấm')").run(res.id, res.run ?? 0).changes > 0;
  }
  const tests = Array.isArray(res.tests) ? res.tests : [];
  db.prepare("UPDATE submissions SET verdict = ?, detail = ?, time_ms = ?, memory_kb = ?, score = ?, tests = ?, machine = ? WHERE id = ? AND run = ? AND verdict IN ('Đang chờ', 'Đang chấm')")
    .run(res.verdict, String(res.detail ?? ''), (res.timeMs ?? 0) | 0, (res.memoryKb ?? 0) | 0, scoreFor(res.id, tests), tests.length ? JSON.stringify(tests) : '', String(res.machine ?? ''), res.id, res.run ?? 0);
  return false;
}

// Đề hỏng hoặc đã xóa không được làm mất verdict: điểm là 0, sửa đề rồi "Chấm lại".
function scoreFor(id: number, tests: TestResult[]): number {
  const s = db.prepare('SELECT problem FROM submissions WHERE id = ?').get(id) as { problem: string } | undefined;
  try {
    const p = s && loadProblem(s.problem);
    return p ? scoreOf(p, tests) : 0;
  } catch (e) {
    console.error('tính điểm bài', id, (e as Error).message);
    return 0;
  }
}

function stale(id: number, rev: string): boolean {
  const s = db.prepare('SELECT problem FROM submissions WHERE id = ?').get(id) as { problem: string } | undefined;
  try {
    return !!s && !!loadProblem(s.problem) && bundle(s.problem).rev !== rev;
  } catch {
    return false; // đề đang được ghi hoặc hỏng: nhận kết quả, quản trị viên chấm lại được
  }
}

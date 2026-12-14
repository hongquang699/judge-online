// Đưa bài đã nộp về trạng thái chờ chấm lại.
import { db, type Submission } from '../db.ts';

const RESET = "UPDATE submissions SET run = run + 1, verdict = 'Đang chờ', detail = '', tests = '', score = 0, time_ms = 0, memory_kb = 0 WHERE ";

/** Đưa mọi bài của đề về "Đang chờ" với lần chấm mới (kết quả của lần cũ đến sau bị bỏ); trả về các bài cần gửi chấm. */
export function resetForRejudge(problem: string): Submission[] {
  db.prepare(RESET + 'problem = ?').run(problem);
  return db.prepare('SELECT * FROM submissions WHERE problem = ? ORDER BY id').all(problem) as Submission[];
}

/** Như resetForRejudge nhưng cho một bài nộp; undefined nếu không có. */
export function resetSubmission(id: number): Submission | undefined {
  db.prepare(RESET + 'id = ?').run(id);
  return db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Submission | undefined;
}

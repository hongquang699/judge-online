import { db, type Submission } from '../db.ts';
import { loadProblem } from '../problems/load.ts';
import { parseTests } from './results.ts';
import { scoreOf } from './total.ts';

/** Tính lại điểm các bài đã chấm sau khi đổi điểm hoặc trọng số. */
export function rescore(problem: string): void {
  const p = loadProblem(problem);
  if (!p) return;
  const set = db.prepare('UPDATE submissions SET score = ? WHERE id = ?');
  for (const s of db.prepare("SELECT * FROM submissions WHERE problem = ? AND tests <> ''").all(problem) as Submission[]) {
    const results = parseTests(s.tests);
    if (results) set.run(scoreOf(p, results), s.id);
  }
}

import { db, type Submission } from '../db.ts';
import { judge, type Result } from './local.ts';
import { applyResult } from './results.ts';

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

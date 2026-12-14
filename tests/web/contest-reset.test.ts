// Reset kỳ thi.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../../lib/db.ts';
import { clearSubmissions } from '../../lib/submissions.ts';
import { leaderboard } from '../../lib/leaderboard.ts';
import { listProblems } from '../../lib/problems/load.ts';
import { applyResult } from '../../lib/judge/results.ts';
import { seedUsers } from './users.ts';

seedUsers();

test('reset kỳ thi: xóa bài nộp, giữ đề và tài khoản, kết quả muộn không ghi vào bài mới', () => {
  const users = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const problems = listProblems().length;
  db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (2, 'aplusb', 'cpp', '', 0, 7)").run();
  assert.ok(clearSubmissions() > 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM submissions').get() as { n: number }).n, 0);
  assert.ok(leaderboard().rows.every(r => r.total === 0 && r.attempts === 0));
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, users);
  assert.equal(listProblems().length, problems);
  // id được dùng lại sau khi xóa hết; run khác nên kết quả muộn của bài cũ bị bỏ qua
  const id = Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (2, 'aplusb', 'cpp', '', 0, 8)").run().lastInsertRowid);
  assert.equal(id, 1);
  applyResult({ id, run: 7, verdict: 'Đúng' });
  assert.equal((db.prepare('SELECT verdict FROM submissions WHERE id = ?').get(id) as { verdict: string }).verdict, 'Đang chờ');
});

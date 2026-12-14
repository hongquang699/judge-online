import { db } from './db.ts';
import { listProblems } from './problems/load.ts';

export type Rank = { username: string; name: string; total: number; scores: Record<string, number>; attempts: number; last: number | null };
export type Board = { problems: { id: string; title: string; points: number }[]; rows: Rank[] };

// Mỗi bài lấy lần nộp điểm cao nhất; tổng điểm giảm dần, hòa thì ai đạt tổng đó sớm hơn xếp trên.
// Không tính đề đã xóa hoặc đang ẩn; quản trị viên chỉ tính khi withAdmins.
export function leaderboard(withAdmins = false): Board {
  const problems = listProblems().filter(p => !p.hidden).map(({ id, title, points }) => ({ id, title, points }));
  const ids = new Set(problems.map(p => p.id));
  const users = db.prepare(`SELECT id, username, name FROM users${withAdmins ? '' : ' WHERE is_admin = 0'}`).all() as { id: number; username: string; name: string }[];
  const rows = new Map<number, Rank>(users.map(u => [u.id, { username: u.username, name: u.name, total: 0, scores: {}, attempts: 0, last: null }]));
  const best = db.prepare(`
    SELECT s.user_id, s.problem, s.score, MIN(s.created) AS at, m.n FROM submissions s
    JOIN (SELECT user_id, problem, MAX(score) AS score, COUNT(*) AS n FROM submissions GROUP BY user_id, problem) m
      ON m.user_id = s.user_id AND m.problem = s.problem AND m.score = s.score
    GROUP BY s.user_id, s.problem`).all() as { user_id: number; problem: string; score: number; at: number; n: number }[];
  for (const b of best) {
    const r = rows.get(b.user_id);
    if (!r || !ids.has(b.problem)) continue;
    r.scores[b.problem] = b.score;
    r.total = Math.round((r.total + b.score) * 100) / 100;
    r.attempts += b.n;
    if (b.score > 0) r.last = Math.max(r.last ?? 0, b.at);
  }
  const time = (r: Rank) => r.last ?? Number.MAX_SAFE_INTEGER;
  return { problems, rows: [...rows.values()].sort((a, b) => b.total - a.total || time(a) - time(b) || a.username.localeCompare(b.username)) };
}

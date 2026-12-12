// SQLite: users, sessions, submissions (+ migration cho DB cũ).
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './config.ts';

export type User = { id: number; username: string; name: string; is_admin: number };
export type Submission = {
  id: number; user_id: number; problem: string; lang: string; code: string;
  verdict: string; detail: string; time_ms: number; memory_kb: number; created: number;
  machine: string; run: number; score: number; tests: string; // tests: JSON TestResult[] (lib/score.ts), rỗng khi chưa chấm hoặc lỗi biên dịch
  username?: string; name?: string;
};

function open(): DatabaseSync {
  const db = new DatabaseSync(DB_FILE);
  // Nhiều tiến trình (next build, dev reload, test) có thể mở cùng file: chờ khóa thay vì báo lỗi ngay.
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, problem TEXT NOT NULL, lang TEXT NOT NULL,
  code TEXT NOT NULL, verdict TEXT NOT NULL DEFAULT 'Đang chờ', detail TEXT DEFAULT '', time_ms INTEGER DEFAULT 0,
  created INTEGER NOT NULL);
`);
  const hasColumn = (table: string, col: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(c => c.name === col);
  // Quyền quản trị: tài khoản đầu tiên tự thành admin (kể cả với DB cũ chưa có cột này).
  if (!hasColumn('users', 'is_admin')) {
    db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE users SET is_admin = 1 WHERE id = (SELECT MIN(id) FROM users)');
  }
  if (!hasColumn('submissions', 'memory_kb')) {
    db.exec('ALTER TABLE submissions ADD COLUMN memory_kb INTEGER NOT NULL DEFAULT 0');
  }
  if (!hasColumn('users', 'name')) {
    db.exec("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
    db.exec('UPDATE users SET name = username');
  }
  if (!hasColumn('submissions', 'score')) {
    db.exec('ALTER TABLE submissions ADD COLUMN score REAL NOT NULL DEFAULT 0');
    db.exec("UPDATE submissions SET score = 100 WHERE verdict = 'Đúng'"); // bài chấm trước khi có điểm: thang mặc định 100
  }
  if (!hasColumn('submissions', 'tests')) db.exec("ALTER TABLE submissions ADD COLUMN tests TEXT NOT NULL DEFAULT ''");
  if (!hasColumn('submissions', 'machine')) db.exec("ALTER TABLE submissions ADD COLUMN machine TEXT NOT NULL DEFAULT ''");
  if (!hasColumn('submissions', 'run')) db.exec('ALTER TABLE submissions ADD COLUMN run INTEGER NOT NULL DEFAULT 0'); // tăng mỗi lần chấm lại
  return db;
}

// Một kết nối cho cả tiến trình (Next có thể nạp module này nhiều lần: dev reload, instrumentation và trang).
// Mở khi dùng lần đầu, không mở lúc import: `next build` nạp module ở nhiều tiến trình song song mà không cần DB.
const g = globalThis as unknown as { __judgeDb?: DatabaseSync };
export const db = { prepare: (sql: string) => (g.__judgeDb ??= open()).prepare(sql) };

/** Cột cho bảng bài nộp; không lấy code và chi tiết vì trang tự cập nhật liên tục. */
export const ROW = 's.id, s.user_id, s.problem, s.lang, s.verdict, s.time_ms, s.memory_kb, s.created, s.score, s.tests, u.username, u.name';

/** Xóa mọi bài nộp: điểm và bảng xếp hạng tính từ bài nộp nên về 0; đề, tài liệu, tài khoản giữ nguyên.
 * Kết quả chấm muộn của bài cũ không ghi nhầm vào bài mới vì mỗi bài có `run` ngẫu nhiên. Trả về số bài đã xóa. */
export const clearSubmissions = () => Number(db.prepare('DELETE FROM submissions').run().changes);

export const getSubmission = (id: number) =>
  db.prepare('SELECT s.*, u.username, u.name FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.id = ?').get(id) as Submission | undefined;

/** Trạng thái từng bài của một người: đã từng đúng thì là "Đúng", chưa thì theo lần nộp mới nhất. */
export function statusByProblem(userId: number): Map<string, string> {
  const status = new Map<string, string>();
  const rows = db.prepare('SELECT problem, verdict FROM submissions WHERE user_id = ? ORDER BY id').all(userId) as { problem: string; verdict: string }[];
  for (const r of rows) if (status.get(r.problem) !== 'Đúng') status.set(r.problem, r.verdict);
  return status;
}

// Mở file SQLite, tạo bảng users, sessions, settings, submissions và nâng cấp DB cũ.
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './config.ts';

export function open(): DatabaseSync {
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

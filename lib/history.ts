// Lịch sử đăng nhập (login.db) và lịch sử nộp bài (nop-bai.db): hai file riêng cạnh judge.db, chỉ ghi thêm.
// Ghi cả lần bị từ chối, và còn nguyên khi xóa bài nộp hay xóa thí sinh.
// shortcut: không tự dọn dòng cũ, thêm bước dọn khi file lớn tới hàng trăm MB.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './config.ts';

const dir = path.dirname(DB_FILE);
export const LOGIN_DB_FILE = path.join(dir, 'login.db');
export const SUBMIT_DB_FILE = path.join(dir, 'nop-bai.db');

// Để trên globalThis và mở khi dùng lần đầu: cùng lý do như db.ts.
const g = globalThis as unknown as { __historyDb?: Map<string, DatabaseSync> };

function append(file: string, schema: string, sql: string, values: (string | number | null)[]): void {
  try {
    const dbs = (g.__historyDb ??= new Map());
    let db = dbs.get(file);
    if (!db) {
      db = new DatabaseSync(file);
      db.exec(`PRAGMA busy_timeout = 5000; ${schema}`);
      dbs.set(file, db);
    }
    db.prepare(sql).run(...values);
  } catch (e) {
    console.error(`Không ghi được ${path.basename(file)}:`, e); // lịch sử hỏng không được chặn đăng nhập hay nộp bài
  }
}

export function logLogin(username: string, result: string): void {
  append(LOGIN_DB_FILE,
    'CREATE TABLE IF NOT EXISTS logins (id INTEGER PRIMARY KEY, created INTEGER NOT NULL, username TEXT NOT NULL, result TEXT NOT NULL)',
    'INSERT INTO logins (created, username, result) VALUES (?, ?, ?)',
    [Date.now(), username.slice(0, 50), result]);
}

/** submissionId: id trong judge.db khi bài được nhận, null khi bị từ chối. */
export function logSubmit(username: string, problem: string, lang: string, result: string, submissionId: number | null = null): void {
  append(SUBMIT_DB_FILE,
    'CREATE TABLE IF NOT EXISTS submits (id INTEGER PRIMARY KEY, created INTEGER NOT NULL, username TEXT NOT NULL, problem TEXT NOT NULL, lang TEXT NOT NULL, result TEXT NOT NULL, submission_id INTEGER)',
    'INSERT INTO submits (created, username, problem, lang, result, submission_id) VALUES (?, ?, ?, ?, ?, ?)',
    [Date.now(), username, problem.slice(0, 100), lang.slice(0, 20), result, submissionId]);
}

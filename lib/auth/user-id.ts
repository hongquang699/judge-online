import { db } from '../db.ts';

/** Id chưa từng dùng: form cũ hay bài nộp dở của người đã xóa không được trỏ sang người mới. */
export function nextUserId(): number {
  const { n } = db.prepare("SELECT MAX(COALESCE((SELECT MAX(id) FROM users), 0), COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'last_user'), 0)) AS n").get() as { n: number };
  return n + 1;
}

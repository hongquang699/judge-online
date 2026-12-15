import { db } from '../db.ts';

/** Xóa thí sinh cùng bài nộp và phiên; false nếu không phải thí sinh. */
export function deleteUser(id: number): boolean {
  if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND is_admin = 0').get(id)) return false;
  db.prepare('BEGIN IMMEDIATE').run();
  try {
    db.prepare("INSERT INTO settings (key, value) VALUES ('last_user', ?) ON CONFLICT (key) DO UPDATE SET value = MAX(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER))").run(String(id));
    for (const sql of ['DELETE FROM sessions WHERE user_id = ?', 'DELETE FROM submissions WHERE user_id = ?', 'DELETE FROM users WHERE id = ?']) db.prepare(sql).run(id);
    db.prepare('COMMIT').run();
  } catch (e) {
    db.prepare('ROLLBACK').run();
    throw e;
  }
  return true;
}

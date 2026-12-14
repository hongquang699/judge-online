import { nextUserId } from '../auth/user-id.ts';
import { db } from '../db.ts';
import { hash } from './password.ts';
import type { Account } from './roster.ts';

/** Tạo tất cả hoặc không tạo ai. */
export async function createUsers(rows: Account[]): Promise<void> {
  const hashed = await Promise.all(rows.map(async r => ({ ...r, ...await hash(r.password) })));
  db.prepare('BEGIN IMMEDIATE').run();
  try {
    const add = db.prepare('INSERT INTO users (id, username, name, salt, hash) VALUES (?, ?, ?, ?, ?)');
    for (const r of hashed) {
      if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(r.username)) throw new Error(`Tên đăng nhập "${r.username}" đã có.`);
      add.run(nextUserId(), r.username, r.name, r.salt, r.hash);
    }
    db.prepare('COMMIT').run();
  } catch (e) {
    db.prepare('ROLLBACK').run();
    throw e;
  }
}

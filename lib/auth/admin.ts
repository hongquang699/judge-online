// Tài khoản admin do máy chủ đặt.
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { hashPass } from './password.ts';
import { nextUserId } from './user-id.ts';

export const ADMIN = 'admin';

/** Máy chủ đặt ADMIN_PASSWORD: giữ tài khoản admin đúng mật khẩu đó; đổi mật khẩu thì hủy các phiên cũ. */
export function ensureAdmin(password = process.env.ADMIN_PASSWORD): void {
  if (!password) return;
  const u = db.prepare('SELECT id, salt, hash, is_admin FROM users WHERE username = ?').get(ADMIN) as { id: number; salt: string; hash: string; is_admin: number } | undefined;
  if (u?.is_admin && u.hash === hashPass(password, u.salt)) return;
  const salt = crypto.randomBytes(16).toString('hex'), hash = hashPass(password, salt);
  if (u) {
    db.prepare('UPDATE users SET salt = ?, hash = ?, is_admin = 1 WHERE id = ?').run(salt, hash, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  } else {
    db.prepare("INSERT INTO users (id, username, name, salt, hash, is_admin) VALUES (?, ?, 'Quản trị', ?, ?, 1)").run(nextUserId(), ADMIN, salt, hash);
  }
}

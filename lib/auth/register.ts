// Tự đăng ký tài khoản, và công tắc bật/tắt việc đó.
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { ADMIN } from './admin.ts';
import { hashPass } from './password.ts';
import { checkName, checkPassword, checkUsername } from './rules.ts';
import { nextUserId } from './user-id.ts';

export const registrationOpen = () =>
  (db.prepare("SELECT value FROM settings WHERE key = 'registration'").get() as { value: string } | undefined)?.value !== 'off';

export function setRegistration(open: boolean): void {
  db.prepare("INSERT INTO settings (key, value) VALUES ('registration', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(open ? 'on' : 'off');
}

/** Trả về chuỗi lỗi, hoặc null nếu đăng ký thành công. Máy dev (không Redis, không ADMIN_PASSWORD): tài khoản đầu tiên là admin. */
export function register(username: string, password: string, name = username): string | null {
  if (!registrationOpen()) return 'Máy chủ đã tắt tự đăng ký, hãy xin tài khoản từ người quản lý.';
  name = name.trim().replace(/\s+/g, ' ');
  const bad = checkUsername(username) ?? checkName(name) ?? checkPassword(password);
  if (bad) return bad;
  if (process.env.ADMIN_PASSWORD && username.toLowerCase() === ADMIN) return 'Tên đăng nhập đã tồn tại.';
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return 'Tên đăng nhập đã tồn tại.';
  const salt = crypto.randomBytes(16).toString('hex');
  const first = !process.env.ADMIN_PASSWORD && !process.env.REDIS_URL && !db.prepare('SELECT 1 FROM users LIMIT 1').get();
  db.prepare('INSERT INTO users (id, username, name, salt, hash, is_admin) VALUES (?, ?, ?, ?, ?, ?)').run(nextUserId(), username, name, salt, hashPass(password, salt), first ? 1 : 0);
  return null;
}

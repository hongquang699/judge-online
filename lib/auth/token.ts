// Phiên đăng nhập: kiểm tra và hủy token.
import { db, type User } from '../db.ts';

export const TOKEN_RE = /^[a-f0-9]{64}$/;

/** Phiên hết hạn sau 30 ngày, khớp với thời hạn cookie: token bị lộ không dùng mãi được. */
export const SESSION_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

export function userByToken(token: string): User | null {
  if (!TOKEN_RE.test(token)) return null;
  return (db.prepare('SELECT u.id, u.username, u.name, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.created > ?').get(token, Date.now() - SESSION_MAX_AGE_MS) as User | undefined) ?? null;
}

export function logout(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

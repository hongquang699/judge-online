// Đăng nhập, khóa tạm khi đoán sai nhiều lần.
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { logLogin } from '../history.ts';
import { hashPass } from './password.ts';

// Chống đoán mật khẩu theo tên đăng nhập: 8 lần sai thì khóa tên đó 15 phút. Bộ nhớ trong tiến trình, khởi động lại là mất.
const MAX_FAILS = 8, LOCK_MS = 15 * 60 * 1000;
const fails = new Map<string, { n: number; until: number }>();

export const loginLocked = (username: string): boolean => (fails.get(username.toLowerCase())?.until ?? 0) > Date.now();

/** Trả về token phiên mới, hoặc null nếu sai tên/mật khẩu hoặc tên đang bị khóa. */
export function login(username: string, password: string): string | null {
  if (loginLocked(username)) {
    logLogin(username, 'Đang bị khóa');
    return null;
  }
  const key = username.toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as { id: number; salt: string; hash: string } | undefined;
  const ok = !!u && crypto.timingSafeEqual(Buffer.from(hashPass(password, u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
  if (!ok) {
    if (fails.size > 10000) fails.clear(); // tên ngẫu nhiên không làm bộ nhớ phình mãi
    const f = fails.get(key) ?? { n: 0, until: 0 };
    if (++f.n >= MAX_FAILS) { f.n = 0; f.until = Date.now() + LOCK_MS; }
    fails.set(key, f);
    logLogin(username, 'Sai tên hoặc mật khẩu');
    return null;
  }
  fails.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(token, u.id, Date.now());
  logLogin(username, 'Thành công');
  return token;
}

// Tài khoản: đăng ký, đăng nhập (scrypt), phiên đăng nhập. Không phụ thuộc Next để test được bằng node --test.
import crypto from 'node:crypto';
import { db, type User } from './db.ts';

const hashPass = (pass: string, salt: string) => crypto.scryptSync(pass, salt, 64).toString('hex');
export const TOKEN_RE = /^[a-f0-9]{64}$/;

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

/** Id chưa từng dùng: form cũ hay bài nộp dở của người đã xóa không được trỏ sang người mới. */
export function nextUserId(): number {
  const { n } = db.prepare("SELECT MAX(COALESCE((SELECT MAX(id) FROM users), 0), COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'last_user'), 0)) AS n").get() as { n: number };
  return n + 1;
}

export const registrationOpen = () =>
  (db.prepare("SELECT value FROM settings WHERE key = 'registration'").get() as { value: string } | undefined)?.value !== 'off';

// Trả về chuỗi lỗi hoặc null.
export const checkName = (name: string) => (!name || name.length > 60 || /\p{C}/u.test(name) ? 'Họ tên 1–60 ký tự.' : null);
export const checkUsername = (u: string) => (/^[a-zA-Z0-9_]{3,20}$/.test(u) ? null : 'Tên đăng nhập 3–20 ký tự (chữ, số, _).');
export const checkPassword = (p: string) => (p.length < 6 || p.length > 100 ? 'Mật khẩu 6–100 ký tự.' : null);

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

// Chống đoán mật khẩu theo tên đăng nhập: 8 lần sai thì khóa tên đó 15 phút. Bộ nhớ trong tiến trình, khởi động lại là mất.
const MAX_FAILS = 8, LOCK_MS = 15 * 60 * 1000;
const fails = new Map<string, { n: number; until: number }>();

export const loginLocked = (username: string): boolean => (fails.get(username.toLowerCase())?.until ?? 0) > Date.now();

/** Trả về token phiên mới, hoặc null nếu sai tên/mật khẩu hoặc tên đang bị khóa. */
export function login(username: string, password: string): string | null {
  if (loginLocked(username)) return null;
  const key = username.toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as { id: number; salt: string; hash: string } | undefined;
  const ok = !!u && crypto.timingSafeEqual(Buffer.from(hashPass(password, u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
  if (!ok) {
    if (fails.size > 10000) fails.clear(); // tên ngẫu nhiên không làm bộ nhớ phình mãi
    const f = fails.get(key) ?? { n: 0, until: 0 };
    if (++f.n >= MAX_FAILS) { f.n = 0; f.until = Date.now() + LOCK_MS; }
    fails.set(key, f);
    return null;
  }
  fails.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(token, u.id, Date.now());
  return token;
}

export function logout(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

/** Phiên hết hạn sau 30 ngày, khớp với thời hạn cookie: token bị lộ không dùng mãi được. */
export const SESSION_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

export function userByToken(token: string): User | null {
  if (!TOKEN_RE.test(token)) return null;
  return (db.prepare('SELECT u.id, u.username, u.name, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.created > ?').get(token, Date.now() - SESSION_MAX_AGE_MS) as User | undefined) ?? null;
}

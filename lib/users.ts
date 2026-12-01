// Quản lý thí sinh: nhập danh sách, đặt lại mật khẩu, xóa, bật/tắt tự đăng ký.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { ADMIN, nextUserId, checkName, checkPassword, checkUsername, registrationOpen } from './auth.ts';
import { db } from './db.ts';

export { registrationOpen };
export type Account = { name: string; username: string; password: string };

const MAX_ROWS = 500;
const CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'; // bỏ chữ dễ nhầm: i, l, o, 0, 1
const randomPassword = () => Array.from({ length: 8 }, () => CHARS[crypto.randomInt(CHARS.length)]).join('');
const scrypt = promisify(crypto.scrypt) as (pass: string, salt: string, len: number) => Promise<Buffer>;

async function hash(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: (await scrypt(password, salt, 64)).toString('hex') }; // bất đồng bộ: băm hàng trăm mật khẩu không làm đứng server
}

/** Đọc danh sách, mỗi dòng "Họ tên; tên đăng nhập; mật khẩu" (hai cột sau có thể thiếu). Ném lỗi "Dòng N: …" nếu có dòng sai. */
export function parseRoster(text: string, taken: Set<string>): Account[] {
  const lines = text.split(/\r?\n/).map((line, i) => ({ line, at: i + 1 })).filter(l => l.line.trim());
  if (!lines.length) throw new Error('Danh sách trống.');
  if (lines.length > MAX_ROWS) throw new Error(`Danh sách quá dài (tối đa ${MAX_ROWS} dòng).`);
  const used = new Set([...taken, ADMIN].map(u => u.toLowerCase()));
  const rows = lines.map(({ line, at }) => {
    const [rawName = '', username = '', password = '', ...rest] = line.split(/[;\t]/).map(x => x.trim()); // tab: dán từ Excel
    const name = rawName.replace(/\s+/g, ' ');
    const err = rest.some(Boolean) ? 'thừa cột' : name.includes(',') ? 'họ tên có dấu phẩy, hãy ngăn cột bằng dấu ;' : checkName(name) ?? (username ? checkUsername(username) : null) ?? (password ? checkPassword(password) : null)
      ?? (username && used.has(username.toLowerCase()) ? `tên đăng nhập "${username}" đã có` : null);
    if (err) throw new Error(`Dòng ${at}: ${err}`);
    if (username) used.add(username.toLowerCase());
    return { name, username, password: password || randomPassword() };
  });
  let n = 0;
  for (const r of rows) {
    while (!r.username) {
      const u = `ts${String(++n).padStart(2, '0')}`;
      if (!used.has(u)) r.username = u;
    }
  }
  return rows;
}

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

/** Mật khẩu mới, hoặc null nếu không phải thí sinh. */
export async function resetPassword(id: number): Promise<string | null> {
  if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND is_admin = 0').get(id)) return null;
  const password = randomPassword(), h = await hash(password);
  db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ? AND is_admin = 0').run(h.salt, h.hash, id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  return password;
}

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

export function setRegistration(open: boolean): void {
  db.prepare("INSERT INTO settings (key, value) VALUES ('registration', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(open ? 'on' : 'off');
}

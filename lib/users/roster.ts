// Đọc danh sách thí sinh dán vào.
import { ADMIN } from '../auth/admin.ts';
import { checkName, checkPassword, checkUsername } from '../auth/rules.ts';
import { randomPassword } from './password.ts';

export type Account = { name: string; username: string; password: string };

const MAX_ROWS = 500;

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

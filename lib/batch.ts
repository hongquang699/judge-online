// Chấm hàng loạt kiểu Themis: zip bài làm, mỗi thí sinh một thư mục, mỗi bài một file đặt tên theo mã bài (ts01/APLUSB.cpp).
import { randomInt } from 'node:crypto';
import { checkUsername } from './auth/rules.ts';
import { db, type Submission } from './db.ts';
import { LANGS, langOfFile } from './judge/languages.ts';
import { listProblems } from './problems/load.ts';
import { entries } from './zip.ts';
import { createUsers } from './users/create.ts';

export type Work = { user: string; problem: string; lang: string; code: string };

const MAX_CODE = 64000;
const randomPassword = () => Array.from({ length: 12 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

/** Bài làm trong zip; skipped: file bỏ qua kèm lý do. Thư mục thí sinh là thư mục chứa file (bỏ qua thư mục bọc ngoài như BaiLam/). */
export function readWorkZip(zip: Buffer): { works: Work[]; skipped: string[] } {
  const ids = new Set(listProblems().map(p => p.id));
  const works: Work[] = [], skipped: string[] = [];
  for (const e of entries(zip)) {
    if (e.name.endsWith('/') || e.name.startsWith('__MACOSX/')) continue;
    const parts = e.name.split('/'), file = parts.at(-1)!, user = parts.at(-2);
    const problem = file.replace(/\.[^.]*$/, '').toLowerCase(), lang = langOfFile(file);
    const why = !lang ? 'không phải file code' : !ids.has(problem) ? `không có bài "${problem}"` : !user ? 'không nằm trong thư mục thí sinh' : null;
    if (why) { skipped.push(`${e.name}: ${why}`); continue; }
    const data = e.data();
    if (data.length > MAX_CODE) { skipped.push(`${e.name}: quá 64 KB`); continue; }
    const code = new TextDecoder().decode(data); // bỏ BOM
    if (!code.trim()) { skipped.push(`${e.name}: file rỗng`); continue; }
    works.push({ user: user!, problem, lang: lang!, code });
  }
  return { works, skipped };
}

const findUser = (name: string) =>
  db.prepare('SELECT id, is_admin FROM users WHERE username = ? COLLATE NOCASE').get(name) as { id: number; is_admin: number } | undefined;

/** Tạo thí sinh còn thiếu (theo tên thư mục) rồi thêm bài nộp; bài trùng hệt lần trước thì bỏ. Trả về bài cần chấm. */
export async function addWorks(works: Work[], skipped: string[]): Promise<{ queued: Submission[]; created: string[] }> {
  const missing = [...new Set(works.map(w => w.user))].filter(u => !findUser(u));
  const bad = new Set(missing.filter(u => checkUsername(u)));
  for (const u of bad) skipped.push(`${u}/: tên thư mục không dùng làm tên đăng nhập được (3–20 ký tự chữ, số, _)`);
  const created = missing.filter(u => !bad.has(u));
  await createUsers(created.map(u => ({ name: u, username: u, password: randomPassword() }))); // thí sinh chỉ có tên, admin đặt lại mật khẩu nếu cần đăng nhập
  const queued: Submission[] = [];
  const now = Date.now();
  for (const w of works) {
    const u = findUser(w.user);
    if (!u) continue;
    if (u.is_admin) { skipped.push(`${w.user}/: là quản trị viên`); continue; }
    if (!Object.hasOwn(LANGS, w.lang)) continue;
    if (db.prepare("SELECT 1 FROM submissions WHERE user_id = ? AND problem = ? AND lang = ? AND code = ? AND verdict <> 'Lỗi hệ thống'").get(u.id, w.problem, w.lang, w.code)) {
      skipped.push(`${w.user}/${w.problem}: đã chấm bài này rồi`);
      continue;
    }
    const r = db.prepare('INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (?, ?, ?, ?, ?, ?)')
      .run(u.id, w.problem, w.lang, w.code, now, randomInt(2 ** 31));
    queued.push(db.prepare('SELECT * FROM submissions WHERE id = ?').get(Number(r.lastInsertRowid)) as Submission);
  }
  return { queued, created };
}

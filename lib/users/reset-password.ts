import { db } from '../db.ts';
import { hash, randomPassword } from './password.ts';

/** Mật khẩu mới, hoặc null nếu không phải thí sinh. */
export async function resetPassword(id: number): Promise<string | null> {
  if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND is_admin = 0').get(id)) return null;
  const password = randomPassword(), h = await hash(password);
  db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ? AND is_admin = 0').run(h.salt, h.hash, id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  return password;
}

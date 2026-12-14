// Phiên đăng nhập qua cookie `sid` (chỉ dùng trong Server Components / Server Actions).
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { userByToken } from './auth/token.ts';
import type { User } from './db.ts';

export const SESSION_COOKIE = 'sid';

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? userByToken(token) : null;
}

/** Trang chỉ dành cho người đã đăng nhập. */
export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect('/login');
}

/** Dùng trong Server Actions của admin: chưa đăng nhập thì về /login, không phải admin thì báo lỗi. */
export async function requireAdmin(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (!user.is_admin) throw new Error('Chỉ quản trị viên mới làm được việc này.');
  return user;
}

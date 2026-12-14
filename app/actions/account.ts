'use server';
// Đăng ký, đăng nhập, đăng xuất.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { login, loginLocked } from '@/lib/auth/login';
import { register } from '@/lib/auth/register';
import { SESSION_MAX_AGE_MS, logout } from '@/lib/auth/token';
import { SESSION_COOKIE } from '@/lib/session';
import { str, withError } from './form';

async function startSession(username: string, password: string, from: string) {
  const token = login(username, password);
  if (!token) redirect(withError(from, loginLocked(username) ? 'Đăng nhập sai quá nhiều lần, thử lại sau 15 phút.' : 'Sai tên đăng nhập hoặc mật khẩu.', { username }));
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_MAX_AGE_MS / 1000 });
  redirect('/');
}

export async function registerAction(form: FormData) {
  const username = str(form, 'username'), password = str(form, 'password'), name = str(form, 'name');
  const err = register(username, password, name);
  if (err) redirect(withError('/register', err, { username, name }));
  await startSession(username, password, '/register');
}

export async function loginAction(form: FormData) {
  await startSession(str(form, 'username'), str(form, 'password'), '/login');
}

export async function logoutAction() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) logout(token);
  jar.delete(SESSION_COOKIE);
  redirect('/');
}

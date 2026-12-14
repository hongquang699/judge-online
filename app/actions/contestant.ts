'use server';
// Quản lý thí sinh.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { setRegistration } from '@/lib/auth/register';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/session';
import { createUsers } from '@/lib/users/create';
import { deleteUser } from '@/lib/users/delete';
import { resetPassword } from '@/lib/users/reset-password';
import { parseRoster, type Account } from '@/lib/users/roster';
import { str } from './form';

export async function importUsersAction(_: unknown, form: FormData): Promise<{ error?: string; text?: string; accounts?: Account[] }> {
  await requireAdmin();
  const text = str(form, 'roster');
  try {
    const taken = new Set((db.prepare('SELECT username FROM users').all() as { username: string }[]).map(u => u.username));
    const accounts = parseRoster(text, taken);
    await createUsers(accounts);
    revalidatePath('/admin/thi-sinh');
    return { accounts };
  } catch (e) {
    return { error: `Chưa tạo tài khoản nào. ${(e as Error).message}`, text };
  }
}

export async function resetPasswordAction(_: unknown, form: FormData): Promise<{ password: string | null }> {
  await requireAdmin();
  return { password: await resetPassword(Number(str(form, 'id'))) };
}

export async function deleteUserAction(form: FormData) {
  await requireAdmin();
  deleteUser(Number(str(form, 'id')));
  redirect('/admin/thi-sinh');
}

export async function setRegistrationAction(form: FormData) {
  await requireAdmin();
  setRegistration(str(form, 'open') === '1');
  redirect('/admin/thi-sinh');
}

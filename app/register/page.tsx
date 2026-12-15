import type { Metadata } from 'next';
import { AuthForm } from '@/components/AuthForm';
import { registrationOpen } from '@/lib/auth/register';
import { registerAction } from '../actions/account';

export const metadata: Metadata = { title: 'Đăng ký' };

export default async function RegisterPage({ searchParams }: PageProps<'/register'>) {
  const { error, username, name } = await searchParams;
  if (!registrationOpen()) return <div className="narrow"><h1>Đăng ký</h1><p>Máy chủ đã tắt tự đăng ký, hãy xin tài khoản từ người quản lý.</p></div>;
  return <AuthForm action={registerAction} label="Đăng ký" isRegister error={error} username={username} name={name} />;
}

import type { Metadata } from 'next';
import { AuthForm } from '@/components/AuthForm';
import { loginAction } from '../actions/account';

export const metadata: Metadata = { title: 'Đăng nhập' };

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { error, username } = await searchParams;
  return <AuthForm action={loginAction} label="Đăng nhập" isRegister={false} error={error} username={username} />;
}

import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/session';

/** Kiểm tra quyền trong từng trang admin (không dựa vào layout vì layout không render lại khi chuyển trang). */
export async function adminGate(): Promise<React.ReactNode | null> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user.is_admin ? null : (
    <><h1>Không có quyền</h1><p>Chỉ quản trị viên mới vào được trang này.</p></>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { registrationOpen } from '@/lib/auth/register';
import { currentUser } from '@/lib/session';
import { logoutAction } from './actions/account';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Judge Online', template: '%s · Judge Online' } };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="vi">
      <body>
        <header>
          <Link className="brand" href="/">Judge Online</Link>
          <nav>
            <Link href="/">Nộp bài</Link>
            <Link href="/admin/problems">Đề bài</Link>
            <Link href="/submissions">Bài đã nộp</Link>
            <Link href="/tai-lieu">Tài liệu</Link>
            <Link href="/leaderboard">Xếp hạng</Link>
            {user?.is_admin ? <><Link href="/admin">Máy chủ</Link><Link href="/admin/thi-sinh">Thí sinh</Link><Link href="/admin/cham-loat">Chấm hàng loạt</Link></> : null}
          </nav>
          <div className="me">
            {user ? (
              <>
                <span>{user.name}</span>
                <form action={logoutAction}><button className="link">Đăng xuất</button></form>
              </>
            ) : (
              <>
                <Link href="/login">Đăng nhập</Link>
                {registrationOpen() ? <Link href="/register">Đăng ký</Link> : null}
              </>
            )}
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}

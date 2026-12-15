import type { Metadata } from 'next';
import Link from 'next/link';
import { NavLinks } from '@/components/NavLinks';
import { registrationOpen } from '@/lib/auth/register';
import { currentUser } from '@/lib/session';
import { logoutAction } from './actions/account';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Judge Online', template: '%s · Judge Online' } };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="vi" data-scroll-behavior="smooth">
      <body>
        <header className="top">
          <a className="skip" href="#noi-dung">Tới nội dung chính</a>
          <Link className="brand" href="/">Judge Online</Link>
          {user ? <NavLinks admin={!!user.is_admin} /> : null}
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
        <main id="noi-dung" tabIndex={-1}>{children}</main>
      </body>
    </html>
  );
}

'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS: [href: string, text: string, isHere: RegExp][] = [
  ['/', 'Nộp bài', /^\/$/],
  ['/admin/problems', 'Đề bài', /^\/(problem\/|admin\/(problem|new))/],
  ['/submissions', 'Bài đã nộp', /^\/submission/],
  ['/tai-lieu', 'Tài liệu', /^\/tai-lieu/],
  ['/leaderboard', 'Xếp hạng', /^\/leaderboard/],
];
const ADMIN: typeof LINKS = [
  ['/admin', 'Máy chủ', /^\/admin$/],
  ['/admin/thi-sinh', 'Thí sinh', /^\/admin\/thi-sinh/],
  ['/admin/cham-loat', 'Chấm hàng loạt', /^\/admin\/cham-loat/],
];

export function NavLinks({ admin }: { admin: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Trang">
      {[...LINKS, ...(admin ? ADMIN : [])].map(([href, text, isHere]) => (
        <Link key={href} href={href} aria-current={isHere.test(path) ? 'page' : undefined}>{text}</Link>
      ))}
    </nav>
  );
}

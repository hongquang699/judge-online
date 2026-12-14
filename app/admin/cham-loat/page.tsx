import type { Metadata } from 'next';
import Link from 'next/link';
import { adminGate } from '@/components/adminGate';
import { OkNote } from '@/components/OkNote';
import { ErrorNote } from '@/components/ErrorNote';
import { LiveRefresh } from '@/components/LiveRefresh';
import { db } from '@/lib/db';
import { listProblems } from '@/lib/problems/load';

export const metadata: Metadata = { title: 'Chấm hàng loạt' };

export default async function BatchPage({ searchParams }: PageProps<'/admin/cham-loat'>) {
  const denied = await adminGate();
  if (denied) return denied;
  const { ok, error, skipped } = await searchParams;
  const ids = listProblems().map(p => p.id.toUpperCase());
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE verdict IN ('Đang chờ', 'Đang chấm')").get() as { n: number };
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM submissions').get() as { total: number };
  return (
    <>
      {n ? <LiveRefresh /> : null}
      <div className="head">
        <h1>Chấm hàng loạt</h1>
        <a className="button second" href="/admin/diem">Tải bảng điểm (Excel)</a>
      </div>
      <ErrorNote error={error} />
      <OkNote ok={ok} />
      {typeof skipped === 'string' && skipped ? <details><summary>Các file bỏ qua</summary><pre tabIndex={0}>{skipped}</pre></details> : null}
      <p>Đã chấm <strong>{total - n}</strong>/{total} bài nộp, còn <strong>{n}</strong> bài đang chờ hoặc đang chấm. <Link href="/admin">Xem tiến độ</Link></p>
      <form action="/admin/cham-loat/upload" method="post" encType="multipart/form-data" className="card form" style={{ maxWidth: 760 }}>
        <p className="muted">
          Nén thư mục bài làm như Themis: mỗi thí sinh một thư mục (tên thư mục là tên đăng nhập), trong đó mỗi bài một file đặt tên theo mã bài,
          ví dụ <code>ts01/{ids[0] ?? 'BAI'}.cpp</code>, <code>ts02/{ids[0] ?? 'BAI'}.pas</code>. Thí sinh chưa có tài khoản được tạo tự động.
          Bài làm đọc <code>MABAI.INP</code> và ghi <code>MABAI.OUT</code>, hoặc dùng bàn phím/màn hình đều được.
        </p>
        <label>File zip bài làm<input type="file" name="zip" accept=".zip" required /></label>
        <button>Chấm tất cả</button>
      </form>
    </>
  );
}

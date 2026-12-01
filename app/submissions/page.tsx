import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh, SubmissionsTable } from '@/components/ui';
import { ROW, db, type Submission } from '@/lib/db';
import { isPending } from '@/lib/format';
import { listProblems } from '@/lib/problems';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Bài đã nộp' };

export default async function SubmissionsPage({ searchParams }: PageProps<'/submissions'>) {
  const user = await requireUser();
  const mine = (await searchParams).mine === '1';
  const sql = `SELECT ${ROW} FROM submissions s JOIN users u ON u.id = s.user_id ${mine ? 'WHERE s.user_id = ?' : ''} ORDER BY s.id DESC LIMIT 100`;
  const rows = db.prepare(sql).all(...(mine ? [user.id] : [])) as Submission[];
  const titles = Object.fromEntries(listProblems().map(p => [p.id, p.title]));
  return (
    <>
      <AutoRefresh when={rows.some(r => isPending(r.verdict))} />
      <h1>Bài đã nộp</h1>
      <p><Link href="/submissions">Tất cả</Link> · <Link href="/submissions?mine=1">Của tôi</Link></p>
      <SubmissionsTable rows={rows} titles={titles} />
    </>
  );
}

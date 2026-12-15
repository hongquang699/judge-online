import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh } from '@/components/AutoRefresh';
import { SubmissionsTable } from '@/components/SubmissionsTable';
import { ROW } from '@/lib/submissions';
import { db, type Submission } from '@/lib/db';
import { isPending } from '@/lib/format';
import { listProblems } from '@/lib/problems/load';
import { problemsFor } from '@/lib/problems/access';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Bài đã nộp' };

export default async function SubmissionsPage({ searchParams }: PageProps<'/submissions'>) {
  const user = await requireUser();
  const params = await searchParams;
  const mine = params.mine === '1';
  const bai = typeof params.bai === 'string' && params.bai ? params.bai : undefined;
  const hidden = user.is_admin ? [] : listProblems().filter(p => p.hidden).map(p => p.id);
  const where = [mine && 's.user_id = ?', bai && 's.problem = ?', hidden.length && `s.problem NOT IN (${hidden.map(() => '?')})`].filter(Boolean);
  const sql = `SELECT ${ROW} FROM submissions s JOIN users u ON u.id = s.user_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.id DESC LIMIT 100`;
  const rows = db.prepare(sql).all(...(mine ? [user.id] : []), ...(bai ? [bai] : []), ...hidden) as Submission[];
  const problems = problemsFor(user);
  const titles = Object.fromEntries(problems.map(p => [p.id, p.title]));
  const q = bai ? `bai=${encodeURIComponent(bai)}` : '';
  return (
    <>
      <AutoRefresh when={rows.some(r => isPending(r.verdict))} />
      <div className="head">
        <h1>Bài đã nộp</h1>
        <div className="row">
          <nav className="tabs" aria-label="Người nộp">
            <Link href={`/submissions${q && `?${q}`}`} aria-current={mine ? undefined : 'page'}>Tất cả</Link>
            <Link href={`/submissions?mine=1${q && `&${q}`}`} aria-current={mine ? 'page' : undefined}>Của tôi</Link>
          </nav>
          <form method="get" className="filter">
            {mine ? <input type="hidden" name="mine" value="1" /> : null}
            <select name="bai" defaultValue={bai ?? ''} aria-label="Lọc theo bài">
              <option value="">Mọi bài</option>
              {problems.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            <button type="submit" className="second">Lọc</button>
          </form>
        </div>
      </div>
      <SubmissionsTable rows={rows} titles={titles} />
    </>
  );
}

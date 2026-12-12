import type { Metadata } from 'next';
import Link from 'next/link';
import { LiveRefresh } from '@/components/LiveRefresh';
import { fmtScore, fmtTime } from '@/lib/format';
import { leaderboard } from '@/lib/leaderboard';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Bảng xếp hạng' };

export default async function LeaderboardPage({ searchParams }: PageProps<'/leaderboard'>) {
  const user = await requireUser();
  const withAdmins = !!user.is_admin && (await searchParams).admin === '1';
  const { problems, rows: all } = leaderboard(withAdmins);
  const rows = all.filter(r => r.total > 0); // chưa có điểm thì không hiện; trang quản trị và file Excel vẫn đủ mọi thí sinh
  return (
    <>
      <LiveRefresh seconds={5} />
      <h1>Bảng xếp hạng</h1>
      {user.is_admin ? <p><Link href={withAdmins ? '/leaderboard' : '/leaderboard?admin=1'}>{withAdmins ? 'Ẩn quản trị' : 'Hiện quản trị'}</Link></p> : null}
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Hạng</th><th>Họ tên</th>
                {problems.map(p => <th key={p.id}>{p.title} ({fmtScore(p.points)})</th>)}
                <th>Tổng</th><th>Đạt lúc</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.username} className={user?.username === r.username ? 'me-row' : undefined}>
                  <td>{i + 1}</td><td>{r.name} <span className="muted">{r.username}</span></td>
                  {problems.map(p => <td key={p.id}>{p.id in r.scores ? fmtScore(r.scores[p.id]) : '—'}</td>)}
                  <td><strong>{fmtScore(r.total)}</strong></td>
                  <td>{r.last ? fmtTime(r.last) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">Chưa có thí sinh nào có điểm.</p>}
    </>
  );
}

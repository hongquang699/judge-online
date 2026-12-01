import { scoresCsv } from '@/lib/csv';
import { leaderboard } from '@/lib/leaderboard';
import { currentUser } from '@/lib/session';

export async function GET() {
  if (!(await currentUser())?.is_admin) return new Response('Không có quyền', { status: 403 });
  return new Response(scoresCsv(leaderboard()), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="diem.csv"', 'Cache-Control': 'no-store' },
  });
}

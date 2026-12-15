import { fmtScore } from '@/lib/format';

/** Ô điểm: xanh đủ điểm, vàng được một phần hoặc đang chấm, đỏ 0 điểm, xám chưa nộp. */
export function ScoreBadge({ score, max, pending }: { score?: number; max: number; pending?: boolean }) {
  if (pending) return <span className="s part" role="img" aria-label="đang chấm">…</span>;
  if (score === undefined) return <span className="s none" role="img" aria-label="chưa nộp">—</span>;
  return <span className={`s ${score >= max ? 'ok' : score > 0 ? 'part' : 'bad'}`}>{fmtScore(score)}</span>;
}

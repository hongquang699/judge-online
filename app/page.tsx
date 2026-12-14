import Link from 'next/link';
import { SubmissionDetail } from '@/components/SubmissionDetail';
import { SubmitForm } from '@/components/SubmitForm';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ErrorNote } from '@/components/ErrorNote';
import { StatusMark } from '@/components/StatusMark';
import { Verdict } from '@/components/Verdict';
import { db, type Submission } from '@/lib/db';
import { statusByProblem } from '@/lib/submissions';
import { fmtScore, fmtTime, isPending } from '@/lib/format';
import { problemsFor } from '@/lib/problems/access';
import { requireUser } from '@/lib/session';

// Nộp bài: trái là danh sách bài kèm điểm cao nhất; phải là form, khung code và lần nộp mới nhất của bài đang chọn.
export default async function HomePage({ searchParams }: PageProps<'/'>) {
  const user = await requireUser();
  const { error, bai } = await searchParams;
  const problems = problemsFor(user);
  const best = new Map((db.prepare('SELECT problem, MAX(score) AS score FROM submissions WHERE user_id = ? GROUP BY problem').all(user.id) as { problem: string; score: number }[])
    .map(r => [r.problem, r.score]));
  const pending = new Set((db.prepare("SELECT DISTINCT problem FROM submissions WHERE user_id = ? AND verdict IN ('Đang chờ', 'Đang chấm')").all(user.id) as { problem: string }[])
    .map(r => r.problem));
  const status = statusByProblem(user.id);
  const badge = (id: string, points: number): [string, string] => {
    const score = best.get(id);
    if (pending.has(id)) return ['wait', '…'];
    if (score === undefined) return ['', '—'];
    return [score >= points ? 'ok' : score > 0 ? 'part' : 'bad', fmtScore(score)];
  };
  const selected = problems.find(p => p.id === bai);
  const last = selected && db.prepare('SELECT * FROM submissions WHERE user_id = ? AND problem = ? ORDER BY id DESC LIMIT 1').get(user.id, selected.id) as Submission | undefined;
  return (
    <>
      <AutoRefresh when={pending.size > 0} />
      <h1>Nộp bài</h1>
      <ErrorNote error={error} />
      <div className="split">
        <section>
          <h2>Danh sách bài</h2>
          <ul className="tasks">
            {problems.map(p => {
              const [cls, text] = badge(p.id, p.points);
              return (
                <li key={p.id}>
                  <Link href={`/?bai=${p.id}`} aria-current={p.id === selected?.id || undefined}>
                    <span className={`badge ${cls}`} aria-label={cls === 'wait' ? 'đang chấm' : `điểm ${text}`}>{text}</span>
                    <span>{p.title}<br />{status.has(p.id) ? <StatusMark v={status.get(p.id)} /> : null}<span className="muted">{p.id} · {fmtScore(p.points)} điểm{p.hidden ? ' · đang ẩn' : ''}</span></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
        <section>
          {problems.length ? <SubmitForm user={user.username} problems={problems} selected={selected?.id} /> : <p className="muted">Chưa có đề bài.</p>}
          {!selected ?<p className="muted">Chọn một bài để xem đề, kết quả và code đã nộp.</p> : (
            <>
              <h2>{selected.title}</h2>
              <p><Link href={`/problem/${selected.id}`}>Xem đề</Link></p>
              {last ? (
                <>
                  <p><Link href={`/submission/${last.id}`}>Lần nộp #{last.id}</Link> lúc {fmtTime(last.created)}: <Verdict v={last.verdict} />{isPending(last.verdict) ? '…' : ''}</p>
                  <SubmissionDetail s={last} user={user} problem={selected} />
                </>
              ) : <p className="muted">Bạn chưa nộp bài này.</p>}
            </>
          )}
        </section>
      </div>
    </>
  );
}

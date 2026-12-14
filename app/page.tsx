import Link from 'next/link';
import { SubmissionDetail } from '@/components/SubmissionDetail';
import { SubmitForm } from '@/components/SubmitForm';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ErrorNote } from '@/components/ErrorNote';
import { TaskList } from '@/components/TaskList';
import { Verdict } from '@/components/Verdict';
import { db, type Submission } from '@/lib/db';
import { statusByProblem } from '@/lib/submissions';
import { fmtTime, isPending } from '@/lib/format';
import { problemsFor } from '@/lib/problems/access';
import { requireUser } from '@/lib/session';

// Nộp bài: danh sách bài kèm điểm cao nhất, form và khung code, rồi lần nộp mới nhất.
export default async function HomePage({ searchParams }: PageProps<'/'>) {
  const user = await requireUser();
  const { error, bai } = await searchParams;
  const problems = problemsFor(user);
  const best = new Map((db.prepare('SELECT problem, MAX(score) AS score FROM submissions WHERE user_id = ? GROUP BY problem').all(user.id) as { problem: string; score: number }[])
    .map(r => [r.problem, r.score]));
  const pending = new Set((db.prepare("SELECT DISTINCT problem FROM submissions WHERE user_id = ? AND verdict IN ('Đang chờ', 'Đang chấm')").all(user.id) as { problem: string }[])
    .map(r => r.problem));
  const status = statusByProblem(user.id);
  const selected = problems.find(p => p.id === bai);
  const last = selected && db.prepare('SELECT * FROM submissions WHERE user_id = ? AND problem = ? ORDER BY id DESC LIMIT 1').get(user.id, selected.id) as Submission | undefined;
  return (
    <>
      <AutoRefresh when={pending.size > 0} />
      <h1 className="sr">Nộp bài</h1>
      <div className="work">
        <TaskList selected={selected?.id} tasks={problems.map(p => ({
          id: p.id, title: p.title, points: p.points, hidden: p.hidden, score: best.get(p.id), pending: pending.has(p.id), status: status.get(p.id),
        }))} />
        <section className="pane" aria-label="Bài làm">
          {selected ? (
            <div className="head">
              <h2>{selected.title}</h2>
              <Link href={`/problem/${selected.id}`}>Xem đề</Link>
            </div>
          ) : null}
          <ErrorNote error={error} />
          {problems.length ? <SubmitForm user={user.username} problems={problems} selected={selected?.id} /> : <p className="muted">Chưa có đề bài.</p>}
        </section>
        <section className="pane" aria-label="Kết quả">
          <h2>Kết quả</h2>
          {!selected ? <p className="muted">Chọn một bài để xem kết quả và code đã nộp.</p> : last ? (
            <>
              <p><Link href={`/submission/${last.id}`}>Lần nộp #{last.id}</Link> lúc {fmtTime(last.created)}{isPending(last.verdict) ? <>: <Verdict v={last.verdict} />…</> : null}</p>
              <SubmissionDetail s={last} user={user} problem={selected} />
            </>
          ) : <p className="muted">Bạn chưa nộp bài này.</p>}
        </section>
      </div>
    </>
  );
}

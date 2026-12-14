import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { deleteSubmissionAction } from '@/app/actions/submission';
import { rejudgeSubmissionAction } from '@/app/actions/rejudge';
import { ConfirmButton } from '@/components/ConfirmButton';
import { SubmissionDetail } from '@/components/SubmissionDetail';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Verdict } from '@/components/Verdict';
import { getSubmission } from '@/lib/submissions';
import { fmtMemory, fmtTime, isPending } from '@/lib/format';
import { LANGS } from '@/lib/judge/languages';
import { loadProblem } from '@/lib/problems/load';
import { requireUser } from '@/lib/session';

export async function generateMetadata({ params }: PageProps<'/submission/[id]'>): Promise<Metadata> {
  return { title: `Bài nộp #${(await params).id}` };
}

export default async function SubmissionPage({ params }: PageProps<'/submission/[id]'>) {
  const { id } = await params;
  const s = /^\d+$/.test(id) ? getSubmission(Number(id)) : undefined;
  if (!s) notFound();
  const user = await requireUser();
  const p = loadProblem(s.problem);
  if (p?.hidden && !user.is_admin) notFound();
  return (
    <>
      <AutoRefresh when={isPending(s.verdict)} />
      <div className="head">
        <h1>Bài nộp #{s.id}</h1>
        {user.is_admin ? (
          <div className="row">
            <form action={rejudgeSubmissionAction}><input type="hidden" name="id" value={s.id} /><button className="second">Chấm lại</button></form>
            <form action={deleteSubmissionAction}>
              <input type="hidden" name="id" value={s.id} />
              <ConfirmButton className="danger" message={`Hủy kết quả bài nộp #${s.id}? Bài nộp bị xóa, điểm tính lại theo các bài còn lại.`}>Hủy kết quả</ConfirmButton>
            </form>
          </div>
        ) : null}
      </div>
      <dl className="stats small">
        <div><dt>Bài</dt><dd><Link href={`/problem/${s.problem}`}>{p?.title ?? s.problem}</Link></dd></div>
        <div><dt>Người nộp</dt><dd>{s.name || s.username}</dd></div>
        <div><dt>Ngôn ngữ</dt><dd>{LANGS[s.lang]?.name ?? s.lang}</dd></div>
        <div><dt>Thời gian</dt><dd>{s.time_ms} ms</dd></div>
        <div><dt>Bộ nhớ</dt><dd>{fmtMemory(s.memory_kb)}</dd></div>
        <div><dt>Lúc nộp</dt><dd>{fmtTime(s.created)}</dd></div>
      </dl>
      {isPending(s.verdict) ? <p className="result"><Verdict v={s.verdict} />…</p> : null}
      <SubmissionDetail s={s} user={user} problem={p} />
    </>
  );
}

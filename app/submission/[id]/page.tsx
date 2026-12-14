import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { deleteSubmissionAction } from '@/app/actions/submission';
import { rejudgeSubmissionAction } from '@/app/actions/rejudge';
import { ConfirmButton } from '@/components/ConfirmButton';
import { SubmissionDetail } from '@/components/SubmissionDetail';
import { AutoRefresh } from '@/components/AutoRefresh';
import { SubmissionsTable } from '@/components/SubmissionsTable';
import { getSubmission } from '@/lib/submissions';
import { isPending } from '@/lib/format';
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
      <h1>Bài nộp #{s.id}</h1>
      <SubmissionsTable rows={[s]} titles={{ [s.problem]: p?.title ?? s.problem }} />
      {user.is_admin ? (
        <div style={{ display: 'flex', gap: '0.5rem', margin: '1rem 0' }}>
          <form action={rejudgeSubmissionAction}><input type="hidden" name="id" value={s.id} /><button>Chấm lại</button></form>
          <form action={deleteSubmissionAction}>
            <input type="hidden" name="id" value={s.id} />
            <ConfirmButton className="danger" message={`Hủy kết quả bài nộp #${s.id}? Bài nộp bị xóa, điểm tính lại theo các bài còn lại.`}>Hủy kết quả</ConfirmButton>
          </form>
        </div>
      ) : null}
      <SubmissionDetail s={s} user={user} problem={p} />
    </>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SubmissionDetail } from '@/components/SubmissionDetail';
import { AutoRefresh, SubmissionsTable } from '@/components/ui';
import { getSubmission } from '@/lib/db';
import { isPending } from '@/lib/format';
import { loadProblem } from '@/lib/problems';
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
  return (
    <>
      <AutoRefresh when={isPending(s.verdict)} />
      <h1>Bài nộp #{s.id}</h1>
      <SubmissionsTable rows={[s]} titles={{ [s.problem]: p?.title ?? s.problem }} />
      <SubmissionDetail s={s} user={user} problem={p} />
    </>
  );
}

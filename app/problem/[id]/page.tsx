import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProblemStatement } from '@/components/ProblemStatement';
import { SubmitForm } from '@/components/SubmitForm';
import { ErrorNote } from '@/components/ErrorNote';
import { problemFor } from '@/lib/problems/access';
import { requireUser } from '@/lib/session';

export async function generateMetadata({ params }: PageProps<'/problem/[id]'>): Promise<Metadata> {
  return { title: problemFor((await params).id, await requireUser())?.title ?? 'Không tìm thấy' };
}

export default async function ProblemPage({ params, searchParams }: PageProps<'/problem/[id]'>) {
  const user = await requireUser();
  const p = problemFor((await params).id, user);
  if (!p) notFound();
  const { error } = await searchParams;
  return (
    <div className="work">
      <ProblemStatement problem={p} />
      <section className="pane">
        <h2>Nộp bài</h2>
        <ErrorNote error={error} />
        <SubmitForm user={user.username} problems={[p]} only />
      </section>
    </div>
  );
}

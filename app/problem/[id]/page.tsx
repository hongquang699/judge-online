import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SubmitForm } from '@/components/SubmitForm';
import { ErrorNote } from '@/components/ErrorNote';
import { LANGS } from '@/lib/judge/languages';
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
    <>
      <h1>{p.title}</h1>
      <p className="muted">Giới hạn thời gian: {p.timeLimit} ms
        {Object.values(LANGS).filter(l => l.timeFactor).map(l => ` (${l.name}: ${p.timeLimit * l.timeFactor!} ms)`)} · Bộ nhớ: {p.memoryLimit} MB · {p.tests.length} câu · {p.points} điểm</p>
      {p.statement ? <div className="card statement">{p.statement}</div> : null}
      {p.file ? (
        <>
          <p><a href={`/problem/${p.id}/file`} target="_blank">Mở file đề ({p.file.split('.')[1]})</a></p>
          {p.file.endsWith('.pdf') ? <iframe className="pdf" src={`/problem/${p.id}/file`} title="File đề" /> : null}
        </>
      ) : null}
      <h2>Nộp bài</h2>
      <ErrorNote error={error} />
      <SubmitForm user={user.username} problems={[p]} only />
    </>
  );
}

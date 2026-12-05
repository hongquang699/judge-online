import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DeleteProblemForm, ProblemForm, RejudgeForm, TestsSection, UploadForm, adminGate } from '@/components/admin';
import { TestGenSection } from '@/components/TestGen';
import { ErrorNote } from '@/components/ui';
import { loadProblem } from '@/lib/problems';

export async function generateMetadata({ params }: PageProps<'/admin/problem/[id]'>): Promise<Metadata> {
  return { title: `Sửa: ${loadProblem((await params).id)?.title ?? 'không tìm thấy'}` };
}

export default async function EditProblemPage({ params, searchParams }: PageProps<'/admin/problem/[id]'>) {
  const denied = await adminGate();
  if (denied) return denied;
  const p = loadProblem((await params).id);
  if (!p) notFound();
  const { error, ok, gen, generr, genok } = await searchParams;
  const one = (v: string | string[] | undefined) => typeof v === 'string' ? v : undefined;
  return (
    <>
      <h1>Sửa: {p.title}</h1>
      <p><Link href={`/problem/${p.id}`}>Xem trang đề</Link></p>
      <ErrorNote error={error} />
      {typeof ok === 'string' ? <p className="v ok" role="status">Xong: {ok}.</p> : null}
      <ProblemForm problem={p} />
      <UploadForm problem={p} />
      <TestsSection problem={p} />
      <TestGenSection problem={p} token={one(gen)} error={one(generr)} ok={one(genok)} />
      <RejudgeForm problem={p} />
      <DeleteProblemForm problem={p} />
    </>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DeleteProblemForm } from '@/components/DeleteProblemForm';
import { ProblemForm } from '@/components/ProblemForm';
import { RejudgeForm } from '@/components/RejudgeForm';
import { TestsSection } from '@/components/TestsSection';
import { UploadForm } from '@/components/UploadForm';
import { adminGate } from '@/components/adminGate';
import { OkNote } from '@/components/OkNote';
import { TestGenSection } from '@/components/TestGen';
import { ErrorNote } from '@/components/ErrorNote';
import { loadProblem } from '@/lib/problems/load';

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
      <div className="head">
        <h1>Sửa: {p.title}</h1>
        <Link className="button second" href={`/problem/${p.id}`}>Xem trang đề</Link>
      </div>
      <ErrorNote error={error} />
      <OkNote ok={ok} />
      <div className="sections">
        <nav aria-label="Các mục của đề">
          <a href="#de">Thông tin đề</a>
          <a href="#tai-file">Tải file lên</a>
          <a href="#tests">Test</a>
          <a href="#sinh-test">Sinh test tự động</a>
          <a href="#cham-lai">Chấm lại</a>
          <a href="#xoa">Xóa đề</a>
        </nav>
        <div id="de">
          <ProblemForm problem={p} />
          <UploadForm problem={p} />
          <TestsSection problem={p} />
          <TestGenSection problem={p} token={one(gen)} error={one(generr)} ok={one(genok)} />
          <RejudgeForm problem={p} />
          <DeleteProblemForm problem={p} />
        </div>
      </div>
    </>
  );
}

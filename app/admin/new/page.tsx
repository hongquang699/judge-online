import type { Metadata } from 'next';
import { ProblemForm } from '@/components/ProblemForm';
import { adminGate } from '@/components/adminGate';
import { ErrorNote } from '@/components/ErrorNote';

export const metadata: Metadata = { title: 'Tạo bài mới' };

export default async function NewProblemPage({ searchParams }: PageProps<'/admin/new'>) {
  const denied = await adminGate();
  if (denied) return denied;
  return (
    <>
      <h1>Tạo bài mới</h1>
      <ErrorNote error={(await searchParams).error} />
      <ProblemForm />
    </>
  );
}

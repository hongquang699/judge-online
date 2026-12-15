'use server';
// Chấm lại.
import { redirect } from 'next/navigation';
import { dispatch } from '@/lib/judge';
import { loadProblem } from '@/lib/problems/load';
import { resetForRejudge, resetSubmission } from '@/lib/score/rejudge';
import { requireAdmin } from '@/lib/session';
import { str } from './form';

export async function rejudgeAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  if (!loadProblem(id)) redirect('/admin/problems');
  for (const s of resetForRejudge(id)) await dispatch(s);
  redirect('/admin');
}

export async function rejudgeSubmissionAction(form: FormData) {
  await requireAdmin();
  const id = Number(str(form, 'id'));
  const s = resetSubmission(id);
  if (!s) redirect('/submissions');
  await dispatch(s);
  redirect(`/submission/${id}`);
}

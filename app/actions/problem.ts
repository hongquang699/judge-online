'use server';
// Quản trị đề: tạo, sửa, ẩn/hiện, xóa.
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { deleteProblem } from '@/lib/problems/delete';
import { loadProblem, problemExists } from '@/lib/problems/load';
import { saveProblem } from '@/lib/problems/save';
import { PROBLEM_ID } from '@/lib/problems/types';
import { validateProblem } from '@/lib/problems/validate';
import { rescore } from '@/lib/score/rescore';
import { requireAdmin } from '@/lib/session';
import { str, withError } from './form';

const readMeta = (f: FormData) => ({
  title: str(f, 'title').trim(),
  timeLimit: Number(str(f, 'timeLimit')),
  memoryLimit: Number(str(f, 'memoryLimit')),
  points: Number(str(f, 'points')),
  statement: str(f, 'statement').replace(/\r\n/g, '\n'),
});

export async function createProblemAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id').trim(), meta = readMeta(form);
  const err = !PROBLEM_ID.test(id) ? 'Mã bài chỉ gồm a-z, 0-9, - và _ (tối đa 30 ký tự).'
    : problemExists(id) ? 'Mã bài đã tồn tại.'
    : db.prepare('SELECT 1 FROM submissions WHERE problem = ? LIMIT 1').get(id) ? 'Mã này còn bài nộp của đề đã xóa, hãy dùng mã khác.' : validateProblem(meta);
  if (err) redirect(withError('/admin/new', err));
  saveProblem(id, { ...meta, weights: {} });
  redirect(`/admin/problem/${id}`);
}

export async function updateProblemAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  const old = loadProblem(id);
  if (!old) redirect('/admin/problems');
  const meta = readMeta(form);
  const err = validateProblem(meta);
  if (err) redirect(withError(`/admin/problem/${id}`, err));
  saveProblem(id, { ...old, ...meta });
  rescore(id);
  redirect(`/admin/problem/${id}`);
}

export async function setHiddenAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), p = loadProblem(id);
  if (p) saveProblem(id, { ...p, hidden: str(form, 'hidden') === '1' });
  redirect('/admin/problems');
}

export async function deleteProblemAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  try {
    if (PROBLEM_ID.test(id) && problemExists(id)) deleteProblem(id);
  } catch (e) {
    redirect(withError(`/admin/problem/${id}`, `Chưa xóa được đề (có thể đang được chấm): ${(e as Error).message}`));
  }
  redirect('/admin/problems');
}

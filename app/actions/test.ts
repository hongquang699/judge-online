'use server';
// Bộ test của đề và cách tính điểm.
import { redirect } from 'next/navigation';
import { loadProblem } from '@/lib/problems/load';
import { saveProblem } from '@/lib/problems/save';
import { addTest, deleteTest } from '@/lib/problems/tests';
import { parseGroups } from '@/lib/score/groups';
import { rescore } from '@/lib/score/rescore';
import { requireAdmin } from '@/lib/session';
import { str, withError } from './form';

export async function addTestAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  if (!loadProblem(id)) redirect('/admin/problems');
  const input = str(form, 'input').replace(/\r\n/g, '\n'), output = str(form, 'output').replace(/\r\n/g, '\n');
  if (!output.trim()) redirect(withError(`/admin/problem/${id}`, 'Output không được rỗng.'));
  addTest(id, input, output);
  redirect(`/admin/problem/${id}#tests`);
}

export async function deleteTestAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), test = str(form, 'test');
  if (loadProblem(id)) { // deleteTest chỉ xóa test có trong danh sách
    deleteTest(id, test);
    rescore(id);
  }
  redirect(`/admin/problem/${id}#tests`);
}

export async function saveWeightsAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), p = loadProblem(id);
  if (!p) redirect('/admin/problems');
  const weights = Object.fromEntries(p.tests.map(t => [t.name, form.has(`w_${t.name}`) ? Number(str(form, `w_${t.name}`)) : p.weights[t.name] ?? 1]));
  const all = Object.values(weights);
  if (all.some(w => !Number.isFinite(w) || w < 0 || w > 10000) || !all.some(w => w > 0)) {
    redirect(withError(`/admin/problem/${id}`, 'Trọng số phải từ 0 đến 10000 và ít nhất một test lớn hơn 0.'));
  }
  const field = (prefix: string) => Object.fromEntries([...form.keys()].filter(k => k.startsWith(prefix)).map(k => [k.slice(prefix.length), str(form, k)]));
  let subtasks;
  try {
    subtasks = parseGroups(p.tests.map(t => t.name), field('g_'), field('p_'));
  } catch (e) {
    redirect(withError(`/admin/problem/${id}`, (e as Error).message));
  }
  saveProblem(id, { ...p, points: subtasks.length ? p.points : p.basePoints!, weights, subtasks });
  rescore(id);
  redirect(`/admin/problem/${id}?${new URLSearchParams({ ok: 'đã lưu cách tính điểm và tính lại điểm' })}`);
}

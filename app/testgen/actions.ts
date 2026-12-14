'use server';
// Sinh test: AI viết chương trình sinh input, máy chấm chạy nó rồi chạy lời giải mẫu ra output (xem lib/testgen/).
import { redirect } from 'next/navigation';
import { genResult, startGen } from '@/lib/judge';
import { importTests } from '@/lib/problems/tests';
import { loadProblem } from '@/lib/problems/load';
import { rescore } from '@/lib/score/rescore';
import { requireAdmin } from '@/lib/session';
import { setAi } from '@/lib/testgen/ai';
import { suggestGenerator } from '@/lib/testgen/suggest';
import { GEN_TOKEN, checkGenSetup, newGenToken, saveGenSetup, type GenSetup } from '@/lib/testgen/setup';
import { str } from '../actions/form';

const genSetup = (form: FormData): GenSetup => ({ lang: str(form, 'lang'), code: str(form, 'code'), gen: str(form, 'gen'), args: str(form, 'args') });
const genPage = (id: string, q: Record<string, string>) => `/admin/problem/${id}?${new URLSearchParams(q)}#sinh-test`;

export async function setAiAction(form: FormData) {
  await requireAdmin();
  const on = str(form, 'on') === '1';
  await setAi(on);
  redirect(genPage(str(form, 'id'), { genok: on ? 'đã bật AI' : 'đã tắt AI và gỡ mô hình khỏi RAM' }));
}

export async function suggestGenAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), p = loadProblem(id);
  if (!p) redirect('/admin/problems');
  const s = genSetup(form);
  saveGenSetup(id, s);
  if (!p.statement.trim()) redirect(genPage(id, { generr: 'Đề chưa có nội dung dạng chữ: dán đề vào ô "Đề bài" ở trên để AI đọc được.' }));
  let suggestion;
  try {
    suggestion = await suggestGenerator(`${p.title}\n\n${p.statement}`);
  } catch (e) {
    redirect(genPage(id, { generr: (e as Error).message }));
  }
  saveGenSetup(id, { ...s, ...suggestion });
  redirect(genPage(id, { genok: 'AI đã viết chương trình sinh input, đọc lại rồi bấm "Tạo thử"' }));
}

export async function runGenAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), p = loadProblem(id);
  if (!p) redirect('/admin/problems');
  const s = genSetup(form);
  saveGenSetup(id, s);
  const args = checkGenSetup(s);
  if (typeof args === 'string') redirect(genPage(id, { generr: args }));
  const token = newGenToken();
  await startGen({ token, problem: id, lang: s.lang, code: s.code, gen: s.gen, args, memoryLimit: p.memoryLimit });
  redirect(genPage(id, { gen: token }));
}

export async function saveGenAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), token = str(form, 'gen');
  if (!loadProblem(id)) redirect('/admin/problems');
  const r = GEN_TOKEN.test(token) ? await genResult(token) : null;
  if (!r || r === 'pending' || 'error' in r) redirect(genPage(id, { generr: 'Không còn kết quả sinh test, hãy bấm "Tạo thử" lại.' }));
  const n = importTests(id, r.tests.map(t => ({ input: Buffer.from(t.input), output: Buffer.from(t.output) })), form.has('replace'));
  rescore(id);
  redirect(`/admin/problem/${id}?${new URLSearchParams({ ok: `đã lưu ${n} test sinh tự động; bấm "Chấm lại" để bài đã nộp tính theo test mới` })}#tests`);
}

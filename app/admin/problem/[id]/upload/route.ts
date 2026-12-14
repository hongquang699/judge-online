// Tải file đề và bộ test (.zip). Là route riêng chứ không phải Server Action: kiểm tra quyền trước khi đọc file lớn vào bộ nhớ.
import { importTests } from '@/lib/problems/tests';
import { loadProblem } from '@/lib/problems/load';
import { saveStatementFile } from '@/lib/problems/statement';
import { STATEMENT_TYPES } from '@/lib/problems/types';
import { readTestZip } from '@/lib/testzip';
import { denyUpload, seeOther } from '@/lib/upload';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = `/admin/problem/${encodeURIComponent(id)}`;
  const denied = await denyUpload(req, page);
  if (denied) return denied;
  if (!loadProblem(id)) return new Response('Không có bài này', { status: 404 });
  const done: string[] = [];
  try {
    const form = await req.formData();
    const statement = form.get('statement'), tests = form.get('tests');
    const pairs = tests instanceof File && tests.size ? readTestZip(Buffer.from(await tests.arrayBuffer())) : null; // zip hỏng thì không ghi gì
    if (statement instanceof File && statement.size) {
      const ext = (/\.([a-z]+)$/i.exec(statement.name)?.[1] ?? '').toLowerCase().replace('jpeg', 'jpg');
      if (!Object.hasOwn(STATEMENT_TYPES, ext)) throw new Error(`File đề phải là ${Object.keys(STATEMENT_TYPES).join(', ')}.`);
      saveStatementFile(id, ext, Buffer.from(await statement.arrayBuffer()));
      done.push('đã lưu file đề');
    }
    if (pairs) {
      const had = loadProblem(id)?.subtasks?.length, replace = form.get('replace') === '1';
      done.push(`đã thêm ${importTests(id, pairs, replace)} test`);
      const now = loadProblem(id)?.subtasks?.length;
      if (replace && now) done.push(`nhận ra ${now} nhóm, điểm chia đều (sửa ở mục Cách tính điểm)`);
      else if (replace && had) done.push('đã bỏ các nhóm cũ vì zip không chia nhóm');
    }
  } catch (e) {
    return seeOther(page, { error: (e as Error).message });
  }
  return seeOther(page, done.length ? { ok: done.join(', ') } : { error: 'Chưa chọn file nào.' });
}

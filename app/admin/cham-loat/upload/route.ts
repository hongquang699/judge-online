// Nhận zip bài làm để chấm hàng loạt. Route riêng: kiểm tra quyền trước khi đọc file lớn.
import { addWorks, readWorkZip } from '@/lib/batch';
import { dispatch } from '@/lib/judge';
import { denyUpload, seeOther } from '@/lib/upload';

const PAGE = '/admin/cham-loat';

export async function POST(req: Request) {
  const denied = await denyUpload(req, PAGE);
  if (denied) return denied;
  let res;
  try {
    const file = (await req.formData()).get('zip');
    if (!(file instanceof File) || !file.size) return seeOther(PAGE, { error: 'Chưa chọn file zip.' });
    const { works, skipped } = readWorkZip(Buffer.from(await file.arrayBuffer()));
    if (!works.length) return seeOther(PAGE, { error: 'Không thấy bài làm nào (cần ThuMucThiSinh/MABAI.cpp).', skipped: skipped.slice(0, 50).join('\n') });
    res = { ...await addWorks(works, skipped), skipped };
  } catch (e) {
    return seeOther(PAGE, { error: (e as Error).message });
  }
  for (const s of res.queued) await dispatch(s);
  return seeOther(PAGE, {
    ok: `đưa ${res.queued.length} bài vào hàng chấm${res.created.length ? `, tạo ${res.created.length} thí sinh mới` : ''}`,
    skipped: res.skipped.slice(0, 50).join('\n'),
  });
}

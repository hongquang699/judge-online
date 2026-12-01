import { saveAttachment } from '@/lib/attachments';
import { denyUpload, seeOther } from '@/lib/upload';

export async function POST(req: Request) {
  const denied = await denyUpload(req, '/tai-lieu');
  if (denied) return denied;
  try {
    for (const f of (await req.formData()).getAll('files')) {
      if (f instanceof File && f.name) saveAttachment(f.name, Buffer.from(await f.arrayBuffer()));
    }
  } catch (e) {
    return seeOther('/tai-lieu', { error: (e as Error).message });
  }
  return seeOther('/tai-lieu');
}

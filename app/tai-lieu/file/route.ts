// Tải một tài liệu. Luôn tải về (không mở trong trang) vì file có thể là HTML.
import fs from 'node:fs';
import { attachmentPath } from '@/lib/attachments';
import { currentUser } from '@/lib/session';

export async function GET(req: Request) {
  if (!await currentUser()) return new Response('Chưa đăng nhập', { status: 401 });
  const name = new URL(req.url).searchParams.get('name') ?? '';
  const file = attachmentPath(name);
  if (!file || !fs.existsSync(file)) return new Response('Không có file này', { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

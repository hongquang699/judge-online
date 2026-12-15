// File đề do quản trị viên tải lên.
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '@/lib/config';
import { problemFor } from '@/lib/problems/access';
import { STATEMENT_TYPES } from '@/lib/problems/types';
import { currentUser } from '@/lib/session';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response('Chưa đăng nhập', { status: 401 });
  const p = problemFor((await params).id, user);
  if (!p?.file) return new Response('Không có file đề', { status: 404 });
  const ext = path.extname(p.file).slice(1);
  return new Response(fs.readFileSync(path.join(PROBLEMS_DIR, p.id, p.file)), {
    headers: {
      'Content-Type': STATEMENT_TYPES[ext],
      'Content-Disposition': `${ext.startsWith('doc') ? 'attachment' : 'inline'}; filename="${p.id}.${ext}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

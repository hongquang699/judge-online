import type { Metadata } from 'next';
import Link from 'next/link';
import { setHiddenAction } from '@/app/actions/problem';
import { AutoRefresh } from '@/components/AutoRefresh';
import { StatusMark } from '@/components/StatusMark';
import { statusByProblem } from '@/lib/submissions';
import { isPending } from '@/lib/format';
import { problemsFor } from '@/lib/problems/access';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Đề bài' };

// Thí sinh cũng xem được trang này: chỉ thấy bài không ẩn và không có phần quản trị.
export default async function AdminProblemsPage() {
  const user = await requireUser();
  const admin = !!user.is_admin;
  const status = statusByProblem(user.id);
  return (
    <>
      <AutoRefresh when={[...status.values()].some(isPending)} />
      <h1>Đề bài</h1>
      {admin ? <p><Link href="/admin/new">+ Tạo bài mới</Link></p> : null}
      {admin ? <p className="muted">Bài ẩn: thí sinh không thấy đề, không nộp được, bài đã nộp và điểm của bài đó không hiện và không tính vào bảng xếp hạng, file Excel. Hiện lại thì điểm trở về như cũ.</p> : null}
      <table>
        <thead><tr><th>Mã</th><th>Tên bài</th><th>Giới hạn</th><th>Số test</th><th>Điểm</th>{admin ? <><th></th><th></th></> : null}</tr></thead>
        <tbody>
          {problemsFor(user).map(p => (
            <tr key={p.id}>
              <td><StatusMark v={status.get(p.id)} /><code>{p.id}</code></td><td><Link href={`/problem/${p.id}`}>{p.title}</Link>{p.hidden ? <span className="muted"> (đang ẩn)</span> : null}</td><td>{p.timeLimit} ms · {p.memoryLimit} MB</td><td>{p.tests.length}</td><td>{p.points}</td>
              {admin ? <><td><Link href={`/admin/problem/${p.id}`}>Sửa</Link></td>
              <td>
                <form action={setHiddenAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="hidden" value={p.hidden ? '0' : '1'} />
                  <button className="link" aria-label={`${p.hidden ? 'Hiện' : 'Ẩn'} bài ${p.title}`}>{p.hidden ? 'Hiện' : 'Ẩn'}</button>
                </form>
              </td></> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

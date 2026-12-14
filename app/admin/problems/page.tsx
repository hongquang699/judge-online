import type { Metadata } from 'next';
import Link from 'next/link';
import { setHiddenAction } from '@/app/actions/problem';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ProblemTable } from '@/components/ProblemTable';
import { StatusMark } from '@/components/StatusMark';
import { statusByProblem } from '@/lib/submissions';
import { fmtScore, isPending } from '@/lib/format';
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
      <div className="head">
        <h1>Đề bài</h1>
        {admin ? <Link className="button" href="/admin/new">Tạo bài mới</Link> : null}
      </div>
      {admin ? <p className="muted">Bài ẩn: thí sinh không thấy đề, không nộp được, bài đã nộp và điểm của bài đó không hiện và không tính vào bảng xếp hạng, file Excel. Hiện lại thì điểm trở về như cũ.</p> : null}
      <ProblemTable
        head={<tr><th>Mã</th><th>Tên bài</th><th className="opt">Giới hạn</th><th className="n opt">Số test</th><th className="n">Điểm</th>{admin ? <th><span className="sr">Thao tác</span></th> : null}</tr>}
        rows={problemsFor(user).map(p => ({
          text: `${p.title} ${p.id}`, row: (
            <tr key={p.id}>
              <td className="nowrap"><StatusMark v={status.get(p.id)} /><code>{p.id}</code></td><td className="name"><Link href={`/problem/${p.id}`}>{p.title}</Link>{p.hidden ? <span className="muted"> (đang ẩn)</span> : null}</td><td className="nowrap opt">{p.timeLimit} ms · {p.memoryLimit} MB</td><td className="n opt">{p.tests.length}</td><td className="n">{fmtScore(p.points)}</td>
              {admin ? (
                <td>
                  <form action={setHiddenAction} className="row">
                    <Link href={`/admin/problem/${p.id}`} aria-label={`Sửa bài ${p.title}`}>Sửa</Link>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="hidden" value={p.hidden ? '0' : '1'} />
                    <button className="link" aria-label={`${p.hidden ? 'Hiện' : 'Ẩn'} bài ${p.title}`}>{p.hidden ? 'Hiện' : 'Ẩn'}</button>
                  </form>
                </td>
              ) : null}
            </tr>
          ),
        }))}
      />
    </>
  );
}

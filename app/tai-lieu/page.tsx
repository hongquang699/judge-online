import type { Metadata } from 'next';
import { ConfirmButton } from '@/components/ConfirmButton';
import { ErrorNote } from '@/components/ErrorNote';
import { listAttachments } from '@/lib/attachments';
import { fmtTime } from '@/lib/format';
import { problemsFor } from '@/lib/problems/access';
import { requireUser } from '@/lib/session';
import { deleteAttachmentAction } from '../actions/attachment';

export const metadata: Metadata = { title: 'Tài liệu' };

const fmtSize = (n: number) => n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`;

export default async function AttachmentsPage({ searchParams }: PageProps<'/tai-lieu'>) {
  const user = await requireUser();
  const files = listAttachments(), statements = problemsFor(user).filter(p => p.file);
  return (
    <>
      <div className="head"><h1>Tài liệu</h1></div>
      <ErrorNote error={(await searchParams).error} />
      {user.is_admin ? (
        <form action="/tai-lieu/upload" method="post" encType="multipart/form-data" className="card form" style={{ marginBottom: 24 }}>
          <label>Đưa file lên cho thí sinh tải<small>Chọn được nhiều file cùng lúc</small><input type="file" name="files" multiple required /></label>
          <button>Tải lên</button>
        </form>
      ) : null}
      {files.length || statements.length ? (
        <div className="scroll"><table>
          <thead><tr><th>Tên</th><th className="n">Dung lượng</th><th>Cập nhật</th>{user.is_admin ? <th><span className="sr">Thao tác</span></th> : null}</tr></thead>
          <tbody>
            {statements.map(p => (
              <tr key={p.id}><td className="name"><a href={`/problem/${p.id}/file`} target="_blank">Đề: {p.title}</a></td><td className="n">—</td><td>—</td>{user.is_admin ? <td></td> : null}</tr>
            ))}
            {files.map(f => (
              <tr key={f.name}>
                <td className="name"><a href={`/tai-lieu/file?${new URLSearchParams({ name: f.name })}`}>{f.name}</a></td><td className="n">{fmtSize(f.size)}</td><td className="nowrap">{fmtTime(f.time)}</td>
                {user.is_admin ? (
                  <td>
                    <form action={deleteAttachmentAction}>
                      <input type="hidden" name="name" value={f.name} />
                      <ConfirmButton className="link danger" message={`Xóa ${f.name}?`}>Xóa</ConfirmButton>
                    </form>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p className="muted">Chưa có tài liệu.</p>}
    </>
  );
}

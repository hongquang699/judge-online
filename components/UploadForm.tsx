import type { Problem } from '@/lib/problems/types';

/** Tải file đề và bộ test: gửi thẳng tới route upload, không qua Server Action. */
export function UploadForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2 id="tai-file">Tải file lên</h2>
      <form action={`/admin/problem/${problem.id}/upload`} method="post" encType="multipart/form-data" className="card form">
        <label>File đề<small>pdf, doc, docx, txt, png hoặc jpg{problem.file ? `. Hiện có: ${problem.file}` : ''}</small>
          <input type="file" name="statement" accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg" />
        </label>
        <label>Bộ test<small>File .zip gồm các cặp .in/.out, hoặc kiểu Themis Test01/BAI.INP + BAI.OUT. Chia nhóm bằng tên 1-01, 2-01 hoặc thư mục Nhom1, Nhom2.</small>
          <input type="file" name="tests" accept=".zip" />
        </label>
        <label className="check"><input type="checkbox" name="replace" value="1" defaultChecked /> Xóa bộ test cũ trước khi thêm</label>
        <button>Tải lên</button>
      </form>
    </>
  );
}

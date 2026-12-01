// Thành phần cho trang quản trị.
import fs from 'node:fs';
import { redirect } from 'next/navigation';
import { addTestAction, createProblemAction, deleteProblemAction, deleteTestAction, rejudgeAction, saveWeightsAction, updateProblemAction } from '@/app/actions';
import type { Problem } from '@/lib/problems';
import { currentUser } from '@/lib/session';
import { ConfirmButton } from './ConfirmButton';

/** Kiểm tra quyền trong từng trang admin (không dựa vào layout vì layout không render lại khi chuyển trang). */
export async function adminGate(): Promise<React.ReactNode | null> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user.is_admin ? null : (
    <><h1>Không có quyền</h1><p>Chỉ quản trị viên mới vào được trang này.</p></>
  );
}

export function ProblemForm({ problem }: { problem?: Problem }) {
  const isNew = !problem;
  return (
    <form action={isNew ? createProblemAction : updateProblemAction} className="card form">
      {isNew ? (
        <label>Mã bài (a-z, 0-9, - _; dùng trong URL)
          <input name="id" required pattern="[a-z0-9_\-]{1,30}" />
        </label>
      ) : <input type="hidden" name="id" value={problem.id} />}
      <label>Tên bài<input name="title" defaultValue={problem?.title} required maxLength={100} /></label>
      <label>Giới hạn thời gian (ms)
        <input name="timeLimit" type="number" min={100} max={10000} defaultValue={problem?.timeLimit ?? 1000} required />
      </label>
      <label>Giới hạn bộ nhớ (MB, chỉ áp dụng khi chấm bằng worker)
        <input name="memoryLimit" type="number" min={16} max={1024} defaultValue={problem?.memoryLimit ?? 256} required />
      </label>
      <label>Điểm tối đa của bài{problem?.subtasks?.length ? ' (tổng điểm các nhóm)' : ''}
        <input name="points" type="number" min={0.01} max={10000} step="any" defaultValue={problem?.points ?? 100} required readOnly={!!problem?.subtasks?.length} />
      </label>
      <label>Đề bài (có thể để trống nếu tải file đề)<textarea name="statement" rows={12} defaultValue={problem?.statement} maxLength={50000} /></label>
      <button>{isNew ? 'Tạo bài' : 'Lưu đề'}</button>
    </form>
  );
}

/** Tải file đề và bộ test: gửi thẳng tới route upload, không qua Server Action. */
export function UploadForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2>Tải file lên</h2>
      <form action={`/admin/problem/${problem.id}/upload`} method="post" encType="multipart/form-data" className="card form">
        <label>File đề (pdf, doc, docx, txt, png, jpg){problem.file ? ` — hiện có: ${problem.file}` : ''}
          <input type="file" name="statement" accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg" />
        </label>
        <label>Bộ test (.zip gồm các cặp .in/.out, hoặc kiểu Themis Test01/BAI.INP + BAI.OUT; chia nhóm bằng tên 1-01, 2-01 hoặc thư mục Nhom1, Nhom2)
          <input type="file" name="tests" accept=".zip" />
        </label>
        <label className="check"><input type="checkbox" name="replace" value="1" defaultChecked /> Xóa bộ test cũ trước khi thêm</label>
        <button>Tải lên</button>
      </form>
    </>
  );
}

export function DeleteProblemForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2>Xóa đề</h2>
      <p className="muted">Đề được chuyển vào thư mục problems/.da-xoa trên máy chủ; bài đã nộp không còn tính vào xếp hạng.</p>
      <form action={deleteProblemAction}>
        <input type="hidden" name="id" value={problem.id} />
        <ConfirmButton className="danger" message={`Xóa đề "${problem.title}"?`}>Xóa đề này</ConfirmButton>
      </form>
    </>
  );
}

export function RejudgeForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2>Chấm lại</h2>
      <p className="muted">Sau khi đổi bộ test, chấm lại để điểm các bài đã nộp khớp với test mới.</p>
      <form action={rejudgeAction}>
        <input type="hidden" name="id" value={problem.id} />
        <ConfirmButton message="Chấm lại mọi bài đã nộp của đề này?">Chấm lại tất cả bài nộp</ConfirmButton>
      </form>
    </>
  );
}

const preview = (f: string) => {
  if (!fs.existsSync(f)) return null;
  const s = fs.readFileSync(f, 'utf8');
  return s.length > 60 ? s.slice(0, 60) + '…' : s;
};

export function TestsSection({ problem }: { problem: Problem }) {
  const groups = problem.subtasks ?? [];
  const groupOf = new Map(groups.flatMap((g, i) => g.tests.map(t => [t, i + 1] as const)));
  return (
    <>
      <h2 id="tests">Test ({problem.tests.length})</h2>
      {problem.tests.length ? (
        <table>
          <thead><tr><th>#</th><th>Input</th><th>Output</th><th>Nhóm</th><th>Trọng số</th><th></th></tr></thead>
          <tbody>
            {problem.tests.map(t => {
              const out = preview(t.output);
              return (
                <tr key={t.name}>
                  <td>{t.name}</td>
                  <td><code>{preview(t.input)}</code></td>
                  <td>{out === null ? <span className="error">thiếu .out</span> : <code>{out}</code>}</td>
                  <td>
                    <input form="weights" className="num" name={`g_${t.name}`} type="number" min={1} max={999} defaultValue={groupOf.get(t.name) ?? ''} aria-label={`Nhóm của test ${t.name}`} />
                    {groups.length && !groupOf.has(t.name) ? <span className="error"> chưa có nhóm</span> : null}
                  </td>
                  <td><input form="weights" className="num" name={`w_${t.name}`} type="number" min={0} max={10000} step="any" required
                    defaultValue={problem.weights[t.name] ?? 1} aria-label={`Trọng số test ${t.name}`} /></td>
                  <td>
                    <form action={deleteTestAction}>
                      <input type="hidden" name="id" value={problem.id} />
                      <input type="hidden" name="test" value={t.name} />
                      <ConfirmButton className="link danger" message={`Xóa test ${t.name}?`}>Xóa</ConfirmButton>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <p className="error">Bài chưa có test nào, bài nộp sẽ không được chấm.</p>}
      {problem.tests.length ? (
        <form id="weights" action={saveWeightsAction}>
          <input type="hidden" name="id" value={problem.id} />
          <h2>Cách tính điểm</h2>
          <p className="muted">Không chia nhóm: điểm mỗi test = điểm tối đa × trọng số ÷ tổng trọng số. Chia nhóm (điền cột Nhóm cho mọi test): đúng hết nhóm mới được điểm của nhóm, không dùng trọng số.</p>
          <p className="groups">
            {Array.from({ length: Math.min(999, groups.length + 5) }, (_, i) => (
              <label key={i}>Điểm nhóm {i + 1} <input className="num" name={`p_${i + 1}`} type="number" min={0.01} max={10000} step="any" defaultValue={groups[i]?.points ?? ''} /></label>
            ))}
          </p>
          <button>Lưu cách tính điểm</button>
        </form>
      ) : null}
      <h2>Thêm test</h2>
      <form action={addTestAction} className="card form">
        <input type="hidden" name="id" value={problem.id} />
        <label>Input<textarea name="input" rows={6} spellCheck={false} /></label>
        <label>Output đúng<textarea name="output" rows={6} spellCheck={false} required /></label>
        <button>Thêm test</button>
      </form>
    </>
  );
}

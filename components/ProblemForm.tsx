import { createProblemAction, updateProblemAction } from '@/app/actions/problem';
import type { Problem } from '@/lib/problems/types';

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

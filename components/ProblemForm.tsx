import { createProblemAction, updateProblemAction } from '@/app/actions/problem';
import { toMarkdown } from '@/lib/markdown/legacy';
import type { Problem } from '@/lib/problems/types';
import { StatementEditor } from './StatementEditor';

export function ProblemForm({ problem }: { problem?: Problem }) {
  const isNew = !problem;
  return (
    <form action={isNew ? createProblemAction : updateProblemAction} className="card form">
      {isNew ? (
        <label>Mã bài<small>Gồm a-z, 0-9, - và _; dùng trong đường dẫn và tên file nộp</small>
          <input name="id" required pattern="[a-z0-9_\-]{1,30}" />
        </label>
      ) : <input type="hidden" name="id" value={problem.id} />}
      <label>Tên bài<input name="title" defaultValue={problem?.title} required maxLength={100} /></label>
      <div className="trio">
        <label>Giới hạn thời gian<small>Tính bằng ms</small>
          <input name="timeLimit" type="number" min={100} max={10000} defaultValue={problem?.timeLimit ?? 1000} required />
        </label>
        <label>Giới hạn bộ nhớ<small>Tính bằng MB, chỉ áp dụng khi chấm bằng worker</small>
          <input name="memoryLimit" type="number" min={16} max={1024} defaultValue={problem?.memoryLimit ?? 256} required />
        </label>
        <label>Điểm tối đa<small>{problem?.subtasks?.length ? 'Bằng tổng điểm các nhóm' : 'Của cả bài'}</small>
          <input name="points" type="number" min={0.01} max={10000} step="any" defaultValue={problem?.points ?? 100} required readOnly={!!problem?.subtasks?.length} />
        </label>
      </div>
      <StatementEditor initial={toMarkdown(problem?.statement ?? '')} isNew={isNew} />
      <button>{isNew ? 'Tạo bài' : 'Lưu đề'}</button>
    </form>
  );
}

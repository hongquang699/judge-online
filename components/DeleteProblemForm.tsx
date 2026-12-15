import { deleteProblemAction } from '@/app/actions/problem';
import type { Problem } from '@/lib/problems/types';
import { ConfirmButton } from './ConfirmButton';

export function DeleteProblemForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2 id="xoa">Xóa đề</h2>
      <p className="muted">Đề được chuyển vào thư mục problems/.da-xoa trên máy chủ; bài đã nộp không còn tính vào xếp hạng.</p>
      <form action={deleteProblemAction}>
        <input type="hidden" name="id" value={problem.id} />
        <ConfirmButton className="danger" message={`Xóa đề "${problem.title}"?`}>Xóa đề này</ConfirmButton>
      </form>
    </>
  );
}

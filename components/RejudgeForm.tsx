import { rejudgeAction } from '@/app/actions/rejudge';
import type { Problem } from '@/lib/problems/types';
import { ConfirmButton } from './ConfirmButton';

export function RejudgeForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2 id="cham-lai">Chấm lại</h2>
      <p className="muted">Sau khi đổi bộ test, chấm lại để điểm các bài đã nộp khớp với test mới.</p>
      <form action={rejudgeAction}>
        <input type="hidden" name="id" value={problem.id} />
        <ConfirmButton className="second" message="Chấm lại mọi bài đã nộp của đề này?">Chấm lại tất cả bài nộp</ConfirmButton>
      </form>
    </>
  );
}

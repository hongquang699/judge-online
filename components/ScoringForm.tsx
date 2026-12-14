import { saveWeightsAction } from '@/app/actions/test';
import type { Problem } from '@/lib/problems/types';

/** Cách tính điểm; ô Nhóm và Trọng số nằm trong bảng test (TestsSection), gắn vào form này bằng form="weights". */
export function ScoringForm({ problem }: { problem: Problem }) {
  const groups = problem.subtasks ?? [];
  return (
    <form id="weights" action={saveWeightsAction}>
      <input type="hidden" name="id" value={problem.id} />
      <h2>Cách tính điểm</h2>
      <p className="muted">Không chia nhóm: điểm mỗi test = điểm tối đa × trọng số ÷ tổng trọng số. Chia nhóm (điền cột Nhóm cho mọi test): đúng hết nhóm mới được điểm của nhóm, không dùng trọng số.</p>
      <div className="groups">
        {Array.from({ length: Math.min(999, groups.length + 5) }, (_, i) => (
          <label key={i}>Điểm nhóm {i + 1} <input className="num" name={`p_${i + 1}`} type="number" min={0.01} max={10000} step="any" defaultValue={groups[i]?.points ?? ''} /></label>
        ))}
      </div>
      <button className="second" style={{ marginTop: 12 }}>Lưu cách tính điểm</button>
    </form>
  );
}

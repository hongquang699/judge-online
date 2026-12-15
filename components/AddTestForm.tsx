import { addTestAction } from '@/app/actions/test';
import type { Problem } from '@/lib/problems/types';

export function AddTestForm({ problem }: { problem: Problem }) {
  return (
    <>
      <h2>Thêm test</h2>
      <form action={addTestAction} className="card form">
        <input type="hidden" name="id" value={problem.id} />
        <div className="trio"><label>Input<textarea name="input" rows={6} spellCheck={false} /></label>
        <label>Output đúng<textarea name="output" rows={6} spellCheck={false} required /></label></div>
        <button>Thêm test</button>
      </form>
    </>
  );
}

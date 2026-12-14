import fs from 'node:fs';
import { deleteTestAction } from '@/app/actions/test';
import type { Problem } from '@/lib/problems/types';
import { AddTestForm } from './AddTestForm';
import { ConfirmButton } from './ConfirmButton';
import { ScoringForm } from './ScoringForm';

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
        <div className="scroll"><table>
          <thead><tr><th>#</th><th>Input</th><th>Output</th><th>Nhóm</th><th>Trọng số</th><th><span className="sr">Thao tác</span></th></tr></thead>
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
        </table></div>
      ) : <p className="note bad">Bài chưa có test nào, bài nộp sẽ không được chấm.</p>}
      {problem.tests.length ? <ScoringForm problem={problem} /> : null}
      <AddTestForm problem={problem} />
    </>
  );
}

// Điểm: điểm tối đa của bài chia theo trọng số các test đúng.
import type { Problem } from '../problems/types.ts';
import { round2 } from '../round.ts';
import { groupResults } from './groups.ts';
import { passedNames, type Results } from './results.ts';

/** Tính theo bộ test hiện tại của đề; test chưa được chấm tính là sai. Làm tròn 2 chữ số. */
export function scoreOf(p: Pick<Problem, 'points' | 'weights' | 'tests' | 'subtasks'>, results: Results): number {
  if (p.subtasks?.length) return round2(groupResults(p, results).reduce((sum, g) => sum + g.got, 0));
  const passed = passedNames(results);
  let got = 0, all = 0;
  for (const t of p.tests) {
    const w = p.weights[t.name] ?? 1;
    all += w;
    if (passed.has(t.name)) got += w;
  }
  return all ? round2(p.points * got / all) : 0;
}

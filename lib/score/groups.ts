// Nhóm test (subtask): kết quả từng nhóm và đọc nhóm từ form.
import type { Problem, Subtask } from '../problems/types.ts';
import { passedNames, type Results } from './results.ts';

/** Kết quả từng nhóm; rỗng nếu đề không chia nhóm. */
export function groupResults(p: Pick<Problem, 'subtasks'>, results: Results): { points: number; got: number; passed: number; total: number }[] {
  const ok = passedNames(results);
  return (p.subtasks ?? []).map(g => {
    const passed = g.tests.filter(t => ok.has(t)).length;
    return { points: g.points, got: passed === g.tests.length ? g.points : 0, passed, total: g.tests.length };
  });
}

/** Nhóm từ form: group[test] là số nhóm ('' là không có), points[nhóm] là điểm. Ném lỗi nếu sai; [] nếu không test nào có nhóm. */
export function parseGroups(tests: string[], group: Record<string, string>, points: Record<string, string>): Subtask[] {
  const groups = new Map<number, string[]>();
  const none: string[] = [];
  for (const t of tests) {
    const g = (group[t] ?? '').trim();
    if (!g) none.push(t);
    else if (!/^[1-9]\d{0,2}$/.test(g)) throw new Error(`Test ${t}: số nhóm phải là số nguyên từ 1.`);
    else groups.set(Number(g), [...groups.get(Number(g)) ?? [], t]);
  }
  if (!groups.size) return [];
  if (none.length) throw new Error(`Đã chia nhóm thì mọi test phải thuộc một nhóm; còn thiếu: ${none.slice(0, 10).join(', ')}.`);
  const result = [...groups].sort(([a], [b]) => a - b).map(([k, names]) => {
    const n = Number((points[k] ?? '').trim().replace(',', '.') || NaN);
    if (!(n > 0 && n <= 10000)) throw new Error(`Nhóm ${k}: nhập điểm lớn hơn 0 và không quá 10000.`);
    return { points: n, tests: names };
  });
  if (result.reduce((sum, g) => sum + g.points, 0) > 10000) throw new Error('Tổng điểm các nhóm không quá 10000.');
  return result;
}

// Điểm: điểm tối đa của bài chia theo trọng số các test đúng.
import { db, type Submission } from './db.ts';
import { loadProblem, round2, type Problem, type Subtask } from './problems.ts';

export type TestResult = { name: string; verdict: string; timeMs: number; memoryKb: number };

/** null nếu không có kết quả từng test. */
export function parseTests(json: string): TestResult[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) && v.length ? (v as TestResult[]) : null;
  } catch {
    return null;
  }
}

type Results = Pick<TestResult, 'name' | 'verdict'>[];
const passedNames = (results: Results) => new Set(results.filter(r => r.verdict === 'Đúng').map(r => r.name));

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

/** Tính lại điểm các bài đã chấm sau khi đổi điểm hoặc trọng số. */
export function rescore(problem: string): void {
  const p = loadProblem(problem);
  if (!p) return;
  const set = db.prepare('UPDATE submissions SET score = ? WHERE id = ?');
  for (const s of db.prepare("SELECT * FROM submissions WHERE problem = ? AND tests <> ''").all(problem) as Submission[]) {
    const results = parseTests(s.tests);
    if (results) set.run(scoreOf(p, results), s.id);
  }
}

/** Đưa mọi bài của đề về "Đang chờ" với lần chấm mới (kết quả của lần cũ đến sau bị bỏ); trả về các bài cần gửi chấm. */
export function resetForRejudge(problem: string): Submission[] {
  db.prepare(RESET + 'problem = ?').run(problem);
  return db.prepare('SELECT * FROM submissions WHERE problem = ? ORDER BY id').all(problem) as Submission[];
}

/** Như resetForRejudge nhưng cho một bài nộp; undefined nếu không có. */
export function resetSubmission(id: number): Submission | undefined {
  db.prepare(RESET + 'id = ?').run(id);
  return db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Submission | undefined;
}

const RESET = "UPDATE submissions SET run = run + 1, verdict = 'Đang chờ', detail = '', tests = '', score = 0, time_ms = 0, memory_kb = 0 WHERE ";

// Đề bài lưu trên đĩa: problems/<id>/problem.json + tests/<n>.in, <n>.out, kèm file đề statement.<đuôi> nếu có
// Đọc thẳng từ đĩa mỗi lần (vài chục bài thì rẻ) để mọi tiến trình/module luôn thấy cùng một dữ liệu.
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { round2 } from '../round.ts';
import { PROBLEM_ID, STATEMENT_TYPES, type Problem, type ProblemMeta, type Subtask, type Test } from './types.ts';

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Bỏ nhóm sai dạng, test lạ và test đã thuộc nhóm trước. */
function cleanSubtasks(raw: unknown, tests: Test[]): Subtask[] {
  if (!Array.isArray(raw)) return [];
  const left = new Set(tests.map(t => t.name));
  return (raw as (Partial<Subtask> | null)[]).flatMap(g => {
    if (!num(g?.points) || g.points <= 0 || !Array.isArray(g.tests)) return [];
    const names = g.tests.filter(name => left.delete(name));
    return names.length ? [{ points: g.points, tests: names }] : [];
  });
}

export function loadProblem(id: string): Problem | null {
  if (!PROBLEM_ID.test(id)) return null; // id đến từ URL/form: chặn path traversal
  const meta = path.join(PROBLEMS_DIR, id, 'problem.json');
  if (!fs.existsSync(meta)) return null;
  const p = JSON.parse(fs.readFileSync(meta, 'utf8').replace(/^\uFEFF/, '')) as Partial<ProblemMeta>; // Notepad có thể thêm BOM
  const testDir = path.join(PROBLEMS_DIR, id, 'tests');
  const tests = fs.existsSync(testDir)
    ? fs.readdirSync(testDir).filter(f => f.endsWith('.in')).sort((a, b) => parseInt(a) - parseInt(b))
        .map(f => ({ name: f.replace(/\.in$/, ''), input: path.join(testDir, f), output: path.join(testDir, f.replace(/\.in$/, '.out')) }))
    : [];
  const subtasks = cleanSubtasks(p.subtasks, tests);
  const basePoints = num(p.points) && p.points > 0 ? p.points : 100;
  return {
    id, tests, subtasks, basePoints, hidden: p.hidden === true,
    file: Object.keys(STATEMENT_TYPES).map(e => `statement.${e}`).find(f => fs.existsSync(path.join(PROBLEMS_DIR, id, f))) ?? null,
    // File có thể bị sửa tay: số không hợp lệ thì dùng mặc định.
    points: subtasks.length ? round2(subtasks.reduce((sum, g) => sum + g.points, 0)) : basePoints,
    weights: Object.fromEntries(Object.entries(p.weights ?? {}).filter(([, w]) => num(w) && w >= 0)),
    nextTest: Math.max(num(p.nextTest) ? p.nextTest : 1, ...tests.map(t => (parseInt(t.name) || 0) + 1)),
    title: p.title ?? id, timeLimit: p.timeLimit ?? 1000, memoryLimit: p.memoryLimit ?? 256, statement: p.statement ?? '',
  };
}

export function listProblems(): Problem[] {
  if (!fs.existsSync(PROBLEMS_DIR)) return [];
  return fs.readdirSync(PROBLEMS_DIR).sort().flatMap(id => {
    try {
      return loadProblem(id) ?? [];
    } catch (e) {
      console.error('đề hỏng, bỏ qua:', id, (e as Error).message);
      return [];
    }
  });
}

export function problemExists(id: string): boolean {
  return fs.existsSync(path.join(PROBLEMS_DIR, id));
}

// Đề bài lưu trên đĩa: problems/<id>/problem.json + tests/<n>.in, <n>.out, kèm file đề statement.<đuôi> nếu có
// Đọc thẳng từ đĩa mỗi lần (vài chục bài thì rẻ) để mọi tiến trình/module luôn thấy cùng một dữ liệu.
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from './config.ts';

export const PROBLEM_ID = /^[a-z0-9_-]{1,30}$/;

export type Test = { name: string; input: string; output: string };
// points: điểm tối đa của bài; weights: trọng số từng test (mặc định 1);
// nextTest: tên test kế tiếp, không dùng lại tên đã xóa để kết quả cũ không khớp nhầm test mới.
// basePoints: điểm tối đa đã đặt, dùng lại khi bỏ nhóm.
// subtasks: nhóm test, đúng hết mới được điểm; có nhóm thì điểm tối đa là tổng các nhóm và không dùng trọng số.
export type Subtask = { points: number; tests: string[] };
// hidden: chỉ quản trị viên thấy và nộp được; không tính vào xếp hạng.
export type ProblemMeta = { title: string; timeLimit: number; memoryLimit: number; statement: string; points: number; weights: Record<string, number>; nextTest?: number; subtasks?: Subtask[]; basePoints?: number; hidden?: boolean };
export type Problem = ProblemMeta & { id: string; tests: Test[]; file: string | null };

// File đề được phép tải lên; không nhận HTML/SVG vì trình duyệt sẽ chạy script trong đó.
export const STATEMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', txt: 'text/plain; charset=utf-8',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export const round2 = (x: number) => Math.round(x * 100) / 100;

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

type Viewer = { is_admin: number };
const canSee = (p: Problem, user: Viewer) => !p.hidden || !!user.is_admin;

/** Các bài người này được thấy. */
export const problemsFor = (user: Viewer): Problem[] => listProblems().filter(p => canSee(p, user));

/** Như loadProblem, nhưng bài ẩn thì coi như không có với thí sinh. */
export function problemFor(id: string, user: Viewer): Problem | null {
  const p = loadProblem(id);
  return p && canSee(p, user) ? p : null;
}

export function problemExists(id: string): boolean {
  return fs.existsSync(path.join(PROBLEMS_DIR, id));
}

// Ghi file tạm rồi đổi tên: mất điện giữa chừng không làm hỏng file cũ.
function writeAtomic(file: string, data: string | Buffer): void {
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

export function saveProblem(id: string, { title, timeLimit, memoryLimit, statement, points, weights, nextTest, subtasks, basePoints, hidden }: ProblemMeta): void {
  if (!PROBLEM_ID.test(id)) throw new Error('mã bài không hợp lệ');
  fs.mkdirSync(path.join(PROBLEMS_DIR, id, 'tests'), { recursive: true });
  writeAtomic(path.join(PROBLEMS_DIR, id, 'problem.json'), JSON.stringify({ title, timeLimit, memoryLimit, points: subtasks?.length ? basePoints ?? points : points, weights, subtasks, nextTest, hidden: hidden || undefined, statement }, null, 2));
}

export function addTest(id: string, input: string, output: string): void {
  importTests(id, [{ input: Buffer.from(input), output: Buffer.from(output) }], false);
}

export function deleteTest(id: string, name: string): void {
  const t = loadProblem(id)?.tests.find(t => t.name === name);
  if (!t) return;
  fs.rmSync(t.input, { force: true });
  fs.rmSync(t.output, { force: true });
  const p = loadProblem(id);
  if (p && name in p.weights) { // tên test có thể được dùng lại
    delete p.weights[name];
    saveProblem(id, p);
  }
}

/** Nhóm theo tên nhóm nhận từ zip, điểm chia đều (nhóm cuối nhận phần lẻ). */
function groupsOf(tests: [string, string | undefined][], points: number): Subtask[] {
  const groups = new Map<string, string[]>();
  for (const [name, g] of tests) if (g !== undefined) groups.set(g, [...groups.get(g) ?? [], name]);
  const each = round2(points / groups.size);
  if (!(each > 0)) return [];
  return [...groups.values()].map((names, i, all) => ({ points: i < all.length - 1 ? each : round2(points - each * i), tests: names }));
}

/** Chuyển thư mục đề vào problems/.da-xoa (khôi phục bằng tay được); trả về chỗ mới. */
export function deleteProblem(id: string): string {
  if (!PROBLEM_ID.test(id) || !problemExists(id)) throw new Error('bài không tồn tại');
  const trash = path.join(PROBLEMS_DIR, '.da-xoa');
  fs.mkdirSync(trash, { recursive: true });
  const to = path.join(trash, `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.renameSync(path.join(PROBLEMS_DIR, id), to);
  return to;
}

/** Thay toàn bộ test hoặc thêm vào cuối; trả về số test đã ghi. */
export function importTests(id: string, pairs: { input: Buffer; output: Buffer; group?: string }[], replace: boolean): number {
  const p = loadProblem(id);
  if (!p) throw new Error('bài không tồn tại');
  const dir = path.join(PROBLEMS_DIR, id, 'tests');
  fs.mkdirSync(dir, { recursive: true });
  const first = p.nextTest!;
  const names = pairs.map((_, i) => path.join(dir, String(first + i)));
  saveProblem(id, { ...p, nextTest: first + pairs.length });
  try {
    pairs.forEach(({ output }, i) => fs.writeFileSync(`${names[i]}.out`, output));
    pairs.forEach(({ input }, i) => fs.writeFileSync(`${names[i]}.in`, input)); // .in sau: có .in là máy chấm coi như có test
  } catch (e) {
    for (const n of names) for (const ext of ['in', 'out']) fs.rmSync(`${n}.${ext}`, { force: true });
    throw e; // bộ test cũ còn nguyên
  }
  if (replace) {
    for (const t of p.tests) deleteTest(id, t.name);
    const points = p.basePoints!;
    saveProblem(id, { ...p, points, nextTest: first + pairs.length, weights: {}, subtasks: groupsOf(pairs.map((q, i) => [String(first + i), q.group]), points) });
  }
  return pairs.length;
}

/** Lưu file đề, thay file cũ. */
export function saveStatementFile(id: string, ext: string, data: Buffer): void {
  if (!loadProblem(id) || !Object.hasOwn(STATEMENT_TYPES, ext)) throw new Error('file đề không hợp lệ');
  writeAtomic(path.join(PROBLEMS_DIR, id, `statement.${ext}`), data);
  for (const e of Object.keys(STATEMENT_TYPES)) if (e !== ext) fs.rmSync(path.join(PROBLEMS_DIR, id, `statement.${e}`), { force: true });
}

// Kiểm tra form đề bài; trả về chuỗi lỗi hoặc null.
export function validateProblem({ title, timeLimit, memoryLimit, statement, points }: Omit<ProblemMeta, 'weights'>): string | null {
  if (!title || !title.trim() || title.length > 100) return 'Tên bài 1–100 ký tự.';
  if (!Number.isInteger(timeLimit) || timeLimit < 100 || timeLimit > 10000) return 'Giới hạn thời gian 100–10000 ms.';
  if (!Number.isInteger(memoryLimit) || memoryLimit < 16 || memoryLimit > 1024) return 'Giới hạn bộ nhớ 16–1024 MB.';
  if (statement.length > 50000) return 'Đề bài tối đa 50000 ký tự.'; // được rỗng: đề có thể nằm trong file tải lên
  if (!Number.isFinite(points) || points <= 0 || points > 10000) return 'Điểm tối đa phải lớn hơn 0 và không quá 10000.';
  return null;
}

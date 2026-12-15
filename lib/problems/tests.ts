// Bộ test của đề: thêm, xóa, nhập cả bộ.
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { round2 } from '../round.ts';
import { loadProblem } from './load.ts';
import { saveProblem } from './save.ts';
import type { Subtask } from './types.ts';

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

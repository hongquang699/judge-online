// Ghi problem.json.
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { PROBLEM_ID, type ProblemMeta } from './types.ts';

// Ghi file tạm rồi đổi tên: mất điện giữa chừng không làm hỏng file cũ.
export function writeAtomic(file: string, data: string | Buffer): void {
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

export function saveProblem(id: string, { title, timeLimit, memoryLimit, statement, points, weights, nextTest, subtasks, basePoints, hidden }: ProblemMeta): void {
  if (!PROBLEM_ID.test(id)) throw new Error('mã bài không hợp lệ');
  fs.mkdirSync(path.join(PROBLEMS_DIR, id, 'tests'), { recursive: true });
  writeAtomic(path.join(PROBLEMS_DIR, id, 'problem.json'), JSON.stringify({ title, timeLimit, memoryLimit, points: subtasks?.length ? basePoints ?? points : points, weights, subtasks, nextTest, hidden: hidden || undefined, statement }, null, 2));
}

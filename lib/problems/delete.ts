// Xóa đề.
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { problemExists } from './load.ts';
import { PROBLEM_ID } from './types.ts';

/** Chuyển thư mục đề vào problems/.da-xoa (khôi phục bằng tay được); trả về chỗ mới. */
export function deleteProblem(id: string): string {
  if (!PROBLEM_ID.test(id) || !problemExists(id)) throw new Error('bài không tồn tại');
  const trash = path.join(PROBLEMS_DIR, '.da-xoa');
  fs.mkdirSync(trash, { recursive: true });
  const to = path.join(trash, `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.renameSync(path.join(PROBLEMS_DIR, id), to);
  return to;
}

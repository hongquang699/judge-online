// File đề (pdf, docx, ảnh…).
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { loadProblem } from './load.ts';
import { writeAtomic } from './save.ts';
import { STATEMENT_TYPES } from './types.ts';

/** Lưu file đề, thay file cũ. */
export function saveStatementFile(id: string, ext: string, data: Buffer): void {
  if (!loadProblem(id) || !Object.hasOwn(STATEMENT_TYPES, ext)) throw new Error('file đề không hợp lệ');
  writeAtomic(path.join(PROBLEMS_DIR, id, `statement.${ext}`), data);
  for (const e of Object.keys(STATEMENT_TYPES)) if (e !== ext) fs.rmSync(path.join(PROBLEMS_DIR, id, `statement.${e}`), { force: true });
}

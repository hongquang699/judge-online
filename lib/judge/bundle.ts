// Gói đề gửi cho worker qua Redis: "JB1\n" rồi từng file [độ dài tên u32le][tên][độ dài u32le][nội dung]. Worker mở bằng worker/src/bundle.rs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PROBLEMS_DIR } from '../config.ts';
import { PROBLEM_ID } from '../problems/types.ts';

const MAGIC = Buffer.from('JB1\n');
const MAX = 400 << 20; // Redis nhận tối đa 512 MB một giá trị

export class BundleTooBig extends Error {}

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

/** Các file worker cần, theo thứ tự cố định. */
function files(id: string): string[] {
  const dir = path.join(PROBLEMS_DIR, id), tests = path.join(dir, 'tests');
  const names = fs.existsSync(tests) ? fs.readdirSync(tests).filter(f => /^[\w-]+\.(in|out)$/.test(f)).sort().map(f => `tests/${f}`) : [];
  return fs.existsSync(path.join(dir, 'checker.cpp')) ? ['checker.cpp', ...names] : names;
}

// Băm lại 25 MB cho mỗi bài nộp là thừa: chỉ đọc lại khi tên, cỡ hoặc thời điểm sửa của file đổi.
const cache = new Map<string, { stamp: string; rev: string }>();

function stampOf(id: string, names: string[]): string {
  return names.map(n => {
    const s = fs.statSync(path.join(PROBLEMS_DIR, id, n));
    return `${n}:${s.size}:${s.mtimeMs}`;
  }).join('|');
}

function pack(id: string, names: string[]): Buffer {
  const parts: Buffer[] = [MAGIC];
  let total = 0;
  for (const n of names) {
    const file = path.join(PROBLEMS_DIR, id, n);
    total += fs.statSync(file).size;
    if (total > MAX) throw new BundleTooBig(`bộ test của ${id} quá lớn để gửi cho máy chấm (tối đa ${MAX >> 20} MB)`);
    const name = Buffer.from(n), data = fs.readFileSync(file);
    parts.push(u32(name.length), name, u32(data.length), data);
  }
  return Buffer.concat(parts);
}

/** Phiên bản hiện tại của đề; data có sẵn khi vừa phải đóng gói. */
export function bundle(id: string): { rev: string; data?: Buffer } {
  if (!PROBLEM_ID.test(id)) throw new Error('mã bài không hợp lệ');
  const names = files(id), stamp = stampOf(id, names), hit = cache.get(id);
  if (hit?.stamp === stamp) return { rev: hit.rev };
  const data = pack(id, names);
  const rev = crypto.createHash('sha256').update(data).digest('hex').slice(0, 32);
  if (stampOf(id, names) === stamp) cache.set(id, { stamp, rev }); // đề bị sửa trong lúc đọc thì lần sau đóng gói lại
  return { rev, data };
}

/** Đóng gói lại khi Redis không còn gói; null nếu đề vừa đổi sang phiên bản khác. */
export function bundleData(id: string, rev: string): Buffer | null {
  cache.delete(id);
  const b = bundle(id);
  return b.rev === rev ? b.data! : null;
}

// Ghép cặp input/output của bộ test trong file .zip.
// Nhận: 1.in + 1.out, a.inp + a.ans, hoặc kiểu Themis: Test01/BAI.INP + Test01/BAI.OUT.
import { entries } from './zip.ts';

export type Pair = { input: Buffer; output: Buffer; group?: string };

/** Nhóm của từng test, undefined hết nếu không nhận ra từ 2 nhóm trở lên. */
function groupNames(keys: string[]): (string | undefined)[] {
  const base = keys.map(k => k.slice(k.lastIndexOf('/') + 1)), dir = keys.map(k => k.slice(0, Math.max(0, k.lastIndexOf('/'))));
  const numbered = base.map(b => /^(\d+)[-_.]\d+$/.exec(b)?.[1]);
  // Themis: mọi test cùng tên file (BAI.INP), mỗi test một thư mục → nhóm là thư mục cha của thư mục test.
  const themis = keys.length > 1 && new Set(base).size === 1;
  const groups = numbered.every(g => g !== undefined) ? numbered : themis ? dir.map(d => d.slice(0, Math.max(0, d.lastIndexOf('/')))) : dir;
  const count = new Set(groups).size;
  // Mỗi thư mục một test (Test01/01.inp) là cách xếp test, không phải nhóm.
  return count > 1 && (groups === numbered || count < keys.length) ? groups : keys.map(() => undefined);
}

/** Các cặp test theo thứ tự tên; lỗi nếu có file lẻ cặp hoặc không có test nào. */
export function readTestZip(zip: Buffer): Pair[] {
  const found = new Map<string, { input?: () => Buffer; output?: () => Buffer }>();
  for (const e of entries(zip)) {
    const m = /^(.*)\.(in|inp|out|ans|oup)$/i.exec(e.name);
    if (!m || e.name.startsWith('__MACOSX/')) continue;
    const key = m[1].toLowerCase(), kind = /^in/i.test(m[2]) ? 'input' : 'output';
    const pair = found.get(key) ?? {};
    if (pair[kind]) throw new Error(`Trùng file ${kind} của test "${m[1]}".`);
    pair[kind] = e.data;
    found.set(key, pair);
  }
  if (!found.size) throw new Error('Không thấy test nào trong file zip (cần các cặp .in/.out hoặc .inp/.out).');
  const odd = [...found].filter(([, v]) => !v.input || !v.output).map(([k]) => k);
  if (odd.length) throw new Error(`Test thiếu input hoặc output: ${odd.slice(0, 5).join(', ')}.`);
  const sorted = [...found].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
  const groups = groupNames(sorted.map(([k]) => k));
  return sorted.map(([, v], i) => ({ input: v.input!(), output: v.output!(), group: groups[i] }));
}

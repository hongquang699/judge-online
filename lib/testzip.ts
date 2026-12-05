// Đọc file .zip chứa bộ test (không cần thư viện) và ghép cặp input/output.
// Nhận: 1.in + 1.out, a.inp + a.ans, hoặc kiểu Themis: Test01/BAI.INP + Test01/BAI.OUT.
import zlib from 'node:zlib';

const MAX_FILES = 2000;
const MAX_TOTAL = 512 << 20; // tổng dung lượng sau giải nén

export type Pair = { input: Buffer; output: Buffer; group?: string };

const bad = (why: string) => new Error(`File zip không đọc được: ${why}.`);

export function entries(zip: Buffer): { name: string; data: () => Buffer }[] {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw bad('không phải file zip');
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  if (count > MAX_FILES) throw bad(`quá nhiều file (tối đa ${MAX_FILES})`);
  let total = 0;
  const list = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== 0x02014b50) throw bad('mục lục hỏng');
    const flags = zip.readUInt16LE(p + 8), method = zip.readUInt16LE(p + 10);
    const packed = zip.readUInt32LE(p + 20), size = zip.readUInt32LE(p + 24), local = zip.readUInt32LE(p + 42);
    const nameLen = zip.readUInt16LE(p + 28);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen).replaceAll('\\', '/');
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    if (flags & 1) throw bad('có mật khẩu');
    total += size;
    if (total > MAX_TOTAL) throw bad('giải nén ra quá lớn');
    list.push({
      name,
      data: () => {
        if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) throw bad('nội dung hỏng');
        const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        const raw = zip.subarray(start, start + packed);
        if (method !== 0 && method !== 8) throw bad('kiểu nén lạ');
        let out: Buffer;
        try {
          // Giới hạn theo cỡ đã khai để file nén giả không phình ra.
          out = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
        } catch {
          throw bad('nội dung hỏng');
        }
        if (out.length !== size) throw bad('nội dung hỏng');
        return out;
      },
    });
  }
  return list;
}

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

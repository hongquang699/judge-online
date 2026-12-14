// Đọc file .zip (không cần thư viện).
import zlib from 'node:zlib';

const MAX_FILES = 2000;
const MAX_TOTAL = 512 << 20; // tổng dung lượng sau giải nén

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

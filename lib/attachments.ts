// Tài liệu cho thí sinh tải: các file nằm thẳng trong thư mục attachments/.
import fs from 'node:fs';
import path from 'node:path';
import { ATTACHMENTS_DIR } from './config.ts';

/** Đường dẫn đầy đủ, hoặc null nếu tên không phải tên file thường (chặn path traversal, file ẩn). */
export function attachmentPath(name: string): string | null {
  return /^[^.\\/:*?"<>|\p{Cc}][^\\/:*?"<>|\p{Cc}]{0,149}$/u.test(name) ? path.join(ATTACHMENTS_DIR, name) : null;
}

export function listAttachments(): { name: string; size: number; time: number }[] {
  if (!fs.existsSync(ATTACHMENTS_DIR)) return [];
  return fs.readdirSync(ATTACHMENTS_DIR, { withFileTypes: true })
    .filter(e => e.isFile() && attachmentPath(e.name) && !e.name.endsWith('.tmp'))
    .map(e => {
      const st = fs.statSync(path.join(ATTACHMENTS_DIR, e.name));
      return { name: e.name, size: st.size, time: st.mtimeMs };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
}

export function saveAttachment(name: string, data: Buffer): void {
  const file = attachmentPath(name);
  if (!file) throw new Error(`Tên file không hợp lệ: ${name}`);
  fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

export function deleteAttachment(name: string): void {
  const file = attachmentPath(name);
  if (file) fs.rmSync(file, { force: true });
}

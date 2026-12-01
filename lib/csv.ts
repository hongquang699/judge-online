import type { Board } from './leaderboard.ts';

// Ô chữ: thêm ' trước ký tự mở đầu công thức (họ tên do thí sinh đặt), bọc nháy khi có ký tự đặc biệt.
const text = (s: string) => {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const number = (n: number) => String(n).replace('.', ',');

/** Bảng điểm cho Excel tiếng Việt: UTF-8 có BOM, ngăn bằng ";", dấu phẩy thập phân. */
export function scoresCsv({ problems, rows }: Board): string {
  const lines = [
    ['Hạng', 'Họ tên', 'Tên đăng nhập', ...problems.map(p => text(p.title)), 'Tổng', 'Lần nộp'],
    ...rows.map((r, i) => [String(i + 1), text(r.name), text(r.username), ...problems.map(p => p.id in r.scores ? number(r.scores[p.id]) : ''), number(r.total), String(r.attempts)]),
  ];
  return '﻿' + lines.map(l => l.join(';') + '\r\n').join('');
}

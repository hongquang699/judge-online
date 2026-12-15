import type { ProblemMeta } from './types.ts';

// Kiểm tra form đề bài; trả về chuỗi lỗi hoặc null.
export function validateProblem({ title, timeLimit, memoryLimit, statement, points }: Omit<ProblemMeta, 'weights'>): string | null {
  if (!title || !title.trim() || title.length > 100) return 'Tên bài 1–100 ký tự.';
  if (!Number.isInteger(timeLimit) || timeLimit < 100 || timeLimit > 10000) return 'Giới hạn thời gian 100–10000 ms.';
  if (!Number.isInteger(memoryLimit) || memoryLimit < 16 || memoryLimit > 1024) return 'Giới hạn bộ nhớ 16–1024 MB.';
  if (statement.length > 50000) return 'Đề bài tối đa 50000 ký tự.'; // được rỗng: đề có thể nằm trong file tải lên
  if (!Number.isFinite(points) || points <= 0 || points > 10000) return 'Điểm tối đa phải lớn hơn 0 và không quá 10000.';
  return null;
}

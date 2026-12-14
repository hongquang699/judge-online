// Truy vấn bài nộp.
import { db, type Submission } from './db.ts';

/** Cột cho bảng bài nộp; không lấy code và chi tiết vì trang tự cập nhật liên tục. */
export const ROW = 's.id, s.user_id, s.problem, s.lang, s.verdict, s.time_ms, s.memory_kb, s.created, s.score, s.tests, u.username, u.name';

/** Xóa mọi bài nộp: điểm và bảng xếp hạng tính từ bài nộp nên về 0; đề, tài liệu, tài khoản giữ nguyên.
 * Kết quả chấm muộn của bài cũ không ghi nhầm vào bài mới vì mỗi bài có `run` ngẫu nhiên. Trả về số bài đã xóa. */
export const clearSubmissions = () => Number(db.prepare('DELETE FROM submissions').run().changes);

export const getSubmission = (id: number) =>
  db.prepare('SELECT s.*, u.username, u.name FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.id = ?').get(id) as Submission | undefined;

/** Trạng thái từng bài của một người: đã từng đúng thì là "Đúng", chưa thì theo lần nộp mới nhất. */
export function statusByProblem(userId: number): Map<string, string> {
  const status = new Map<string, string>();
  const rows = db.prepare('SELECT problem, verdict FROM submissions WHERE user_id = ? ORDER BY id').all(userId) as { problem: string; verdict: string }[];
  for (const r of rows) if (status.get(r.problem) !== 'Đúng') status.set(r.problem, r.verdict);
  return status;
}

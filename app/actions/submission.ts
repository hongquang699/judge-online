'use server';
// Xóa bài nộp: từng bài hoặc cả kỳ thi.
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/session';
import { clearSubmissions } from '@/lib/submissions';
import { str } from './form';

/** Hủy kết quả: xóa bài nộp, điểm và bảng xếp hạng tính lại theo các bài còn lại; kết quả chấm đến sau không khớp dòng nào nên bị bỏ. */
export async function deleteSubmissionAction(form: FormData) {
  await requireAdmin();
  db.prepare('DELETE FROM submissions WHERE id = ?').run(Number(str(form, 'id')));
  redirect('/submissions');
}

export async function resetContestAction() {
  await requireAdmin();
  const n = clearSubmissions();
  redirect(`/admin?${new URLSearchParams({ ok: `đã xóa ${n} bài nộp, điểm và bảng xếp hạng về 0` })}`);
}

'use server';
// Nộp bài.
import { randomInt } from 'node:crypto';
import { redirect } from 'next/navigation';
import { db, type Submission } from '@/lib/db';
import { logSubmit } from '@/lib/history';
import { dispatch } from '@/lib/judge';
import { LANGS, langOfFile } from '@/lib/judge/languages';
import { problemFor, problemsFor } from '@/lib/problems/access';
import { currentUser } from '@/lib/session';
import { str, withError } from './form';

const MAX_PENDING = 3; // một người không chiếm hết hàng đợi

export async function submitAction(form: FormData) {
  const user = await currentUser();
  const file = form.get('file');
  let problem = str(form, 'problem'), lang = str(form, 'lang'), code = str(form, 'code');
  if (!user) { // hết phiên: bài không được nhận, vẫn ghi lại để tra
    logSubmit('', problem, lang, 'Chưa đăng nhập hoặc hết phiên');
    redirect('/login');
  }
  const reject: (url: string, error: string, extra?: Record<string, string>) => never = (url, error, extra) => {
    logSubmit(user.username, problem, lang, error);
    redirect(withError(url, error, extra));
  };
  if (!problem && file instanceof File && file.size) { // tên file là mã bài, như Themis: APLUSB.cpp → aplusb
    const stem = file.name.replace(/\.[^.]*$/, '').toLowerCase();
    problem = problemsFor(user).find(p => p.id === stem)?.id ?? '';
    if (!problem) reject('/', `Không có bài "${stem}". Đặt tên file theo mã bài hoặc chọn bài.`);
  }
  if (!problemFor(problem, user)) reject('/', 'Chưa chọn bài hoặc chưa chọn file.');
  // Về đúng trang đang nộp để code trong khung soạn còn nguyên.
  const fail: (error: string) => never = error => str(form, 'page') === 'problem' ? reject(`/problem/${problem}`, error) : reject('/', error, { bai: problem });
  if (file instanceof File && file.size) {
    if (file.size > 64000) fail('File code quá 64 KB.');
    code = new TextDecoder().decode(await file.arrayBuffer()); // bỏ BOM nếu có
    lang ||= langOfFile(file.name) ?? '';
    if (!lang) fail('Không nhận ra ngôn ngữ từ đuôi file, hãy chọn ngôn ngữ.');
  }
  if (!Object.hasOwn(LANGS, lang) || !code.trim() || code.length > 64000) {
    fail('Bài nộp không hợp lệ: chưa có code, chưa chọn ngôn ngữ hoặc code quá 64 KB.');
  }
  const same = db.prepare("SELECT 1 FROM submissions WHERE user_id = ? AND problem = ? AND lang = ? AND code = ? AND verdict <> 'Lỗi hệ thống'").get(user.id, problem, lang, code);
  if (same) fail('Bạn đã nộp đúng nội dung này rồi.');
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE user_id = ? AND verdict IN ('Đang chờ', 'Đang chấm')").get(user.id) as { n: number };
  if (n >= MAX_PENDING) fail(`Bạn đang có ${n} bài chờ chấm, hãy đợi chấm xong.`);
  const r = db.prepare('INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (?, ?, ?, ?, ?, ?)')
    .run(user.id, problem, lang, code, Date.now(), randomInt(2 ** 31)); // run ngẫu nhiên: id dùng lại sau khi xóa thí sinh không nhận nhầm kết quả muộn của bài cũ
  const id = Number(r.lastInsertRowid);
  logSubmit(user.username, problem, lang, 'Đã nhận', id);
  await dispatch(db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Submission);
  redirect(`/?bai=${problem}`);
}

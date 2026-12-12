'use server';
// Mọi thao tác ghi của web: đăng ký/đăng nhập/đăng xuất, nộp bài, quản trị đề.
// Server Actions được Next kiểm tra Origin (chống CSRF); quyền được kiểm tra lại trong từng action.
import { randomInt } from 'node:crypto';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import * as auth from '@/lib/auth';
import { clearSubmissions, db, type Submission } from '@/lib/db';
import { dispatch } from '@/lib/judge';
import { LANGS, langOfFile } from '@/lib/judge/languages';
import { PROBLEM_ID, addTest, deleteProblem, deleteTest, loadProblem, problemExists, problemFor, problemsFor, saveProblem, validateProblem } from '@/lib/problems';
import { deleteAttachment } from '@/lib/attachments';
import { parseGroups, rescore, resetForRejudge, resetSubmission } from '@/lib/score';
import { createUsers, deleteUser, parseRoster, resetPassword, setRegistration, type Account } from '@/lib/users';
import { SESSION_COOKIE, requireAdmin, requireUser } from '@/lib/session';

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === 'string' ? v : '';
};
const withError = (path: string, error: string, extra: Record<string, string> = {}) =>
  `${path}?${new URLSearchParams({ error, ...extra })}`;

// ---------- Tài khoản ----------

async function startSession(username: string, password: string, from: string) {
  const token = auth.login(username, password);
  if (!token) redirect(withError(from, auth.loginLocked(username) ? 'Đăng nhập sai quá nhiều lần, thử lại sau 15 phút.' : 'Sai tên đăng nhập hoặc mật khẩu.', { username }));
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: auth.SESSION_MAX_AGE_MS / 1000 });
  redirect('/');
}

export async function registerAction(form: FormData) {
  const username = str(form, 'username'), password = str(form, 'password'), name = str(form, 'name');
  const err = auth.register(username, password, name);
  if (err) redirect(withError('/register', err, { username, name }));
  await startSession(username, password, '/register');
}

export async function loginAction(form: FormData) {
  await startSession(str(form, 'username'), str(form, 'password'), '/login');
}

export async function logoutAction() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) auth.logout(token);
  jar.delete(SESSION_COOKIE);
  redirect('/');
}

// ---------- Nộp bài ----------

const MAX_PENDING = 3; // một người không chiếm hết hàng đợi

export async function submitAction(form: FormData) {
  const user = await requireUser();
  const file = form.get('file');
  let problem = str(form, 'problem');
  if (!problem && file instanceof File && file.size) { // tên file là mã bài, như Themis: APLUSB.cpp → aplusb
    const stem = file.name.replace(/\.[^.]*$/, '').toLowerCase();
    problem = problemsFor(user).find(p => p.id === stem)?.id ?? '';
    if (!problem) redirect(withError('/', `Không có bài "${stem}". Đặt tên file theo mã bài hoặc chọn bài.`));
  }
  if (!problemFor(problem, user)) redirect(withError('/', 'Chưa chọn bài hoặc chưa chọn file.'));
  // Về đúng trang đang nộp để code trong khung soạn còn nguyên.
  const fail: (error: string) => never = error => redirect(str(form, 'page') === 'problem' ? withError(`/problem/${problem}`, error) : withError('/', error, { bai: problem }));
  let lang = str(form, 'lang'), code = str(form, 'code');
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
  await dispatch(db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Submission);
  redirect(`/?bai=${problem}`);
}

// ---------- Quản trị đề ----------

const readMeta = (f: FormData) => ({
  title: str(f, 'title').trim(),
  timeLimit: Number(str(f, 'timeLimit')),
  memoryLimit: Number(str(f, 'memoryLimit')),
  points: Number(str(f, 'points')),
  statement: str(f, 'statement').replace(/\r\n/g, '\n'),
});

export async function createProblemAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id').trim(), meta = readMeta(form);
  const err = !PROBLEM_ID.test(id) ? 'Mã bài chỉ gồm a-z, 0-9, - và _ (tối đa 30 ký tự).'
    : problemExists(id) ? 'Mã bài đã tồn tại.'
    : db.prepare('SELECT 1 FROM submissions WHERE problem = ? LIMIT 1').get(id) ? 'Mã này còn bài nộp của đề đã xóa, hãy dùng mã khác.' : validateProblem(meta);
  if (err) redirect(withError('/admin/new', err));
  saveProblem(id, { ...meta, weights: {} });
  redirect(`/admin/problem/${id}`);
}

export async function updateProblemAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  const old = loadProblem(id);
  if (!old) redirect('/admin/problems');
  const meta = readMeta(form);
  const err = validateProblem(meta);
  if (err) redirect(withError(`/admin/problem/${id}`, err));
  saveProblem(id, { ...old, ...meta });
  rescore(id);
  redirect(`/admin/problem/${id}`);
}

export async function setHiddenAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), p = loadProblem(id);
  if (p) saveProblem(id, { ...p, hidden: str(form, 'hidden') === '1' });
  redirect('/admin/problems');
}

export async function addTestAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  if (!loadProblem(id)) redirect('/admin/problems');
  const input = str(form, 'input').replace(/\r\n/g, '\n'), output = str(form, 'output').replace(/\r\n/g, '\n');
  if (!output.trim()) redirect(withError(`/admin/problem/${id}`, 'Output không được rỗng.'));
  addTest(id, input, output);
  redirect(`/admin/problem/${id}#tests`);
}

export async function deleteTestAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), test = str(form, 'test');
  if (loadProblem(id)) { // deleteTest chỉ xóa test có trong danh sách
    deleteTest(id, test);
    rescore(id);
  }
  redirect(`/admin/problem/${id}#tests`);
}

export async function saveWeightsAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id'), p = loadProblem(id);
  if (!p) redirect('/admin/problems');
  const weights = Object.fromEntries(p.tests.map(t => [t.name, form.has(`w_${t.name}`) ? Number(str(form, `w_${t.name}`)) : p.weights[t.name] ?? 1]));
  const all = Object.values(weights);
  if (all.some(w => !Number.isFinite(w) || w < 0 || w > 10000) || !all.some(w => w > 0)) {
    redirect(withError(`/admin/problem/${id}`, 'Trọng số phải từ 0 đến 10000 và ít nhất một test lớn hơn 0.'));
  }
  const field = (prefix: string) => Object.fromEntries([...form.keys()].filter(k => k.startsWith(prefix)).map(k => [k.slice(prefix.length), str(form, k)]));
  let subtasks;
  try {
    subtasks = parseGroups(p.tests.map(t => t.name), field('g_'), field('p_'));
  } catch (e) {
    redirect(withError(`/admin/problem/${id}`, (e as Error).message));
  }
  saveProblem(id, { ...p, points: subtasks.length ? p.points : p.basePoints!, weights, subtasks });
  rescore(id);
  redirect(`/admin/problem/${id}?${new URLSearchParams({ ok: 'đã lưu cách tính điểm và tính lại điểm' })}`);
}

export async function rejudgeAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  if (!loadProblem(id)) redirect('/admin/problems');
  for (const s of resetForRejudge(id)) await dispatch(s);
  redirect('/admin');
}

export async function rejudgeSubmissionAction(form: FormData) {
  await requireAdmin();
  const id = Number(str(form, 'id'));
  const s = resetSubmission(id);
  if (!s) redirect('/submissions');
  await dispatch(s);
  redirect(`/submission/${id}`);
}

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

export async function deleteAttachmentAction(form: FormData) {
  await requireAdmin();
  deleteAttachment(str(form, 'name'));
  redirect('/tai-lieu');
}

export async function deleteProblemAction(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  try {
    if (PROBLEM_ID.test(id) && problemExists(id)) deleteProblem(id);
  } catch (e) {
    redirect(withError(`/admin/problem/${id}`, `Chưa xóa được đề (có thể đang được chấm): ${(e as Error).message}`));
  }
  redirect('/admin/problems');
}

// ---------- Thí sinh ----------

export async function importUsersAction(_: unknown, form: FormData): Promise<{ error?: string; text?: string; accounts?: Account[] }> {
  await requireAdmin();
  const text = str(form, 'roster');
  try {
    const taken = new Set((db.prepare('SELECT username FROM users').all() as { username: string }[]).map(u => u.username));
    const accounts = parseRoster(text, taken);
    await createUsers(accounts);
    revalidatePath('/admin/thi-sinh');
    return { accounts };
  } catch (e) {
    return { error: `Chưa tạo tài khoản nào. ${(e as Error).message}`, text };
  }
}

export async function resetPasswordAction(_: unknown, form: FormData): Promise<{ password: string | null }> {
  await requireAdmin();
  return { password: await resetPassword(Number(str(form, 'id'))) };
}

export async function deleteUserAction(form: FormData) {
  await requireAdmin();
  deleteUser(Number(str(form, 'id')));
  redirect('/admin/thi-sinh');
}

export async function setRegistrationAction(form: FormData) {
  await requireAdmin();
  setRegistration(str(form, 'open') === '1');
  redirect('/admin/thi-sinh');
}

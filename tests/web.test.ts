// Tự kiểm tra lib/ (chấm local, tài khoản, bảng xếp hạng, quản trị đề). Chạy: npm test
// Dùng DB tạm, không đụng judge.db; module được import động sau khi đặt DB_FILE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

process.env.ATTACHMENTS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-att-'));
process.env.DB_FILE = path.join(os.tmpdir(), `judge-test-${Date.now()}.db`);
process.env.OLLAMA_URL = 'http://127.0.0.1:9'; // không đụng Ollama thật trên máy
// Đề mẫu riêng cho test: không phụ thuộc đề thật trong problems/
process.env.PROBLEMS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-problems-'));
fs.cpSync('tests/fixtures/problems', process.env.PROBLEMS_DIR, { recursive: true });
const { judge, sameOutput } = await import('../lib/judge/local.ts');
const { ensureAdmin, register, login, loginLocked, SESSION_MAX_AGE_MS, userByToken } = await import('../lib/auth.ts');
const { db, clearSubmissions, statusByProblem } = await import('../lib/db.ts');
const { leaderboard } = await import('../lib/leaderboard.ts');
const { saveProblem, addTest, deleteTest, deleteProblem, importTests, listProblems, problemFor, problemsFor, validateProblem, loadProblem } = await import('../lib/problems.ts');
const { PROBLEMS_DIR } = await import('../lib/config.ts');
const { applyResult, parseResult } = await import('../lib/judge/results.ts');
const { groupResults, parseGroups, parseTests, rescore, resetForRejudge, resetSubmission, scoreOf } = await import('../lib/score.ts');
const { readTestZip } = await import('../lib/testzip.ts');
const { attachmentPath, deleteAttachment, listAttachments, saveAttachment } = await import('../lib/attachments.ts');
const { createUsers, deleteUser, parseRoster, registrationOpen, resetPassword, setRegistration } = await import('../lib/users.ts');
const { scoresCsv } = await import('../lib/csv.ts');
const { bundle, bundleData } = await import('../lib/judge/bundle.ts');
const { langOfFile } = await import('../lib/judge/languages.ts');

test('kết quả chấm: bản cuối đầu tiên thắng', () => {
  const id = Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created) VALUES (1, 'aplusb', 'cpp', '', 0)").run().lastInsertRowid);
  const verdict = () => (db.prepare('SELECT verdict FROM submissions WHERE id = ?').get(id) as { verdict: string }).verdict;
  applyResult({ id, verdict: 'Đang chấm' });
  assert.equal(verdict(), 'Đang chấm');
  applyResult({ id, verdict: 'Đúng', timeMs: 5, memoryKb: 10 });
  applyResult({ id, verdict: 'Sai kết quả' });
  applyResult({ id, verdict: 'Đang chấm' });
  assert.equal(verdict(), 'Đúng');
  db.prepare('DELETE FROM submissions WHERE id = ?').run(id);
});

test('kết quả chấm hỏng bị bỏ qua', () => {
  for (const bad of [undefined, 'không phải json', 'null', '{}', '{"id":"1","verdict":"Đúng"}', '{"id":1}']) {
    assert.equal(parseResult(bad), null, String(bad));
  }
  assert.equal(parseResult('{"id":1,"verdict":"Đúng"}')?.verdict, 'Đúng');
});

test('so output bỏ qua khoảng trắng', () => {
  assert.ok(sameOutput('8 \n\n', '8\n'));
  assert.ok(!sameOutput('8', '9'));
});

const cases: [string, string, string][] = [
  ['cpp', '#include<bits/stdc++.h>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}', 'Đúng'],
  ['cpp', '#include<bits/stdc++.h>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a-b;}', 'Sai kết quả'],
  ['cpp', 'int main(){while(1);}', 'Quá thời gian'],
  ['cpp', 'int main(){ loi cu phap }', 'Lỗi biên dịch'],
  ['py', 'a, b = map(int, input().split())\nprint(a + b)', 'Đúng'],
  ['py', 'raise SystemExit(3)', 'Lỗi khi chạy'],
];
for (const [i, [lang, code, want]] of cases.entries()) {
  test(`chấm local: ${lang} → ${want}`, async () => {
    const r = await judge({ id: `t${i}`, problem: 'aplusb', lang, code });
    assert.equal(r.verdict, want, `${r.verdict}: ${r.detail}`);
  });
}

test('tài khoản: đăng ký, admin đầu tiên, đăng nhập, phiên', () => {
  assert.equal(register('alice', 'secret1'), null);
  assert.equal(register('bob', 'secret1'), null);
  assert.ok(register('alice', 'secret1'), 'trùng tên phải lỗi');
  assert.ok(register('x', 'secret1'), 'tên quá ngắn phải lỗi');
  assert.equal(login('alice', 'sai-mat-khau'), null);
  const token = login('alice', 'secret1');
  assert.ok(token);
  assert.deepEqual({ ...userByToken(token) }, { id: 1, username: 'alice', name: 'alice', is_admin: 1 });
  assert.equal(userByToken('khong-hop-le'), null);
  assert.equal((db.prepare('SELECT is_admin FROM users WHERE username = ?').get('bob') as { is_admin: number }).is_admin, 0);
});


test('bảng xếp hạng', () => {
  assert.equal(register('carol', 'secret1', '  Trần   Thị C '), null);
  const ins = db.prepare('INSERT INTO submissions (user_id, problem, lang, code, verdict, score, created) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run(2, 'aplusb', 'cpp', '-', 'Sai kết quả', 30, 1000);
  ins.run(2, 'aplusb', 'cpp', '-', 'Đúng', 100, 3000); // lần cao nhất được tính
  ins.run(2, 'aplusb', 'cpp', '-', 'Sai kết quả', 10, 4000);
  ins.run(3, 'aplusb', 'cpp', '-', 'Đúng', 100, 2000); // hòa điểm, sớm hơn
  ins.run(3, 'da-xoa', 'cpp', '-', 'Đúng', 100, 2000); // đề không còn
  ins.run(1, 'aplusb', 'cpp', '-', 'Đúng', 100, 500); // quản trị không xếp hạng
  assert.deepEqual(leaderboard().rows.map(r => [r.name, r.total, r.scores.aplusb, r.attempts, r.last]),
    [['Trần Thị C', 100, 100, 1, 2000], ['bob', 100, 100, 3, 3000]]);
});

test('trạng thái từng bài: từng đúng thì giữ đúng, chưa thì theo lần mới nhất', () => {
  const ins = db.prepare("INSERT INTO submissions (user_id, problem, lang, code, verdict, created) VALUES (2, ?, 'cpp', '-', ?, 0)");
  for (const [p, v] of [['st-a', 'Đúng'], ['st-a', 'Sai kết quả'], ['st-b', 'Sai kết quả'], ['st-b', 'Quá thời gian']]) ins.run(p, v);
  const st = statusByProblem(2);
  assert.deepEqual([st.get('st-a'), st.get('st-b'), st.get('st-c')], ['Đúng', 'Quá thời gian', undefined]);
});

test('ẩn bài: thí sinh không thấy, không tính xếp hạng, sửa test không làm hiện lại', () => {
  const pid = 'zz-an', has = (list: { id: string }[]) => list.some(p => p.id === pid);
  try {
    saveProblem(pid, { title: 'x', timeLimit: 1000, memoryLimit: 256, statement: '', points: 100, weights: {}, hidden: true });
    addTest(pid, '1', '1');
    importTests(pid, [{ input: Buffer.from('2'), output: Buffer.from('2') }], true);
    assert.equal(loadProblem(pid)!.hidden, true);
    assert.equal(problemFor(pid, { is_admin: 0 }), null);
    assert.ok(problemFor(pid, { is_admin: 1 }));
    assert.deepEqual([has(problemsFor({ is_admin: 0 })), has(problemsFor({ is_admin: 1 })), has(leaderboard().problems)], [false, true, false]);
    saveProblem(pid, { ...loadProblem(pid)!, hidden: false });
    assert.ok(problemFor(pid, { is_admin: 0 }) && has(leaderboard().problems));
  } finally {
    fs.rmSync(path.join(PROBLEMS_DIR, pid), { recursive: true, force: true });
  }
});

test('quản trị đề: tạo bài, thêm/xóa test, bài không có test không được chấm', async () => {
  assert.ok(validateProblem({ title: '', timeLimit: 1000, memoryLimit: 256, statement: 'x', points: 100 }));
  assert.ok(validateProblem({ title: 'a', timeLimit: 50, memoryLimit: 256, statement: 'x', points: 100 }));
  assert.ok(validateProblem({ title: 'a', timeLimit: 1000, memoryLimit: 8, statement: 'x', points: 100 }));
  assert.equal(validateProblem({ title: 'a', timeLimit: 1000, memoryLimit: 256, statement: 'x', points: 100 }), null);
  assert.equal(loadProblem('../etc'), null, 'chặn path traversal');

  const pid = 'zz-selftest';
  const py = 'print(2 * int(input()))';
  try {
    saveProblem(pid, { title: 'Nhân đôi', timeLimit: 1000, memoryLimit: 256, statement: 'In 2*n', points: 100, weights: {} });
    assert.equal((await judge({ id: 'a1', problem: pid, lang: 'py', code: py })).verdict, 'Lỗi hệ thống');
    addTest(pid, '3\n', '6\n');
    addTest(pid, '5\n', '11\n'); // test sai cố ý
    assert.equal((await judge({ id: 'a2', problem: pid, lang: 'py', code: py })).verdict, 'Sai kết quả');
    deleteTest(pid, '2');
    addTest(pid, '5\n', '10\n');
    assert.deepEqual(loadProblem(pid)!.tests.map(t => t.name), ['1', '3'], 'không dùng lại tên test đã xóa');
    assert.equal((await judge({ id: 'a3', problem: pid, lang: 'py', code: py })).verdict, 'Đúng');
  } finally {
    fs.rmSync(path.join(PROBLEMS_DIR, pid), { recursive: true, force: true });
  }
});

test('admin do máy chủ đặt: không đăng ký trùng, đổi mật khẩu hủy phiên cũ', () => {
  ensureAdmin('');
  assert.equal(login('admin', ''), null, 'không đặt mật khẩu thì không tạo admin');
  assert.equal(register('admin', 'cua-hoc-sinh'), null);
  const stolen = login('admin', 'cua-hoc-sinh')!;
  ensureAdmin('mat-khau-1');
  assert.equal(userByToken(stolen), null, 'phiên của người đăng ký tên admin trước đó bị hủy');
  assert.equal(login('admin', 'cua-hoc-sinh'), null);
  const token = login('admin', 'mat-khau-1')!;
  assert.equal(userByToken(token)?.is_admin, 1);
  ensureAdmin('mat-khau-1');
  assert.ok(userByToken(token), 'khởi động lại không đăng xuất');
  ensureAdmin('mat-khau-2');
  assert.equal(userByToken(token), null);
  process.env.ADMIN_PASSWORD = 'x';
  try {
    assert.ok(register('Admin', 'secret1'));
  } finally { delete process.env.ADMIN_PASSWORD; }
  assert.ok(register('dave', 'secret1', '   '), 'họ tên trống phải lỗi');
  assert.ok(register('dave', 'secret1', 'a‮b'), 'ký tự điều khiển phải lỗi');
});

test('tính điểm theo trọng số', () => {
  const tests = ['1', '2', '3'].map(name => ({ name, input: '', output: '' }));
  const ok = (...names: string[]) => names.map(name => ({ name, verdict: 'Đúng' }));
  assert.equal(scoreOf({ points: 100, weights: {}, tests }, ok('1', '2')), 66.67);
  assert.equal(scoreOf({ points: 10, weights: { 3: 8 }, tests }, ok('3')), 8);
  assert.equal(scoreOf({ points: 10, weights: {}, tests }, ok('1', '1', '9')), 3.33, 'test lặp hoặc lạ không được cộng');
  assert.equal(scoreOf({ points: 10, weights: { 1: 0, 2: 0, 3: 0 }, tests }, ok('1')), 0);
  assert.equal(scoreOf({ points: 10, weights: {}, tests: [] }, ok('1')), 0);
  assert.equal(parseTests(''), null);
  assert.equal(parseTests('hỏng'), null);
  assert.equal(validateProblem({ title: 'a', timeLimit: 1000, memoryLimit: 256, statement: '', points: 5 }), null);
  for (const points of [0, -1, NaN, Infinity, 10001]) assert.ok(validateProblem({ title: 'a', timeLimit: 1000, memoryLimit: 256, statement: '', points }));
});

test('kết quả từng test được lưu, đổi trọng số thì tính lại, chấm lại thì về Đang chờ', () => {
  const pid = 'zz-score';
  const row = (id: number) => db.prepare('SELECT verdict, score, tests FROM submissions WHERE id = ?').get(id) as { verdict: string; score: number; tests: string };
  const meta = { title: 'x', timeLimit: 1000, memoryLimit: 256, statement: '', points: 10, weights: {} };
  try {
    saveProblem(pid, meta);
    importTests(pid, [1, 2].map(() => ({ input: Buffer.from('1'), output: Buffer.from('1') })), true);
    const id = Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created) VALUES (2, ?, 'cpp', '', 0)").run(pid).lastInsertRowid);
    applyResult({ id, verdict: 'Sai kết quả', tests: [{ name: '1', verdict: 'Đúng', timeMs: 1, memoryKb: 1 }, { name: '2', verdict: 'Sai kết quả', timeMs: 1, memoryKb: 1 }] });
    assert.equal(row(id).score, 5);
    saveProblem(pid, { ...meta, weights: { 1: 4, 2: 1 } });
    rescore(pid);
    assert.equal(row(id).score, 8);
    deleteTest(pid, '1');
    assert.deepEqual(loadProblem(pid)!.weights, { 2: 1 }, 'trọng số của test đã xóa không dính vào test mới cùng tên');
    const again = resetForRejudge(pid);
    assert.deepEqual([again.map(s => s.id), { ...row(id) }], [[id], { ...row(id), verdict: 'Đang chờ', score: 0, tests: '' }]);
    applyResult({ id, verdict: 'Đúng', tests: [] }); // kết quả lần chấm cũ đến muộn
    assert.equal(row(id).verdict, 'Đang chờ');
    assert.equal(resetForRejudge(pid)[0].run, 2, 'bài đang chấm cũng được chấm lại');
    assert.equal(resetSubmission(id)!.run, 3, 'chấm lại một bài');
    assert.equal(resetSubmission(-1), undefined);
    fs.writeFileSync(path.join(PROBLEMS_DIR, pid, 'problem.json'), '\uFEFF{"points":"abc","weights":{"2":"x","3":2},"nextTest":null}');
    const p = loadProblem(pid)!;
    assert.deepEqual([p.points, p.weights, p.nextTest], [100, { 3: 2 }, 3]);
    fs.writeFileSync(path.join(PROBLEMS_DIR, pid, 'tests', 'a.in'), ''); // test chép tay, tên không phải số
    assert.equal(importTests(pid, [1, 2].map(() => ({ input: Buffer.from('1'), output: Buffer.from('1') })), true), 2);
    assert.deepEqual(loadProblem(pid)!.tests.map(t => t.name), ['3', '4'], 'thay bộ test');
    fs.writeFileSync(path.join(PROBLEMS_DIR, pid, 'problem.json'), '{hỏng');
    assert.ok(!listProblems().some(p => p.id === pid) && listProblems().length > 0, 'đề hỏng không chặn đề khác');
    applyResult({ id, run: 3, verdict: 'Đúng', tests: [{ name: '2', verdict: 'Đúng', timeMs: 1, memoryKb: 1 }] });
    assert.deepEqual([row(id).verdict, row(id).score], ['Đúng', 0], 'đề hỏng không làm mất verdict');
  } finally {
    fs.rmSync(path.join(PROBLEMS_DIR, pid), { recursive: true, force: true });
  }
});

// Zip tối thiểu: method 8 (nén) hoặc 0, size khai báo có thể làm sai để thử.
function makeZip(files: [string, string][], { method = 8, size, flags = 0 }: { method?: number; size?: number; flags?: number } = {}): Buffer {
  const parts: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30), c = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(flags, 8); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(size ?? raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(local, n, data); dir.push(c, n);
    at += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}
const pairs = (z: Buffer) => readTestZip(z).map(p => [p.input.toString(), p.output.toString()]);

test('zip bộ test: các kiểu đặt tên và thứ tự', () => {
  assert.deepEqual(pairs(makeZip([['10.in', 'j'], ['10.out', 'J'], ['2.in', 'b'], ['2.out', 'B'], ['readme.txt', '-']])), [['b', 'B'], ['j', 'J']]);
  assert.deepEqual(pairs(makeZip([['De/Test01/BAI.INP', '1'], ['De/Test01/bai.OUT', '2'], ['De\\Test02\\BAI.INP', '3'], ['De/Test02/BAI.ANS', '']], { method: 0 })), [['1', '2'], ['3', '']]);
});
test('zip bộ test: file hỏng bị từ chối', () => {
  const good: [string, string][] = [['1.in', 'a'.repeat(1000)], ['1.out', 'x']];
  const z = makeZip(good);
  for (const [why, bad] of Object.entries({
    'không phải zip': Buffer.from('xin chào'), 'rỗng': Buffer.alloc(0), 'cụt': z.subarray(30), 'có mật khẩu': makeZip(good, { flags: 1 }),
    'khai cỡ nhỏ hơn thật': makeZip(good, { size: 10 }), 'khai cỡ quá lớn': makeZip(good, { size: 0x7fffffff }), 'kiểu nén lạ': makeZip(good, { method: 12 }),
    'thiếu output': makeZip([['1.in', 'a']]), 'không có test': makeZip([['a.txt', 'a']]), 'trùng': makeZip([...good, ['1.ans', 'y']]),
  })) assert.throws(() => readTestZip(bad), Error, why);
});
test('nhận ngôn ngữ theo đuôi file', () => {
  assert.deepEqual(['a.CPP', 'b.py', 'c.pas', 'Main.java', 'd.c', 'e.txt', 'f', 'x.constructor'].map(langOfFile), ['cpp', 'py', 'pas', 'java', 'c', undefined, undefined, undefined]);
});
test('tài liệu: chỉ nhận tên file thường', () => {
  for (const bad of ['', '.', '..', '.env', '../x', 'a/b', 'a\\b', 'a:b', 'a\u0000b', 'x'.repeat(151)]) {
    assert.equal(attachmentPath(bad), null, JSON.stringify(bad));
    assert.throws(() => saveAttachment(bad, Buffer.from('x')));
  }
  saveAttachment('Đề thi số 1.pdf', Buffer.from('abc'));
  assert.deepEqual(listAttachments().map(a => [a.name, a.size]), [['Đề thi số 1.pdf', 3]]);
  deleteAttachment('Đề thi số 1.pdf');
  deleteAttachment('../x');
  assert.deepEqual(listAttachments(), []);
});

// ---------- Subtask ----------

const ok = (...names: string[]) => names.map(name => ({ name, verdict: 'Đúng' }));
const T = (...names: string[]) => names.map(name => ({ name, input: '', output: '' }));

test('subtask: đúng hết nhóm mới có điểm', () => {
  const p = { points: 100, weights: {}, tests: T('1', '2', '3'), subtasks: [{ points: 30, tests: ['1', '2'] }, { points: 70, tests: ['3'] }] };
  assert.equal(scoreOf(p, ok('1', '3')), 70);
  assert.equal(scoreOf(p, ok('1', '2', '3')), 100);
  assert.equal(scoreOf(p, ok('1', '1')), 0);
  assert.deepEqual(groupResults(p, ok('1', '3')), [{ points: 30, got: 0, passed: 1, total: 2 }, { points: 70, got: 70, passed: 1, total: 1 }]);
  assert.equal(scoreOf({ ...p, subtasks: [] }, ok('1')), 33.33, 'không có nhóm thì theo trọng số');
  assert.equal(scoreOf({ ...p, subtasks: [{ points: 0.1, tests: ['1'] }, { points: 0.2, tests: ['2'] }] }, ok('1', '2')), 0.3);
});

test('subtask: form cột Nhóm', () => {
  assert.deepEqual(parseGroups(['1', '2', '3'], { 1: '2', 2: '2', 3: '5' }, { 2: '30', 5: '70,5' }), [{ points: 30, tests: ['1', '2'] }, { points: 70.5, tests: ['3'] }]);
  assert.deepEqual(parseGroups(['1', '2'], { 1: '', 2: ' ' }, { 1: '30' }), [], 'bỏ trống hết là bỏ nhóm');
  for (const [g, p] of [[{ 1: '1', 2: '' }, { 1: '10' }], [{ 1: '1', 2: '2' }, { 1: '10' }], [{ 1: '1', 2: '1' }, { 1: '0' }], [{ 1: '1', 2: '1' }, { 1: 'x' }], [{ 1: '1', 2: '2' }, { 1: '6000', 2: '6000' }],
    [{ 1: 'a', 2: '1' }, { 1: '1' }], [{ 1: '0', 2: '1' }, { 1: '1' }], [{ 1: '1.5', 2: '1' }, { 1: '1' }]] as Record<string, string>[][]) {
    assert.throws(() => parseGroups(['1', '2'], g, p), Error, JSON.stringify([g, p]));
  }
});

const groups = (names: string[]) => readTestZip(makeZip(names.flatMap(n => [[`${n}.inp`, n], [`${n}.out`, n]] as [string, string][]))).map(p => p.group);
test('subtask: nhận nhóm từ zip', () => {
  assert.deepEqual(groups(['1-01', '1-02', '2-01', '10-1']), ['1', '1', '2', '10']);
  assert.deepEqual(groups(['1_1', '2_1']), ['1', '2']);
  assert.deepEqual(groups(['bai/1.1', 'bai/2.1']), ['1', '2']);
  assert.deepEqual(groups(['nhom1/1', 'nhom1/2', 'nhom2/1']), ['nhom1', 'nhom1', 'nhom2']);
  assert.deepEqual(groups(['a/nhom1/test01/bai', 'a/nhom1/test02/bai', 'a/nhom2/test01/bai']), ['a/nhom1', 'a/nhom1', 'a/nhom2']);
  for (const plain of [['1', '2', '10'], ['test01/bai', 'test02/bai', 'test03/bai'], ['de/test01/bai', 'de/test02/bai'], ['de/1', 'de/2'], ['1-01', '1-02'], ['1-01', '2'], ['a1', 'a2'], ['test01/01', 'test02/02']]) {
    assert.deepEqual(groups(plain), plain.map(() => undefined), plain.join(' '));
  }
});

test('subtask: lưu vào đề, sửa tay sai, xóa test, thay zip', () => {
  const pid = 'zz-sub';
  const file = path.join(PROBLEMS_DIR, pid, 'problem.json');
  const pair = (group?: string) => ({ input: Buffer.from('1'), output: Buffer.from('1'), group });
  try {
    saveProblem(pid, { title: 'x', timeLimit: 1000, memoryLimit: 256, statement: '', points: 100, weights: {} });
    importTests(pid, ['a', 'a', 'b', 'c'].map(pair), true);
    assert.deepEqual(loadProblem(pid)!.subtasks, [{ points: 33.33, tests: ['1', '2'] }, { points: 33.33, tests: ['3'] }, { points: 33.34, tests: ['4'] }]);
    assert.equal(loadProblem(pid)!.points, 100);
    deleteTest(pid, '3');
    assert.deepEqual(loadProblem(pid)!.subtasks!.map(g => g.tests), [['1', '2'], ['4']]);
    assert.equal(loadProblem(pid)!.points, 66.67, 'điểm tối đa là tổng các nhóm');
    addTest(pid, '1', '1');
    assert.deepEqual(loadProblem(pid)!.subtasks!.map(g => g.tests), [['1', '2'], ['4']], 'test mới chưa thuộc nhóm nào');
    for (const bad of ['"x"', '[1,null,{"points":"a","tests":["1"]},{"points":5,"tests":"1"},{"points":-1,"tests":["1"]}]', '{"a":1}']) {
      fs.writeFileSync(file, `{"title":"x","points":50,"nextTest":9,"subtasks":${bad}}`);
      assert.deepEqual([loadProblem(pid)!.subtasks, loadProblem(pid)!.points], [[], 50], bad);
    }
    fs.writeFileSync(file, '{"title":"x","nextTest":9,"subtasks":[{"points":10,"tests":["1","1","zz",5]},{"points":20,"tests":["1","2"]}]}');
    assert.deepEqual(loadProblem(pid)!.subtasks, [{ points: 10, tests: ['1'] }, { points: 20, tests: ['2'] }], 'mỗi test chỉ thuộc một nhóm, test lạ bị bỏ');
    importTests(pid, [pair(), pair()], true);
    assert.deepEqual([loadProblem(pid)!.subtasks, loadProblem(pid)!.points], [[], 100], 'zip không nhóm thì bỏ nhóm, điểm tối đa trở về số đã đặt');
    saveProblem(pid, { ...loadProblem(pid)!, points: 1 });
    importTests(pid, Array.from({ length: 300 }, (_, i) => pair(`g${i}`)), true);
    assert.deepEqual([loadProblem(pid)!.subtasks, loadProblem(pid)!.points], [[], 1], 'chia ra 0 điểm thì không chia nhóm');
  } finally {
    fs.rmSync(path.join(PROBLEMS_DIR, pid), { recursive: true, force: true });
  }
});

// ---------- Quản lý buổi thi ----------

test('danh sách thí sinh: đọc từng dòng', () => {
  const r = parseRoster('Nguyễn Văn A; nva; matkhau1\r\n\n  Trần  B ;;\nLê C;lec\n', new Set(['ts01', 'TS02']));
  assert.deepEqual(r.map(u => [u.name, u.username]), [['Nguyễn Văn A', 'nva'], ['Trần B', 'ts03'], ['Lê C', 'lec']]);
  assert.equal(r[0].password, 'matkhau1');
  assert.deepEqual(parseRoster('A B\tan01\tmat  khau', new Set()), [{ name: 'A B', username: 'an01', password: 'mat  khau' }], 'dán từ Excel; khoảng trắng trong mật khẩu giữ nguyên');
  for (const u of r.slice(1)) assert.match(u.password, /^[a-z2-9]{8}$/);
  assert.notEqual(r[1].password, r[2].password);
  for (const [text, line] of [['A;nva\nB;NVA', 2], ['A;ts01', 1], ['A;admin', 1], ['A;Admin', 1], [';abc', 1], ['A;x', 1], ['A;abc;12345', 1], ['A;a b c', 1], ['A;abc;123456;thừa', 1], ['A,an01,matkhau1', 1]] as [string, number][]) {
    assert.throws(() => parseRoster(text, new Set(['ts01'])), new RegExp(`^Error: Dòng ${line}:`), text);
  }
  assert.throws(() => parseRoster('  \n', new Set()), /trống/);
  assert.equal(parseRoster(Array.from({ length: 200 }, (_, i) => `Thí sinh ${i}`).join('\n'), new Set()).at(-1)!.username, 'ts200');
  assert.throws(() => parseRoster(Array(501).fill('A').join('\n'), new Set()), /500/);
});

test('tạo, đặt lại mật khẩu, xóa thí sinh', async () => {
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const before = count();
  await createUsers([{ name: 'Một', username: 'ros1', password: 'matkhau1' }, { name: 'Hai', username: 'ros2', password: 'matkhau2' }]);
  assert.ok(login('ros1', 'matkhau1') && login('ros2', 'matkhau2'));
  await assert.rejects(createUsers([{ name: 'Ba', username: 'ros3', password: 'matkhau3' }, { name: 'X', username: 'ros1', password: 'matkhau3' }]));
  assert.equal(count(), before + 2, 'lỗi giữa chừng thì không tạo ai');
  assert.ok(!db.prepare("SELECT 1 FROM users WHERE hash LIKE '%matkhau%' OR salt LIKE '%matkhau%'").get());
  const id = (db.prepare("SELECT id FROM users WHERE username = 'ros1'").get() as { id: number }).id;
  const old = login('ros1', 'matkhau1')!;
  const fresh = await resetPassword(id);
  assert.match(fresh!, /^[a-z2-9]{8}$/);
  assert.equal(userByToken(old), null, 'phiên cũ bị đăng xuất');
  assert.equal(login('ros1', 'matkhau1'), null);
  assert.ok(login('ros1', fresh!));
  db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created) VALUES (?, 'aplusb', 'cpp', '', 0)").run(id);
  const last = (db.prepare("SELECT id FROM users WHERE username = 'ros2'").get() as { id: number }).id;
  assert.equal(deleteUser(id), true);
  for (const [table, col] of [['users', 'id'], ['sessions', 'user_id'], ['submissions', 'user_id']]) {
    assert.equal(db.prepare(`SELECT 1 FROM ${table} WHERE ${col} = ?`).get(id), undefined, table);
  }
  const admin = (db.prepare('SELECT id FROM users WHERE is_admin = 1').get() as { id: number }).id;
  assert.equal(deleteUser(admin), false);
  assert.equal(await resetPassword(admin), null);
  assert.ok(userByToken(login('ros2', 'matkhau2')!));
  assert.equal(deleteUser(last), true);
  await createUsers([{ name: 'Mới', username: 'ros4', password: 'matkhau4' }]);
  assert.ok((db.prepare("SELECT id FROM users WHERE username = 'ros4'").get() as { id: number }).id > last, 'không dùng lại id đã xóa');
  await assert.rejects(createUsers([{ name: 'X', username: 'ros4', password: 'matkhau4' }]), /đã có/);
});

test('tắt tự đăng ký', () => {
  assert.equal(registrationOpen(), true);
  setRegistration(false);
  assert.equal(registrationOpen(), false);
  assert.match(register('eve', 'secret1', 'Eve')!, /tắt/);
  setRegistration(true);
  assert.equal(register('eve', 'secret1', 'Eve'), null);
});

test('xóa đề: khôi phục được, không còn trong danh sách', () => {
  const pid = 'zz-del', trash = path.join(PROBLEMS_DIR, '.da-xoa');
  const had = fs.existsSync(trash);
  let moved = '';
  try {
    saveProblem(pid, { title: 'x', timeLimit: 1000, memoryLimit: 256, statement: '', points: 10, weights: {} });
    addTest(pid, '1', '1');
    moved = deleteProblem(pid);
    assert.equal(loadProblem(pid), null);
    assert.ok(!listProblems().some(p => p.id.includes('zz-del') || p.id.startsWith('.')));
    assert.ok(fs.existsSync(path.join(moved, 'tests', '1.in')));
    assert.throws(() => deleteProblem(pid));
    assert.throws(() => deleteProblem('.da-xoa'));
  } finally {
    fs.rmSync(path.join(PROBLEMS_DIR, pid), { recursive: true, force: true });
    if (moved) fs.rmSync(moved, { recursive: true, force: true });
    if (!had) fs.rmSync(trash, { recursive: true, force: true });
  }
});

test('xuất điểm CSV', () => {
  const csv = scoresCsv({
    problems: [{ id: 'a', title: 'A; "B"', points: 10 }, { id: 'b', title: '=1+1', points: 5 }],
    rows: [{ username: 'ts01', name: 'Nguyễn Văn Ả', total: 7.5, scores: { a: 7.5 }, attempts: 3, last: 1 },
      { username: 'x', name: '@SUM(A1)', total: 0, scores: {}, attempts: 0, last: null }],
  });
  assert.equal(csv, '﻿Hạng;Họ tên;Tên đăng nhập;"A; ""B""";\'=1+1;Tổng;Lần nộp\r\n1;Nguyễn Văn Ả;ts01;7,5;;7,5;3\r\n2;\'@SUM(A1);x;;;0;0\r\n');
});

test('gói đề: đúng định dạng, đổi đề là đổi phiên bản', () => {
  const pid = 'zz-goi', dir = path.join(PROBLEMS_DIR, pid);
  try {
    saveProblem(pid, { title: 'x', timeLimit: 1000, memoryLimit: 256, statement: '', points: 10, weights: {} });
    addTest(pid, '', 'kết quả');
    fs.writeFileSync(path.join(dir, 'tests', 'rac.txt'), 'x');
    const a = bundle(pid);
    const u32 = (n: number) => String.fromCharCode(n, 0, 0, 0);
    const out = Buffer.from('kết quả').toString('latin1');
    assert.equal(a.data!.toString('latin1'), `JB1\n${u32(10)}tests/1.in${u32(0)}${u32(11)}tests/1.out${u32(out.length)}${out}`);
    assert.deepEqual(bundle(pid), { rev: a.rev }, 'không đóng gói lại khi đề không đổi');
    assert.deepEqual(bundleData(pid, a.rev), a.data);
    fs.writeFileSync(path.join(dir, 'checker.cpp'), 'int main(){}');
    assert.notEqual(bundle(pid).rev, a.rev);
    assert.equal(bundleData(pid, a.rev), null, 'đề đã sang phiên bản khác');
    assert.throws(() => bundle('../x'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(bundle('zz-goi').data!.toString(), 'JB1\n', 'đề đã xóa: gói rỗng, máy chấm báo chưa có test');
});

test('đề đổi khi bài đang chấm: kết quả theo đề cũ bị bỏ, bài chấm lại', () => {
  const pid = 'zz-doi';
  const row = (id: number) => ({ ...db.prepare('SELECT verdict, score, run FROM submissions WHERE id = ?').get(id) });
  const one = [{ name: '1', verdict: 'Đúng', timeMs: 1, memoryKb: 1 }];
  try {
    saveProblem(pid, { title: 'x', timeLimit: 1000, memoryLimit: 256, statement: '', points: 10, weights: {} });
    addTest(pid, '1', '1');
    const id = Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (2, ?, 'cpp', '', 0, 5)").run(pid).lastInsertRowid);
    const { rev } = bundle(pid);
    addTest(pid, '2', '2');
    assert.equal(applyResult({ id, run: 5, rev, verdict: 'Đúng', tests: one }), true, 'báo cần gửi lại');
    assert.deepEqual(row(id), { verdict: 'Đang chờ', score: 0, run: 6 });
    assert.equal(applyResult({ id, run: 5, rev, verdict: 'Đúng', tests: one }), false, 'bản trùng của lần cũ');
    assert.deepEqual(row(id), { verdict: 'Đang chờ', score: 0, run: 6 });
    assert.equal(applyResult({ id, run: 6, rev: bundle(pid).rev, verdict: 'Sai kết quả', tests: one }), false);
    assert.deepEqual(row(id), { verdict: 'Sai kết quả', score: 5, run: 6 });
  } finally {
    fs.rmSync(path.join(PROBLEMS_DIR, pid), { recursive: true, force: true });
  }
  assert.equal(parseResult('{"id":1,"verdict":"Đúng","run":1.5}'), null);
});

test('đăng nhập: khóa tạm sau 8 lần sai, phiên quá 30 ngày hết hạn', () => {
  assert.equal(register('dave', 'secret1'), null);
  for (let i = 0; i < 8; i++) assert.equal(login('dave', 'sai-mat-khau'), null);
  assert.equal(loginLocked('dave'), true);
  assert.equal(login('dave', 'secret1'), null, 'đúng mật khẩu cũng bị khóa trong lúc chờ');
  assert.ok(login('bob', 'secret1'), 'tên khác không bị ảnh hưởng');
  const uid = (db.prepare('SELECT id FROM users WHERE username = ?').get('bob') as { id: number }).id;
  const old = 'a'.repeat(64), fresh = 'b'.repeat(64);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(old, uid, Date.now() - SESSION_MAX_AGE_MS - 1000);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(fresh, uid, Date.now());
  assert.equal(userByToken(old), null, 'phiên quá 30 ngày phải hết hạn');
  assert.equal(userByToken(fresh)?.username, 'bob');
});

test('reset kỳ thi: xóa bài nộp, giữ đề và tài khoản, kết quả muộn không ghi vào bài mới', () => {
  const users = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const problems = listProblems().length;
  db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (2, 'aplusb', 'cpp', '', 0, 7)").run();
  assert.ok(clearSubmissions() > 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM submissions').get() as { n: number }).n, 0);
  assert.ok(leaderboard().rows.every(r => r.total === 0 && r.attempts === 0));
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, users);
  assert.equal(listProblems().length, problems);
  // id được dùng lại sau khi xóa hết; run khác nên kết quả muộn của bài cũ bị bỏ qua
  const id = Number(db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created, run) VALUES (2, 'aplusb', 'cpp', '', 0, 8)").run().lastInsertRowid);
  assert.equal(id, 1);
  applyResult({ id, run: 7, verdict: 'Đúng' });
  assert.equal((db.prepare('SELECT verdict FROM submissions WHERE id = ?').get(id) as { verdict: string }).verdict, 'Đang chờ');
});

test('chấm local kiểu Themis: đọc MÃ.INP, ghi MÃ.OUT', async () => {
  const r = await judge({ id: 'themis', problem: 'aplusb', lang: 'py', code: 'a, b = map(int, open("APLUSB.INP").read().split())\nopen("aplusb.out", "w").write(str(a + b))\nprint(0)' });
  assert.equal(r.verdict, 'Đúng', r.detail);
});

test('chấm hàng loạt: zip bài làm theo thư mục thí sinh', async () => {
  const { readWorkZip, addWorks } = await import('../lib/batch.ts');
  const ok = 'print(sum(map(int, input().split())))';
  const { works, skipped } = readWorkZip(makeZip([
    ['BaiLam/lo01/APLUSB.py', ok], ['BaiLam/lo02/aplusb.cpp', 'int main(){}'], ['BaiLam/lo02/KHONGCO.cpp', 'x'],
    ['BaiLam/lo02/ghichu.txt', 'x'], ['APLUSB.py', ok], ['BaiLam/x/APLUSB.py', ok], ['BaiLam/lo03/APLUSB.py', '  '],
  ]));
  assert.deepEqual(works.map(w => [w.user, w.problem, w.lang]), [['lo01', 'aplusb', 'py'], ['lo02', 'aplusb', 'cpp'], ['x', 'aplusb', 'py']]);
  assert.equal(skipped.length, 4, skipped.join('\n'));
  const { queued, created } = await addWorks(works, skipped);
  assert.deepEqual(created, ['lo01', 'lo02']);
  assert.equal(queued.length, 2);
  assert.ok(skipped.some(s => s.startsWith('x/')), 'tên thư mục quá ngắn bị bỏ');
  assert.equal((await addWorks(works.slice(0, 1), [])).queued.length, 0, 'nộp lại y hệt thì bỏ');
  for (const s of queued) db.prepare('DELETE FROM submissions WHERE id = ?').run(s.id);
});

test('sinh test: tách câu trả lời của AI, kiểm tra bản nháp, đọc kết quả worker', async () => {
  const { parseSuggestion } = await import('../lib/testgen/ai.ts');
  const { checkGenSetup, parseGenResult } = await import('../lib/testgen/setup.ts');
  const reply = 'Here:\n```python\nimport sys\nprint(1)\n```\n```text\n1. 1 5\n- 2 max\n3 100\n```';
  assert.deepEqual(parseSuggestion(reply), { gen: 'import sys\nprint(1)', args: '1 5\n2 max\n3 100' });
  assert.throws(() => parseSuggestion('không có code'));
  const ok = { lang: 'py', code: 'print(1)', gen: 'print(1)', args: ' 1 5 \n\n2  max\n' };
  assert.deepEqual(checkGenSetup(ok), [['1', '5'], ['2', 'max']]);
  for (const bad of [{ lang: 'x' }, { code: ' ' }, { gen: '' }, { args: '' }, { args: '1\n'.repeat(51) }]) {
    assert.equal(typeof checkGenSetup({ ...ok, ...bad }), 'string', JSON.stringify(bad));
  }
  assert.deepEqual(parseGenResult('{"tests":[{"input":"1 2","output":"3","timeMs":5}]}'), { tests: [{ input: '1 2', output: '3', timeMs: 5 }] });
  assert.deepEqual(parseGenResult('{"error":"lỗi"}'), { error: 'lỗi' });
  assert.ok('error' in parseGenResult('{"tests":[{"input":1}]}'));
  assert.ok('error' in parseGenResult('hỏng'));
});

test('công tắc AI: mặc định tắt, tắt thì không gọi AI; tắt được cả khi Ollama không chạy', async () => {
  const { aiEnabled, aiLoaded, setAi, suggestGenerator } = await import('../lib/testgen/ai.ts');
  assert.equal(aiEnabled(), false);
  await assert.rejects(suggestGenerator('đề'), /AI đang tắt/);
  await setAi(true);
  assert.equal(aiEnabled(), true);
  await assert.rejects(suggestGenerator('đề'), /Không gọi được AI/);
  await setAi(false);
  assert.equal(aiEnabled(), false);
  assert.equal(await aiLoaded(), null, 'Ollama không chạy');
});

test('sinh test local: input từ chương trình sinh, output từ lời giải mẫu (cả kiểu Themis)', async () => {
  const { generate } = await import('../lib/testgen/local.ts');
  const gen = 'import sys, random\nrandom.seed(int(sys.argv[1]))\nn = int(sys.argv[2])\nprint(n, n * 2)';
  const job = { token: 'a'.repeat(32), problem: 'aplusb', lang: 'py', gen, args: [['1', '3'], ['2', '10']], memoryLimit: 256 };
  const r = await generate({ ...job, code: 'a, b = map(int, input().split())\nprint(a + b)' });
  assert.deepEqual('tests' in r && r.tests.map(t => [t.input.trim(), t.output.trim()]), [['3 6', '9'], ['10 20', '30']]);
  const themis = await generate({ ...job, code: 'a, b = map(int, open("APLUSB.INP").read().split())\nopen("aplusb.out", "w").write(str(a * b))' });
  assert.deepEqual('tests' in themis && themis.tests.map(t => t.output), ['18', '200']);
  const badGen = await generate({ ...job, gen: 'raise SystemExit(2)', code: 'print(0)' });
  assert.match('error' in badGen ? badGen.error : '', /test 1 \(1 3\): chương trình sinh input lỗi/);
  const badSol = await generate({ ...job, code: 'raise SystemExit(1)' });
  assert.match('error' in badSol ? badSol.error : '', /lời giải mẫu lỗi/);
});

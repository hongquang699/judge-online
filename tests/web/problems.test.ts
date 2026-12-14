// Quản trị đề.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { judge } from '../../lib/judge/local.ts';
import { leaderboard } from '../../lib/leaderboard.ts';
import { saveProblem } from '../../lib/problems/save.ts';
import { addTest, deleteTest, importTests } from '../../lib/problems/tests.ts';
import { deleteProblem } from '../../lib/problems/delete.ts';
import { listProblems, loadProblem } from '../../lib/problems/load.ts';
import { problemFor, problemsFor } from '../../lib/problems/access.ts';
import { validateProblem } from '../../lib/problems/validate.ts';
import { PROBLEMS_DIR } from '../../lib/config.ts';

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

// Ghi kết quả chấm, tính lại điểm, chấm lại.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../../lib/db.ts';
import { saveProblem } from '../../lib/problems/save.ts';
import { addTest, deleteTest, importTests } from '../../lib/problems/tests.ts';
import { listProblems, loadProblem } from '../../lib/problems/load.ts';
import { PROBLEMS_DIR } from '../../lib/config.ts';
import { applyResult, parseResult } from '../../lib/judge/results.ts';
import { rescore } from '../../lib/score/rescore.ts';
import { resetForRejudge, resetSubmission } from '../../lib/score/rejudge.ts';
import { bundle } from '../../lib/judge/bundle.ts';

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

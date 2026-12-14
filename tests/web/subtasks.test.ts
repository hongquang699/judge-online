// Nhóm test (subtask).
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { saveProblem } from '../../lib/problems/save.ts';
import { addTest, deleteTest, importTests } from '../../lib/problems/tests.ts';
import { loadProblem } from '../../lib/problems/load.ts';
import { PROBLEMS_DIR } from '../../lib/config.ts';
import { groupResults, parseGroups } from '../../lib/score/groups.ts';
import { scoreOf } from '../../lib/score/total.ts';
import { readTestZip } from '../../lib/testzip.ts';
import { makeZip } from './zip.ts';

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

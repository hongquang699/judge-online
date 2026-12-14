// Tính điểm theo trọng số.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProblem } from '../../lib/problems/validate.ts';
import { parseTests } from '../../lib/score/results.ts';
import { scoreOf } from '../../lib/score/total.ts';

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

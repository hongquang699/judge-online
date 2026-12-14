// Zip bộ test.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTestZip } from '../../lib/testzip.ts';
import { makeZip } from './zip.ts';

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

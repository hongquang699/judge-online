import assert from 'node:assert/strict';
import test from 'node:test';
import { matches } from '../../lib/search.ts';

test('tìm bài: không cần dấu, hoa thường hay thứ tự từ', () => {
  const text = 'Đếm đoạn con demdoan';
  for (const q of ['', '  ', 'dem doan', 'ĐOẠN đếm', 'DEMDOAN', 'đoạn'.normalize('NFD')]) assert.ok(matches(text, q), q);
  assert.ok(!matches(text, 'dem cay'));
});

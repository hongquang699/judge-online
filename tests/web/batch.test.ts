// Chấm hàng loạt, nhận ngôn ngữ theo đuôi file.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../../lib/db.ts';
import { langOfFile } from '../../lib/judge/languages.ts';
import { makeZip } from './zip.ts';

test('nhận ngôn ngữ theo đuôi file', () => {
  assert.deepEqual(['a.CPP', 'b.py', 'c.pas', 'Main.java', 'd.c', 'e.txt', 'f', 'x.constructor'].map(langOfFile), ['cpp', 'py', 'pas', 'java', 'c', undefined, undefined, undefined]);
});

test('chấm hàng loạt: zip bài làm theo thư mục thí sinh', async () => {
  const { readWorkZip, addWorks } = await import('../../lib/batch.ts');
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

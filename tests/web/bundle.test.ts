// Gói đề gửi worker.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { saveProblem } from '../../lib/problems/save.ts';
import { addTest } from '../../lib/problems/tests.ts';
import { PROBLEMS_DIR } from '../../lib/config.ts';
import { bundle, bundleData } from '../../lib/judge/bundle.ts';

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

// Sinh test tự động.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('sinh test: tách câu trả lời của AI, kiểm tra bản nháp, đọc kết quả worker', async () => {
  const { parseSuggestion } = await import('../../lib/testgen/suggest.ts');
  const { checkGenSetup, parseGenResult } = await import('../../lib/testgen/setup.ts');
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
  const { aiEnabled, aiLoaded, setAi } = await import('../../lib/testgen/ai.ts');
  const { suggestGenerator } = await import('../../lib/testgen/suggest.ts');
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
  const { generate } = await import('../../lib/testgen/local.ts');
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

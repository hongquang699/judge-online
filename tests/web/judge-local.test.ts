// Chấm local (không sandbox).
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, sameOutput } from '../../lib/judge/local.ts';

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

test('chấm local kiểu Themis: đọc MÃ.INP, ghi MÃ.OUT', async () => {
  const r = await judge({ id: 'themis', problem: 'aplusb', lang: 'py', code: 'a, b = map(int, open("APLUSB.INP").read().split())\nopen("aplusb.out", "w").write(str(a + b))\nprint(0)' });
  assert.equal(r.verdict, 'Đúng', r.detail);
});

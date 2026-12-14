// Đề bài viết bằng Markdown và chuyển đề kiểu cũ.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../../lib/markdown/legacy.ts';
import { math } from '../../lib/markdown/math.ts';
import { renderMarkdown as md } from '../../lib/markdown/render.ts';

test('Markdown: mục, danh sách, đậm nghiêng, bảng', () => {
  assert.equal(md('# A\n## Input\nmột\nhai'), '<h2>A</h2><h2>Input</h2><p>một<br>hai</p>');
  assert.equal(md('- a\n- b\n  - c\n\n1. x\n2. y'), '<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul><ol start="1"><li>x</li><li>y</li></ol>');
  assert.equal(md('**đậm** *nghiêng* `a*b*c` snake_case_x 2 * 3 * 4 \\*'), '<p><strong>đậm</strong> <em>nghiêng</em> <code>a*b*c</code> snake_case_x 2 * 3 * 4 *</p>');
  assert.match(md('|a|b|\n|-|-|\n|1|2|'), /<th>a<\/th>.*<td>2<\/td>/);
});

test('Markdown: ví dụ giữ nguyên từng ký tự', () => {
  assert.match(md('```\n1 2\n\n  *3* $x$ <b>\n```\nsau'), /<pre tabindex="0">1 2\n\n  \*3\* \$x\$ &#60;b&#62;<\/pre><\/div><p>sau<\/p>/);
  assert.match(md('```\nchưa đóng'), /chưa đóng<\/pre>/);
});

test('Markdown: không cho HTML và liên kết độc chạy', () => {
  for (const s of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '$<img src=x>$', '`<b>`', '$\\text{<b>}$', '$\\la<b>$', '## <i>', '![<b>](/a"onerror="x)', '|<b>|\n|-|']) {
    assert.doesNotMatch(md(s), /<(script|b|i)>|<img src=x|"onerror/, s);
  }
  for (const u of ['javascript:alert(1)', 'data:text/html,x', '//evil.com', 'JaVaScRiPt:x']) assert.doesNotMatch(md(`[a](${u}) ![a](${u})`), /<a|<img/, u);
  assert.match(md('[a](https://vnoi.info)'), /<a href="https:\/\/vnoi.info">/);
});

test('công thức: số mũ, chỉ số, phân số; lỗi thì hiện nguyên văn', () => {
  assert.equal(math('a_i \\le 10^9'), '<math><mrow><msub><mi>a</mi><mi>i</mi></msub><mo>≤</mo><msup><mn>10</mn><mn>9</mn></msup></mrow></math>');
  assert.match(math('\\frac{n(n+1)}{2}'), /<mfrac><mrow>.*<\/mrow><mrow><mn>2<\/mn><\/mrow><\/mfrac>/);
  assert.match(math('\\sum_{i=1}^{n} a_i', true), /display="block".*<munderover>/);
  for (const bad of ['\\la', '{a', 'a}', 'a^', 'x_1_2', '\\frac{1}', '\\constructor', '{'.repeat(50000)]) assert.match(math(bad), /^<code class="bad-math"/, bad.slice(0, 20));
  assert.match(md('~A~ và $B$, $$\nx\n- y\n$$'), /<math>.*<math>.*<math display="block">/);
});

test('đề kiểu cũ chuyển sang Markdown, đề mới giữ nguyên', () => {
  const old = 'Cho a_1, a_10 *x*.\n\nDữ liệu: Từ tệp A.INP (n ≤ 10^6)\n- Dòng 1\n\nVí dụ\nA.INP:\n1 10\n\n2\nA.OUT:\n4\nGiải thích: bốn\n\nGiới hạn\n- 50% n ≤ 5';
  assert.equal(toMarkdown(old), 'Cho $a_1$, $a_{10}$ \\*x\\*.\n\n## Dữ liệu\n\nTừ tệp A.INP (n ≤ $10^6$)\n- Dòng 1\n\n## Ví dụ\n\n### A.INP\n```\n1 10\n\n2\n```\n\n### A.OUT\n```\n4\n```\n\n**Giải thích:** bốn\n\n## Giới hạn\n\n- 50% n ≤ 5');
  assert.equal(toMarkdown(toMarkdown(old)), toMarkdown(old));
  assert.equal(toMarkdown(''), '');
  assert.equal(toMarkdown('Chỉ có *chữ* \\* ~n~'), 'Chỉ có *chữ* \\* ~n~');
  assert.equal(toMarkdown('Ví dụ 12 và 18 là cặp.'), 'Ví dụ 12 và 18 là cặp.');
});

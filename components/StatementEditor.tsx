'use client';
import { memo, useDeferredValue, useEffect, useRef, useState } from 'react';
import { toMarkdown } from '@/lib/markdown/legacy';
import { renderMarkdown } from '@/lib/markdown/render';
import { StatementBody } from './StatementBody';

const TEMPLATE = `Cho hai số nguyên $a$ và $b$. Hãy tính $a + b$.

## Dữ liệu

- Một dòng chứa hai số nguyên $a$ và $b$ ($1 \\le a, b \\le 10^9$).

## Kết quả

- In ra một số nguyên là tổng $a + b$.

## Giới hạn

- Có $50\\%$ số test với $a, b \\le 1000$.
- $50\\%$ số test còn lại không có ràng buộc gì thêm.

## Ví dụ

### Input 1
\`\`\`
3 4
\`\`\`

### Output 1
\`\`\`
7
\`\`\`

### Giải thích

$3 + 4 = 7$.
`;
const SAMPLE = '\n### Input\n```\n|\n```\n\n### Output\n```\n\n```\n';
// Dấu | là chỗ đặt phần đang bôi đen.
const TOOLS: [label: string, insert: string][] = [['Mục', '\n## |\n'], ['Đậm', '**|**'], ['Công thức', '$|$'], ['Danh sách', '\n- |'], ['Ví dụ', SAMPLE]];

// Tạo bài bị lỗi (trùng mã…) thì trang dựng lại: giữ đề đang viết trong bộ nhớ trang, tạo xong (mở trang sửa) thì bỏ.
let draft = '';

const Preview = memo(({ text }: { text: string }) => (
  text.trim() ? <StatementBody html={renderMarkdown(toMarkdown(text))} /> : <p className="muted">Đề sẽ hiện ở đây khi bạn gõ.</p>
));

/** Ô soạn đề bằng Markdown, xem trước đúng như thí sinh thấy. */
export function StatementEditor({ initial, isNew }: { initial: string; isNew: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => (isNew ? draft : initial));
  useEffect(() => { draft = isNew ? text : ''; }, [isNew, text]);
  const shown = useDeferredValue(text);
  const insert = (pattern: string) => {
    const el = area.current!, from = el.selectionStart, picked = el.value.slice(from, el.selectionEnd);
    const [before, after] = pattern.split('|') as [string, string];
    el.focus();
    document.execCommand('insertText', false, before + picked + after); // giữ được Ctrl+Z
    el.setSelectionRange(from + before.length, from + before.length + picked.length);
  };
  return (
    <div className="compose">
      <label htmlFor="statement">Đề bài<small>Viết như trên VNOJ: ## cho tên mục, $a_i \le 10^9$ cho công thức, ``` trước và sau ví dụ. Có thể để trống nếu tải file đề.</small></label>
      <div className="tools">
        {TOOLS.map(([label, pattern]) => <button key={label} type="button" className="second" onClick={() => insert(pattern)}>{label}</button>)}
        {text.trim() ? null : <button type="button" className="second" onClick={() => { setText(TEMPLATE); area.current!.focus(); }}>Chèn đề mẫu</button>}
      </div>
      <div className="panes">
        <textarea ref={area} id="statement" name="statement" value={text} onChange={e => setText(e.target.value)} maxLength={50000} spellCheck={false} />
        <section className="preview" aria-label="Xem trước đề" tabIndex={0}><Preview text={shown} /></section>
      </div>
    </div>
  );
}

// Đề viết trước khi có Markdown: chữ thường, mục mở đầu bằng "Yêu cầu:", ví dụ bằng "BAI.INP:" / "BAI.OUT:".
const LABEL = /^(yêu cầu|dữ liệu(?: vào| ra)?|kết quả(?: ra)?|giới hạn|ràng buộc|chú ý|ghi chú|ví dụ(?: \d+)?|input|output)\s*(?::\s*(.*))?$/i;
const FILE = /^(\S+\.(?:INP|OUT)|input|output)\s*:?$/i;

/** Ký tự Markdown thành chữ thường; 10^6, a_i thành công thức. */
const text = (s: string) => s.split(/((?<![\p{L}\d_^])[A-Za-z0-9]+(?:[_^](?:\{[^{}]*\}|[A-Za-z0-9]+))+(?![\p{L}\d_^]))/u)
  .map((p, i) => (i % 2 ? `$${p.replace(/([_^])([A-Za-z0-9]{2,})/g, '$1{$2}')}$` : p.replace(/[\\`*_~$[\]]/g, '\\$&'))).join('');

/** Đề kiểu cũ (có mục hay ví dụ viết theo lối trên) → Markdown. Đề khác trả về nguyên vẹn. */
export function toMarkdown(src: string): string {
  const l = src.replace(/\r\n?/g, '\n').split('\n'), out: string[] = [];
  if (/^#{1,6}\s|^```|\$[^$\n]+\$|\*\*/m.test(src) || !l.some(x => LABEL.test(x.trim()) || /\.(INP|OUT)\s*:$/i.test(x.trim()))) return src;
  let example = false;
  for (let i = 0; i < l.length; i++) {
    const line = l[i]!.trim(), file = example || /\.(INP|OUT)\s*:$/i.test(line) ? FILE.exec(line) : null;
    if (file) {
      const body: string[] = [], isIn = /(\.INP|^input)$/i.test(file[1]!);
      // Input có thể chứa dòng trống nên đọc tới output; output dừng ở dòng trống.
      const next = l.findIndex((x, j) => j > i && FILE.test(x.trim()));
      while (i + 1 < l.length && (isIn && next > 0 ? i + 1 < next : l[i + 1]!.trim() && !/^giải thích/i.test(l[i + 1]!.trim()) && !FILE.test(l[i + 1]!.trim()))) body.push(l[++i]!);
      while (body.length && !body.at(-1)!.trim()) body.pop();
      out.push('', `### ${text(file[1]!)}`, '```', ...body, '```', '');
      continue;
    }
    const label = LABEL.exec(line), why = /^giải thích\s*:\s*(.*)$/i.exec(line);
    if (label) {
      example = /^ví dụ/i.test(label[1]!);
      out.push('', `## ${label[1]}`, '');
      if (label[2]) out.push(text(label[2]));
    } else if (why) out.push('', `**Giải thích:** ${text(why[1]!)}`);
    else out.push(text(line).replace(/^(#|>)/, '\\$1'));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

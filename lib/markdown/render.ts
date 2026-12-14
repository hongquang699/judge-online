// Markdown → HTML cho đề bài, cách viết như VNOJ: ## mục, $công thức$ (hoặc ~công thức~), khối ``` cho ví dụ.
// Mọi chữ lấy từ đề đều qua esc(), HTML trong đề hiện ra như chữ thường.
import { esc, math } from './math.ts';

const INLINE = new RegExp([
  /(?<tick>`+)(?<code>.+?)\k<tick>(?!`)/,
  /\$\$(?<block>[^]+?)\$\$/,
  /\$(?!\s)(?<dollar>(?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/,
  /~(?![\s~])(?<tilde>[^~\n]+?)(?<!\s)~(?!~)/,
  /\\(?<escaped>[\\`*_{}[\]()#+\-.!~$<>|])/,
  /(?<img>!?)\[(?<label>[^\]\n]*)\]\((?<url>[^)\s]+)\)/,
  /\*\*(?=\S)(?<bold>[^]+?)(?<=\S)\*\*/,
  /\*(?=\S)(?<star>[^*\n]+?)(?<=\S)\*/,
  /(?<![\p{L}\d_])_(?=\S)(?<under>[^_\n]+?)(?<=\S)_(?![\p{L}\d_])/u,
  /(?<br>\n)/,
].map(r => r.source).join('|'), 'gu');

function inline(s: string): string {
  let out = '', last = 0;
  for (const m of s.matchAll(INLINE)) {
    out += esc(s.slice(last, m.index));
    last = m.index + m[0].length;
    const g = m.groups!, em = g.star ?? g.under;
    if (g.code !== undefined) out += `<code>${esc(g.code.trim())}</code>`;
    else if (g.block !== undefined) out += math(g.block, true);
    else if (g.dollar !== undefined || g.tilde !== undefined) out += math((g.dollar ?? g.tilde)!);
    else if (g.escaped !== undefined) out += esc(g.escaped);
    else if (g.url !== undefined) {
      if (!/^(https?:\/\/|\/(?!\/)|#)/i.test(g.url)) out += esc(m[0]); // chặn javascript: và các kiểu lạ
      else if (g.img) out += `<img src="${esc(g.url)}" alt="${esc(g.label!)}">`;
      else out += `<a href="${esc(g.url)}">${inline(g.label!)}</a>`;
    } else if (g.bold !== undefined) out += `<strong>${inline(g.bold)}</strong>`;
    else if (em !== undefined) out += `<em>${inline(em)}</em>`;
    else out += '<br>';
  }
  return out + esc(s.slice(last));
}

const FENCE = /^ {0,3}(`{3,})[^`]*$/, HEADING = /^(#{1,6})\s+(.*?)\s*#*$/, ITEM = /^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.*)$/, RULE = /^ {0,3}([-*_])(?: *\1){2,}\s*$/;
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim());
const isTable = (l: string[], i: number) => l[i]!.includes('|') && /^[\s|:-]*-[\s|:-]*$/.test(l[i + 1] ?? '') && l[i + 1]!.includes('|');

function blocks(l: string[], depth = 0): string {
  let out = '', i = 0;
  const starts = (j: number) => FENCE.test(l[j]!) || HEADING.test(l[j]!) || RULE.test(l[j]!) || (depth < 8 && (ITEM.test(l[j]!) || /^ {0,3}>/.test(l[j]!))) || isTable(l, j);
  while (i < l.length) {
    const line = l[i]!;
    let m: RegExpExecArray | null;
    if (!line.trim()) i++;
    else if ((m = FENCE.exec(line))) {
      const from = ++i;
      while (i < l.length && !(l[i]!.trim().startsWith(m[1]!) && /^\s*`+\s*$/.test(l[i]!))) i++;
      out += `<div class="sample"><button type="button" class="second">Sao chép</button><pre tabindex="0">${esc(l.slice(from, i++).join('\n'))}</pre></div>`;
    } else if ((m = HEADING.exec(line))) {
      const h = Math.max(2, m[1]!.length); // h1 là tên bài
      out += `<h${h}>${inline(m[2]!)}</h${h}>`;
      i++;
    } else if (RULE.test(line)) { out += '<hr>'; i++; }
    else if (depth < 8 && /^ {0,3}>/.test(line)) {
      const from = i;
      while (i < l.length && /^ {0,3}>/.test(l[i]!)) i++;
      out += `<blockquote>${blocks(l.slice(from, i).map(x => x.replace(/^ {0,3}> ?/, '')), depth + 1)}</blockquote>`;
    } else if (depth < 8 && (m = ITEM.exec(line))) {
      const indent = m[1]!.length, ordered = m[2] !== undefined;
      out += ordered ? `<ol start="${Number(m[2])}">` : '<ul>';
      while (i < l.length && (m = ITEM.exec(l[i]!)) && m[1]!.length <= indent + 1 && (m[2] !== undefined) === ordered && !RULE.test(l[i]!)) {
        const body = [m[3]!];
        i++;
        // Phần của mục: dòng thụt vào, hoặc dòng chữ nối ngay sau.
        while (i < l.length) {
          const x = l[i]!, deeper = x.search(/\S/) > indent + 1;
          if (x.trim() ? deeper || (!starts(i) && l[i - 1]!.trim()) : (l[i + 1] ?? '').search(/\S/) > indent + 1) { body.push(x.slice(Math.min(Math.max(x.search(/\S/), 0), indent + 2))); i++; }
          else break;
        }
        while (i < l.length && !l[i]!.trim() && ITEM.test(l[i + 1] ?? '')) i++;
        const html = blocks(body, depth + 1);
        out += `<li>${html.replace(/^<p>([^]*?)<\/p>/, '$1')}</li>`;
      }
      out += ordered ? '</ol>' : '</ul>';
    } else if (isTable(l, i)) {
      const row = (x: string, tag: string) => `<tr>${cells(x).map(c => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
      out += `<div class="scroll"><table><thead>${row(line, 'th')}</thead><tbody>`;
      for (i += 2; i < l.length && l[i]!.includes('|'); i++) out += row(l[i]!, 'td');
      out += '</tbody></table></div>';
    } else {
      const from = i;
      let open = false; // đang trong $$ nhiều dòng: dòng bắt đầu bằng "-" vẫn là công thức
      do { if (l[i++]!.split('$$').length % 2 === 0) open = !open; } while (i < l.length && l[i]!.trim() && (open || !starts(i)));
      out += `<p>${inline(l.slice(from, i).map(x => x.trim()).join('\n'))}</p>`;
    }
  }
  return out;
}

export const renderMarkdown = (src: string) => blocks(src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));

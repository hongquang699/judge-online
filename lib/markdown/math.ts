// Công thức LaTeX → MathML (trình duyệt tự vẽ, không cần thư viện hay font).
// shortcut: chỉ các lệnh thường gặp trong đề tin; cần môi trường như cases, matrix thì chuyển sang KaTeX.
export const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

const OPS: Record<string, string> = {
  le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', ne: '≠', neq: '≠', lt: '<', gt: '>', ll: '≪', gg: '≫',
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', oplus: '⊕', otimes: '⊗',
  dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖',
  forall: '∀', exists: '∃', to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', implies: '⇒',
  equiv: '≡', approx: '≈', sim: '∼', land: '∧', wedge: '∧', lor: '∨', vee: '∨', neg: '¬', lnot: '¬', mid: '∣', nmid: '∤', parallel: '∥', perp: '⊥',
  lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', langle: '⟨', rangle: '⟩', sum: '∑', prod: '∏', int: '∫', bigoplus: '⨁', bigcup: '⋃', bigcap: '⋂',
};
const NAMES: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'ϕ', varphi: 'φ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Sigma: 'Σ', Pi: 'Π', Phi: 'Φ', Omega: 'Ω', infty: '∞', emptyset: '∅', varnothing: '∅', ell: 'ℓ',
};
const SPACES: Record<string, string> = { ',': '.17em', ':': '.22em', ';': '.28em', ' ': '.33em', quad: '1em', qquad: '2em', '!': '0' };
const FUNCS = new Set(['max', 'min', 'gcd', 'lcm', 'log', 'ln', 'lg', 'exp', 'sin', 'cos', 'tan', 'deg', 'det', 'lim']);
const TEXT = new Set(['text', 'textbf', 'textit', 'texttt', 'mathrm', 'mathbf', 'mathit', 'mathtt', 'mathbb', 'mathcal', 'operatorname']);
const UNDER = new Set(['sum', 'prod', 'max', 'min', 'lim', 'bigoplus', 'bigcup', 'bigcap']);

const op = (s: string, attrs = '') => `<mo${attrs}>${esc(s)}</mo>`;

function parse(src: string): string {
  const t = src.match(/\\(?:[a-zA-Z]+|[^])|\d+(?:\.\d+)?|\s+|[^]/gu) ?? [];
  let i = 0;
  const skip = () => { while (t[i]?.trim() === '') i++; };
  const raw = () => { // nội dung trong {} giữ nguyên dấu cách
    skip();
    if (t[i] !== '{') return t[i++] ?? '';
    let s = '', depth = 0;
    do {
      if (i >= t.length) throw new Error('thiếu }');
      if (t[i] === '{') depth++;
      if (t[i] === '}') depth--;
      s += t[i++];
    } while (depth);
    return s.slice(1, -1);
  };
  const arg = (): string => {
    skip();
    if (i >= t.length || t[i] === '}') throw new Error('thiếu tham số');
    return atom();
  };
  const list = (end?: string): string => {
    let s = '';
    for (skip(); i < t.length && t[i] !== end; skip()) s += scripted();
    if (end && t[i++] !== end) throw new Error(`thiếu ${end}`);
    return `<mrow>${s}</mrow>`;
  };
  const atom = (): string => {
    const c = t[i++]!;
    if (c === '{') return list('}');
    if (c === '}' || c === '^' || c === '_' || c === '&') throw new Error(`thừa ${c}`);
    if (/^\d/.test(c)) return `<mn>${c}</mn>`;
    if (/^\p{L}/u.test(c)) return `<mi>${c}</mi>`;
    if (c[0] !== '\\') return op({ '-': '−', '*': '∗', "'": '′' }[c] ?? c, c === '|' ? ' stretchy="false"' : '');
    const name = c.slice(1);
    if (Object.hasOwn(SPACES, name)) return `<mspace width="${SPACES[name]}"></mspace>`;
    if (/^[{}%$#&_]$/.test(name)) return op(name);
    if (Object.hasOwn(NAMES, name)) return `<mi>${NAMES[name]}</mi>`;
    if (Object.hasOwn(OPS, name)) return op(OPS[name]!);
    if (FUNCS.has(name)) return `${op(name, ' movablelimits="true" rspace=".17em"')}`;
    if (TEXT.has(name)) return `<mtext>${esc(raw().replace(/\\(.)/g, '$1').replaceAll(' ', '\u00a0'))}</mtext>`;
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') return `<mfrac>${arg()}${arg()}</mfrac>`;
    if (name === 'binom') return `<mrow>${op('(')}<mfrac linethickness="0">${arg()}${arg()}</mfrac>${op(')')}</mrow>`;
    if (name === 'sqrt') {
      skip();
      if (t[i] !== '[') return `<msqrt>${arg()}</msqrt>`;
      i++;
      const n = list(']');
      return `<mroot>${arg()}${n}</mroot>`;
    }
    if (name === 'overline' || name === 'bar') return `<mover>${arg()}${op('¯')}</mover>`;
    if (name === 'bmod' || name === 'mod') return op('mod', ' lspace=".3em" rspace=".3em"');
    if (name === 'pmod') return `<mrow>${op('(')}${op('mod', ' rspace=".3em"')}${arg()}${op(')')}</mrow>`;
    if (name === 'left' || name === 'right') {
      skip();
      return t[i] === '.' ? (i++, '') : atom();
    }
    throw new Error(`chưa hỗ trợ ${c}`);
  };
  const scripted = (): string => {
    const under = UNDER.has(t[i]!.slice(1)), base = atom();
    let sub = '', sup = '';
    for (skip(); t[i] === '_' || t[i] === '^'; skip()) {
      if (t[i++] === '_') { if (sub) throw new Error('hai chỉ số dưới'); sub = arg(); }
      else { if (sup) throw new Error('hai số mũ'); sup = arg(); }
    }
    const tag = sub && sup ? (under ? 'munderover' : 'msubsup') : sub ? (under ? 'munder' : 'msub') : sup ? (under ? 'mover' : 'msup') : '';
    return tag ? `<${tag}>${base}${sub}${sup}</${tag}>` : base;
  };
  return list();
}

/** Công thức sai hoặc có lệnh chưa hỗ trợ thì hiện nguyên văn kèm lý do, không làm hỏng trang. */
export function math(src: string, display = false): string {
  try {
    return `<math${display ? ' display="block"' : ''}>${parse(src)}</math>`;
  } catch (e) {
    return `<code class="bad-math" title="Công thức lỗi: ${esc((e as Error).message)}">${esc(src)}</code>`;
  }
}

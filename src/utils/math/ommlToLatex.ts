import { joinLatex, mathCharsToLatex, UNICODE_TO_LATEX } from './symbols';

/** Đổi công thức gốc của Word (OMML, <m:oMath>) sang LaTeX, giữ đủ cấu trúc phân số, căn, chỉ số... */

const local = (el: Element) => (el.localName || el.tagName.replace(/^.*:/, ''));
const kids = (el: Element, name?: string) =>
  Array.from(el.children).filter((c) => !name || local(c) === name);
const kid = (el: Element | undefined, name: string) => (el ? kids(el, name)[0] : undefined);

function val(el: Element | undefined): string | null {
  if (!el) return null;
  for (const a of Array.from(el.attributes)) if (a.name.replace(/^.*:/, '') === 'val') return a.value;
  return null;
}
function prop(el: Element, prName: string, name: string): string | null {
  return val(kid(kid(el, prName), name));
}
function flag(el: Element, prName: string, name: string): boolean {
  const p = kid(kid(el, prName), name);
  if (!p) return false;
  const v = val(p);
  return v === null || !/^(0|false|off)$/i.test(v);
}

const arg = (el: Element, name: string) => {
  const a = kid(el, name);
  return a ? children(a).trim() : '';
};
const br = (s: string) => `{${s}}`;

/** Gốc của chỉ số: một ký hiệu đơn thì để trần, còn lại bọc ngoặc nhọn. */
function base(s: string): string {
  if (!s) return '{}';
  if (/^(?:[A-Za-z0-9]|\\[A-Za-z]+|\\mathrm\{[^{}]*\}|\\mathbb\{[^{}]*\})$/.test(s.trim())) return s.trim();
  if (/^\\left[\s\S]*\\right\S*$/.test(s) || /^\([^()]*\)$/.test(s)) return s;
  return br(s);
}

const ACCENTS: Record<string, [string, string]> = {
  // ký tự: [một ký tự, nhiều ký tự]
  '\u0302': ['\\hat', '\\widehat'], '^': ['\\hat', '\\widehat'], 'ˆ': ['\\hat', '\\widehat'],
  '\u0303': ['\\tilde', '\\widetilde'], '~': ['\\tilde', '\\widetilde'], '˜': ['\\tilde', '\\widetilde'],
  '\u20D7': ['\\vec', '\\overrightarrow'], '→': ['\\vec', '\\overrightarrow'], '⃑': ['\\vec', '\\overrightarrow'],
  '\u20D6': ['\\overleftarrow', '\\overleftarrow'], '\u20E1': ['\\overleftrightarrow', '\\overleftrightarrow'],
  '\u0305': ['\\bar', '\\overline'], '\u0304': ['\\bar', '\\overline'], '¯': ['\\bar', '\\overline'], '‾': ['\\bar', '\\overline'],
  '\u0307': ['\\dot', '\\dot'], '\u0308': ['\\ddot', '\\ddot'], '\u030C': ['\\check', '\\check'],
  '\u0306': ['\\breve', '\\breve'], '\u0311': ['\\overset{\\frown}', '\\overset{\\frown}'],
  '\u0301': ['\\acute', '\\acute'], '\u0300': ['\\grave', '\\grave'],
};

const DELIM: Record<string, string> = {
  '': '.', '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '∥': '\\|', '⟨': '\\langle ', '⟩': '\\rangle ',
  '〈': '\\langle ', '〉': '\\rangle ', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ',
};
const delim = (ch: string) => (ch in DELIM ? DELIM[ch] : ch);

function rows(eqArr: Element): string[] {
  // trong eqArr, dấu & chỉ là mốc căn lề
  return kids(eqArr, 'e').map((e) => children(e).replace(/\\&/g, '').trim());
}

function run(el: Element): string {
  const pr = kid(el, 'rPr');
  const text = kids(el, 't').map((t) => t.textContent || '').join('');
  if (!text) return '';
  if (pr && kid(pr, 'nor') && !/^(0|false|off)$/i.test(val(kid(pr, 'nor')) || '')) {
    if (/^[\s\d.,;:+\-=()]*$/.test(text)) return text;
    return mathCharsToLatex(text, 'text');
  }
  const scr = val(pr && kid(pr, 'scr'));
  if (scr === 'double-struck' && /^[A-Z]$/.test(text.trim())) return `\\mathbb{${text.trim()}}`;
  if (scr === 'script' && /^[A-Za-z]$/.test(text.trim())) return `\\mathcal{${text.trim()}}`;
  const sty = val(pr && kid(pr, 'sty'));
  return mathCharsToLatex(text, sty === 'p' || sty === 'b' || sty === 'bi' ? sty : 'i');
}

function node(el: Element): string {
  switch (local(el)) {
    case 'r':
      return run(el);
    case 'f': {
      const num = arg(el, 'num'), den = arg(el, 'den');
      const type = prop(el, 'fPr', 'type');
      if (type === 'lin' || type === 'skw') return `${base(num)}/${base(den)}`;
      if (type === 'noBar') return `\\genfrac{}{}{0pt}{}{${num}}{${den}}`;
      return `\\frac{${num}}{${den}}`;
    }
    case 'rad': {
      const deg = flag(el, 'radPr', 'degHide') ? '' : arg(el, 'deg');
      return deg ? `\\sqrt[${deg}]{${arg(el, 'e')}}` : `\\sqrt{${arg(el, 'e')}}`;
    }
    case 'sSup':
      return `${base(arg(el, 'e'))}^${br(arg(el, 'sup'))}`;
    case 'sSub':
      return `${base(arg(el, 'e'))}_${br(arg(el, 'sub'))}`;
    case 'sSubSup':
      return `${base(arg(el, 'e'))}_${br(arg(el, 'sub'))}^${br(arg(el, 'sup'))}`;
    case 'sPre':
      return `{}^${br(arg(el, 'sup'))}_${br(arg(el, 'sub'))}${arg(el, 'e')}`;
    case 'nary': {
      const chr = prop(el, 'naryPr', 'chr');
      const hasChr = !!kid(kid(el, 'naryPr'), 'chr');
      const op = UNICODE_TO_LATEX[hasChr ? chr || '' : '∫'] || chr || '\\int';
      const sub = flag(el, 'naryPr', 'subHide') ? '' : arg(el, 'sub');
      const sup = flag(el, 'naryPr', 'supHide') ? '' : arg(el, 'sup');
      const limits = /int$/.test(op) && prop(el, 'naryPr', 'limLoc') === 'undOvr' ? '\\limits' : '';
      return `${op}${limits}${sub ? `_${br(sub)}` : ''}${sup ? `^${br(sup)}` : ''} ${arg(el, 'e')}`;
    }
    case 'func':
      return joinLatex([arg(el, 'fName'), ' ', arg(el, 'e')]);
    case 'limLow': {
      const e = arg(el, 'e'), lim = arg(el, 'lim');
      return /^\\(lim|max|min|sup|inf)$/.test(e) ? `${e}_${br(lim)}` : `\\underset{${lim}}{${e}}`;
    }
    case 'limUpp': {
      const e = arg(el, 'e'), lim = arg(el, 'lim');
      if (/^\\(to|rightarrow|longrightarrow)$/.test(e)) return `\\xrightarrow{${lim}}`;
      return `\\overset{${lim}}{${e}}`;
    }
    case 'acc': {
      const e = arg(el, 'e');
      const hasChr = !!kid(kid(el, 'accPr'), 'chr');
      const [one, many] = ACCENTS[hasChr ? prop(el, 'accPr', 'chr') || '' : '\u0302'] || ['\\hat', '\\widehat'];
      return `${/^(?:[A-Za-z0-9]|\\[A-Za-z]+)$/.test(e) ? one : many}{${e}}`;
    }
    case 'bar':
      return `${prop(el, 'barPr', 'pos') === 'top' ? '\\overline' : '\\underline'}{${arg(el, 'e')}}`;
    case 'groupChr': {
      const e = arg(el, 'e');
      const hasChr = !!kid(kid(el, 'groupChrPr'), 'chr');
      const chr = hasChr ? prop(el, 'groupChrPr', 'chr') || '' : '⏟';
      const top = prop(el, 'groupChrPr', 'pos') === 'top';
      if (chr === '⏞' || (chr === '⏟' && top)) return `\\overbrace{${e}}`;
      if (chr === '⏟') return `\\underbrace{${e}}`;
      if (/[⏜⌢]/.test(chr)) return `\\overset{\\frown}{${e}}`;
      if (/[→⟶]/.test(chr)) return top ? `\\xrightarrow[${e}]{}` : `\\xrightarrow{${e}}`;
      if (/[←⟵]/.test(chr)) return top ? `\\xleftarrow[${e}]{}` : `\\xleftarrow{${e}}`;
      if (/⇒/.test(chr)) return top ? `\\underset{${e}}{\\Rightarrow}` : `\\overset{${e}}{\\Rightarrow}`;
      const sym = mathCharsToLatex(chr);
      return top ? `\\overset{${sym}}{${e}}` : `\\underset{${sym}}{${e}}`;
    }
    case 'd': {
      const pr = kid(el, 'dPr');
      const beg = pr && kid(pr, 'begChr') ? val(kid(pr, 'begChr')) || '' : '(';
      const end = pr && kid(pr, 'endChr') ? val(kid(pr, 'endChr')) || '' : ')';
      const sep = pr && kid(pr, 'sepChr') ? val(kid(pr, 'sepChr')) || '' : '|';
      const es = kids(el, 'e');
      if (es.length === 1) {
        const only = kids(es[0]).filter((c) => !/Pr$/.test(local(c)));
        if (only.length === 1 && local(only[0]) === 'eqArr' && beg === '{' && !end) {
          return `\\begin{cases}${rows(only[0]).join(' \\\\ ')}\\end{cases}`;
        }
        if (only.length === 1 && local(only[0]) === 'f' && beg === '(' && end === ')' &&
            prop(only[0], 'fPr', 'type') === 'noBar') {
          return `\\binom{${arg(only[0], 'num')}}{${arg(only[0], 'den')}}`;
        }
      }
      const inner = es.map((e) => children(e).trim()).join(sep === '|' ? ' \\middle| ' : sep);
      // biểu thức thấp: ngoặc thường là đủ
      if (beg && end && !/\\(?:frac|sqrt|begin|int|sum|prod|binom|genfrac|left|over|under|middle)|\^|_/.test(inner)) {
        return joinLatex([delim(beg), inner, delim(end)]);
      }
      return `\\left${delim(beg)}${/^[A-Za-z]/.test(inner) && /[A-Za-z]$/.test(delim(beg)) ? ' ' : ''}${inner}\\right${delim(end)}`;
    }
    case 'm': {
      const body = kids(el, 'mr').map((r) => kids(r, 'e').map((e) => children(e).trim()).join(' & '));
      return `\\begin{matrix}${body.join(' \\\\ ')}\\end{matrix}`;
    }
    case 'eqArr':
      return `\\begin{array}{l}${rows(el).join(' \\\\ ')}\\end{array}`;
    case 'borderBox':
      if (flag(el, 'borderBoxPr', 'strikeBLTR') || flag(el, 'borderBoxPr', 'strikeTLBR')) return `\\cancel{${arg(el, 'e')}}`;
      return `\\boxed{${arg(el, 'e')}}`;
    case 'box':
    case 'phant':
      return arg(el, 'e');
    case 't':
      return mathCharsToLatex(el.textContent || '');
    default:
      if (/Pr$/.test(local(el)) || local(el) === 'del') return '';
      return children(el);
  }
}

function children(el: Element): string {
  return joinLatex(kids(el).map(node));
}

export function ommlToLatex(oMath: Element): string {
  return children(oMath)
    .replace(/\s*\n\s*/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

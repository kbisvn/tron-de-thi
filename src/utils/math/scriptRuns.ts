import { UNICODE_TO_LATEX, joinLatex, escapeText } from './symbols';

/**
 * Ghép các đoạn chữ của Word có định dạng chỉ số trên/dưới (w:vertAlign), hoặc ký tự ² ₂ của Unicode,
 * thành công thức LaTeX: "x" + "2"(trên) -> $x^{2}$, "H" + "2"(dưới) + "O" -> $\mathrm{H_{2}O}$.
 */
export type Piece =
  | { kind: 'text'; text: string; vert?: 'sup' | 'sub' }
  | { kind: 'math'; latex: string }
  | { kind: 'raw'; text: string }; // thẻ ảnh [img:n]

const SUP_CHARS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ⁱ': 'i',
};
const SUB_CHARS: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')', 'ₙ': 'n', 'ₓ': 'x', 'ₐ': 'a', 'ₑ': 'e', 'ₘ': 'm', 'ₖ': 'k',
};
const SUP_CLASS = Object.keys(SUP_CHARS).join('');
const SUB_CLASS = Object.keys(SUB_CHARS).join('');

const ELEMENTS = new Set(
  ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo ' +
    'Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb ' +
    'Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm').split(' ')
);
const DIATOMIC = /^(?:H|N|O|F|Cl|Br|I)$/;
const UNIT = /^(?:k|h|da|d|c|m|μ|µ|n|p)?m$|^(?:s|rad|kg|ha)$/;

const isAscii = (c: string | undefined) => !!c && /[A-Za-z0-9]/.test(c);
const isLetter = (c: string | undefined) => !!c && /\p{L}/u.test(c);

/** phần cuối của đoạn chữ phía trước dùng làm cơ số */
const BASE_TAIL = /(?:\([^()\s$]{1,24}\)|\[[^\[\]\s$:]{1,24}\]|\d[.,·](?=\d)|[A-Za-z0-9\u0370-\u03FF])+$/;
/** phần giữa hai chỉ số, không có khoảng trắng: "SO" trong H₂SO₄, "+b" trong a²+b² */
const MIDDLE = /^[A-Za-z0-9\u0370-\u03FF()\[\]+\-−*·×=/.,<>≤≥]{1,24}$/;
const TAIL_HEAD = /^(?:[A-Za-z0-9\u0370-\u03FF]{1,6}|\([A-Za-z0-9]{1,8}\))/;

/** tách ký tự ² ₂ … trong đoạn chữ thường thành các đoạn chỉ số */
function splitUnicodeScripts(pieces: Piece[]): Piece[] {
  const re = new RegExp(`([${SUP_CLASS}]+)|([${SUB_CLASS}]+)`, 'g');
  const out: Piece[] = [];
  for (const p of pieces) {
    if (p.kind !== 'text' || p.vert || !p.text) {
      out.push(p);
      continue;
    }
    let last = 0;
    for (const m of p.text.matchAll(re)) {
      if (m.index! > last) out.push({ kind: 'text', text: p.text.slice(last, m.index) });
      const map = m[1] ? SUP_CHARS : SUB_CHARS;
      out.push({
        kind: 'text',
        vert: m[1] ? 'sup' : 'sub',
        text: Array.from(m[0]).map((c) => map[c] || c).join(''),
      });
      last = m.index! + m[0].length;
    }
    if (last < p.text.length) out.push({ kind: 'text', text: p.text.slice(last) });
  }
  return out;
}

function chars(s: string): string {
  return joinLatex(
    Array.from(s).map((c) => (/[#%&_$]/.test(c) ? `\\${c}` : UNICODE_TO_LATEX[c] || c))
  );
}

function scriptContent(s: string): string {
  const t = s.trim();
  // chữ tiếng Việt hoặc nhiều chữ cái liền nhau (max, đktc, st) là nhãn, không phải tích các biến
  if (/[^\x00-\x7F]/.test(t) && /\p{L}/u.test(t) && !/[\u0370-\u03FF]/.test(t)) return `\\text{${escapeText(t)}}`;
  if (/^[A-Za-z]{2,}$/.test(t) && !/^[nkmxij]{2}$/.test(t)) return `\\mathrm{${t}}`;
  return chars(t);
}

interface Part { text: string; vert?: 'sup' | 'sub' }

function isChemical(parts: Part[]): boolean {
  const baseText = parts.filter((p) => !p.vert).map((p) => p.text).join(' ');
  const hasSub = parts.some((p) => p.vert === 'sub' && /^\d+$/.test(p.text.trim()));
  const charge = parts.some((p) => p.vert === 'sup' && /^\d*[+\-−]$/.test(p.text.trim()));
  const isotope = !parts[0]?.text && parts.some((p) => p.vert && /^\d+$/.test(p.text.trim()));
  const symbols = baseText.replace(/[()\[\]\d\s.]/g, '').match(/[A-Z][a-z]?/g) || [];
  if (!symbols.length || !/^(?:[A-Z][a-z]?|[()\[\]\d\s.])+$/.test(baseText)) return false;
  const ok = symbols.every((s) => ELEMENTS.has(s));
  if (!ok) return false;
  if (charge || isotope) return true;
  return hasSub && (symbols.length >= 2 || (DIATOMIC.test(symbols[0] || '') && parts.some((p) => p.vert === 'sub' && /^[23]$/.test(p.text.trim()))));
}

function buildLatex(parts: Part[]): string {
  const chem = isChemical(parts);
  const single = parts[0].text;
  const unit = !chem && parts.filter((p) => !p.vert).every((p, i) => (i === 0 ? UNIT.test(p.text) || /^(?:kg|g|mg|N|J|W|km|cm|m|rad)\/(?:[kdc]?m|s|h)$/.test(p.text) || /^\d+(?:[.,]\d+)?(?:km|dm|cm|mm|m)$/.test(p.text) : !p.text)) &&
    parts.some((p) => p.vert === 'sup' && /^[-−]?[123]$/.test(p.text.trim())) && single !== 's';

  const out: string[] = [];
  parts.forEach((p, i) => {
    if (p.vert) {
      if (i === 0 || (!parts[i - 1].vert && !parts[i - 1].text)) out.push('{}');
      out.push(`${p.vert === 'sup' ? '^' : '_'}{${chem ? chars(p.text.trim()) : scriptContent(p.text)}}`);
      return;
    }
    if (!p.text) return;
    if (/[^\x00-\x7F]/.test(p.text) && !/^[\x00-\x7F\u0370-\u03FF·×−≤≥]+$/.test(p.text)) {
      out.push(`\\text{${escapeText(p.text)}}`);
    } else if (unit) {
      const m = p.text.match(/^([\d.,]+)?(.*)$/)!;
      out.push(m[1] ? `${m[1]}\\,${chars(m[2])}` : chars(m[2]));
    } else {
      out.push(chars(p.text));
    }
  });
  // "30" + chữ o nhỏ phía trên là cách gõ ký hiệu độ
  const body = joinLatex(out).replace(/^(\d+(?:[.,]\d+)?)\^\{[oO0]\}(?=C?$)/, (m, n, at, all) =>
    /\{0\}/.test(m) && !/C$/.test(all) ? m : `${n}^{\\circ}`
  );
  return chem || unit ? `\\mathrm{${body}}` : body;
}

/** Ghép các mẩu thành văn bản có $...$; mọi công thức đều được tách khỏi chữ liền kề. */
export function piecesToText(input: Piece[]): string {
  // gộp các đoạn liền nhau cùng kiểu (Word hay chẻ một từ thành nhiều run)
  const merged: Piece[] = [];
  for (const p of splitUnicodeScripts(input)) {
    const prev = merged[merged.length - 1];
    if (p.kind === 'text' && !p.text) continue;
    // khoảng trắng hay dấu câu bị định dạng chỉ số thì coi là chữ thường
    const piece: Piece = p.kind === 'text' && p.vert && !/[\p{L}\p{N}+\-−*∘°′'∞]/u.test(p.text) ? { kind: 'text', text: p.text } : p;
    if (piece.kind === 'text' && prev?.kind === 'text' && prev.vert === piece.vert) prev.text += piece.text;
    else merged.push({ ...piece });
  }

  let out = '';
  const pushText = (s: string) => {
    if (!s) return;
    if (/(?:^|[^\\])\$$/.test(out) && lastWasMath && /^[\p{L}\p{N}$]/u.test(s)) out += ' ';
    out += s;
    lastWasMath = false;
  };
  let lastWasMath = false;
  const pushMath = (latex: string) => {
    if (!latex) return;
    if (out && !/[\s(\[{“"'/|]$/.test(out)) out += ' ';
    out += `$${latex}$`;
    lastWasMath = true;
  };

  for (let i = 0; i < merged.length; i++) {
    const p = merged[i];
    if (p.kind === 'math') {
      pushMath(p.latex);
      continue;
    }
    if (p.kind === 'raw') {
      out += p.text;
      lastWasMath = false;
      continue;
    }
    if (!p.vert) {
      pushText(p.text);
      continue;
    }

    // --- một cụm bắt đầu bằng chỉ số: lấy cơ số từ đoạn chữ ngay trước ---
    const parts: Part[] = [];
    let baseText = '';
    if (!lastWasMath) {
      const m = out.match(BASE_TAIL);
      if (m) {
        baseText = m[0];
        const before = out[out.length - baseText.length - 1];
        if (isLetter(before) && /^[A-Za-z]/.test(baseText)) {
          baseText = out.match(/[\p{L}\p{M}\d]+$/u)?.[0] || baseText; // từ tiếng Việt có dấu
        } else if (before === '/' && UNIT.test(baseText)) {
          const u = out.match(/(?:km|dm|cm|mm|m|rad|kg|g|N)\/[a-z]+$/);
          if (u) baseText = u[0];
        }
      } else {
        baseText = out.match(/[\p{L}\p{M}]+$/u)?.[0] || '';
      }
    } else {
      // chỉ số đặt ngay sau một công thức: $x$ + ² -> $x^{2}$
      const m = out.match(/\$([^$]+)\$$/);
      if (m) {
        out = out.slice(0, out.length - m[0].length);
        let latex = /^(?:[A-Za-z0-9]|\\[A-Za-z]+)$/.test(m[1]) || /\)$/.test(m[1]) ? m[1] : `{${m[1]}}`;
        while (i < merged.length) {
          const q = merged[i];
          if (q.kind !== 'text' || !q.vert) break;
          latex += `${q.vert === 'sup' ? '^' : '_'}{${scriptContent(q.text)}}`;
          i++;
        }
        i--;
        pushMath(latex);
        continue;
      }
    }
    out = out.slice(0, out.length - baseText.length);
    parts.push({ text: baseText });

    while (i < merged.length) {
      const q = merged[i];
      if (q.kind !== 'text') break;
      if (q.vert) {
        parts.push({ text: q.text, vert: q.vert });
        i++;
        continue;
      }
      const next = merged[i + 1];
      if (next?.kind === 'text' && next.vert && MIDDLE.test(q.text) && !/^[.,]/.test(q.text)) {
        parts.push({ text: q.text });
        i++;
        continue;
      }
      // chữ dính liền phía sau: "O" trong H₂O, "y" trong x²y, "U" trong ²³⁵₉₂U
      const t = q.text.match(TAIL_HEAD);
      if (t && !isLetter(q.text[t[0].length]) && !isAscii(q.text[t[0].length])) {
        parts.push({ text: t[0] });
        q.text = q.text.slice(t[0].length);
      }
      break;
    }
    i--;
    pushMath(buildLatex(parts));
  }
  return out;
}

const MATH_OR_TABLE = /(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$|\[(?:img|image):[^\]]+\])/g;

/** Cho văn bản thuần (dán vào, .txt, kết quả trích PDF): đổi x², H₂O thành công thức, bỏ qua phần đã là $...$ */
export function convertUnicodeScripts(text: string): string {
  if (!text || !new RegExp(`[${SUP_CLASS}${SUB_CLASS}]`).test(text)) return text;
  const pieces: Piece[] = text.split(MATH_OR_TABLE).filter(Boolean).map((part): Piece => {
    if (/^\$[\s\S]*\$$/.test(part)) return { kind: 'raw', text: part };
    if (/^\[(?:img|image):/.test(part)) return { kind: 'raw', text: part };
    return { kind: 'text', text: part };
  });
  return piecesToText(pieces);
}

/** Nội dung dán từ Word/web: giữ <sup>, <sub> thành công thức. Trả về null nếu không có chỉ số nào. */
export function htmlScriptsToText(html: string): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const isScript = (el: Element): 'sup' | 'sub' | undefined => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'sup' || tag === 'sub') return tag;
    const va = (el as HTMLElement).style?.verticalAlign;
    return va === 'super' ? 'sup' : va === 'sub' ? 'sub' : undefined;
  };
  let found = false;
  const lines: Piece[][] = [[]];
  const walk = (n: Node, vert?: 'sup' | 'sub') => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent || '').replace(/\s+/g, ' ');
      if (t) lines[lines.length - 1].push({ kind: 'text', text: t, vert });
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    const tag = el.tagName.toLowerCase();
    if (/^(style|script|head|meta|title)$/.test(tag)) return;
    if (tag === 'br') { lines.push([]); return; }
    const block = /^(p|div|li|tr|h[1-6]|table|ul|ol)$/.test(tag);
    if (block && lines[lines.length - 1].length) lines.push([]);
    const v = isScript(el) || vert;
    if (v && (el.textContent || '').trim()) found = true;
    el.childNodes.forEach((c) => walk(c, v));
    if (/^(td|th)$/.test(tag)) lines[lines.length - 1].push({ kind: 'text', text: '  ' });
    if (block && lines[lines.length - 1].length) lines.push([]);
  };
  walk(doc.body);
  if (!found) return null;
  return lines.map((l) => piecesToText(l).trim()).filter(Boolean).join('\n');
}

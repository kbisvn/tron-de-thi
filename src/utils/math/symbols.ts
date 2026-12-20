/** Ký hiệu Unicode -> LaTeX (dùng khi đọc công thức Word). */
export const UNICODE_TO_LATEX: Record<string, string> = {
  α: '\\alpha', β: '\\beta', γ: '\\gamma', δ: '\\delta', ε: '\\varepsilon', ϵ: '\\epsilon',
  ζ: '\\zeta', η: '\\eta', θ: '\\theta', ϑ: '\\vartheta', ι: '\\iota', κ: '\\kappa', λ: '\\lambda',
  μ: '\\mu', µ: '\\mu', ν: '\\nu', ξ: '\\xi', π: '\\pi', ρ: '\\rho', σ: '\\sigma', ς: '\\varsigma',
  τ: '\\tau', υ: '\\upsilon', φ: '\\varphi', ϕ: '\\phi', χ: '\\chi', ψ: '\\psi', ω: '\\omega',
  Γ: '\\Gamma', Δ: '\\Delta', '∆': '\\Delta', Θ: '\\Theta', Λ: '\\Lambda', Ξ: '\\Xi', Π: '\\Pi',
  Σ: '\\Sigma', Υ: '\\Upsilon', Φ: '\\Phi', Ψ: '\\Psi', Ω: '\\Omega', '\u2126': '\\Omega',
  '×': '\\times', '÷': '\\div', '±': '\\pm', '∓': '\\mp', '·': '\\cdot', '⋅': '\\cdot', '∙': '\\cdot',
  '∗': '*', '−': '-', '–': '-', '‐': '-', '∘': '\\circ', '•': '\\bullet',
  '≤': '\\le', '≥': '\\ge', '⩽': '\\leqslant', '⩾': '\\geqslant', '≠': '\\ne', '≈': '\\approx',
  '≡': '\\equiv', '∼': '\\sim', '≃': '\\simeq', '≅': '\\cong', '∝': '\\propto', '≪': '\\ll', '≫': '\\gg',
  '→': '\\to', '←': '\\leftarrow', '↔': '\\leftrightarrow', '⇒': '\\Rightarrow', '⇐': '\\Leftarrow',
  '⇔': '\\Leftrightarrow', '⟹': '\\Rightarrow', '⟺': '\\Leftrightarrow', '⟶': '\\longrightarrow',
  '↑': '\\uparrow', '↓': '\\downarrow', '⇌': '\\rightleftharpoons', '⇄': '\\rightleftarrows', '↦': '\\mapsto',
  '∈': '\\in', '∉': '\\notin', '∋': '\\ni', '⊂': '\\subset', '⊃': '\\supset', '⊆': '\\subseteq',
  '⊇': '\\supseteq', '⊄': '\\not\\subset', '∪': '\\cup', '∩': '\\cap', '∅': '\\varnothing', '∖': '\\setminus',
  '∀': '\\forall', '∃': '\\exists', '∄': '\\nexists', '¬': '\\neg', '∧': '\\wedge', '∨': '\\vee',
  '∞': '\\infty', '∂': '\\partial', '∇': '\\nabla', '∠': '\\angle', '△': '\\triangle', '⊥': '\\perp',
  '∥': '\\parallel', '‖': '\\|', '∦': '\\nparallel', '∴': '\\therefore', '∵': '\\because',
  '…': '\\ldots', '⋯': '\\cdots', '⋮': '\\vdots', '⋱': '\\ddots', '°': '^{\\circ}',
  '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint',
  '⋃': '\\bigcup', '⋂': '\\bigcap', '√': '\\surd', 'ℓ': '\\ell', 'ℏ': '\\hbar', '′': "'", '″': "''", '‴': "'''",
  'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}', 'ℤ': '\\mathbb{Z}', 'ℚ': '\\mathbb{Q}', 'ℂ': '\\mathbb{C}', 'ℙ': '\\mathbb{P}',
  '⟨': '\\langle', '⟩': '\\rangle', '〈': '\\langle', '〉': '\\rangle', '⌊': '\\lfloor', '⌋': '\\rfloor',
  '⌈': '\\lceil', '⌉': '\\rceil', '⊕': '\\oplus', '⊗': '\\otimes', '★': '\\star',
};

/** Mã ký tự của font Symbol (w:sym / vùng F0xx) -> Unicode */
const SYMBOL_FONT: Record<number, string> = (() => {
  const m: Record<number, string> = {};
  const upper = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ';
  const lower = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
  for (let i = 0; i < 26; i++) {
    m[0x41 + i] = upper[i];
    m[0x61 + i] = lower[i];
  }
  const extra: Record<number, string> = {
    0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2d: '−', 0x40: '≅', 0x5c: '∴', 0x5e: '⊥', 0x7e: '∼', 0xa2: '′', 0xa3: '≤',
    0xa5: '∞', 0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓', 0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥',
    0xb4: '×', 0xb5: '∝', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…', 0xc6: '∅',
    0xc7: '∩', 0xc8: '∪', 0xc9: '⊃', 0xca: '⊇', 0xcb: '⊄', 0xcc: '⊂', 0xcd: '⊆', 0xce: '∈', 0xcf: '∉', 0xd0: '∠',
    0xd1: '∇', 0xd5: '∏', 0xd6: '√', 0xd7: '⋅', 0xd8: '¬', 0xd9: '∧', 0xda: '∨', 0xdb: '⇔', 0xdc: '⇐', 0xde: '⇒',
    0xe5: '∑', 0xf2: '∫',
  };
  for (const [k, v] of Object.entries(extra)) m[Number(k)] = v;
  return m;
})();

export function symbolFontChar(hex: string): string {
  let code = parseInt(hex, 16);
  if (!Number.isFinite(code)) return '';
  if (code >= 0xf000 && code <= 0xf0ff) code -= 0xf000;
  return SYMBOL_FONT[code] || (code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : '');
}

export const FUNCTION_NAMES = new Set([
  'arccos', 'arcsin', 'arctan', 'arg', 'cos', 'cosh', 'cot', 'coth', 'csc', 'deg', 'det', 'dim', 'exp', 'gcd',
  'inf', 'ker', 'lg', 'lim', 'ln', 'log', 'max', 'min', 'sec', 'sin', 'sinh', 'sup', 'tan', 'tanh',
]);
/** Tên hàm hay gặp ở Việt Nam nhưng KaTeX không có lệnh riêng */
export const EXTRA_FUNCTION_NAMES = new Set(['tg', 'cotg', 'cotan', 'arctg', 'arccot', 'ƯCLN', 'BCNN', 'UCLN']);

/** Nối các mẩu LaTeX, thêm dấu cách khi lệnh chữ (\alpha) đứng ngay trước chữ cái. */
export function joinLatex(parts: string[]): string {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(p)) out += ' ';
    out += p;
  }
  return out;
}

export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\backslash ').replace(/([{}#%&_$])/g, '\\$1').replace(/\^/g, '\\^{}').replace(/~/g, '\\~{}');
}

const VIETNAMESE_LETTER = /[\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1EA0-\u1EF9]/;

/** Chuỗi ký tự trong công thức -> LaTeX. `style`: p = chữ đứng, b/bi = đậm. */
export function mathCharsToLatex(raw: string, style: 'i' | 'p' | 'b' | 'bi' | 'text' = 'i'): string {
  // 𝑥 𝛼 𝐑 (Mathematical Alphanumeric) -> x α R
  const text = Array.from(raw)
    .map((ch) => (/[\u{1D400}-\u{1D7FF}]/u.test(ch) ? ch.normalize('NFKC') : ch))
    .join('');
  if (style === 'text') return text ? `\\text{${escapeText(text)}}` : '';

  const parts: string[] = [];
  const tokens = text.match(/[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1EA0-\u1EF9]+|[\s\S]/gu) || [];
  for (const tok of tokens) {
    if (VIETNAMESE_LETTER.test(tok) && !EXTRA_FUNCTION_NAMES.has(tok)) {
      parts.push(`\\text{${tok}}`);
    } else if (FUNCTION_NAMES.has(tok)) {
      parts.push(`\\${tok} `);
    } else if (EXTRA_FUNCTION_NAMES.has(tok)) {
      parts.push(`\\operatorname{${tok}}`);
    } else if (/^[A-Za-z]+$/.test(tok)) {
      if (style === 'p') parts.push(`\\mathrm{${tok}}`);
      else if (style === 'b') parts.push(`\\mathbf{${tok}}`);
      else if (style === 'bi') parts.push(`\\boldsymbol{${tok}}`);
      else parts.push(tok);
    } else if (tok in UNICODE_TO_LATEX) {
      parts.push(UNICODE_TO_LATEX[tok]);
    } else if (/[#%&_$]/.test(tok)) {
      parts.push(`\\${tok}`);
    } else if (tok === '{' || tok === '}') {
      parts.push(`\\${tok}`);
    } else if (tok === '\\') {
      parts.push('\\backslash ');
    } else if (/[\u2061-\u2064\u200B\u200C\u200D\uFEFF]/.test(tok)) {
      // toán tử vô hình
    } else if (/\s/.test(tok) || /[\u2000-\u200A\u00A0]/.test(tok)) {
      parts.push(' ');
    } else {
      parts.push(tok);
    }
  }
  return joinLatex(parts);
}

/** LaTeX -> chữ Unicode gần đúng; dùng để ước lượng độ dài và khi không dựng được công thức. */
const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  'n': 'ⁿ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

export function convertLatexExprToReadable(expr: string): string {
  let s = expr.trim();
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit)\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\(?:d?frac)\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
  s = s.replace(/\\sqrt\{([^{}]*)\}/g, '√($1)');
  s = s
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\le(?:q)?/g, '≤')
    .replace(/\\ge(?:q)?/g, '≥')
    .replace(/\\ne(?:q)?/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\degree|\\circ/g, '°')
    .replace(/\\,/g, ' ')
    .replace(/\\;/g, ' ')
    .replace(/\\quad/g, '  ')
    .replace(/\\left|\\right/g, '');
  s = s.replace(/\^\{([0-9+\-n]+)\}/g, (_, g: string) =>
    g.split('').map((ch) => SUPERSCRIPT_MAP[ch] ?? ch).join('')
  );
  s = s.replace(/\^([0-9n])/g, (_, ch: string) => SUPERSCRIPT_MAP[ch] ?? `^${ch}`);
  s = s.replace(/_\{([0-9]+)\}/g, (_, g: string) =>
    g.split('').map((ch) => SUBSCRIPT_MAP[ch] ?? ch).join('')
  );
  s = s.replace(/_([0-9])/g, (_, ch: string) => SUBSCRIPT_MAP[ch] ?? `_${ch}`);
  // Simplify trivial parenthesized single-token fractions like (1)/(2025) -> 1/2025
  s = s.replace(/\(([a-zA-Z0-9]+)\)\/\(([a-zA-Z0-9]+)\)/g, '$1/$2');
  return s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

export function latexToReadableUnicode(text: string): string {
  if (!text || !text.includes('$')) return text;
  return text
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, m: string) => convertLatexExprToReadable(m))
    .replace(/\$([^\$\n]+?)\$/g, (_, m: string) => convertLatexExprToReadable(m));
}

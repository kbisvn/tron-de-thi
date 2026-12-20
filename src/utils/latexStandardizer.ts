/**
 * Chuẩn hóa mã LaTeX và biểu thức Toán – Vật lý – Hóa học theo quy ước
 * đề thi THPT Quốc gia và Bộ Giáo dục & Đào tạo Việt Nam:
 * 
 * 1. Ký hiệu hạt nhân: Dùng \prescript{A}{Z}{\mathrm{X}} (mathtools), không dùng {}^{A}_{Z}X
 * 2. Ký hiệu nguyên tố & công thức hóa học: Dùng chữ đứng \mathrm{}
 * 3. Đơn vị vật lý: Dùng \mathrm{} và khoảng cách \, (ví dụ $20\,\mathrm{kg}$, $25\,^\circ\mathrm{C}$)
 * 4. Số thập phân tiếng Việt: Dùng dấu phẩy trong LaTeX $1{,}81$, $9{,}8$, không dùng $1.81$
 * 5. Phép nhân: Dùng \times hoặc \cdot, không dùng chữ x hay dấu *
 * 6. Hàm số và toán tử: Dùng \sin, \cos, \tan, \log, \ln, \lim, \max, \min...
 * 7. Vectơ: Dùng \vec{F}, \vec{v}, \vec{a}
 * 8. Phân số, căn, lũy thừa: \frac{}{}, \sqrt{}, ^{}, _{}
 * 9. Ký hiệu Hy Lạp: \alpha, \beta, \gamma, \lambda, \Omega, \Delta...
 * 10. Đại lượng toán học trong math mode $, chữ thông thường ở ngoài
 * 11. Ưu tiên \mathrm{} cho đơn vị và nguyên tố
 */

export interface LatexCorrection {
  original: string;
  corrected: string;
  reason: string;
}

// Danh sách ký hiệu nguyên tố hóa học phổ biến
const CHEMICAL_ELEMENTS = [
  'U', 'Ba', 'Kr', 'He', 'H', 'Fe', 'Cu', 'Al', 'Zn', 'Ag', 'Au', 'Pb', 'Hg',
  'Na', 'K', 'Ca', 'Mg', 'C', 'O', 'N', 'P', 'S', 'Cl', 'Br', 'I', 'F',
  'Rn', 'Ra', 'Th', 'Po', 'Co', 'Ni', 'Mn', 'Cr', 'Si', 'Sn', 'Cs', 'Sr', 'Xe', 'Ar', 'Ne'
];

// Danh sách các công thức hóa học phổ biến
const CHEMICAL_FORMULAS = [
  'H_2O', 'CO_2', 'NaCl', 'O_2', 'N_2', 'H_2', 'Cl_2', 'Br_2', 'I_2', 'SO_2', 'SO_3',
  'CO', 'NO', 'NO_2', 'N_2O', 'NH_3', 'CaCO_3', 'CaO', 'Ca(OH)_2', 'NaOH', 'KOH',
  'Ba(OH)_2', 'H_2SO_4', 'HCl', 'HNO_3', 'H_3PO_4', 'CH_4', 'C_2H_2', 'C_2H_4', 'C_2H_6',
  'C_2H_5OH', 'CH_3COOH', 'C_6H_{12}O_6', 'C_{12}H_{22}O_{11}', 'Al_2O_3', 'Fe_2O_3', 'Fe_3O_4',
  'FeSO_4', 'Fe_2(SO_4)_3', 'CuSO_4', 'KMnO_4', 'KClO_3', 'AgNO_3', 'BaSO_4'
];

// Danh sách các đơn vị vật lý thường gặp
const PHYSICAL_UNITS = [
  // Khối lượng & khối lượng nguyên tử
  'kg', 'g', 'mg', 'u', 'amu', 'tấn',
  // Chiều dài & diện tích, thể tích
  'km', 'm', 'dm', 'cm', 'mm', '\\mu m', 'nm', 'pm', 'angstrom',
  'm^2', 'cm^2', 'dm^2', 'mm^2', 'km^2',
  'm^3', 'dm^3', 'cm^3', 'mm^3', 'l', 'L', 'ml', 'mL',
  // Thời gian
  's', 'ms', '\\mu s', 'ns', 'min', 'h',
  // Vận tốc, gia tốc, vận tốc góc
  'm/s', 'm/s^2', 'km/h', 'cm/s', 'cm/s^2', 'rad/s', 'rad/s^2',
  // Lực, công, năng lượng, công suất
  'N', 'N\\.m', 'N/m', 'J', 'kJ', 'MJ', 'cal', 'kcal', 'W', 'kW', 'MW',
  'eV', 'keV', 'MeV', 'GeV',
  // Áp suất
  'Pa', 'kPa', 'MPa', 'bar', 'atm', 'mmHg', 'torr',
  // Điện, từ
  'V', 'mV', 'kV', 'A', 'mA', '\\mu A', 'C', '\\mu C', 'nC', 'pC',
  '\\Omega', 'k\\Omega', 'M\\Omega', 'F', '\\mu F', 'nF', 'pF',
  'H', 'mH', '\\mu H', 'T', 'mT', 'Wb',
  // Tần số & sóng
  'Hz', 'kHz', 'MHz', 'GHz', 'dB', 'dp', 'diop',
  // Khối lượng riêng & nồng độ
  'kg/m^3', 'g/cm^3', 'g/dm^3', 'mol', 'mol/l', 'mol/L', 'M',
  // Nhiệt độ
  'K', '^\\circ\\mathrm{C}', '^\\circ C', '^0C', '^0\\s*C', '°C'
];

/**
 * Ký hiệu hạt nhân ^{235}_{92}U. Chỉ nhận khi hai chỉ số KHÔNG gắn vào ký tự đứng trước,
 * để không nhầm với cận tích phân \int_{0}^{1}xdx hay chỉ số x_{1}^{2}y.
 */
const NUCLIDE_PATTERN =
  /(?:\{\}|(?<![A-Za-z0-9}\])'|]))\s*(?:\^\{?(\d+)\}?\s*_\{?(\d+)\}?|_\{?(\d+)\}?\s*\^\{?(\d+)\}?)\s*(?:\\(?:text|mathrm|mathbf)\{([A-Za-z]+)\}|([A-Z][a-z]?|[npe])(?![A-Za-z]))/g;

function isNuclideSymbol(sym: string): boolean {
  return /^[npeXYAB]$/.test(sym) || CHEMICAL_ELEMENTS.includes(sym);
}

/**
 * Chuẩn hóa biểu thức nằm trong chế độ toán LaTeX ($...$ hoặc $$...$$)
 */
export function standardizeMathExpression(math: string): string {
  let m = math.trim();

  // 1. Ký hiệu hạt nhân trong math mode:
  // Chuyển {}^{A}_{Z}X, ^{A}_{Z}X, _{Z}^{A}X, \prescript{A}{Z}{X} thành \prescript{A}{Z}{\mathrm{X}}
  m = m.replace(
    NUCLIDE_PATTERN,
    (match, a1, z1, z2, a2, sym1, sym2) => {
      const a = a1 || a2;
      const z = z1 || z2;
      const sym = sym1 || sym2;
      if (!isNuclideSymbol(sym)) return match;
      return `\\prescript{${a}}{${z}}{\\mathrm{${sym}}}`;
    }
  );

  // Chuẩn hóa \prescript sẵn có nếu chưa chuẩn
  m = m.replace(
    /\\prescript\{(\d+)\}\{(\d+)\}\{(?:\\(?:mathrm|text))?\{?([A-Za-z]+)\}?\}?/g,
    '\\prescript{$1}{$2}{\\mathrm{$3}}'
  );

  // 2. Chuyển đổi \text{...} của các nguyên tố hoặc công thức hóa học sang \mathrm{...}
  m = m.replace(/\\text\{([A-Za-z0-9_\(\)]+)\}/g, (match, inner) => {
    // Nếu là công thức hóa học hoặc nguyên tố
    const isFormula = /^(?:H_2O|CO_2|NaCl|O_2|N_2|H_2|Ba|Kr|U|Fe|Cu|Al|Zn|He|CaCO_3|H_2SO_4|HCl|NaOH)/.test(inner);
    const isUnit = /^(?:kg|g|mg|m|cm|mm|km|s|min|h|N|J|W|eV|MeV|keV|atm|Pa|V|A|Hz|u|mol)/.test(inner);
    if (isFormula || isUnit) {
      return `\\mathrm{${inner}}`;
    }
    return match;
  });

  // Chuyển ký hiệu hạt neutron 1 0 n nếu có
  m = m.replace(/(?:\{?\s*\^1\s*_0|_0\s*\^1)\s*(?:\\(?:text|mathrm))?\{?n\}?/g, '\\prescript{1}{0}{\\mathrm{n}}');
  m = m.replace(/(?:\{?\s*\^1\s*_1|_1\s*\^1)\s*(?:\\(?:text|mathrm))?\{?p\}?/g, '\\prescript{1}{1}{\\mathrm{p}}');
  m = m.replace(/(?:\{?\s*\^4\s*_2|_2\s*\^4)\s*(?:\\(?:text|mathrm))?\{?He\}?/g, '\\prescript{4}{2}{\\mathrm{He}}');

  // 3. Số thập phân tiếng Việt:
  // - Chuyển dấu chấm thập phân $1.81$ thành $1{,}81$ (tránh match nếu đã là 1{,}81)
  m = m.replace(/(\d+)\.(\d+)/g, '$1{,}$2');
  // - Chuyển dấu phẩy thập phân chưa có ngoặc nhọn $1,81$ thành $1{,}81$ (tránh LaTeX cách chữ như dấu phẩy liệt kê)
  // Chỉ thay khi đằng trước và đằng sau là chữ số và chưa có ngoặc nhọn
  m = m.replace(/(?<!\{)(\d+),(?!\})(\d+)/g, '$1{,}$2');
  // Sửa trường hợp lồng ngoặc thừa nếu có
  m = m.replace(/\{\{\,\}\}/g, '{,}');

  // 4. Phép nhân:
  // Dùng \times hoặc \cdot, không dùng x, * hay . làm phép nhân số học
  // Ví dụ: 1{,}81 . 10^{12} -> 1{,}81 \cdot 10^{12}
  // 1{,}81 * 10^{12} -> 1{,}81 \cdot 10^{12}
  // 1{,}81 x 10^{12} -> 1{,}81 \times 10^{12}
  // 1{,}81 · 10^{12} -> 1{,}81 \cdot 10^{12}
  m = m.replace(/(\d+(?:\{,\}\d+)?)\s*[·\.]\s*(10\^)/g, '$1 \\cdot $2');
  m = m.replace(/(\d+(?:\{,\}\d+)?)\s*[\*]\s*(10\^)/g, '$1 \\cdot $2');
  m = m.replace(/(\d+(?:\{,\}\d+)?)\s*[xX]\s*(10\^)/g, '$1 \\times $2');
  m = m.replace(/(\d+(?:\{,\}\d+)?)\s*\\times\s*(10\^)/g, '$1 \\times $2');
  m = m.replace(/(\d+(?:\{,\}\d+)?)\s*\\cdot\s*(10\^)/g, '$1 \\cdot $2');

  // 5. Đơn vị vật lý trong math mode:
  // Thêm khoảng cách \, và dùng \mathrm{}
  // Ví dụ: 200 MeV -> 200\,\mathrm{MeV}, 25{,}0 g -> 25{,}0\,\mathrm{g}, 0{,}1897 u -> 0{,}1897\,\mathrm{u}
  // 10 N -> 10\,\mathrm{N}, 2 J -> 2\,\mathrm{J}
  const unitListRegex = 'kg|mg|g|km\\/h|m\\/s\\^2|m\\/s|rad\\/s|cm\\/s|m\\^3|dm\\^3|cm\\^3|mm\\^3|m\\^2|cm\\^2|km|cm|mm|dm|nm|\\mu m|m|s|ms|\\mu s|ns|min|h|N|kJ|MJ|J|cal|kcal|kW|MW|W|Pa|kPa|MPa|bar|atm|mmHg|eV|keV|MeV|GeV|kV|mV|V|mA|\\mu A|A|\\mu C|nC|C|k\\Omega|M\\Omega|\\Omega|\\mu F|nF|pF|F|mH|\\mu H|H|T|mT|Wb|Hz|kHz|MHz|GHz|dB|u|mol';
  
  // Dạng: số theo sau bởi đơn vị (ví dụ: 200\text{ MeV} hoặc 200 MeV hoặc 200\mathrm{MeV})
  const numWithUnitRegex = new RegExp(
    // Đơn vị phải nằm trọn trong \text{}/\mathrm{}, hoặc đứng riêng sau khoảng trắng. Không đụng tới
    // "2m" trong \frac{2m}{3} hay "3max": đó là tích của số với tham số, không phải mét.
    `(\\d+(?:\\{,\\}\\d+)?(?:\\s*(?:\\\\times|\\\\cdot)\\s*10\\^(?:\\{[\\-\\+]?\\d+\\}|\\d+))?)(?:\\s*\\\\(?:text|mathrm)\\s*\\{\\s*(${unitListRegex})\\s*\\}|\\s+(${unitListRegex})(?![A-Za-z0-9_^{(]))`,
    'g'
  );
  m = m.replace(numWithUnitRegex, (_, num, u1, u2) => `${num}\\,\\mathrm{${u1 || u2}}`);

  // Xử lý đơn vị nhiệt độ: ^\circ C hoặc ^0C -> ^\circ\mathrm{C}
  m = m.replace(/\^0\s*C|\^\\circ\s*C|\^\\circ\s*\\text\{C\}|\^\\circ\s*\\mathrm\{C\}/g, '^\\circ\\mathrm{C}');
  m = m.replace(/(\d+(?:\{,\}\d+)?)\s*(\^\\circ\\mathrm\{C\})/g, '$1\\,$2');

  // 6. Hàm số và toán tử lượng giác / giải tích:
  // Dùng \sin, \cos, \tan, \cot, \ln, \log, \lim, \exp
  m = m.replace(/(?<!\\)\b(sin|cos|tan|cot|ln|log|exp|lim|max|min)\b/g, '\\$1');

  // 7. Vectơ: Dùng \vec{...}
  m = m.replace(/\\overrightarrow\{([A-Za-z])\}/g, '\\vec{$1}');

  // 8. Đổi các nguyên tố hóa học đơn lẻ trong biểu thức phản ứng (Ba, Kr, U) sang \mathrm{...}
  // Ví dụ: Ba + Kr -> \mathrm{Ba} + \mathrm{Kr}
  CHEMICAL_ELEMENTS.forEach((elem) => {
    // Chỉ thay khi đứng độc lập không nằm trong macro LaTeX hay \mathrm{}
    const elemRegex = new RegExp(`(?<!\\\\(?:mathrm|text)\\{)(?<![A-Za-z\\\\])\\b(${elem})\\b(?![A-Za-z])(?!\\})`, 'g');
    m = m.replace(elemRegex, '\\mathrm{$1}');
  });

  // Dọn dẹp trường hợp lồng nhau nếu có
  m = m.replace(/\\mathrm\{\\mathrm\{([^}]+)\}\}/g, '\\mathrm{$1}');
  m = m.replace(/\\text\{\\mathrm\{([^}]+)\}\}/g, '\\mathrm{$1}');

  return m;
}

/**
 * Chuẩn hóa toàn bộ văn bản câu hỏi, đề bài hoặc toàn bộ đề thi:
 * - Tự động phát hiện các công thức, đơn vị, hạt nhân, nguyên tố ở dạng văn bản thô
 *   và chuyển sang chuẩn LaTeX chuyên nghiệp của Bộ Giáo dục & Đào tạo Việt Nam.
 * - Trả về chuỗi kết quả và danh sách chi tiết các sửa đổi (corrections).
 */
export function standardizeVietnameseExamLatex(text: string): {
  standardized: string;
  corrections: LatexCorrection[];
} {
  if (!text) return { standardized: '', corrections: [] };

  const corrections: LatexCorrection[] = [];
  // Các quy tắc cho văn bản thô chỉ chạy NGOÀI $...$, nếu không sẽ sinh ra $ lồng trong $ và hỏng công thức
  const standardized = text
    .split(/(\$\$[\s\S]*?\$\$|\$[^\$\n]+?\$)/g)
    .map((part) => {
      if (/^\$[\s\S]+\$$/.test(part)) return standardizeMathBlock(part, corrections);
      return standardizeRawText(part, corrections);
    })
    .join('');
  return { standardized, corrections };
}

function standardizeMathBlock(mathBlock: string, corrections: LatexCorrection[]): string {
  const isDisplay = mathBlock.startsWith('$$');
  const rawMath = isDisplay ? mathBlock.slice(2, -2) : mathBlock.slice(1, -1);
  const math = standardizeMathExpression(rawMath);
  const corrected = isDisplay ? `$$${math}$$` : `$${math}$`;
  if (rawMath !== math) {
    corrections.push({
      original: mathBlock,
      corrected,
      reason: 'Chuẩn hóa công thức Toán - Lý - Hóa trong chế độ toán',
    });
  }
  return corrected;
}

function standardizeRawText(text: string, corrections: LatexCorrection[]): string {
  if (!text) return '';
  let s = text;

  // --------------------------------------------------------------------------
  // BƯỚC 1: Xử lý ký hiệu HẠT NHÂN trong văn bản thô
  // Ví dụ trong ảnh người dùng:
  // - "235 92 U" hoặc "235/92 U" hoặc "^{235}_{92}U" hoặc "235 92U"
  // - "141 56 Ba" hoặc "^{141}_{56}Ba"
  // - "93 36 Kr" hoặc "^{93}_{36}Kr"
  // --------------------------------------------------------------------------

  // 1a. Dạng LaTeX thô chưa chuẩn: ^{235}_{92}U, {}^{235}_{92}\text{U}, _{92}^{235}U
  s = s.replace(NUCLIDE_PATTERN, (match, a1, z1, z2, a2, sym1, sym2) => {
    const a = a1 || a2;
    const z = z1 || z2;
    const sym = sym1 || sym2;
    if (!isNuclideSymbol(sym)) return match;
    const corrected = `$\\prescript{${a}}{${z}}{\\mathrm{${sym}}}$`;
    corrections.push({
      original: match,
      corrected,
      reason: `Chuẩn hóa ký hiệu hạt nhân ${sym} sang \\prescript{${a}}{${z}}{\\mathrm{${sym}}}`,
    });
    return corrected;
  });

  // 1b. Dạng văn bản thô từ Word/OCR: "235 92 U", "141 56 Ba", "93 36 Kr"
  // Đặc biệt khi đi liền sau các từ như "hạt nhân", "đồng vị", "phân hạch", "khi", "tạo thành" hoặc số liệu
  const rawNuclearPattern = /\b(\d{1,3})\s+(\d{1,3})\s+([A-Z][a-z]?)\b/g;
  s = s.replace(rawNuclearPattern, (match, a, z, sym) => {
    const aNum = parseInt(a, 10);
    const zNum = parseInt(z, 10);
    // Hạt nhân hợp lệ khi A > Z (trừ 1 1 H) và Z nằm trong bảng tuần hoàn (<= 118)
    if (aNum >= zNum && zNum <= 118 && CHEMICAL_ELEMENTS.includes(sym)) {
      const corrected = `$\\prescript{${a}}{${z}}{\\mathrm{${sym}}}$`;
      corrections.push({
        original: match,
        corrected,
        reason: `Chuyển ký hiệu hạt nhân văn bản thô sang \\prescript{${a}}{${z}}{\\mathrm{${sym}}}`,
      });
      return corrected;
    }
    return match;
  });

  // 1c. Dạng 235/92 U hoặc 235-92-U
  const rawNuclearSlashPattern = /\b(\d{1,3})\/(\d{1,3})\s*([A-Z][a-z]?)\b/g;
  s = s.replace(rawNuclearSlashPattern, (match, a, z, sym) => {
    if (CHEMICAL_ELEMENTS.includes(sym)) {
      const corrected = `$\\prescript{${a}}{${z}}{\\mathrm{${sym}}}$`;
      corrections.push({
        original: match,
        corrected,
        reason: `Chuẩn hóa ký hiệu hạt nhân ${sym} từ dạng phân số sang \\prescript`,
      });
      return corrected;
    }
    return match;
  });

  // --------------------------------------------------------------------------
  // BƯỚC 2: Xử lý số thập phân tiếng Việt kèm lũy thừa 10^X và đơn vị ngoài math mode
  // Ví dụ trong ảnh người dùng:
  // - "1,81 · 10^12 J" hoặc "1,81.10^12 J" hoặc "1.81 * 10^12 J" -> $1{,}81 \cdot 10^{12}\,\mathrm{J}$
  // - "0,1897 u" -> $0{,}1897\,\mathrm{u}$
  // - "200 MeV" -> $200\,\mathrm{MeV}$
  // - "25,0 g" -> $25{,}0\,\mathrm{g}$
  // --------------------------------------------------------------------------

  // 2a. Dạng số khoa học có 10^X và đơn vị: "1,81 · 10^12 J" hoặc "1.81 * 10^12 J"
  const sciNotationPattern = /(\d+[\,\.]\d+)\s*[·\.\*xX\s]\s*10\^?\{?([0-9\-]+)\}?\s*([A-Za-z\/\^0-9]+)?/g;
  s = s.replace(sciNotationPattern, (match, numStr, expStr, unitStr) => {
    const vnNum = numStr.replace(/[\,\.]/, '{,}');
    const unitLatex = unitStr ? `\\,\\mathrm{${unitStr}}` : '';
    const corrected = `$${vnNum} \\cdot 10^{${expStr}}${unitLatex}$`;
    corrections.push({
      original: match,
      corrected,
      reason: 'Chuẩn hóa số thập phân lũy thừa và đơn vị khoa học',
    });
    return corrected;
  });

  // 2b. Dạng số nguyên hoặc số thập phân kèm đơn vị vật lý trong văn bản:
  // Ví dụ: "200 MeV", "0,1897 u", "25,0 g", "20 kg", "5 m/s", "10 N", "2 J", "3 atm", "25 °C"
  const unitList = [
    'MeV', 'keV', 'GeV', 'eV',
    'u', 'kg', 'mg', 'g', 'tấn',
    'm/s^2', 'm/s', 'km/h', 'rad/s^2', 'rad/s', 'cm/s^2', 'cm/s',
    'm^3', 'dm^3', 'cm^3', 'mm^3', 'l', 'L', 'ml', 'mL',
    'm^2', 'cm^2', 'dm^2', 'mm^2', 'km^2',
    'km', 'cm', 'mm', 'dm', 'nm', 'm',
    's', 'ms', 'min', 'h',
    'N', 'kJ', 'MJ', 'J', 'cal', 'kcal',
    'kW', 'MW', 'W',
    'Pa', 'kPa', 'MPa', 'bar', 'atm', 'mmHg',
    'kV', 'mV', 'V', 'mA', 'A',
    'Hz', 'kHz', 'MHz', 'GHz',
    'mol', 'mol/l', 'mol/L', 'M'
  ];

  // Sắp xếp đơn vị dài hơn lên trước để tránh nuốt ký tự (ví dụ: m/s^2 trước m/s)
  const sortedUnits = [...unitList].sort((a, b) => b.length - a.length);

  sortedUnits.forEach((u) => {
    // Escape regex characters
    const escapedUnit = u.replace(/[\/\^]/g, '\\$&');
    // Tránh thay thế nếu số và đơn vị đã nằm trong $...$
    const regex = new RegExp(`(?<!\\$)\\b(\\d+(?:[\\,\\.]\\d+)?)\\s+(${escapedUnit})\\b(?!\\$)`, 'g');
    s = s.replace(regex, (match, num, unit) => {
      const vnNum = num.replace(/[\,\.]/, '{,}');
      const corrected = `$${vnNum}\\,\\mathrm{${unit}}$`;
      corrections.push({
        original: match,
        corrected,
        reason: `Chuẩn hóa số kèm đơn vị ${unit} sang chuẩn LaTeX`,
      });
      return corrected;
    });
  });

  // 2c. Nhiệt độ: "25 °C" hoặc "25,0 ^0C" hoặc "75^0 C" -> $25{,}0\,^\circ\mathrm{C}$
  const tempPattern = /(?<!\\$)\b(\d+(?:[\\,\\.]\d+)?)\s*(?:°\s*C|\^0\s*C|\^\\circ\s*C)(?![A-Za-z0-9])/g;
  s = s.replace(tempPattern, (match, num) => {
    const vnNum = num.replace(/[\,\.]/, '{,}');
    const corrected = `$${vnNum}\\,^\\circ\\mathrm{C}$`;
    corrections.push({
      original: match,
      corrected,
      reason: 'Chuẩn hóa ký hiệu độ C nhiệt động học',
    });
    return corrected;
  });

  // --------------------------------------------------------------------------
  // BƯỚC 4: Xử lý công thức hóa học thông thường ngoài math mode:
  // H2O, CO2, NaCl, CaCO3, H2SO4, HCl, NaOH, O2, N2, H2
  // --------------------------------------------------------------------------
  const rawChemicals: { raw: RegExp; latex: string; name: string }[] = [
    { raw: /(?<![A-Za-z0-9_\$])H2O(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{H_2O}$', name: 'Nước (H2O)' },
    { raw: /(?<![A-Za-z0-9_\$])CO2(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{CO_2}$', name: 'Khí carbonic (CO2)' },
    { raw: /(?<![A-Za-z0-9_\$])NaCl(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{NaCl}$', name: 'Muối ăn (NaCl)' },
    { raw: /(?<![A-Za-z0-9_\$])O2(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{O_2}$', name: 'Khí oxygen (O2)' },
    { raw: /(?<![A-Za-z0-9_\$])N2(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{N_2}$', name: 'Khí nitrogen (N2)' },
    { raw: /(?<![A-Za-z0-9_\$])H2(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{H_2}$', name: 'Khí hydrogen (H2)' },
    { raw: /(?<![A-Za-z0-9_\$])Cl2(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{Cl_2}$', name: 'Khí chlorine (Cl2)' },
    { raw: /(?<![A-Za-z0-9_\$])SO2(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{SO_2}$', name: 'Khí sulfur dioxide (SO2)' },
    { raw: /(?<![A-Za-z0-9_\$])CaCO3(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{CaCO_3}$', name: 'Đá vôi (CaCO3)' },
    { raw: /(?<![A-Za-z0-9_\$])H2SO4(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{H_2SO_4}$', name: 'Acid sulfuric (H2SO4)' },
    { raw: /(?<![A-Za-z0-9_\$])HCl(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{HCl}$', name: 'Acid clohydric (HCl)' },
    { raw: /(?<![A-Za-z0-9_\$])NaOH(?![A-Za-z0-9_\$])/g, latex: '$\\mathrm{NaOH}$', name: 'Natri hydroxide (NaOH)' },
  ];

  rawChemicals.forEach((item) => {
    if (s.search(item.raw) >= 0) {
      // hàm thay thế: "$" trong chuỗi thay thế có nghĩa riêng
      s = s.replace(item.raw, () => item.latex);
      corrections.push({
        original: item.name,
        corrected: item.latex,
        reason: 'Chuẩn hóa công thức hóa học chữ đứng \\mathrm{}',
      });
    }
  });

  return s;
}

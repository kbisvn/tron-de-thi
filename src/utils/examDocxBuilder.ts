import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  ImageRun,
  BorderStyle,
  WidthType,
  AlignmentType,
  UnderlineType,
  HeightRule,
  ShadingType,
  VerticalAlign,
  ParagraphChild,
  ImportedXmlComponent,
  Tab,
  TabStopType,
} from 'docx';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { ExamHeaderConfig, ImageSetting, QuestionItem, QuestionMatrixData } from '../types';
import { deriveQuestionMatrix } from './matrixHelper';
import { normalizeVietnameseText } from './vietnameseNormalizer';
import { AnswerMarkMode, ShuffledExamVariant } from './examShuffler';
import { isLikelyFormulaImage } from './formulaImageClassifier';
import { latexToDocxMath, MATH_TOKEN, stripMathDelimiters } from './math/latexToOmml';

const FONT_NAME = 'Times New Roman';
const COLOR_BLACK = '000000';
const COLOR_RED = 'DC2626';
const COLOR_MUTED = '44403C';
const COLOR_HEADER_BG = 'F5F5F4';
const COLOR_HIGHLIGHT_BG = 'FEF08A';

const NO_BORDER = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const THIN_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: '1C1917',
};

const ALL_NO_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
};

const ALL_THIN_BORDERS = {
  top: THIN_BORDER,
  bottom: THIN_BORDER,
  left: THIN_BORDER,
  right: THIN_BORDER,
};

interface ParsedContentSegment {
  type: 'text' | 'table' | 'image';
  content: string;
  tableIndex?: number;
  imageIndex?: number;
}

/**
 * Split question/cluster text into sequential text, table (\begin{tabular} / <table>),
 * and image ([img:X] / [image:X]) segments.
 */
function splitRichSegments(
  raw: string,
  imageSettings?: Record<number, ImageSetting>
): ParsedContentSegment[] {
  if (!raw) return [];
  const pattern =
    /(\\begin\{tabular\}[\s\S]*?\\end\{tabular\}|<table[\s\S]*?<\/table>|\[(?:img|image):(\d+)\])/gi;

  const segments: ParsedContentSegment[] = [];
  let lastIndex = 0;
  let tableCounter = 0;
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(raw)) !== null) {
    // Ảnh công thức ở lại trong dòng chữ, buildInlineRuns sẽ xử lý
    if (m[2] !== undefined && imageSettings?.[Number(m[2])]?.isIllustration === false) continue;
    if (m.index > lastIndex) {
      const textChunk = raw.slice(lastIndex, m.index);
      if (textChunk.trim()) {
        segments.push({ type: 'text', content: textChunk });
      }
    }

    const token = m[0];
    if (m[2] !== undefined) {
      segments.push({
        type: 'image',
        content: token,
        imageIndex: parseInt(m[2], 10),
      });
    } else {
      segments.push({
        type: 'table',
        content: token,
        tableIndex: tableCounter++,
      });
    }
    lastIndex = m.index + token.length;
  }

  if (lastIndex < raw.length) {
    const rest = raw.slice(lastIndex);
    if (rest.trim()) {
      segments.push({ type: 'text', content: rest });
    }
  }

  return segments;
}

/** Tách chuỗi bằng split() nhưng không cắt ngang công thức $...$ */
function maskMath(text: string, split: (masked: string) => string[]): string[] {
  const math: string[] = [];
  const masked = text.replace(MATH_TOKEN, (m) => `\uE000${math.push(m) - 1}\uE001`);
  return split(masked).map((part) => part.replace(/\uE000(\d+)\uE001/g, (_, i) => math[Number(i)]));
}

/** Độ dài nhìn thấy của phương án (LaTeX dài hơn nhiều so với công thức khi in) */
function visibleLength(text: string): number {
  return latexToReadableUnicode(text).length;
}

function parseTableRows(tableCode: string): string[][] {
  const trimmed = tableCode.trim();
  let rawRows: string[] = [];

  if (/\\begin\{tabular\}/i.test(trimmed)) {
    const inner = trimmed
      .replace(/^[\s\S]*?\\begin\{tabular\}(?:\[[^\]]*?\])?\{[^}]*?\}/i, '')
      .replace(/\\end\{tabular\}[\s\S]*?$/i, '');
    rawRows = maskMath(inner, (masked) => masked.split(/\\\\/))
      .map((r) => r.replace(/\\hline/g, '').trim())
      .filter((r) => r.length > 0);
  } else if (/<table/i.test(trimmed)) {
    const trMatches = trimmed.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    if (trMatches) {
      rawRows = trMatches.map((tr) => {
        const cells = Array.from(tr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)).map(
          (c) => c[1].replace(/<[^>]+>/g, '').trim()
        );
        return cells.join(' & ');
      });
    }
  }

  return rawRows.map((rowStr) =>
    maskMath(rowStr, (masked) => masked.split(/(?<!\\)&/)).map((c) => c.trim().replace(/\\&/g, '&'))
  );
}

function stripLeadingLabelAndScore(raw: string): string {
  let text = normalizeVietnameseText(raw || '').trim();
  text = text.replace(
    /^(?:Câu|Bài|Question|Câu\s+hỏi)\s*\d+\s*[:.)\-–]?\s*/i,
    ''
  );
  text = text.replace(
    /^\(\s*[0-9]+(?:[.,][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)\s*[:.\-]?\s*/i,
    ''
  );
  return text.trim();
}

function formatScoreTag(score: number): string {
  const rounded = Math.round(Number(score || 0) * 100) / 100;
  const str = rounded.toString().replace('.', ',');
  return rounded < 1 ? `(${str}đ)` : `(${str} điểm)`;
}

function maskTablesForChoices(text: string): string {
  return text
    .replace(/\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/gi, (m) => ' '.repeat(m.length))
    .replace(/<table[\s\S]*?<\/table>/gi, (m) => ' '.repeat(m.length));
}

interface ParsedChoicesForDocx {
  stem: string;
  choices: Array<{ key: string; text: string }>;
  sep: '.' | ')' | '';
  layout: '4col' | '3col' | '2col' | '1col';
  displayStyle?: 'buttons' | 'dropdown_prefix' | 'dropdown_statements';
}

function resolveDocxChoiceDisplay(
  item: QuestionItem,
  choices: Array<{ key: string; text: string }>,
  format: QuestionMatrixData['questionFormat']
): 'buttons' | 'dropdown_prefix' | 'dropdown_statements' {
  if (
    item.choiceDisplay === 'buttons' ||
    item.choiceDisplay === 'dropdown_prefix' ||
    item.choiceDisplay === 'dropdown_statements'
  ) {
    return item.choiceDisplay;
  }
  const isBoolDS =
    choices.length === 2 &&
    choices.every((c) => c.key === 'Đ' || c.key === 'S');
  if (isBoolDS) return 'dropdown_prefix';
  const isTF =
    format === 'Đúng/Sai' &&
    choices.length >= 2 &&
    choices.every((c) => /^[a-h]$/i.test(c.key));
  if (isTF) return 'dropdown_statements';
  const isImageMatching =
    choices.length >= 2 &&
    choices.every((c) => /^Hình\s+[A-Z0-9]+$/i.test(c.text.trim()));
  if (isImageMatching || choices.length >= 5) return 'dropdown_prefix';
  return 'buttons';
}

function resolveChoicesForDocx(
  item: QuestionItem,
  cleanBody: string,
  format: QuestionMatrixData['questionFormat']
): ParsedChoicesForDocx | null {
  if (Array.isArray(item.choices) && item.choices.length >= 2) {
    const valid = item.choices.filter(
      (c) => c && String(c.key || '').trim() && String(c.text || '').trim()
    );
    if (valid.length >= 2) {
      const isTF = format === 'Đúng/Sai' && valid.every((c) => /^[a-h]$/i.test(c.key));
      const isBoolDS = valid.length === 2 && valid.every((c) => c.key === 'Đ' || c.key === 'S');
      const sep: '.' | ')' | '' = isTF ? ')' : isBoolDS ? '' : '.';
      const maxLen = Math.max(...valid.map((c) => visibleLength(c.text)));
      const layout: '4col' | '3col' | '2col' | '1col' = isTF
        ? '1col'
        : valid.length === 2
        ? '2col'
        : valid.length === 3
        ? maxLen <= 24
          ? '3col'
          : '1col'
        : valid.length === 4
        ? maxLen <= 18
          ? '4col'
          : maxLen <= 40
          ? '2col'
          : '1col'
        : maxLen <= 16
        ? '4col'
        : maxLen <= 28
        ? '3col'
        : '2col';
      const stem =
        item.cleanedQuestionText !== undefined
          ? stripLeadingLabelAndScore(item.cleanedQuestionText)
          : cleanBody;
      return {
        stem,
        choices: valid,
        sep,
        layout,
        displayStyle: resolveDocxChoiceDisplay(item, valid, format),
      };
    }
  }
  const parsed = parseChoicesForDocx(cleanBody, format);
  if (!parsed) return null;
  return {
    ...parsed,
    displayStyle: resolveDocxChoiceDisplay(item, parsed.choices, format),
  };
}

function parseChoicesForDocx(
  text: string,
  format: QuestionMatrixData['questionFormat']
): ParsedChoicesForDocx | null {
  if (!text) return null;
  if (format !== 'Trắc nghiệm' && format !== 'Đúng/Sai') return null;

  const isTF = format === 'Đúng/Sai';
  const expected = isTF ? ['a', 'b', 'c', 'd'] : ['A', 'B', 'C', 'D'];
  const sep: '.' | ')' = isTF ? ')' : '.';
  const pattern = isTF ? /(?:^|\s|\n)([abcd])\)\s+/g : /(?:^|\s|\n)([ABCD])\.\s+/g;

  const masked = maskTablesForChoices(text);
  const matches: Array<{ key: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(masked)) !== null) {
    matches.push({ key: m[1], start: m.index, contentStart: m.index + m[0].length });
  }

  const firstIdx = matches.findIndex((x) => x.key === expected[0]);
  if (firstIdx < 0) return null;
  const candidate = matches.slice(firstIdx);
  const picked: Array<{ key: string; start: number; contentStart: number }> = [];
  for (const key of expected) {
    const hit = candidate.find(
      (c) => c.key === key && (picked.length === 0 || c.start > picked[picked.length - 1].start)
    );
    if (!hit) return null;
    picked.push(hit);
  }

  const stem = text.slice(0, picked[0].start).trim();
  const choices = picked.map((p, idx) => {
    const end = idx < picked.length - 1 ? picked[idx + 1].start : text.length;
    return {
      key: p.key,
      text: text.slice(p.contentStart, end).replace(/\s+/g, ' ').trim(),
    };
  });

  if (choices.some((c) => !c.text)) return null;

  const maxLen = Math.max(...choices.map((c) => visibleLength(c.text)));
  const layout: '4col' | '3col' | '2col' | '1col' = isTF
    ? '1col'
    : maxLen <= 18
    ? '4col'
    : maxLen <= 40
    ? '2col'
    : '1col';

  return { stem, choices, sep, layout };
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; type: 'png' | 'jpg' | 'gif' } | null {
  try {
    const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
    if (!match) return null;
    const rawMime = match[1].toLowerCase();
    const base64 = match[2];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    if (rawMime === 'jpeg' || rawMime === 'jpg') return { bytes, type: 'jpg' };
    if (rawMime === 'gif') return { bytes, type: 'gif' };
    if (rawMime === 'png') return { bytes, type: 'png' };
    return null;
  } catch {
    return null;
  }
}

async function prepareImageForDocx(
  src: string,
  requestedWidthPx: number
): Promise<{ data: Uint8Array; width: number; height: number; type: 'png' | 'jpg' | 'gif' } | null> {
  if (typeof window === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const natW = img.naturalWidth || 300;
      const natH = img.naturalHeight || 200;
      const targetW = Math.max(40, Math.min(620, Math.round(requestedWidthPx || 260)));
      const targetH = Math.max(20, Math.round((natH / natW) * targetW));

      const direct = dataUrlToBytes(src);
      if (direct) {
        resolve({ data: direct.bytes, width: targetW, height: targetH, type: direct.type });
        return;
      }

      // Rasterize SVG / WebP / other image formats to PNG via canvas
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(natW));
        canvas.height = Math.max(1, Math.round(natH));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        const pngDataUrl = canvas.toDataURL('image/png');
        const converted = dataUrlToBytes(pngDataUrl);
        if (!converted) {
          resolve(null);
          return;
        }
        resolve({ data: converted.bytes, width: targetW, height: targetH, type: 'png' });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Công thức chỉ còn ở dạng ảnh (không đọc được ra LaTeX) -> đặt cùng dòng với chữ và hạ xuống
 * để giữa ảnh ngang với giữa dòng chữ, thay vì nằm trên đường chân chữ và đội dòng lên.
 */
async function buildInlineFormulaImage(
  src: string,
  setting: ImageSetting | undefined,
  size: number
): Promise<ImageRun | null> {
  if (setting?.isIllustration !== false) return null;
  const natural = await prepareImageForDocx(src, 260);
  if (!natural) return null;
  const { width: natW, height: natH } = await measureImageSize(src);
  if (!natW || !isLikelyFormulaImage(natW, natH, src)) return null;
  // Ảnh WMF/EMF được dựng gấp đôi kích thước thật (xem convertSvgToPngDataUrl)
  const scale = Math.min(0.5, 480 / natW);
  const width = Math.max(8, Math.round(natW * scale));
  const height = Math.max(8, Math.round(natH * scale));
  const run = new ImageRun({
    data: natural.data,
    transformation: { width, height },
    type: natural.type,
  });
  const heightPt = height * 0.75;
  const middleOfText = (size / 2) * 0.3;
  const lowerHalfPt = Math.round((heightPt / 2 - middleOfText) * 2);
  if (lowerHalfPt > 0) {
    // w:position tính bằng nửa point; thư viện docx chỉ ghi dạng "-14pt" mà Word cũ không đọc
    const props = ImportedXmlComponent.fromXmlString(
      `<w:rPr><w:position w:val="-${lowerHalfPt}"/></w:rPr>`
    ) as unknown as { root: unknown[] };
    (run as unknown as { root: unknown[] }).root.unshift(props.root[0]);
  }
  return run;
}

function measureImageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = src;
  });
}

/** Chữ + công thức + ảnh công thức của một đoạn; ảnh minh họa để nơi gọi tự đặt riêng. */
async function buildInlineRuns(
  text: string,
  item: QuestionItem,
  style: Parameters<typeof createStyledTextRuns>[1]
): Promise<ParagraphChild[]> {
  const runs: ParagraphChild[] = [];
  for (const part of text.split(/(\[(?:img|image):\d+\])/gi)) {
    if (!part) continue;
    const idx = part.match(/^\[(?:img|image):(\d+)\]$/i)?.[1];
    if (idx === undefined) {
      runs.push(...createStyledTextRuns(part, style));
      continue;
    }
    const src = item.images?.[Number(idx)];
    const img = src
      ? await buildInlineFormulaImage(src, item.imageSettings?.[Number(idx)], style?.size || 24)
      : null;
    if (img) runs.push(img);
  }
  return runs;
}

function getAlignmentFromSetting(align?: ImageSetting['align']) {
  if (align === 'left') return AlignmentType.LEFT;
  if (align === 'right') return AlignmentType.RIGHT;
  return AlignmentType.CENTER;
}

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

function convertLatexExprToReadable(expr: string): string {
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

function latexToReadableUnicode(text: string): string {
  if (!text || !text.includes('$')) return text;
  return text
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, m: string) => convertLatexExprToReadable(m))
    .replace(/\$([^\$\n]+?)\$/g, (_, m: string) => convertLatexExprToReadable(m));
}

function createStyledTextRuns(
  text: string,
  options: {
    bold?: boolean;
    italics?: boolean;
    size?: number;
    color?: string;
    underline?: boolean;
    highlightBg?: string;
  } = {}
): ParagraphChild[] {
  const {
    bold = false,
    italics = false,
    size = 24,
    color = COLOR_BLACK,
    underline = false,
    highlightBg,
  } = options;

  const runs: ParagraphChild[] = [];
  let pendingBreak = false;
  const pushText = (value: string) => {
    value.split(/\r?\n/).forEach((line, idx) => {
      const needBreak = idx > 0 || pendingBreak;
      if (!line && !needBreak && value) return;
      pendingBreak = false;
      runs.push(
        new TextRun({
          text: line,
          font: FONT_NAME,
          size,
          bold,
          italics,
          color,
          underline: underline ? { type: UnderlineType.SINGLE, color } : undefined,
          shading: highlightBg
            ? { type: ShadingType.CLEAR, color: 'auto', fill: highlightBg }
            : undefined,
          break: needBreak ? 1 : undefined,
        })
      );
    });
  };

  // Công thức được ghi thành công thức gốc của Word (OMML) nằm cùng dòng với chữ
  for (const part of normalizeVietnameseText(text).split(MATH_TOKEN)) {
    if (!part) continue;
    const latex = stripMathDelimiters(part);
    const math = latex
      ? latexToDocxMath(latex, { size, bold, color, underline, shadingFill: highlightBg })
      : null;
    if (math) runs.push(math);
    else pushText(latex ? convertLatexExprToReadable(latex) : part);
  }
  if (runs.length === 0) pushText('');
  return runs;
}

function buildChoiceTextRuns(
  key: string,
  sep: '.' | ')' | '',
  text: string,
  isCorrect: boolean,
  markMode: AnswerMarkMode
): ParagraphChild[] {
  const activeMark = isCorrect && markMode !== 'none';
  const useRed = activeMark && (markMode === 'red' || markMode === 'red_underline');
  const useUnderline = activeMark && (markMode === 'underline' || markMode === 'red_underline');
  const useHighlight = activeMark && markMode === 'highlight';
  const color = useRed ? COLOR_RED : COLOR_BLACK;
  const highlightBg = useHighlight ? COLOR_HIGHLIGHT_BG : undefined;

  return [
    ...createStyledTextRuns(`${key}${sep} `, {
      bold: true,
      size: 24,
      color,
      underline: useUnderline,
      highlightBg,
    }),
    ...createStyledTextRuns(text, {
      bold: activeMark,
      size: 24,
      color,
      underline: useUnderline,
      highlightBg,
    }),
  ];
}

async function buildWordTable(
  tableCode: string,
  tableIndex: number,
  item: QuestionItem
): Promise<Table | null> {
  const rows = parseTableRows(tableCode);
  if (rows.length === 0) return null;

  const colCount = Math.max(1, ...rows.map((r) => r.length));
  const savedCols = item.tableColumnWidths?.[tableIndex];
  let colPercents: number[];

  if (savedCols && savedCols.length === colCount) {
    colPercents = savedCols;
  } else {
    const eq = Math.floor(100 / colCount);
    colPercents = Array(colCount).fill(eq);
    const rem = 100 - eq * colCount;
    if (rem > 0) colPercents[colPercents.length - 1] += rem;
  }

  const savedHeights = item.tableRowHeights?.[tableIndex] || [];
  const totalWidthTwips = 9360; // ~6.5 inches usable width on A4 with normal margins

  const docxRows: TableRow[] = [];
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const isHeader = rows.length > 1 && rIdx === 0;
    const customPx = savedHeights[rIdx] && savedHeights[rIdx] > 0 ? savedHeights[rIdx] : 0;

    const cells: TableCell[] = [];
    for (let cIdx = 0; cIdx < colCount; cIdx++) {
      const rawCell = row[cIdx] ?? '';
      const cellWidthTwips = Math.max(
        400,
        Math.round((totalWidthTwips * (colPercents[cIdx] || 100 / colCount)) / 100)
      );

      // Check inline image inside cell
      const imgMatch = rawCell.match(/\[(?:img|image):(\d+)\]/i);
      const cellChildren: Paragraph[] = [];
      const textOnly = rawCell.replace(/\[(?:img|image):\d+\]/gi, '').trim();

      if (textOnly) {
        cellChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40 },
            children: createStyledTextRuns(textOnly, {
              bold: isHeader,
              size: 22,
            }),
          })
        );
      }

      if (imgMatch && item.images) {
        const iIdx = parseInt(imgMatch[1], 10);
        const src = item.images[iIdx];
        if (src) {
          const w = item.imageSettings?.[iIdx]?.width || 110;
          const prepared = await prepareImageForDocx(src, w);
          if (prepared) {
            cellChildren.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 40 },
                children: [
                  new ImageRun({
                    data: prepared.data,
                    transformation: { width: prepared.width, height: prepared.height },
                    type: prepared.type,
                  }),
                ],
              })
            );
          }
        }
      }

      if (cellChildren.length === 0) {
        cellChildren.push(new Paragraph({ children: [] }));
      }

      cells.push(
        new TableCell({
          width: { size: cellWidthTwips, type: WidthType.DXA },
          borders: ALL_THIN_BORDERS,
          verticalAlign: VerticalAlign.CENTER,
          shading: isHeader
            ? { type: ShadingType.CLEAR, color: 'auto', fill: COLOR_HEADER_BG }
            : undefined,
          margins: { top: 60, bottom: 60, left: 80, right: 80 },
          children: cellChildren,
        })
      );
    }

    docxRows.push(
      new TableRow({
        height: customPx > 0
          ? { value: Math.round(customPx * 15), rule: HeightRule.ATLEAST }
          : undefined,
        children: cells,
      })
    );
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: colPercents.map((p) =>
      Math.max(400, Math.round((totalWidthTwips * p) / 100))
    ),
    rows: docxRows,
  });
}

async function buildImageParagraphs(
  src: string,
  setting: ImageSetting | undefined
): Promise<Paragraph[]> {
  const prepared = await prepareImageForDocx(src, setting?.width || 260);
  if (!prepared) return [];
  const alignment = getAlignmentFromSetting(setting?.align);
  const paragraphs: Paragraph[] = [
    new Paragraph({
      alignment,
      spacing: { before: 80, after: setting?.caption ? 20 : 80 },
      children: [
        new ImageRun({
          data: prepared.data,
          transformation: { width: prepared.width, height: prepared.height },
          type: prepared.type,
        }),
      ],
    }),
  ];

  if (setting?.caption) {
    paragraphs.push(
      new Paragraph({
        alignment,
        spacing: { before: 0, after: 80 },
        children: createStyledTextRuns(setting.caption, {
          italics: true,
          size: 20,
          color: COLOR_MUTED,
        }),
      })
    );
  }

  return paragraphs;
}

function buildOfficialHeaderElements(
  headerConfig: ExamHeaderConfig,
  examCodeOverride?: string
): Array<Paragraph | Table> {
  const elements: Array<Paragraph | Table> = [];
  const rawSchool = normalizeVietnameseText(
    headerConfig.schoolName || 'TRƯỜNG PHỔ THÔNG QUỐC TẾ KINH BẮC'
  ).trim();
  const schoolLines = rawSchool.includes('\n')
    ? rawSchool.split('\n').map((s) => s.trim()).filter(Boolean)
    : /TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ\s+KINH\s+BẮC/i.test(rawSchool)
    ? ['TRƯỜNG PHỔ THÔNG QUỐC TẾ', 'KINH BẮC']
    : [rawSchool];

  const effectiveCode = examCodeOverride || headerConfig.examCode || '';

  const leftChildren: Paragraph[] = schoolLines.map(
    (line) =>
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 20 },
        children: createStyledTextRuns(line.toUpperCase(), { bold: true, size: 22 }),
      })
  );
  leftChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 40 },
      children: createStyledTextRuns('——————', { size: 18 }),
    })
  );
  if (effectiveCode) {
    leftChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 40, after: 0 },
        children: [
          new TextRun({
            text: `Mã đề: ${effectiveCode}`,
            font: FONT_NAME,
            size: 22,
            bold: true,
            color: COLOR_BLACK,
          }),
        ],
      })
    );
  }

  const rightChildren: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 20 },
      children: createStyledTextRuns(
        (headerConfig.examTitle || 'ĐỀ KIỂM TRA').toUpperCase(),
        { bold: true, size: 23 }
      ),
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 20 },
      children: createStyledTextRuns(headerConfig.subjectAndGrade || '', {
        bold: true,
        italics: true,
        size: 22,
      }),
    }),
  ];

  if (headerConfig.duration) {
    rightChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 20 },
        children: [
          new TextRun({
            text: 'Thời gian làm bài: ',
            font: FONT_NAME,
            size: 21,
            italics: true,
          }),
          new TextRun({
            text: headerConfig.duration,
            font: FONT_NAME,
            size: 21,
            bold: true,
          }),
          ...(headerConfig.durationNote
            ? [
                new TextRun({
                  text: ` (${headerConfig.durationNote})`,
                  font: FONT_NAME,
                  size: 21,
                  italics: true,
                }),
              ]
            : []),
        ],
      })
    );
  }

  rightChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0 },
      children: createStyledTextRuns('——————————', { size: 18 }),
    })
  );

  elements.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      columnWidths: [4000, 5360],
      borders: ALL_NO_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 4000, type: WidthType.DXA },
              borders: ALL_NO_BORDERS,
              children: leftChildren,
            }),
            new TableCell({
              width: { size: 5360, type: WidthType.DXA },
              borders: ALL_NO_BORDERS,
              children: rightChildren,
            }),
          ],
        }),
      ],
    })
  );

  if (headerConfig.showStudentInfo) {
    elements.push(
      new Paragraph({
        spacing: { before: 120, after: 40 },
        children: createStyledTextRuns(
          'Họ và tên thí sinh: ..................................................................... Lớp: ................ SBD: ................',
          { size: 22 }
        ),
      })
    );
  }

  if (headerConfig.noteText) {
    elements.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 60, after: 80 },
        children: createStyledTextRuns(
          `Lưu ý: ${normalizeVietnameseText(headerConfig.noteText)}`,
          { bold: true, italics: true, size: 21 }
        ),
      })
    );
    elements.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 120 },
        children: createStyledTextRuns('————————————————', { size: 18, color: COLOR_MUTED }),
      })
    );
  }

  return elements;
}

function buildChoicesGrid(
  choices: Array<{ key: string; text: string }>,
  sep: '.' | ')' | '',
  layout: '4col' | '3col' | '2col' | '1col',
  correctAnswers: string[],
  markMode: AnswerMarkMode
): Array<Paragraph | Table> {
  if (layout === '1col') {
    return choices.map(
      (c) =>
        new Paragraph({
          spacing: { before: 20, after: 30 },
          indent: { left: 260 },
          children: buildChoiceTextRuns(
            c.key,
            sep,
            c.text,
            correctAnswers.includes(c.key),
            markMode
          ),
        })
    );
  }

  const colCount = layout === '4col' ? 4 : layout === '3col' ? 3 : 2;
  const colW = Math.floor(9360 / colCount);

  // Phương án ngắn: đặt cả hàng trong một đoạn văn bằng tab để A, B, C, D luôn chung một đường chân chữ,
  // kể cả khi A là phân số còn B là số thường. Ước lượng ~6,3pt mỗi ký tự cỡ 12.
  const fitsColumn = choices.every((c) => (visibleLength(c.text) + 3) * 6.3 < colW / 20 - 6);
  if (fitsColumn) {
    const paragraphs: Paragraph[] = [];
    for (let i = 0; i < choices.length; i += colCount) {
      paragraphs.push(
        new Paragraph({
          spacing: { before: 20, after: 30 },
          indent: { left: 60 },
          tabStops: Array.from({ length: colCount - 1 }, (_, k) => ({
            type: TabStopType.LEFT,
            position: 60 + colW * (k + 1),
          })),
          children: choices.slice(i, i + colCount).flatMap((c, k) => [
            ...(k > 0 ? [new TextRun({ children: [new Tab()], font: FONT_NAME, size: 24 })] : []),
            ...buildChoiceTextRuns(c.key, sep, c.text, correctAnswers.includes(c.key), markMode),
          ]),
        })
      );
    }
    return paragraphs;
  }
  const rows: TableRow[] = [];

  for (let i = 0; i < choices.length; i += colCount) {
    const slice = choices.slice(i, i + colCount);
    const cells = slice.map(
      (c) =>
        new TableCell({
          width: { size: colW, type: WidthType.DXA },
          borders: ALL_NO_BORDERS,
          margins: { top: 20, bottom: 20, left: 60, right: 60 },
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: buildChoiceTextRuns(
                c.key,
                sep,
                c.text,
                correctAnswers.includes(c.key),
                markMode
              ),
            }),
          ],
        })
    );
    while (cells.length < colCount) {
      cells.push(
        new TableCell({
          width: { size: colW, type: WidthType.DXA },
          borders: ALL_NO_BORDERS,
          children: [new Paragraph({ children: [] })],
        })
      );
    }
    rows.push(new TableRow({ children: cells }));
  }

  return [
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      columnWidths: Array(colCount).fill(colW),
      borders: ALL_NO_BORDERS,
      rows,
    }),
  ];
}

export async function buildExamDocxBlob(
  headerConfig: ExamHeaderConfig,
  questions: QuestionItem[],
  options: { examCode?: string; answerMarkMode?: AnswerMarkMode } = {}
): Promise<Blob> {
  const { examCode, answerMarkMode = 'none' } = options;
  const docChildren: Array<Paragraph | Table> = [
    ...buildOfficialHeaderElements(headerConfig, examCode),
  ];

  let qCounter = 1;

  for (const item of questions) {
    if (item.isSectionHeader) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 160, after: 60 },
          children: createStyledTextRuns(
            normalizeVietnameseText(item.rawText || 'PHẦN MỚI'),
            { bold: true, size: 25 }
          ),
        })
      );
      continue;
    }

    if (item.isQuestionCluster) {
      const segments = splitRichSegments(item.rawText || '', item.imageSettings);
      const referencedImgs = new Set<number>();
      for (const seg of segments) {
        if (seg.type === 'text') {
          docChildren.push(
            new Paragraph({
              spacing: { before: 60, after: 40 },
              children: await buildInlineRuns(seg.content.trim(), item, { italics: true, size: 23 }),
            })
          );
        } else if (seg.type === 'table') {
          const tbl = await buildWordTable(seg.content, seg.tableIndex ?? 0, item);
          if (tbl) docChildren.push(tbl);
        } else if (seg.type === 'image' && seg.imageIndex !== undefined) {
          referencedImgs.add(seg.imageIndex);
          const src = item.images?.[seg.imageIndex];
          if (src) {
            const imgs = await buildImageParagraphs(src, item.imageSettings?.[seg.imageIndex]);
            docChildren.push(...imgs);
          }
        }
      }
      if (item.images) {
        for (let i = 0; i < item.images.length; i++) {
          if (!referencedImgs.has(i) && item.images[i] && item.imageSettings?.[i]?.isIllustration !== false) {
            const imgs = await buildImageParagraphs(item.images[i], item.imageSettings?.[i]);
            docChildren.push(...imgs);
          }
        }
      }
      continue;
    }

    // Normal question
    const currentNum = qCounter++;
    const matrix =
      item.matrix ||
      deriveQuestionMatrix(item.rawText, item.choices, headerConfig.subjectAndGrade);
    const scoreVal = matrix.score !== undefined ? Number(matrix.score) : 0.25;
    const cleanBody = stripLeadingLabelAndScore(item.rawText);
    const parsedChoices = resolveChoicesForDocx(item, cleanBody, matrix.questionFormat);
    const stemRaw = parsedChoices ? parsedChoices.stem : cleanBody;
    const segments = splitRichSegments(stemRaw, item.imageSettings);
    const referencedImgs = new Set<number>();
    const correctAnswers = Array.isArray(item.correctAnswers) ? item.correctAnswers : [];

    const isDropdownPrefix = parsedChoices?.displayStyle === 'dropdown_prefix';
    const isDropdownStatements = parsedChoices?.displayStyle === 'dropdown_statements';
    const prefixAnswer = isDropdownPrefix && correctAnswers.length > 0 ? correctAnswers[0] : '';

    const prefixRuns: ParagraphChild[] = [
      ...(isDropdownPrefix
        ? [
            new TextRun({
              text:
                answerMarkMode !== 'none' && prefixAnswer
                  ? `  ${prefixAnswer}  `
                  : '______',
              font: FONT_NAME,
              size: 24,
              bold: answerMarkMode !== 'none' && Boolean(prefixAnswer),
              color:
                answerMarkMode !== 'none' && prefixAnswer ? COLOR_RED : COLOR_BLACK,
              underline:
                answerMarkMode !== 'none' && prefixAnswer
                  ? { type: UnderlineType.SINGLE, color: COLOR_RED }
                  : undefined,
            }),
            new TextRun({ text: ' ', font: FONT_NAME, size: 24 }),
          ]
        : []),
      new TextRun({
        text: `Câu ${currentNum}. `,
        font: FONT_NAME,
        size: 24,
        bold: true,
      }),
      new TextRun({
        text: `${formatScoreTag(scoreVal)} `,
        font: FONT_NAME,
        size: 23,
        bold: true,
      }),
    ];

    let prefixConsumed = false;
    for (const seg of segments) {
      if (seg.type === 'text') {
        docChildren.push(
          new Paragraph({
            spacing: { before: prefixConsumed ? 20 : 100, after: 40 },
            children: [
              ...(prefixConsumed ? [] : prefixRuns),
              ...(await buildInlineRuns(seg.content.trim(), item, { size: 24 })),
            ],
          })
        );
        prefixConsumed = true;
      } else if (seg.type === 'table') {
        if (!prefixConsumed) {
          docChildren.push(
            new Paragraph({
              spacing: { before: 100, after: 40 },
              children: prefixRuns,
            })
          );
          prefixConsumed = true;
        }
        const tbl = await buildWordTable(seg.content, seg.tableIndex ?? 0, item);
        if (tbl) docChildren.push(tbl);
      } else if (seg.type === 'image' && seg.imageIndex !== undefined) {
        if (!prefixConsumed) {
          docChildren.push(
            new Paragraph({
              spacing: { before: 100, after: 40 },
              children: prefixRuns,
            })
          );
          prefixConsumed = true;
        }
        referencedImgs.add(seg.imageIndex);
        const src = item.images?.[seg.imageIndex];
        if (src) {
          const imgs = await buildImageParagraphs(src, item.imageSettings?.[seg.imageIndex]);
          docChildren.push(...imgs);
        }
      }
    }

    if (!prefixConsumed) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 100, after: 40 },
          children: prefixRuns,
        })
      );
    }

    // Unreferenced images fallback
    if (item.images) {
      for (let i = 0; i < item.images.length; i++) {
        if (!referencedImgs.has(i) && item.images[i] && item.imageSettings?.[i]?.isIllustration !== false) {
          const imgs = await buildImageParagraphs(item.images[i], item.imageSettings?.[i]);
          docChildren.push(...imgs);
        }
      }
    }

    if (parsedChoices && isDropdownStatements) {
      for (const c of parsedChoices.choices) {
        const stmtAns =
          item.statementAnswers?.[c.key] ||
          (correctAnswers.includes(c.key) ? 'Đ' : '');
        const showMarked = answerMarkMode !== 'none' && Boolean(stmtAns);
        docChildren.push(
          new Paragraph({
            spacing: { before: 20, after: 25 },
            indent: { left: 160 },
            children: [
              new TextRun({
                text: showMarked ? `  ${stmtAns}  ` : '______',
                font: FONT_NAME,
                size: 24,
                bold: showMarked,
                color: showMarked ? COLOR_RED : COLOR_BLACK,
                underline: showMarked
                  ? { type: UnderlineType.SINGLE, color: COLOR_RED }
                  : undefined,
              }),
              new TextRun({
                text: ` ${c.key}) `,
                font: FONT_NAME,
                size: 24,
                bold: true,
              }),
              ...createStyledTextRuns(c.text, { size: 24 }),
            ],
          })
        );
      }
    } else if (parsedChoices && !isDropdownPrefix) {
      docChildren.push(
        ...buildChoicesGrid(
          parsedChoices.choices,
          parsedChoices.sep,
          parsedChoices.layout,
          correctAnswers,
          answerMarkMode
        )
      );
    }
  }

  docChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 240, after: 80 },
      children: createStyledTextRuns('---------- HẾT ----------', {
        bold: true,
        size: 22,
        color: COLOR_MUTED,
      }),
    })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720,
              right: 850,
              bottom: 720,
              left: 950,
            },
          },
        },
        children: docChildren,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function buildSummaryAnswerKeyDocxBlob(
  headerConfig: ExamHeaderConfig,
  variants: ShuffledExamVariant[]
): Promise<Blob> {
  const maxRows = Math.max(0, ...variants.map((v) => v.answerKey.length));
  const colCount = 1 + variants.length;
  const totalW = 9360;
  const firstColW = 1200;
  const otherColW = Math.floor((totalW - firstColW) / Math.max(1, variants.length));

  const headerRow = new TableRow({
    children: [
      new TableCell({
        width: { size: firstColW, type: WidthType.DXA },
        borders: ALL_THIN_BORDERS,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLOR_HEADER_BG },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: createStyledTextRuns('Câu', { bold: true, size: 22 }),
          }),
        ],
      }),
      ...variants.map(
        (v) =>
          new TableCell({
            width: { size: otherColW, type: WidthType.DXA },
            borders: ALL_THIN_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLOR_HEADER_BG },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: createStyledTextRuns(`Mã đề ${v.code}`, { bold: true, size: 22 }),
              }),
            ],
          })
      ),
    ],
  });

  const bodyRows: TableRow[] = [];
  for (let r = 0; r < maxRows; r++) {
    const label = variants[0]?.answerKey[r]?.number || `Câu ${r + 1}`;
    bodyRows.push(
      new TableRow({
        children: [
          new TableCell({
            width: { size: firstColW, type: WidthType.DXA },
            borders: ALL_THIN_BORDERS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: createStyledTextRuns(label, { bold: true, size: 22 }),
              }),
            ],
          }),
          ...variants.map((v) => {
            const entry = v.answerKey[r];
            const ansText =
              entry && entry.answers.length > 0 ? entry.answers.join(', ') : '—';
            return new TableCell({
              width: { size: otherColW, type: WidthType.DXA },
              borders: ALL_THIN_BORDERS,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: createStyledTextRuns(ansText, {
                    bold: ansText !== '—',
                    size: 22,
                    color: ansText !== '—' ? COLOR_RED : COLOR_MUTED,
                  }),
                }),
              ],
            });
          }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 850, bottom: 720, left: 950 },
          },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 40 },
            children: createStyledTextRuns('BẢNG ĐÁP ÁN TỔNG HỢP CÁC MÃ ĐỀ', {
              bold: true,
              size: 26,
            }),
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 160 },
            children: createStyledTextRuns(
              `${headerConfig.examTitle || ''} — ${headerConfig.subjectAndGrade || ''}`.trim(),
              { italics: true, size: 22 }
            ),
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            columnWidths: [firstColW, ...Array(colCount - 1).fill(otherColW)],
            rows: [headerRow, ...bodyRows],
          }),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

function slugFileName(input: string): string {
  return (input || 'de_kiem_tra')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
    .slice(0, 48);
}

export async function downloadSingleExamDocx(
  headerConfig: ExamHeaderConfig,
  questions: QuestionItem[],
  options: { examCode?: string; answerMarkMode?: AnswerMarkMode } = {}
): Promise<void> {
  const blob = await buildExamDocxBlob(headerConfig, questions, options);
  const base = slugFileName(headerConfig.subjectAndGrade || headerConfig.examTitle || 'de_thi');
  const codePart = options.examCode ? `_ma_${options.examCode}` : '';
  const suffix =
    options.answerMarkMode && options.answerMarkMode !== 'none' ? '_dap_an' : '';
  saveAs(blob, `${base}${codePart}${suffix}.docx`);
}

export async function downloadShuffledExamsZip(
  headerConfig: ExamHeaderConfig,
  variants: ShuffledExamVariant[],
  answerMarkMode: AnswerMarkMode = 'red_underline'
): Promise<void> {
  const zip = new JSZip();
  const base = slugFileName(headerConfig.subjectAndGrade || headerConfig.examTitle || 'de_thi');
  const effectiveMarkMode: AnswerMarkMode =
    answerMarkMode === 'none' ? 'red_underline' : answerMarkMode;

  const studentFolder = zip.folder('De_Hoc_Sinh');
  const answerFolder = zip.folder('De_Kem_Dap_An');

  for (const variant of variants) {
    const cleanBlob = await buildExamDocxBlob(headerConfig, variant.questions, {
      examCode: variant.code,
      answerMarkMode: 'none',
    });
    studentFolder?.file(`Ma_de_${variant.code}.docx`, cleanBlob);

    const markedBlob = await buildExamDocxBlob(headerConfig, variant.questions, {
      examCode: variant.code,
      answerMarkMode: effectiveMarkMode,
    });
    answerFolder?.file(`Ma_de_${variant.code}_Dap_an.docx`, markedBlob);
  }

  const keyBlob = await buildSummaryAnswerKeyDocxBlob(headerConfig, variants);
  zip.file('Bang_Dap_An_Tong_Hop.docx', keyBlob);

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `${base}_${variants.length}_ma_de_tron.zip`);
}

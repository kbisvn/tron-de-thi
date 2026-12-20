import { QuestionItem, QuestionMatrixData } from '../types';
import { normalizeVietnameseText } from './vietnameseNormalizer';
import { latexToReadableUnicode } from './math/readable';

export type ColumnLayout = '4col' | '3col' | '2col' | '1col';

/** Thẻ ảnh trong nội dung câu hỏi */
export const IMAGE_TOKEN = /\[(?:img|image):(\d+)\]/gi;

export function imageIndicesIn(...texts: string[]): Set<number> {
  const found = new Set<number>();
  for (const t of texts) for (const m of (t || '').matchAll(IMAGE_TOKEN)) found.add(Number(m[1]));
  return found;
}

/**
 * Strip leading "Câu 1.", "Bài 2:", and inline "(2,0 điểm)" prefixes for clean display
 * because we render canonical Câu X. [Level] (score) explicitly.
 */
export function stripLeadingLabelAndScore(raw: string): string {
  let text = normalizeVietnameseText(raw || '').trim();
  // Remove leading Câu/Bài/Question number prefix
  text = text.replace(
    /^(?:Câu|Bài|Question|Câu\s+hỏi)\s*\d+\s*[:.)\-–]?\s*/i,
    ''
  );
  // Remove leading score tag if right at start, e.g. "(2,0 điểm)" or "(0.25đ)"
  text = text.replace(
    /^\(\s*[0-9]+(?:[.,][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)\s*[:.\-]?\s*/i,
    ''
  );
  return text.trim();
}

export type ChoiceDisplayStyle = 'buttons' | 'dropdown_prefix' | 'dropdown_statements';

export interface ParsedMcQuestion {
  stem: string;
  choices: Array<{ key: string; text: string }>;
  layout: ColumnLayout;
  source?: 'normalized' | 'parsed';
  displayStyle: ChoiceDisplayStyle;
}

function resolveChoiceDisplayStyle(
  item: QuestionItem,
  choices: Array<{ key: string; text: string }>,
  format: QuestionMatrixData['questionFormat']
): ChoiceDisplayStyle {
  if (
    item.choiceDisplay === 'buttons' ||
    item.choiceDisplay === 'dropdown_prefix' ||
    item.choiceDisplay === 'dropdown_statements'
  ) {
    return item.choiceDisplay;
  }
  const isBoolDS =
    choices.length === 2 &&
    choices.every((c) => {
      const k = String(c.key || '').trim();
      return k === 'Đ' || k === 'S';
    });
  if (isBoolDS) return 'dropdown_prefix';

  const isTfStatements =
    format === 'Đúng/Sai' &&
    choices.length >= 2 &&
    choices.every((c) => /^[a-h]$/i.test(String(c.key || '').trim()));
  if (isTfStatements) return 'dropdown_statements';

  const isImageMatching =
    choices.length >= 2 &&
    choices.every((c) => /^Hình\s+[A-Z0-9]+$/i.test(String(c.text || '').trim()));
  if (isImageMatching || choices.length >= 5) return 'dropdown_prefix';

  return 'buttons';
}

function maskTablesForChoiceScan(text: string): string {
  return text
    .replace(/\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/gi, (m) => ' '.repeat(m.length))
    .replace(/<table[\s\S]*?<\/table>/gi, (m) => ' '.repeat(m.length));
}

export interface RichSegment {
  type: 'text' | 'table' | 'image';
  content: string;
  tableIndex?: number;
  imageIndex?: number;
}

export function splitBlockRichSegments(raw: string): RichSegment[] {
  if (!raw) return [];
  const pattern =
    /(\\begin\{tabular\}[\s\S]*?\\end\{tabular\}|<table[\s\S]*?<\/table>|\[(?:img|image):(\d+)\])/gi;
  const segments: RichSegment[] = [];
  let lastIdx = 0;
  let tableIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(raw)) !== null) {
    if (m.index > lastIdx) {
      const chunk = raw.slice(lastIdx, m.index);
      if (chunk.trim()) {
        segments.push({ type: 'text', content: chunk });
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
        tableIndex: tableIdx++,
      });
    }
    lastIdx = m.index + token.length;
  }

  if (lastIdx < raw.length) {
    const rest = raw.slice(lastIdx);
    if (rest.trim()) {
      segments.push({ type: 'text', content: rest });
    }
  }
  return segments;
}

/** Số ký tự nhìn thấy khi in: công thức LaTeX dài hơn nhiều so với lúc hiển thị, ảnh tính như một đoạn vừa. */
export function visibleLength(text: string): number {
  return latexToReadableUnicode(text.replace(IMAGE_TOKEN, 'x'.repeat(24))).length;
}

function computeChoiceLayout(
  choices: Array<{ key: string; text: string }>,
  isTrueFalseStatements: boolean
): ColumnLayout {
  if (isTrueFalseStatements) return '1col';
  const count = choices.length;
  const maxLen = Math.max(...choices.map((c) => visibleLength(c.text)));
  if (count === 2) return maxLen <= 40 ? '2col' : '1col';
  if (count === 3) return maxLen <= 24 ? '3col' : '1col';
  if (count === 4) return maxLen <= 18 ? '4col' : maxLen <= 42 ? '2col' : '1col';
  if (count >= 5) return maxLen <= 16 ? '4col' : maxLen <= 28 ? '3col' : '2col';
  return '1col';
}

export type RowLayout = '1_row' | '2_rows' | '4_rows';

/** Câu trắc nghiệm 3 hoặc 4 phương án A, B, C, D mới cho chọn số dòng. */
export function canChooseRows(view: ParsedMcQuestion | null): view is ParsedMcQuestion {
  return (
    !!view &&
    view.displayStyle === 'buttons' &&
    (view.choices.length === 4 || view.choices.length === 3) &&
    view.choices.every((c, i) => c.key.toUpperCase() === 'ABCD'[i])
  );
}

export const columnCount = (layout: ColumnLayout) => Number(layout[0]);

/** Số dòng đang dùng (kể cả khi tự động) để tô sáng đúng nút */
export function currentRows(view: ParsedMcQuestion): RowLayout {
  const rows = Math.ceil(view.choices.length / columnCount(view.layout));
  return rows <= 1 ? '1_row' : rows === 2 ? '2_rows' : '4_rows';
}

/** Lựa chọn của người dùng được ưu tiên hơn cách chia tự động */
function applyRowChoice(view: ParsedMcQuestion | null, item: QuestionItem): ParsedMcQuestion | null {
  if (!canChooseRows(view) || !item.choiceLayout || item.choiceLayout === 'auto') return view;
  const n = view.choices.length;
  const cols = item.choiceLayout === '1_row' ? n : item.choiceLayout === '2_rows' ? 2 : 1;
  return { ...view, layout: `${cols}col` as ColumnLayout };
}

export function getChoiceKeySeparator(key: string, format: QuestionMatrixData['questionFormat']): string {
  if (format === 'Đúng/Sai' && /^[a-d]$/.test(key)) return ')';
  if (key === 'Đ' || key === 'S') return '';
  return '.';
}

export function parseMultipleChoiceDisplay(text: string): ParsedMcQuestion | null {
  if (!text) return null;

  const masked = maskTablesForChoiceScan(text);

  // Try strict punctuation first (A., A), A:) for 4-choice then 3-choice,
  // then space-separated letters without punctuation (e.g. "A 买两个   B 买三个   C 少买一点儿").
  const patterns: Array<{ regex: RegExp; expectedSets: string[][] }> = [
    {
      regex: /(?:^|\s|\n)([ABCD])[.):]\s+/g,
      expectedSets: [
        ['A', 'B', 'C', 'D'],
        ['A', 'B', 'C'],
      ],
    },
    {
      regex: /(?:^|\s{2,}|\t|\n)([ABC])\s+(?=[^\s:])/g,
      expectedSets: [['A', 'B', 'C']],
    },
  ];

  for (const { regex, expectedSets } of patterns) {
    regex.lastIndex = 0;
    const matches: Array<{ key: string; start: number; contentStart: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(masked)) !== null) {
      matches.push({
        key: m[1],
        start: m.index,
        contentStart: m.index + m[0].length,
      });
    }
    const firstAIdx = matches.findIndex((x) => x.key === 'A');
    if (firstAIdx < 0) continue;
    const candidate = matches.slice(firstAIdx);

    for (const expected of expectedSets) {
      const picked: Array<{ key: string; start: number; contentStart: number }> = [];
      let ok = true;
      for (const key of expected) {
        const found = candidate.find(
          (c) =>
            c.key === key &&
            (picked.length === 0 || c.start > picked[picked.length - 1].start)
        );
        if (!found) {
          ok = false;
          break;
        }
        picked.push(found);
      }
      if (!ok) continue;

      let stem = text.slice(0, picked[0].start).trim();
      const choices = picked.map((p, idx) => {
        const end = idx < picked.length - 1 ? picked[idx + 1].start : text.length;
        return {
          key: p.key,
          text: text.slice(p.contentStart, end).replace(/\s+/g, ' ').trim(),
        };
      });
      // Hình đặt dưới dòng phương án là hình của cả câu, không phải của riêng phương án cuối
      const last = choices[choices.length - 1];
      const trailing = last.text.match(/^([\s\S]*?\S)((?:\s*\[(?:img|image):\d+\])+)$/i);
      if (trailing && !/\[(?:img|image):\d+\]$/i.test(trailing[1]) && choices.slice(0, -1).every((c) => imageIndicesIn(c.text).size === 0)) {
        last.text = trailing[1];
        stem = `${stem}\n${trailing[2].trim().replace(/\]\s*\[/g, ']\n[')}`.trim();
      }
      if (choices.some((c) => c.text.length === 0)) continue;

      return {
        stem,
        choices,
        layout: computeChoiceLayout(choices, false),
        source: 'parsed',
        displayStyle: 'buttons',
      };
    }
  }

  return null;
}

/** Phần dẫn + phương án của một câu. Màn hình, Word và di chuyển ảnh đều dùng hàm này nên luôn khớp nhau. */
export function resolveChoicesForDisplay(
  item: QuestionItem,
  cleanBody: string,
  format: QuestionMatrixData['questionFormat']
): ParsedMcQuestion | null {
  return applyRowChoice(resolveChoices(item, cleanBody, format), item);
}

function resolveChoices(
  item: QuestionItem,
  cleanBody: string,
  format: QuestionMatrixData['questionFormat']
): ParsedMcQuestion | null {
  if (Array.isArray(item.choices) && item.choices.length >= 2) {
    const validChoices = item.choices.filter(
      (c) => c && String(c.key || '').trim()
    );
    if (validChoices.length >= 2) {
      const normalizedChoices = validChoices.map((c) => ({
        key: String(c.key).trim(),
        text: String(c.text || '').trim(),
      }));
      const isTfStatements =
        format === 'Đúng/Sai' && normalizedChoices.every((c) => /^[a-h]$/i.test(c.key));
      const stem =
        item.cleanedQuestionText !== undefined
          ? stripLeadingLabelAndScore(item.cleanedQuestionText)
          : cleanBody;
      return {
        stem,
        choices: normalizedChoices,
        layout: computeChoiceLayout(normalizedChoices, isTfStatements),
        source: 'normalized',
        displayStyle: resolveChoiceDisplayStyle(item, normalizedChoices, format),
      };
    }
  }

  if (format === 'Trắc nghiệm') {
    const parsed = parseMultipleChoiceDisplay(cleanBody);
    if (parsed) {
      return {
        ...parsed,
        displayStyle: resolveChoiceDisplayStyle(item, parsed.choices, format),
      };
    }
    return null;
  }
  if (format === 'Đúng/Sai') {
    const parsed = parseTrueFalseDisplay(cleanBody);
    if (parsed) {
      return {
        ...parsed,
        displayStyle: resolveChoiceDisplayStyle(item, parsed.choices, format),
      };
    }
    return null;
  }
  return null;
}

function parseTrueFalseDisplay(text: string): ParsedMcQuestion | null {
  if (!text) return null;
  const masked = maskTablesForChoiceScan(text);
  const pattern = /(?:^|\s|\n)([abcd])\)\s+/g;
  const matches: Array<{ key: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(masked)) !== null) {
    matches.push({
      key: m[1],
      start: m.index,
      contentStart: m.index + m[0].length,
    });
  }
  const firstAIdx = matches.findIndex((x) => x.key === 'a');
  if (firstAIdx < 0) return null;
  const candidate = matches.slice(firstAIdx);
  const expected = ['a', 'b', 'c', 'd'];
  const picked: Array<{ key: string; start: number; contentStart: number }> = [];
  for (const key of expected) {
    const found = candidate.find(
      (c) => c.key === key && (picked.length === 0 || c.start > picked[picked.length - 1].start)
    );
    if (!found) return null;
    picked.push(found);
  }
  const stem = text.slice(0, picked[0].start).trim();
  const choices = picked.map((p, idx) => {
    const end = idx < picked.length - 1 ? picked[idx + 1].start : text.length;
    return {
      key: p.key,
      text: text.slice(p.contentStart, end).replace(/\s+/g, ' ').trim(),
    };
  });
  if (choices.some((c) => c.text.length === 0)) return null;
  return { stem, choices, layout: '1col', displayStyle: 'dropdown_statements' };
}

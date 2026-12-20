import { QuestionItem } from '../types';
import { deriveQuestionMatrix } from './matrixHelper';
import {
  IMAGE_TOKEN,
  ParsedMcQuestion,
  resolveChoicesForDisplay,
  splitBlockRichSegments,
  stripLeadingLabelAndScore,
} from './questionView';

/**
 * Di chuyển hình ảnh trong đề. Vị trí của ảnh là vị trí thẻ [img:n] trong nội dung câu, nên màn hình,
 * tệp Word và các mã đề trộn đều theo cùng một chỗ.
 */
export type ImageTarget =
  | { itemId: string; slot: number } // sau dòng thứ `slot` của phần dẫn (0 = trước dòng đầu)
  | { itemId: string; choiceKey: string }; // trong phương án A/B/C/D

const MARK = '\uE010';
const tokenOf = (n: number) => `[img:${n}]`;
const isToken = (text: string, n: number) => text.replace('image:', 'img:').toLowerCase() === tokenOf(n);

/** Các đơn vị (dòng chữ, bảng, ảnh) của phần dẫn và vị trí kết thúc của chúng */
export function contentUnits(text: string): Array<{ content: string; end: number }> {
  const units: Array<{ content: string; end: number }> = [];
  let pos = 0;
  for (const seg of splitBlockRichSegments(text)) {
    const start = text.indexOf(seg.content, pos);
    pos = start + seg.content.length;
    if (seg.type !== 'text') {
      units.push({ content: seg.content, end: pos });
      continue;
    }
    let offset = start;
    for (const line of seg.content.split('\n')) {
      if (line.trim()) units.push({ content: line, end: offset + line.trimEnd().length });
      offset += line.length + 1;
    }
  }
  return units;
}

function viewOf(item: QuestionItem): { stem: string; mc: ParsedMcQuestion | null } {
  if (item.isQuestionCluster || item.isSectionHeader) return { stem: item.rawText || '', mc: null };
  const body = stripLeadingLabelAndScore(item.rawText);
  const format = (item.matrix || deriveQuestionMatrix(item.rawText, item.choices, '')).questionFormat;
  const mc = resolveChoicesForDisplay(item, body, format);
  return { stem: mc ? mc.stem : body, mc };
}

const tidy = (s: string) =>
  s.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Ghi lại phần dẫn + phương án, giữ rawText khớp để sửa văn bản hay gửi AI sau này vẫn đúng chỗ */
function writeBack(
  item: QuestionItem,
  stem: string,
  mc: ParsedMcQuestion | null,
  choices: Array<{ key: string; text: string }>
): QuestionItem {
  if (!mc) return { ...item, rawText: stem };
  const lettered = mc.choices.every((c) => /^[A-Za-z]$/.test(c.key)) && mc.displayStyle !== 'dropdown_prefix';
  const sep = mc.choices.every((c) => /^[a-z]$/.test(c.key)) ? ')' : '.';
  // Phương án lấy từ danh sách dùng chung không nằm trong rawText: giữ chữ gốc, chỉ xếp lại thẻ ảnh
  const keptRaw = () =>
    [tidy(item.rawText.replace(IMAGE_TOKEN, ' ')), ...Array.from(stem.matchAll(IMAGE_TOKEN), (m) => m[0])].join('\n');
  return {
    ...item,
    cleanedQuestionText: stem,
    choices,
    choiceDisplay: item.choiceDisplay || mc.displayStyle,
    rawText: lettered ? `${stem}\n${choices.map((c) => `${c.key}${sep} ${c.text}`).join('\n')}`.trim() : keptRaw(),
  };
}

function removeToken(text: string, n: number): string {
  const alone = new RegExp(`\\n[ \\t]*\\[(?:img|image):${n}\\][ \\t]*(?=\\n|$)`, 'gi'); // thẻ đứng riêng một dòng: bỏ cả dòng
  return text.replace(alone, '').replace(IMAGE_TOKEN, (m) => (isToken(m, n) ? ' ' : m));
}

/** Bỏ ảnh thứ n khỏi mảng images và đánh số lại mọi thẻ [img:k] phía sau */
function dropImage(item: QuestionItem, n: number): QuestionItem {
  const shift = (t: string) => t.replace(IMAGE_TOKEN, (m, k) => (Number(k) > n ? tokenOf(Number(k) - 1) : m));
  const settings: NonNullable<QuestionItem['imageSettings']> = {};
  for (const [k, v] of Object.entries(item.imageSettings || {})) {
    const i = Number(k);
    if (i !== n) settings[i > n ? i - 1 : i] = v;
  }
  return {
    ...item,
    rawText: shift(item.rawText),
    cleanedQuestionText: item.cleanedQuestionText === undefined ? undefined : shift(item.cleanedQuestionText),
    choices: item.choices?.map((c) => ({ ...c, text: shift(c.text) })),
    images: (item.images || []).filter((_, i) => i !== n),
    imageSettings: settings,
  };
}

function place(item: QuestionItem, target: ImageTarget, n: number, alreadyHere: boolean): QuestionItem {
  const { stem, mc } = viewOf(item);
  let text = stem;
  let choices = mc ? mc.choices.map((c) => ({ ...c })) : [];

  if ('slot' in target) {
    const units = contentUnits(stem);
    const slot = Math.max(0, Math.min(units.length, target.slot));
    const at = slot === 0 ? 0 : units[slot - 1].end;
    text = stem.slice(0, at) + MARK + stem.slice(at);
  }
  // Đánh dấu chỗ mới trước rồi mới xóa thẻ cũ, nên vị trí không bị trôi
  if (alreadyHere) {
    text = removeToken(text, n);
    choices = choices.map((c) => ({ ...c, text: removeToken(c.text, n).replace(/\s+/g, ' ').trim() }));
  }
  if ('choiceKey' in target) {
    choices = choices.map((c) =>
      c.key === target.choiceKey ? { ...c, text: `${c.text} ${tokenOf(n)}`.trim() } : c
    );
  }
  text = tidy(text.replace(new RegExp(`\\s*${MARK}\\s*`), `\n${tokenOf(n)}\n`));
  return writeBack(item, text, mc, choices);
}

export function moveImage(
  questions: QuestionItem[],
  sourceId: string,
  imageIndex: number,
  target: ImageTarget
): QuestionItem[] {
  const source = questions.find((q) => q.id === sourceId);
  const dest = questions.find((q) => q.id === target.itemId);
  const src = source?.images?.[imageIndex];
  if (!source || !dest || !src || dest.isSectionHeader) return questions;
  if ('choiceKey' in target && !viewOf(dest).mc?.choices.some((c) => c.key === target.choiceKey)) return questions;

  if (source.id === dest.id) {
    return questions.map((q) => (q.id === source.id ? place(q, target, imageIndex, true) : q));
  }

  const { stem, mc } = viewOf(source);
  const cleaned = writeBack(
    source,
    tidy(removeToken(stem, imageIndex)),
    mc,
    (mc?.choices || []).map((c) => ({ ...c, text: removeToken(c.text, imageIndex).replace(/\s+/g, ' ').trim() }))
  );
  const nextIndex = dest.images?.length || 0;
  const received: QuestionItem = {
    ...dest,
    images: [...(dest.images || []), src],
    imageSettings: {
      ...dest.imageSettings,
      ...(source.imageSettings?.[imageIndex] ? { [nextIndex]: source.imageSettings[imageIndex] } : {}),
    },
  };
  return questions.map((q) =>
    q.id === source.id ? dropImage(cleaned, imageIndex) : q.id === dest.id ? place(received, target, nextIndex, false) : q
  );
}

/** Vị trí kế trên/kế dưới, đi tiếp sang câu liền kề khi hết câu. null = đã ở đầu/cuối đề. */
export function adjacentTarget(
  questions: QuestionItem[],
  itemId: string,
  imageIndex: number,
  direction: 'up' | 'down'
): ImageTarget | null {
  const at = questions.findIndex((q) => q.id === itemId);
  if (at < 0) return null;
  const { stem, mc } = viewOf(questions[at]);
  const units = contentUnits(stem);
  const self = units.findIndex((u) => isToken(u.content.trim(), imageIndex));
  const before = self < 0 ? units.length : self; // ảnh chưa gắn thẻ đang hiện ở cuối phần dẫn

  const inChoice = mc?.choices.some((c) => (c.text.match(IMAGE_TOKEN) || []).some((t) => isToken(t, imageIndex)));
  if (inChoice && direction === 'up') return { itemId, slot: units.length };

  // Với câu hỏi, không đặt ảnh chen giữa "Câu 1." và dòng đầu tiên
  const first = (q: QuestionItem, count: number) => (q.isQuestionCluster || count === 0 ? 0 : 1);

  if (direction === 'up' && before - 1 >= first(questions[at], units.length - (self < 0 ? 0 : 1))) {
    return { itemId, slot: before - 1 };
  }
  // `slot` đếm cả thẻ của chính ảnh, nên xuống một bậc là cộng 2
  if (direction === 'down' && self >= 0 && before + 1 < units.length) return { itemId, slot: before + 2 };

  for (let i = at + (direction === 'up' ? -1 : 1); i >= 0 && i < questions.length; i += direction === 'up' ? -1 : 1) {
    const q = questions[i];
    if (q.isSectionHeader) continue;
    const count = contentUnits(viewOf(q).stem).length;
    return { itemId: q.id, slot: direction === 'up' ? count : first(q, count) };
  }
  return null;
}

export function imageDestinations(
  questions: QuestionItem[],
  itemId: string
): Array<{ label: string; target: ImageTarget }> {
  const out: Array<{ label: string; target: ImageTarget }> = [];
  const own = questions.find((q) => q.id === itemId);
  const mc = own ? viewOf(own).mc : null;
  if (mc && mc.displayStyle !== 'dropdown_prefix') {
    mc.choices.forEach((c) => out.push({ label: `Phương án ${c.key} của câu này`, target: { itemId, choiceKey: c.key } }));
  }
  let n = 0;
  let cluster = 0;
  for (const q of questions) {
    if (q.isSectionHeader) continue;
    const label = q.isQuestionCluster ? `Ngữ liệu chùm ${++cluster}` : `Câu ${++n}`;
    if (q.id === itemId) continue;
    out.push({ label, target: { itemId: q.id, slot: contentUnits(viewOf(q).stem).length } });
  }
  return out;
}

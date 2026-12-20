import { QuestionItem, QuestionMatrixData } from '../types';
import { deriveQuestionMatrix } from './matrixHelper';

export type AnswerMarkMode = 'none' | 'red' | 'underline' | 'red_underline' | 'highlight';

export interface ShuffledAnswerEntry {
  number: string;
  format: QuestionMatrixData['questionFormat'];
  answers: string[];
  originalNumber?: string;
}

export interface ShuffledExamVariant {
  code: string;
  questions: QuestionItem[];
  answerKey: ShuffledAnswerEntry[];
}

export interface ShuffleExamOptions {
  variantCount: 2 | 4;
  startCode: number;
  shuffleChoices: boolean;
  keepFirstOriginal?: boolean;
  subjectAndGrade?: string;
}

export interface ShuffleLockSummary {
  totalSections: number;
  lockedSections: number;
  totalClusters: number;
  lockedClusters: number;
  shuffleableQuestions: number;
  lockedQuestions: number;
}

const CHOICE_TRAP_REGEX =
  /tất\s+cả.*?(?:đáp\s+án|phương\s+án|câu|ý|phát\s+biểu)|cả\s+[abcd]\s*(?:,|và)\s*[abcd]|không\s+có\s+đáp\s+án|đáp\s+án\s+trên|phương\s+án\s+trên|tất\s+cả\s+đều\s+(?:đúng|sai)|cả\s+ba\s+(?:đáp\s+án|phương\s+án|ý)|cả\s+hai\s+(?:đáp\s+án|phương\s+án|ý)/i;

function isObjectiveFormat(format: QuestionMatrixData['questionFormat']): boolean {
  return format === 'Trắc nghiệm' || format === 'Đúng/Sai';
}

function getFormatOf(item: QuestionItem, subjectAndGrade?: string): QuestionMatrixData['questionFormat'] {
  if (item.matrix?.questionFormat) return item.matrix.questionFormat;
  return deriveQuestionMatrix(item.rawText, item.choices, subjectAndGrade).questionFormat;
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

function cloneQuestionItem(item: QuestionItem): QuestionItem {
  return {
    ...item,
    matrix: item.matrix ? { ...item.matrix } : undefined,
    images: item.images ? [...item.images] : undefined,
    imageSettings: item.imageSettings
      ? Object.fromEntries(
          Object.entries(item.imageSettings).map(([k, v]) => [Number(k), { ...v }])
        )
      : undefined,
    choices: item.choices ? item.choices.map((c) => ({ ...c })) : undefined,
    tableColumnWidths: item.tableColumnWidths
      ? Object.fromEntries(
          Object.entries(item.tableColumnWidths).map(([k, v]) => [Number(k), [...v]])
        )
      : undefined,
    tableRowHeights: item.tableRowHeights
      ? Object.fromEntries(
          Object.entries(item.tableRowHeights).map(([k, v]) => [Number(k), [...v]])
        )
      : undefined,
    correctAnswers: item.correctAnswers ? [...item.correctAnswers] : undefined,
  };
}

/**
 * Replace tables (\begin{tabular}...\end{tabular} or <table>...</table>) with same-length placeholders
 * so A. / B. / C. / D. parsing never triggers on content inside tables.
 */
function maskTables(text: string): string {
  return text
    .replace(/\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/gi, (m) => ' '.repeat(m.length))
    .replace(/<table[\s\S]*?<\/table>/gi, (m) => ' '.repeat(m.length));
}

interface ParsedFourChoices {
  stemPrefix: string;
  choices: Array<{ originalKey: string; text: string }>;
  separator: '.' | ')';
  keys: string[];
}

function parseShuffleableChoices(
  rawText: string,
  format: QuestionMatrixData['questionFormat']
): ParsedFourChoices | null {
  if (format !== 'Trắc nghiệm' || !rawText) return null;

  const masked = maskTables(rawText);
  const pattern = /(?:^|\s|\n)([ABCD])\.\s+/g;
  const matches: Array<{ key: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(masked)) !== null) {
    matches.push({
      key: m[1],
      start: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  const firstAIdx = matches.findIndex((x) => x.key === 'A');
  if (firstAIdx < 0) return null;

  const candidate = matches.slice(firstAIdx);
  const keys = ['A', 'B', 'C', 'D'];
  const picked: Array<{ key: string; start: number; contentStart: number }> = [];
  for (const key of keys) {
    const found = candidate.find(
      (c) => c.key === key && (picked.length === 0 || c.start > picked[picked.length - 1].start)
    );
    if (!found) return null;
    picked.push(found);
  }

  // Only allow clean A/B/C/D at the end of the question without trailing tables
  const tailSlice = rawText.slice(picked[0].start);
  if (/\\begin\{tabular\}|<table/i.test(tailSlice)) {
    return null;
  }

  const stemPrefix = rawText.slice(0, picked[0].start).trimEnd();
  const choices = picked.map((p, idx) => {
    const end = idx < picked.length - 1 ? picked[idx + 1].start : rawText.length;
    return {
      originalKey: p.key,
      text: rawText.slice(p.contentStart, end).replace(/\s+/g, ' ').trim(),
    };
  });

  if (choices.some((c) => !c.text)) return null;
  if (choices.some((c) => CHOICE_TRAP_REGEX.test(c.text))) return null;

  return {
    stemPrefix,
    choices,
    separator: '.',
    keys,
  };
}

function shuffleItemChoices(item: QuestionItem, subjectAndGrade?: string): QuestionItem {
  const format = getFormatOf(item, subjectAndGrade);

  // Support normalized item.choices (3 or 4 standard letter choices, excluding matching/word-bank/Đ-S)
  if (
    format === 'Trắc nghiệm' &&
    Array.isArray(item.choices) &&
    (item.choices.length === 3 || item.choices.length === 4)
  ) {
    const keys = item.choices.map((c) => String(c.key || '').trim());
    const expected = item.choices.length === 3 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
    const isStandardKeys = expected.every((k, idx) => keys[idx] === k);
    const isImageMatching = item.choices.every((c) => /^Hình\s+[A-Z]$/i.test(c.text.trim()));
    const hasTrap = item.choices.some((c) => CHOICE_TRAP_REGEX.test(c.text));

    if (isStandardKeys && !isImageMatching && !hasTrap) {
      const indices = item.choices.map((_, idx) => idx);
      let perm = fisherYatesShuffle(indices);
      for (let tries = 0; tries < 5; tries++) {
        if (perm.some((val, idx) => val !== idx)) break;
        perm = fisherYatesShuffle(indices);
      }

      const newKeyByOldKey = new Map<string, string>();
      const rebuiltChoices = perm.map((origIdx, newIdx) => {
        const origChoice = item.choices![origIdx];
        const newKey = expected[newIdx];
        newKeyByOldKey.set(origChoice.key, newKey);
        return { key: newKey, text: origChoice.text };
      });

      const stemBase =
        item.cleanedQuestionText !== undefined
          ? item.cleanedQuestionText
          : item.rawText.replace(/(?:^|\s|\n)A[.):]?\s+[\s\S]*$/m, '').trim();
      const choicesLine = rebuiltChoices.map((c) => `${c.key}. ${c.text}`).join('\n');
      const updatedCorrectAnswers = Array.isArray(item.correctAnswers)
        ? item.correctAnswers.map((ans) => newKeyByOldKey.get(ans) ?? ans).sort()
        : undefined;

      return {
        ...item,
        rawText: `${stemBase}\n${choicesLine}`.trim(),
        cleanedQuestionText: stemBase,
        choices: rebuiltChoices,
        correctAnswers: updatedCorrectAnswers,
      };
    }
    return item;
  }

  const parsed = parseShuffleableChoices(item.rawText, format);
  if (!parsed) return item;

  const indices = [0, 1, 2, 3];
  let perm = fisherYatesShuffle(indices);
  // Avoid leaving choices completely identical when possible
  for (let tries = 0; tries < 5; tries++) {
    if (perm.some((val, idx) => val !== idx)) break;
    perm = fisherYatesShuffle(indices);
  }

  const newKeyByOldKey = new Map<string, string>();
  const rebuiltChoices = perm.map((origIdx, newIdx) => {
    const origChoice = parsed.choices[origIdx];
    const newKey = parsed.keys[newIdx];
    newKeyByOldKey.set(origChoice.originalKey, newKey);
    return { key: newKey, text: origChoice.text };
  });

  const choicesLine = rebuiltChoices
    .map((c) => `${c.key}${parsed.separator} ${c.text}`)
    .join('\n');

  const updatedRawText = `${parsed.stemPrefix}\n${choicesLine}`.trim();

  const updatedCorrectAnswers = Array.isArray(item.correctAnswers)
    ? item.correctAnswers
        .map((ans) => newKeyByOldKey.get(ans) ?? ans)
        .sort()
    : undefined;

  return {
    ...item,
    rawText: updatedRawText,
    choices: rebuiltChoices,
    correctAnswers: updatedCorrectAnswers,
  };
}

/**
 * Shuffle contiguous runs of objective questions inside an unlocked container
 * while keeping non-objective questions (Tự luận, Trả lời ngắn) anchored in place.
 */
function shuffleObjectiveRunsInPlace(
  items: QuestionItem[],
  subjectAndGrade?: string
): QuestionItem[] {
  const out = [...items];
  let i = 0;
  while (i < out.length) {
    const fmt = getFormatOf(out[i], subjectAndGrade);
    if (!isObjectiveFormat(fmt)) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && isObjectiveFormat(getFormatOf(out[j], subjectAndGrade))) {
      j++;
    }
    if (j - i > 1) {
      const slice = out.slice(i, j);
      const shuffled = fisherYatesShuffle(slice);
      for (let k = 0; k < shuffled.length; k++) {
        out[i + k] = shuffled[k];
      }
    }
    i = j;
  }
  return out;
}

interface SectionGroup {
  header: QuestionItem | null;
  isLocked: boolean;
  children: Array<
    | { kind: 'cluster'; header: QuestionItem; isLocked: boolean; items: QuestionItem[] }
    | { kind: 'question'; item: QuestionItem }
  >;
}

function groupBySectionAndCluster(questions: QuestionItem[]): SectionGroup[] {
  const sections: SectionGroup[] = [];
  let currentSection: SectionGroup = { header: null, isLocked: false, children: [] };
  let currentCluster: {
    kind: 'cluster';
    header: QuestionItem;
    isLocked: boolean;
    items: QuestionItem[];
  } | null = null;

  const pushCurrentCluster = () => {
    if (currentCluster) {
      currentSection.children.push(currentCluster);
      currentCluster = null;
    }
  };

  for (const q of questions) {
    if (q.isSectionHeader) {
      pushCurrentCluster();
      if (currentSection.header || currentSection.children.length > 0) {
        sections.push(currentSection);
      }
      currentSection = {
        header: q,
        isLocked: Boolean(q.isShuffleLocked),
        children: [],
      };
    } else if (q.isQuestionCluster) {
      pushCurrentCluster();
      currentCluster = {
        kind: 'cluster',
        header: q,
        isLocked: Boolean(q.isShuffleLocked),
        items: [],
      };
    } else {
      if (currentCluster) {
        currentCluster.items.push(q);
      } else {
        currentSection.children.push({ kind: 'question', item: q });
      }
    }
  }

  pushCurrentCluster();
  if (currentSection.header || currentSection.children.length > 0) {
    sections.push(currentSection);
  }

  return sections;
}

export function getShuffleLockSummary(
  questions: QuestionItem[],
  subjectAndGrade?: string
): ShuffleLockSummary {
  const sections = groupBySectionAndCluster(questions);
  let totalSections = 0;
  let lockedSections = 0;
  let totalClusters = 0;
  let lockedClusters = 0;
  let shuffleableQuestions = 0;
  let lockedQuestions = 0;

  for (const sec of sections) {
    if (sec.header) {
      totalSections++;
      if (sec.isLocked) lockedSections++;
    }
    for (const child of sec.children) {
      if (child.kind === 'cluster') {
        totalClusters++;
        const effectivelyLocked = sec.isLocked || child.isLocked;
        if (effectivelyLocked) lockedClusters++;
        for (const item of child.items) {
          if (isObjectiveFormat(getFormatOf(item, subjectAndGrade))) {
            if (effectivelyLocked) lockedQuestions++;
            else shuffleableQuestions++;
          }
        }
      } else {
        if (isObjectiveFormat(getFormatOf(child.item, subjectAndGrade))) {
          if (sec.isLocked) lockedQuestions++;
          else shuffleableQuestions++;
        }
      }
    }
  }

  return {
    totalSections,
    lockedSections,
    totalClusters,
    lockedClusters,
    shuffleableQuestions,
    lockedQuestions,
  };
}

function createSingleVariantOrder(
  sections: SectionGroup[],
  shuffleChoices: boolean,
  subjectAndGrade?: string
): QuestionItem[] {
  const result: QuestionItem[] = [];

  for (const sec of sections) {
    if (sec.header) {
      result.push(cloneQuestionItem(sec.header));
    }

    if (sec.isLocked) {
      // Section is locked: preserve exact order of all clusters and questions inside
      for (const child of sec.children) {
        if (child.kind === 'cluster') {
          result.push(cloneQuestionItem(child.header));
          child.items.forEach((it) => result.push(cloneQuestionItem(it)));
        } else {
          result.push(cloneQuestionItem(child.item));
        }
      }
      continue;
    }

    const hasCluster = sec.children.some((c) => c.kind === 'cluster');

    if (!hasCluster) {
      // Unlocked section without clusters: shuffle objective questions within this section
      const standaloneItems = sec.children
        .filter((c): c is { kind: 'question'; item: QuestionItem } => c.kind === 'question')
        .map((c) => cloneQuestionItem(c.item));
      const shuffled = shuffleObjectiveRunsInPlace(standaloneItems, subjectAndGrade);
      for (const item of shuffled) {
        result.push(
          shuffleChoices ? shuffleItemChoices(item, subjectAndGrade) : item
        );
      }
    } else {
      // Unlocked section WITH clusters:
      // - Keep clusters in place; shuffle objective questions strictly inside unlocked clusters.
      // - Shuffle contiguous standalone objective questions between clusters within their own run.
      let idx = 0;
      while (idx < sec.children.length) {
        const child = sec.children[idx];
        if (child.kind === 'cluster') {
          result.push(cloneQuestionItem(child.header));
          const clonedItems = child.items.map((it) => cloneQuestionItem(it));
          if (child.isLocked) {
            clonedItems.forEach((it) => result.push(it));
          } else {
            const shuffledClusterItems = shuffleObjectiveRunsInPlace(
              clonedItems,
              subjectAndGrade
            );
            for (const item of shuffledClusterItems) {
              result.push(
                shuffleChoices ? shuffleItemChoices(item, subjectAndGrade) : item
              );
            }
          }
          idx++;
        } else {
          // Gather contiguous standalone questions before next cluster
          const standaloneRun: QuestionItem[] = [];
          while (idx < sec.children.length && sec.children[idx].kind === 'question') {
            const qChild = sec.children[idx] as { kind: 'question'; item: QuestionItem };
            standaloneRun.push(cloneQuestionItem(qChild.item));
            idx++;
          }
          const shuffledRun = shuffleObjectiveRunsInPlace(standaloneRun, subjectAndGrade);
          for (const item of shuffledRun) {
            result.push(
              shuffleChoices ? shuffleItemChoices(item, subjectAndGrade) : item
            );
          }
        }
      }
    }
  }

  return result;
}

function buildSignature(list: QuestionItem[]): string {
  return list
    .filter((q) => !q.isSectionHeader && !q.isQuestionCluster)
    .map((q) => `${q.id}:${(q.correctAnswers || []).join(',')}:${q.rawText.length}`)
    .join('|');
}

function renumberAndBuildAnswerKey(
  items: QuestionItem[],
  subjectAndGrade?: string
): { questions: QuestionItem[]; answerKey: ShuffledAnswerEntry[] } {
  let counter = 1;
  const answerKey: ShuffledAnswerEntry[] = [];
  const questions = items.map((item) => {
    if (item.isSectionHeader || item.isQuestionCluster) {
      return { ...item, number: '' };
    }
    const originalNumber = item.number;
    const newNumber = `Câu ${counter++}`;
    const format = getFormatOf(item, subjectAndGrade);
    if (isObjectiveFormat(format) || (item.correctAnswers && item.correctAnswers.length > 0)) {
      answerKey.push({
        number: newNumber,
        format,
        answers: Array.isArray(item.correctAnswers) ? [...item.correctAnswers] : [],
        originalNumber,
      });
    }
    return { ...item, number: newNumber };
  });

  return { questions, answerKey };
}

export function shuffleExamVariants(
  sourceQuestions: QuestionItem[],
  options: ShuffleExamOptions
): ShuffledExamVariant[] {
  const {
    variantCount,
    startCode,
    shuffleChoices,
    keepFirstOriginal = false,
    subjectAndGrade,
  } = options;

  const sections = groupBySectionAndCluster(sourceQuestions);
  const seenSignatures = new Set<string>();
  const variants: ShuffledExamVariant[] = [];

  for (let v = 0; v < variantCount; v++) {
    const code = String((Number.isFinite(startCode) ? startCode : 101) + v);
    let orderedItems: QuestionItem[];

    if (v === 0 && keepFirstOriginal) {
      orderedItems = sourceQuestions.map((q) => cloneQuestionItem(q));
    } else {
      orderedItems = createSingleVariantOrder(sections, shuffleChoices, subjectAndGrade);
      // Try up to 8 times to generate a distinct variant order
      for (let attempt = 0; attempt < 8; attempt++) {
        const sig = buildSignature(orderedItems);
        if (!seenSignatures.has(sig)) break;
        orderedItems = createSingleVariantOrder(sections, shuffleChoices, subjectAndGrade);
      }
    }

    seenSignatures.add(buildSignature(orderedItems));
    const { questions, answerKey } = renumberAndBuildAnswerKey(
      orderedItems,
      subjectAndGrade
    );

    variants.push({ code, questions, answerKey });
  }

  return variants;
}

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ExamHeaderConfig, QuestionItem, QuestionMatrixData } from '../types';
import { deriveQuestionMatrix } from '../utils/matrixHelper';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import {
  FileText,
  Bookmark,
  Pencil,
  Trash2,
  Plus,
  ArrowUpToLine,
  Check,
  X,
  HelpCircle,
  ZoomIn,
  ZoomOut,
  Sparkles,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Lock,
  Unlock,
  Shuffle,
  Download,
  ChevronDown,
  Wand2,
  RotateCcw,
} from 'lucide-react';
import InteractiveExamTable from './InteractiveExamTable';
import ResizableIllustrationCard from './ResizableIllustrationCard';
import MathText from './MathText';
import { downloadSingleExamDocx } from '../utils/examDocxBuilder';

export type CognitiveLevel = 'NB' | 'TH' | 'VD' | 'VDC';
export type BlockKind = 'section' | 'cluster' | 'question';

interface AnnotatedExamPaperViewProps {
  headerConfig: ExamHeaderConfig;
  questions: QuestionItem[];
  scoreScale: 10 | 100;
  selectedQuestionId?: string | null;
  onSelectQuestion?: (id: string | null) => void;
  onUpdateQuestion: (id: string, partial: Partial<QuestionItem>) => void;
  onChangeBlockKind: (id: string, nextKind: BlockKind) => void;
  onMergeWithPrevious: (id: string) => void;
  onAddRow: (
    type: 'question' | 'section' | 'cluster',
    atIndex: number,
    presetData?: Partial<QuestionItem>
  ) => void;
  onDeleteRow: (id: string) => void;
  onEditHeader: () => void;
  onOpenImportModal?: () => void;
  onOpenShuffleModal?: () => void;
  onBatchUpdateAnswers?: (
    updates: Array<{
      id: string;
      correctAnswers: string[];
      selectionMode: 'single' | 'multiple';
    }>
  ) => void;
  onBatchUpdateNormalized?: (
    updates: Array<{
      id: string;
      isObjective: boolean;
      questionFormat: QuestionMatrixData['questionFormat'];
      selectionMode: 'single' | 'multiple';
      choiceDisplay?: 'buttons' | 'dropdown_prefix' | 'dropdown_statements';
      stem: string;
      choices: Array<{ key: string; text: string }>;
    }>
  ) => void;
}

const LEVEL_META: Record<
  CognitiveLevel,
  { short: string; full: string; badgeClass: string; activeBtnClass: string }
> = {
  NB: {
    short: 'Biết',
    full: 'Nhận biết',
    badgeClass: 'bg-sky-100 text-sky-700 border-sky-200 hover:bg-sky-200/80',
    activeBtnClass: 'bg-sky-600 text-white border-sky-600',
  },
  TH: {
    short: 'Hiểu',
    full: 'Thông hiểu',
    badgeClass: 'bg-indigo-100 text-indigo-700 border-indigo-200 hover:bg-indigo-200/80',
    activeBtnClass: 'bg-indigo-600 text-white border-indigo-600',
  },
  VD: {
    short: 'VD',
    full: 'Vận dụng',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-200/80',
    activeBtnClass: 'bg-amber-500 text-stone-950 border-amber-500',
  },
  VDC: {
    short: 'VDC',
    full: 'Vận dụng cao',
    badgeClass: 'bg-rose-100 text-rose-700 border-rose-200 hover:bg-rose-200/80',
    activeBtnClass: 'bg-rose-600 text-white border-rose-600',
  },
};

const FORMAT_OPTIONS: Array<{
  value: QuestionMatrixData['questionFormat'];
  short: string;
}> = [
  { value: 'Trắc nghiệm', short: 'TN' },
  { value: 'Đúng/Sai', short: 'Đ/S' },
  { value: 'Trả lời ngắn', short: 'TLN' },
  { value: 'Tự luận', short: 'TL' },
];

/**
 * Strip leading "Câu 1.", "Bài 2:", and inline "(2,0 điểm)" prefixes for clean display
 * because we render canonical Câu X. [Level] (score) explicitly.
 */
function stripLeadingLabelAndScore(raw: string): string {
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

type ChoiceDisplayStyle = 'buttons' | 'dropdown_prefix' | 'dropdown_statements';

interface ParsedMcQuestion {
  stem: string;
  choices: Array<{ key: string; text: string }>;
  layout: '4col' | '3col' | '2col' | '1col';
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

interface RichSegment {
  type: 'text' | 'table' | 'image';
  content: string;
  tableIndex?: number;
  imageIndex?: number;
}

function splitBlockRichSegments(raw: string): RichSegment[] {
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

function computeChoiceLayout(
  choices: Array<{ key: string; text: string }>,
  isTrueFalseStatements: boolean
): '4col' | '3col' | '2col' | '1col' {
  if (isTrueFalseStatements) return '1col';
  const count = choices.length;
  const maxLen = Math.max(...choices.map((c) => c.text.length));
  if (count === 2) return maxLen <= 40 ? '2col' : '1col';
  if (count === 3) return maxLen <= 24 ? '3col' : '1col';
  if (count === 4) return maxLen <= 18 ? '4col' : maxLen <= 42 ? '2col' : '1col';
  if (count >= 5) return maxLen <= 16 ? '4col' : maxLen <= 28 ? '3col' : '2col';
  return '1col';
}

function getChoiceKeySeparator(key: string, format: QuestionMatrixData['questionFormat']): string {
  if (format === 'Đúng/Sai' && /^[a-d]$/.test(key)) return ')';
  if (key === 'Đ' || key === 'S') return '';
  return '.';
}

function parseMultipleChoiceDisplay(text: string): ParsedMcQuestion | null {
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

      const stem = text.slice(0, picked[0].start).trim();
      const choices = picked.map((p, idx) => {
        const end = idx < picked.length - 1 ? picked[idx + 1].start : text.length;
        return {
          key: p.key,
          text: text.slice(p.contentStart, end).replace(/\s+/g, ' ').trim(),
        };
      });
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

function resolveChoicesForDisplay(
  item: QuestionItem,
  cleanBody: string,
  format: QuestionMatrixData['questionFormat']
): ParsedMcQuestion | null {
  if (Array.isArray(item.choices) && item.choices.length >= 2) {
    const validChoices = item.choices.filter(
      (c) => c && String(c.key || '').trim() && String(c.text || '').trim()
    );
    if (validChoices.length >= 2) {
      const normalizedChoices = validChoices.map((c) => ({
        key: String(c.key).trim(),
        text: String(c.text).trim(),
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

interface InlineBlankDropdownProps {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (nextValue: string) => void;
  title?: string;
  tone?: 'auto' | 'boolean';
  className?: string;
}

const InlineBlankDropdown: React.FC<InlineBlankDropdownProps> = ({
  value,
  options,
  onChange,
  title = 'Nhấn để chọn đáp án đúng',
  tone = 'auto',
  className = '',
}) => {
  const isEmpty = !value;
  const isFalse = value === 'S' && (tone === 'boolean' || options.some((o) => o.value === 'S'));
  const borderClass = isEmpty
    ? 'border-stone-700 hover:border-sky-600 hover:bg-sky-50/80 text-stone-500'
    : isFalse
    ? 'border-rose-500 bg-rose-50/80 text-rose-700'
    : 'border-emerald-600 bg-emerald-50/80 text-emerald-800';

  return (
    <span
      className={`relative inline-flex items-center justify-center align-baseline min-w-[3.15em] h-[1.35em] px-1 border-b-[1.5px] rounded-t-xs transition-colors cursor-pointer group/dd ${borderClass} ${className}`}
      onClick={(e) => e.stopPropagation()}
      title={title}
    >
      <span
        className={`pointer-events-none select-none font-bold text-[0.9em] leading-none tracking-tight ${
          isEmpty ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {isEmpty ? '—' : value}
      </span>
      <ChevronDown
        className={`w-2.5 h-2.5 pointer-events-none shrink-0 ml-0.5 transition-opacity no-print print:hidden ${
          isEmpty
            ? 'opacity-0 group-hover/dd:opacity-65 text-sky-700'
            : 'opacity-45 group-hover/dd:opacity-90'
        }`}
      />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        aria-label={title}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer font-sans text-xs"
      >
        <option value="">— Chưa chọn —</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </span>
  );
};

const MULTI_CHOICE_HINT_REGEX =
  /chọn\s+(?:nhiều|tất\s+cả|các)\s+(?:đáp\s+án|phương\s+án|phát\s+biểu|ý|nhận\s+định|câu)|những\s+(?:đáp\s+án|phương\s+án|phát\s+biểu|ý)\s+đúng|có\s+nhiều\s+hơn\s+một\s+đáp\s+án|chọn\s+2\s+đáp\s+án/i;

function getEffectiveSelectionMode(
  item: QuestionItem,
  format: QuestionMatrixData['questionFormat']
): 'single' | 'multiple' {
  if (item.selectionMode === 'single' || item.selectionMode === 'multiple') {
    return item.selectionMode;
  }
  if (format === 'Đúng/Sai') return 'multiple';
  if (MULTI_CHOICE_HINT_REGEX.test(item.rawText || '')) return 'multiple';
  return 'single';
}

function formatScoreBadge(score: number): string {
  const rounded = Math.round(Number(score || 0) * 100) / 100;
  const str = rounded.toString().replace('.', ',');
  return rounded < 1 ? `(${str}đ)` : `(${str} điểm)`;
}

export const AnnotatedExamPaperView: React.FC<AnnotatedExamPaperViewProps> = ({
  headerConfig,
  questions,
  scoreScale,
  selectedQuestionId,
  onSelectQuestion,
  onUpdateQuestion,
  onChangeBlockKind,
  onMergeWithPrevious,
  onAddRow,
  onDeleteRow,
  onEditHeader,
  onOpenImportModal,
  onOpenShuffleModal,
  onBatchUpdateAnswers,
  onBatchUpdateNormalized,
}) => {
  const [isAutoAnswering, setIsAutoAnswering] = useState(false);
  const [isNormalizingStructure, setIsNormalizingStructure] = useState(false);
  const [isWordMenuOpen, setIsWordMenuOpen] = useState(false);
  const [isExportingExamWord, setIsExportingExamWord] = useState(false);
  const [autoAnswerFeedback, setAutoAnswerFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [openLevelPickerId, setOpenLevelPickerId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextDraft, setEditingTextDraft] = useState<string>('');
  const [editingScoreId, setEditingScoreId] = useState<string | null>(null);
  const [editingScoreDraft, setEditingScoreDraft] = useState<string>('');
  const [levelFilter, setLevelFilter] = useState<CognitiveLevel | null>(null);
  const [fontZoom, setFontZoom] = useState<number>(100);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Close popovers on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-level-popover]')) {
        setOpenLevelPickerId(null);
      }
      if (!target?.closest('[data-word-menu]')) {
        setIsWordMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Scroll into view when selection changes from matrix table
  useEffect(() => {
    if (!selectedQuestionId || !containerRef.current) return;
    const el = containerRef.current.querySelector(
      `[data-paper-block-id="${CSS.escape(selectedQuestionId)}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedQuestionId]);

  const formattedSchoolLines = useMemo(() => {
    const raw = normalizeVietnameseText(
      headerConfig.schoolName || 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC'
    ).trim();
    if (/TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ[\s\n]+KINH\s+BẮC/i.test(raw)) {
      return ['TRƯỜNG PHỔ THÔNG QUỐC TẾ', 'KINH BẮC'];
    }
    if (raw.includes('\n')) {
      return raw.split('\n').map((l) => l.trim()).filter(Boolean);
    }
    return [raw];
  }, [headerConfig.schoolName]);

  // Compute summary counts for legend chips
  const summary = useMemo(() => {
    let sectionCount = 0;
    let clusterCount = 0;
    let questionCount = 0;
    const levelCounts: Record<CognitiveLevel, number> = {
      NB: 0,
      TH: 0,
      VD: 0,
      VDC: 0,
    };

    questions.forEach((q) => {
      if (q.isSectionHeader) {
        sectionCount++;
      } else if (q.isQuestionCluster) {
        clusterCount++;
      } else {
        questionCount++;
        const m =
          q.matrix ||
          deriveQuestionMatrix(q.rawText, q.choices, headerConfig.subjectAndGrade);
        const lvl = (m?.level || 'NB') as CognitiveLevel;
        if (levelCounts[lvl] !== undefined) levelCounts[lvl]++;
      }
    });

    return { sectionCount, clusterCount, questionCount, levelCounts };
  }, [questions, headerConfig.subjectAndGrade]);

  const startEditText = (item: QuestionItem) => {
    setEditingTextId(item.id);
    setEditingTextDraft(item.rawText || '');
    setOpenLevelPickerId(null);
  };

  const commitEditText = (id: string) => {
    onUpdateQuestion(id, {
      rawText: normalizeVietnameseText(editingTextDraft),
      cleanedQuestionText: undefined,
      choices: undefined,
    });
    setEditingTextId(null);
  };

  const startEditScore = (id: string, currentScore: number) => {
    setEditingScoreId(id);
    setEditingScoreDraft(String(Math.round(currentScore * 100) / 100));
    setOpenLevelPickerId(null);
  };

  const commitEditScore = (item: QuestionItem) => {
    const parsed = parseFloat(editingScoreDraft.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 0) {
      const clamped = Math.min(scoreScale, Math.round(parsed * 100) / 100);
      const currentMatrix =
        item.matrix ||
        deriveQuestionMatrix(item.rawText, item.choices, headerConfig.subjectAndGrade);
      onUpdateQuestion(item.id, {
        matrix: { ...currentMatrix, score: clamped },
      });
    }
    setEditingScoreId(null);
  };

  const updateQuestionMatrixField = <K extends keyof QuestionMatrixData>(
    item: QuestionItem,
    field: K,
    value: QuestionMatrixData[K]
  ) => {
    const currentMatrix =
      item.matrix ||
      deriveQuestionMatrix(item.rawText, item.choices, headerConfig.subjectAndGrade);
    onUpdateQuestion(item.id, {
      matrix: { ...currentMatrix, [field]: value },
    });
  };

  const handleToggleAnswerChoice = (
    item: QuestionItem,
    choiceKey: string,
    mode: 'single' | 'multiple'
  ) => {
    const current = Array.isArray(item.correctAnswers) ? [...item.correctAnswers] : [];
    let next: string[];
    if (mode === 'single') {
      next = current.length === 1 && current[0] === choiceKey ? [] : [choiceKey];
    } else {
      if (current.includes(choiceKey)) {
        next = current.filter((k) => k !== choiceKey);
      } else {
        next = [...current, choiceKey].sort();
      }
    }
    onUpdateQuestion(item.id, { correctAnswers: next, selectionMode: mode });
  };

  const handlePrefixDropdownChange = (item: QuestionItem, nextValue: string) => {
    onUpdateQuestion(item.id, {
      correctAnswers: nextValue ? [nextValue] : [],
      selectionMode: 'single',
    });
  };

  const handleStatementAnswerChange = (
    item: QuestionItem,
    statementKey: string,
    allKeys: string[],
    nextValue: string
  ) => {
    const prevMap: Record<string, 'Đ' | 'S'> = { ...(item.statementAnswers || {}) };
    if (nextValue === 'Đ' || nextValue === 'S') {
      prevMap[statementKey] = nextValue;
    } else {
      delete prevMap[statementKey];
    }
    const prevCorrectSet = new Set(
      Array.isArray(item.correctAnswers) ? item.correctAnswers : []
    );
    const nextCorrectAnswers = allKeys
      .filter((k) => {
        if (prevMap[k]) return prevMap[k] === 'Đ';
        if (k === statementKey) return false;
        return prevCorrectSet.has(k);
      })
      .sort();
    onUpdateQuestion(item.id, {
      statementAnswers: prevMap,
      correctAnswers: nextCorrectAnswers,
      selectionMode: 'multiple',
    });
  };

  // Count ALL questions with active section/cluster context for AI structure normalization
  const normalizeQuestionsPayload = useMemo(() => {
    const payload: Array<{
      id: string;
      number: string;
      questionFormat: QuestionMatrixData['questionFormat'];
      sectionTitle: string;
      clusterText: string;
      text: string;
    }> = [];
    let currentSection = '';
    let currentCluster = '';
    let qIdx = 1;
    for (const q of questions) {
      if (q.isSectionHeader) {
        currentSection = q.rawText || '';
        currentCluster = '';
        continue;
      }
      if (q.isQuestionCluster) {
        currentCluster = q.rawText || '';
        continue;
      }
      const m =
        q.matrix ||
        deriveQuestionMatrix(q.rawText, q.choices, headerConfig.subjectAndGrade);
      const qNum = q.number || `Câu ${qIdx}`;
      qIdx++;
      payload.push({
        id: q.id,
        number: qNum,
        questionFormat: m.questionFormat,
        sectionTitle: currentSection,
        clusterText: currentCluster,
        text: q.rawText,
      });
    }
    return payload;
  }, [questions, headerConfig.subjectAndGrade]);

  // Count eligible objective questions (Trắc nghiệm or Đúng/Sai)
  const objectiveQuestionsPayload = useMemo(() => {
    const payload: Array<{
      id: string;
      number: string;
      questionFormat: QuestionMatrixData['questionFormat'];
      sectionTitle: string;
      clusterText: string;
      text: string;
      choices?: Array<{ key: string; text: string }>;
    }> = [];
    let currentSection = '';
    let currentCluster = '';
    let qIdx = 1;
    for (const q of questions) {
      if (q.isSectionHeader) {
        currentSection = q.rawText || '';
        currentCluster = '';
        continue;
      }
      if (q.isQuestionCluster) {
        currentCluster = q.rawText || '';
        continue;
      }
      const m =
        q.matrix ||
        deriveQuestionMatrix(q.rawText, q.choices, headerConfig.subjectAndGrade);
      const qNum = q.number || `Câu ${qIdx}`;
      qIdx++;
      if (
        m.questionFormat === 'Trắc nghiệm' ||
        m.questionFormat === 'Đúng/Sai' ||
        (Array.isArray(q.choices) && q.choices.length >= 2)
      ) {
        payload.push({
          id: q.id,
          number: qNum,
          questionFormat: m.questionFormat,
          sectionTitle: currentSection,
          clusterText: currentCluster,
          text:
            q.cleanedQuestionText !== undefined
              ? q.cleanedQuestionText
              : q.rawText,
          choices: Array.isArray(q.choices) && q.choices.length >= 2 ? q.choices : undefined,
        });
      }
    }
    return payload;
  }, [questions, headerConfig.subjectAndGrade]);

  const handleNormalizeStructure = async () => {
    if (normalizeQuestionsPayload.length === 0 || isNormalizingStructure) return;
    setIsNormalizingStructure(true);
    setAutoAnswerFeedback(null);

    try {
      const res = await fetch('/api/normalize-question-structure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectAndGrade: headerConfig.subjectAndGrade,
          items: normalizeQuestionsPayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(
          data.error || 'Không thể chuẩn hóa cấu trúc câu hỏi trắc nghiệm. Vui lòng thử lại.'
        );
      }

      const results: Array<{
        id: string;
        isObjective: boolean;
        questionFormat: QuestionMatrixData['questionFormat'];
        selectionMode: 'single' | 'multiple';
        choiceDisplay?: ChoiceDisplayStyle;
        stem: string;
        choices: Array<{ key: string; text: string }>;
      }> = Array.isArray(data.results) ? data.results : [];

      if (onBatchUpdateNormalized) {
        onBatchUpdateNormalized(results);
      } else {
        results.forEach((r) => {
          if (!r.isObjective || r.choices.length < 2) return;
          const srcQ = questions.find((q) => q.id === r.id);
          const baseM =
            srcQ?.matrix ||
            deriveQuestionMatrix(srcQ?.rawText || '', srcQ?.choices, headerConfig.subjectAndGrade);
          onUpdateQuestion(r.id, {
            cleanedQuestionText: r.stem,
            choices: r.choices,
            selectionMode: r.selectionMode,
            choiceDisplay: r.choiceDisplay,
            questionType: 'trac_nghiem',
            matrix: { ...baseM, questionFormat: r.questionFormat },
          });
        });
      }

      const objectiveCount = results.filter((r) => r.isObjective && r.choices.length >= 2).length;
      setAutoAnswerFeedback({
        type: 'success',
        message: `AI đã chuẩn hóa ${objectiveCount}/${normalizeQuestionsPayload.length} câu hỏi thành dạng trắc nghiệm có thể click chọn phương án trả lời.`,
      });
    } catch (err: any) {
      setAutoAnswerFeedback({
        type: 'error',
        message: err?.message || 'Đã xảy ra lỗi khi gọi AI chuẩn hóa cấu trúc trắc nghiệm.',
      });
    } finally {
      setIsNormalizingStructure(false);
    }
  };

  const handleAutoFillAnswers = async () => {
    if (objectiveQuestionsPayload.length === 0 || isAutoAnswering) return;
    setIsAutoAnswering(true);
    setAutoAnswerFeedback(null);

    try {
      const res = await fetch('/api/auto-answer-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectAndGrade: headerConfig.subjectAndGrade,
          items: objectiveQuestionsPayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(
          data.error || 'Không thể tự động điền đáp án. Vui lòng thử lại.'
        );
      }

      const answers: Array<{
        id: string;
        selectionMode: 'single' | 'multiple';
        correctAnswers: string[];
      }> = Array.isArray(data.answers) ? data.answers : [];

      if (onBatchUpdateAnswers) {
        onBatchUpdateAnswers(answers);
      } else {
        answers.forEach((a) => {
          onUpdateQuestion(a.id, {
            correctAnswers: a.correctAnswers,
            selectionMode: a.selectionMode,
          });
        });
      }

      setAutoAnswerFeedback({
        type: 'success',
        message: `AI đã điền đáp án cho ${answers.length}/${objectiveQuestionsPayload.length} câu trắc nghiệm.`,
      });
    } catch (err: any) {
      setAutoAnswerFeedback({
        type: 'error',
        message: err?.message || 'Đã xảy ra lỗi khi gọi AI điền đáp án.',
      });
    } finally {
      setIsAutoAnswering(false);
    }
  };

  const handleExportCurrentExamDocx = async (withAnswers: boolean) => {
    setIsWordMenuOpen(false);
    if (questions.length === 0 || isExportingExamWord) return;
    setIsExportingExamWord(true);
    setAutoAnswerFeedback(null);
    try {
      await downloadSingleExamDocx(headerConfig, questions, {
        answerMarkMode: withAnswers ? 'red_underline' : 'none',
      });
      setAutoAnswerFeedback({
        type: 'success',
        message: withAnswers
          ? 'Đã tải đề kiểm tra Word kèm đánh dấu đáp án đúng.'
          : 'Đã tải đề kiểm tra Word (bản sạch cho học sinh).',
      });
    } catch (err) {
      console.error('Lỗi tải Word đề:', err);
      setAutoAnswerFeedback({
        type: 'error',
        message: 'Không thể xuất file Word đề kiểm tra. Vui lòng thử lại.',
      });
    } finally {
      setIsExportingExamWord(false);
    }
  };

  const renderRichBlockBody = (
    item: QuestionItem,
    blockIndex: number,
    text: string,
    textClassName: string,
    prefixNode?: React.ReactNode,
    allowEmptyText = false
  ) => {
    const segments = splitBlockRichSegments(text);
    const hasRich = segments.some((s) => s.type === 'table' || s.type === 'image');
    const referencedImgIndices = new Set<number>();
    const hasUnrefImages = (item.images?.length || 0) > 0;

    if (!hasRich && !hasUnrefImages) {
      return (
        <div className="leading-relaxed">
          {prefixNode}
          {text ? (
            <span
              onDoubleClick={() => startEditText(item)}
              className={textClassName}
              title="Nhấp đúp để sửa nội dung"
            >
              <MathText text={text} />
            </span>
          ) : allowEmptyText ? null : (
            <span
              onDoubleClick={() => startEditText(item)}
              className="italic text-stone-400"
              title="Nhấp đúp để nhập nội dung"
            >
              (Chưa có nội dung — nhấp đúp để nhập)
            </span>
          )}
        </div>
      );
    }

    let prefixRendered = false;

    return (
      <div className="space-y-1.5">
        {segments.map((seg, sIdx) => {
          if (seg.type === 'text') {
            const showPrefix = !prefixRendered && Boolean(prefixNode);
            prefixRendered = true;
            return (
              <div key={sIdx} className="leading-relaxed">
                {showPrefix ? prefixNode : null}
                <span
                  onDoubleClick={() => startEditText(item)}
                  className={textClassName}
                  title="Nhấp đúp để sửa nội dung"
                >
                  <MathText text={seg.content.trim()} />
                </span>
              </div>
            );
          }

          if (seg.type === 'table') {
            const showPrefix = !prefixRendered && Boolean(prefixNode);
            prefixRendered = true;
            const tIdx = seg.tableIndex ?? 0;
            return (
              <div key={sIdx} onClick={(e) => e.stopPropagation()}>
                {showPrefix ? <div className="mb-1">{prefixNode}</div> : null}
                <InteractiveExamTable
                  tableCode={seg.content}
                  tableIndex={tIdx}
                  questionId={item.id}
                  questionIndex={blockIndex}
                  images={item.images}
                  imageSettings={item.imageSettings}
                  savedColumnWidths={item.tableColumnWidths?.[tIdx]}
                  savedTableColumnWidths={item.tableColumnWidths}
                  savedRowHeights={item.tableRowHeights?.[tIdx]}
                  savedTableRowHeights={item.tableRowHeights}
                  onUpdateQuestion={onUpdateQuestion}
                />
              </div>
            );
          }

          if (seg.type === 'image' && seg.imageIndex !== undefined) {
            const showPrefix = !prefixRendered && Boolean(prefixNode);
            prefixRendered = true;
            referencedImgIndices.add(seg.imageIndex);
            const src = item.images?.[seg.imageIndex];
            if (!src) return null;
            return (
              <div key={sIdx} onClick={(e) => e.stopPropagation()}>
                {showPrefix ? <div className="mb-1">{prefixNode}</div> : null}
                <ResizableIllustrationCard
                  questionId={item.id}
                  questionIndex={blockIndex}
                  imgIndex={seg.imageIndex}
                  src={src}
                  setting={item.imageSettings?.[seg.imageIndex]}
                  allSettings={item.imageSettings}
                  images={item.images}
                  onUpdateQuestion={onUpdateQuestion}
                />
              </div>
            );
          }

          return null;
        })}

        {!prefixRendered && prefixNode && <div>{prefixNode}</div>}

        {/* Any attached images not explicitly placed by [img:X] */}
        {item.images &&
          item.images.map((src, iIdx) => {
            if (!src || referencedImgIndices.has(iIdx)) return null;
            return (
              <div key={`unref-${iIdx}`} onClick={(e) => e.stopPropagation()}>
                <ResizableIllustrationCard
                  questionId={item.id}
                  questionIndex={blockIndex}
                  imgIndex={iIdx}
                  src={src}
                  setting={item.imageSettings?.[iIdx]}
                  allSettings={item.imageSettings}
                  images={item.images}
                  onUpdateQuestion={onUpdateQuestion}
                />
              </div>
            );
          })}
      </div>
    );
  };

  let questionCounter = 1;

  return (
    <div className="w-full h-full flex flex-col bg-stone-200/75 overflow-hidden select-text">
      {/* Compact Header Toolbar */}
      <div className="bg-white px-3.5 py-2.5 border-b border-stone-200 shrink-0 flex flex-wrap items-center justify-between gap-2 shadow-2xs no-print print:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-xs sm:text-sm font-bold text-stone-900 truncate">
                Đề kiểm tra đã nhận diện
              </h2>
              <span className="text-[10px] font-semibold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded-full">
                {summary.sectionCount} phần
              </span>
              {summary.clusterCount > 0 && (
                <span className="text-[10px] font-semibold bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded-full">
                  {summary.clusterCount} chùm
                </span>
              )}
              <span className="text-[10px] font-semibold bg-stone-100 text-stone-700 px-1.5 py-0.5 rounded-full">
                {summary.questionCount} câu
              </span>
            </div>
            <p className="text-[10.5px] text-stone-500 truncate">
              Nhấn trực tiếp vào nhãn mức độ, điểm hoặc vùng đề để sửa nhanh — đồng bộ ngay sang bảng ma trận
            </p>
          </div>
        </div>

        {/* Right: AI Normalize Structure + AI Auto-Answer + Shuffle + Export Word + Level filter pills + Zoom */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleNormalizeStructure}
            disabled={isNormalizingStructure || normalizeQuestionsPayload.length === 0}
            className="text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:bg-stone-300 disabled:text-stone-500 text-white px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shadow-2xs"
            title="Dùng AI nhận diện & chuẩn hóa các câu trắc nghiệm trình bày chưa chuẩn (thiếu dấu chấm, 3 lựa chọn, Đúng/Sai đơn lẻ, ghép hình A-E, ngân hàng từ A-G...) để click chọn được đáp án"
          >
            {isNormalizingStructure ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Đang chuẩn hóa...</span>
              </>
            ) : (
              <>
                <Wand2 className="w-3 h-3" />
                <span>AI chuẩn hóa TN</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleAutoFillAnswers}
            disabled={isAutoAnswering || objectiveQuestionsPayload.length === 0}
            className="text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:bg-stone-300 disabled:text-stone-500 text-white px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shadow-2xs"
            title={
              objectiveQuestionsPayload.length === 0
                ? 'Chưa có câu trắc nghiệm hoặc Đúng/Sai để điền đáp án'
                : `Dùng AI tự động giải & chọn đáp án đúng cho ${objectiveQuestionsPayload.length} câu trắc nghiệm`
            }
          >
            {isAutoAnswering ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Đang giải...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3 h-3" />
                <span>AI điền đáp án</span>
              </>
            )}
          </button>

          {onOpenShuffleModal && (
            <button
              type="button"
              onClick={onOpenShuffleModal}
              disabled={questions.length === 0}
              className="text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 disabled:bg-stone-300 disabled:text-stone-500 text-stone-950 px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shadow-2xs"
              title="Trộn 2 hoặc 4 mã đề và tải về file ZIP gồm Word sạch & kèm đáp án"
            >
              <Shuffle className="w-3 h-3" />
              <span>Trộn đề</span>
            </button>
          )}

          <div className="relative" data-word-menu>
            <button
              type="button"
              onClick={() => setIsWordMenuOpen((v) => !v)}
              disabled={questions.length === 0 || isExportingExamWord}
              className="text-[11px] font-semibold bg-stone-800 hover:bg-stone-700 disabled:bg-stone-300 text-white px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shadow-2xs"
              title="Tải đề kiểm tra đã nhận diện sang file Word (.docx)"
            >
              {isExportingExamWord ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>Tải Word đề</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </button>

            {isWordMenuOpen && (
              <div className="absolute right-0 top-full mt-1 z-40 w-52 bg-white border border-stone-200 rounded-xl shadow-xl py-1 font-sans text-xs">
                <button
                  type="button"
                  onClick={() => handleExportCurrentExamDocx(false)}
                  className="w-full text-left px-3 py-2 hover:bg-stone-100 text-stone-800 font-medium flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-stone-500" />
                  <span>Tải đề sạch (.docx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCurrentExamDocx(true)}
                  className="w-full text-left px-3 py-2 hover:bg-emerald-50 text-emerald-900 font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Tải đề kèm đáp án (.docx)</span>
                </button>
              </div>
            )}
          </div>

          {(['NB', 'TH', 'VD', 'VDC'] as CognitiveLevel[]).map((lvl) => {
            const meta = LEVEL_META[lvl];
            const count = summary.levelCounts[lvl];
            const isActive = levelFilter === lvl;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(isActive ? null : lvl)}
                className={`text-[10px] font-bold px-2 py-0.5 rounded border transition-all cursor-pointer flex items-center gap-1 ${
                  isActive
                    ? meta.activeBtnClass + ' shadow-xs'
                    : meta.badgeClass + ' opacity-90 hover:opacity-100'
                }`}
                title={`Lọc / làm nổi bật các câu mức độ ${meta.full} (${count} câu)`}
              >
                <span>{meta.short}</span>
                <span className="opacity-80">{count}</span>
              </button>
            );
          })}

          <div className="hidden sm:flex items-center bg-stone-100 border border-stone-200 rounded-md ml-1">
            <button
              type="button"
              onClick={() => setFontZoom((z) => Math.max(85, z - 5))}
              className="p-1 text-stone-500 hover:text-stone-900 cursor-pointer"
              title="Thu nhỏ chữ"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="text-[10px] font-semibold text-stone-600 px-1 tabular-nums">
              {fontZoom}%
            </span>
            <button
              type="button"
              onClick={() => setFontZoom((z) => Math.min(120, z + 5))}
              className="p-1 text-stone-500 hover:text-stone-900 cursor-pointer"
              title="Phóng to chữ"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline AI Auto-Answer Feedback Strip */}
      {autoAnswerFeedback && (
        <div
          className={`px-3.5 py-2 text-xs font-medium flex items-center justify-between gap-2 border-b no-print print:hidden ${
            autoAnswerFeedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {autoAnswerFeedback.type === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            )}
            <span>{autoAnswerFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setAutoAnswerFeedback(null)}
            className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
            title="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable A4 Exam Paper Sheet */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto p-3 sm:p-5"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onSelectQuestion?.(null);
          }
        }}
      >
        <div
          className="bg-white shadow-md rounded-sm border border-stone-300/80 px-5 sm:px-8 py-6 mx-auto max-w-[780px] min-h-[700px] font-serif text-stone-900 leading-relaxed"
          style={{ fontSize: `${Math.round(13.5 * (fontZoom / 100) * 10) / 10}px` }}
        >
          {/* Official Exam Header Block (soft blue outline like screenshot) */}
          <div
            onClick={onEditHeader}
            className="relative group border border-sky-200/90 hover:border-sky-400 bg-sky-50/15 hover:bg-sky-50/35 rounded-md px-3.5 py-2.5 mb-3 transition-colors cursor-pointer"
            title="Nhấn để chỉnh sửa thông tin tiêu đề đề thi"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEditHeader();
              }}
              className="absolute -top-2.5 right-2 opacity-0 group-hover:opacity-100 bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-sans font-semibold px-2 py-0.5 rounded shadow-xs transition-opacity flex items-center gap-1 cursor-pointer"
            >
              <Pencil className="w-2.5 h-2.5" />
              <span>Sửa tiêu đề</span>
            </button>

            <div className="grid grid-cols-12 gap-2 items-start text-center leading-snug">
              <div className="col-span-5 flex flex-col items-center">
                <div className="font-bold uppercase text-[0.92em] tracking-tight">
                  {formattedSchoolLines.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
                <div className="w-16 border-b border-stone-700 mt-1" />
                {headerConfig.examCode && (
                  <div className="text-[0.82em] italic text-stone-700 mt-1">
                    (Mã đề: {headerConfig.examCode})
                  </div>
                )}
              </div>

              <div className="col-span-7 flex flex-col items-center">
                <div className="font-bold uppercase text-[0.98em] tracking-tight">
                  {normalizeVietnameseText(
                    headerConfig.examTitle || 'ĐỀ KIỂM TRA HỌC KỲ'
                  )}
                </div>
                <div className="font-bold italic text-[0.9em] mt-0.5">
                  {normalizeVietnameseText(headerConfig.subjectAndGrade || '')}
                </div>
                {headerConfig.duration && (
                  <div className="text-[0.84em] italic text-stone-800 mt-0.5">
                    Thời gian làm bài: <strong>{headerConfig.duration}</strong>{' '}
                    {headerConfig.durationNote ? `(${headerConfig.durationNote})` : ''}
                  </div>
                )}
                <div className="w-28 border-b border-stone-700 mt-1" />
              </div>
            </div>

            {headerConfig.noteText && (
              <div className="mt-2 text-center italic font-semibold text-[0.85em] text-stone-800">
                Lưu ý: {normalizeVietnameseText(headerConfig.noteText)}
              </div>
            )}
          </div>

          {/* Empty state */}
          {questions.length === 0 ? (
            <div className="py-16 text-center font-sans space-y-3">
              <p className="text-sm text-stone-500">
                Chưa có nội dung đề thi để hiển thị.
              </p>
              {onOpenImportModal && (
                <button
                  type="button"
                  onClick={onOpenImportModal}
                  className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-semibold cursor-pointer shadow-xs"
                >
                  Import đề thi ngay
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              {questions.map((item, idx) => {
                const isSelected = selectedQuestionId === item.id;
                const currentKind: BlockKind = item.isSectionHeader
                  ? 'section'
                  : item.isQuestionCluster
                  ? 'cluster'
                  : 'question';
                const isEditingText = editingTextId === item.id;

                // Mini floating quick-action bar shown on hover / selected
                const renderQuickToolbar = () => (
                  <div
                    className={`absolute -top-5 right-1 z-30 flex items-center gap-0.5 bg-white border border-stone-300 shadow-md rounded-lg px-1 py-0.5 font-sans text-[10px] transition-opacity no-print print:hidden ${
                      isSelected || isEditingText
                        ? 'opacity-100 pointer-events-auto'
                        : 'opacity-0 pointer-events-none group-hover/block:opacity-100 group-hover/block:pointer-events-auto'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* 1-click Reclassify Type */}
                    <button
                      type="button"
                      onClick={() => onChangeBlockKind(item.id, 'section')}
                      className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer transition-colors ${
                        currentKind === 'section'
                          ? 'bg-amber-500 text-stone-950'
                          : 'text-stone-600 hover:bg-amber-50 hover:text-amber-900'
                      }`}
                      title="Đánh dấu là Tiêu đề phần"
                    >
                      Phần
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeBlockKind(item.id, 'cluster')}
                      className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer transition-colors ${
                        currentKind === 'cluster'
                          ? 'bg-sky-500 text-white'
                          : 'text-stone-600 hover:bg-sky-50 hover:text-sky-900'
                      }`}
                      title="Đánh dấu là Câu hỏi chùm / Ngữ liệu dùng chung"
                    >
                      Chùm
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeBlockKind(item.id, 'question')}
                      className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer transition-colors ${
                        currentKind === 'question'
                          ? 'bg-emerald-600 text-white'
                          : 'text-stone-600 hover:bg-emerald-50 hover:text-emerald-900'
                      }`}
                      title="Đánh dấu là Câu hỏi"
                    >
                      Câu
                    </button>

                    <span className="w-px h-3 bg-stone-200 mx-0.5" />

                    {/* Edit Text */}
                    <button
                      type="button"
                      onClick={() => startEditText(item)}
                      className="p-0.5 rounded text-stone-500 hover:text-stone-900 hover:bg-stone-100 cursor-pointer"
                      title="Sửa nội dung văn bản"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>

                    {/* Merge with previous */}
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => onMergeWithPrevious(item.id)}
                        className="p-0.5 rounded text-stone-500 hover:text-amber-800 hover:bg-amber-50 cursor-pointer"
                        title="Gộp khối này vào khối ngay phía trên"
                      >
                        <ArrowUpToLine className="w-3 h-3" />
                      </button>
                    )}

                    {/* Insert Question below */}
                    <button
                      type="button"
                      onClick={() => onAddRow('question', idx)}
                      className="p-0.5 rounded text-stone-500 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                      title="Chèn câu hỏi mới ngay bên dưới"
                    >
                      <Plus className="w-3 h-3" />
                    </button>

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => onDeleteRow(item.id)}
                      className="p-0.5 rounded text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Xóa khối này"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );

                // Inline Text Editor inside block
                const renderInlineEditor = () => (
                  <div className="space-y-1.5 font-sans" onClick={(e) => e.stopPropagation()}>
                    <textarea
                      autoFocus
                      rows={Math.max(2, Math.min(8, editingTextDraft.split('\n').length + 1))}
                      value={editingTextDraft}
                      onChange={(e) => setEditingTextDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingTextId(null);
                        } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          commitEditText(item.id);
                        }
                      }}
                      className="w-full rounded-md border border-amber-400 bg-white p-2 text-xs text-stone-900 font-serif focus:outline-hidden focus:ring-2 focus:ring-amber-200 resize-y"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="text-[10px] text-stone-400 mr-auto">
                        Ctrl+Enter để lưu &bull; Esc để hủy
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingTextId(null)}
                        className="text-[11px] px-2 py-0.5 rounded border border-stone-300 text-stone-600 hover:bg-stone-100 cursor-pointer flex items-center gap-1"
                      >
                        <X className="w-3 h-3" />
                        <span>Hủy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => commitEditText(item.id)}
                        className="text-[11px] px-2.5 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" />
                        <span>Lưu</span>
                      </button>
                    </div>
                  </div>
                );

                // 1. SECTION HEADER
                if (item.isSectionHeader) {
                  const isLocked = Boolean(item.isShuffleLocked);
                  return (
                    <div
                      key={item.id}
                      data-paper-block-id={item.id}
                      onClick={() => onSelectQuestion?.(item.id)}
                      className={`group/block relative mt-3 first:mt-1 rounded-r-md border-l-4 px-3 py-1.5 transition-colors cursor-pointer ${
                        isLocked
                          ? 'border-stone-500 bg-stone-100/90 hover:bg-stone-100'
                          : isSelected
                          ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-300'
                          : 'border-amber-400 bg-amber-50/35 hover:bg-amber-50/80'
                      }`}
                    >
                      {renderQuickToolbar()}
                      {isEditingText ? (
                        renderInlineEditor()
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div
                            onDoubleClick={() => startEditText(item)}
                            className="font-bold text-[1.02em] text-stone-950 tracking-tight"
                            title="Nhấp đúp để sửa tiêu đề phần"
                          >
                            {normalizeVietnameseText(item.rawText || 'PHẦN MỚI')}
                          </div>
                          <div className="shrink-0 flex items-center gap-1.5 no-print print:hidden">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateQuestion(item.id, { isShuffleLocked: !isLocked });
                              }}
                              className={`inline-flex items-center gap-1 text-[10px] font-sans font-bold px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                                isLocked
                                  ? 'bg-stone-800 text-amber-300 border-stone-800 hover:bg-stone-700'
                                  : 'bg-white text-stone-600 border-stone-300 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-300'
                              }`}
                              title={
                                isLocked
                                  ? 'Phần này đang bị khóa — nhấn để mở khóa trộn trắc nghiệm'
                                  : 'Khóa phần này để không trộn các câu trắc nghiệm bên trong'
                              }
                            >
                              {isLocked ? (
                                <>
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Đã khóa</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-2.5 h-2.5" />
                                  <span>Khóa trộn</span>
                                </>
                              )}
                            </button>
                            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-sans font-bold uppercase tracking-wide text-amber-800 bg-amber-100/90 border border-amber-200 px-1.5 py-0.5 rounded">
                              <Bookmark className="w-2.5 h-2.5" />
                              <span>Phần</span>
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }

                // 2. QUESTION CLUSTER
                if (item.isQuestionCluster) {
                  const isLocked = Boolean(item.isShuffleLocked);
                  return (
                    <div
                      key={item.id}
                      data-paper-block-id={item.id}
                      onClick={() => onSelectQuestion?.(item.id)}
                      className={`group/block relative my-2 rounded-md border border-l-4 px-3 py-2 transition-colors cursor-pointer ${
                        isLocked
                          ? 'border-stone-300 border-l-stone-600 bg-stone-100/80'
                          : isSelected
                          ? 'border-sky-200 border-l-sky-500 bg-sky-50 ring-1 ring-sky-400'
                          : 'border-sky-200 border-l-sky-500 bg-sky-50/55 hover:bg-sky-50'
                      }`}
                    >
                      {renderQuickToolbar()}
                      {isEditingText ? (
                        renderInlineEditor()
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex justify-end no-print print:hidden">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateQuestion(item.id, { isShuffleLocked: !isLocked });
                              }}
                              className={`inline-flex items-center gap-1 text-[10px] font-sans font-bold px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                                isLocked
                                  ? 'bg-stone-800 text-sky-300 border-stone-800 hover:bg-stone-700'
                                  : 'bg-white text-sky-800 border-sky-300 hover:bg-sky-100'
                              }`}
                              title={
                                isLocked
                                  ? 'Câu hỏi chùm này đang bị khóa — nhấn để mở khóa trộn'
                                  : 'Khóa câu hỏi chùm này để không trộn thứ tự các câu bên trong'
                              }
                            >
                              {isLocked ? (
                                <>
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Đã khóa trộn</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-2.5 h-2.5" />
                                  <span>Khóa chùm</span>
                                </>
                              )}
                            </button>
                          </div>
                          {renderRichBlockBody(
                            item,
                            idx,
                            normalizeVietnameseText(
                              item.rawText || 'Dựa vào ngữ liệu sau để trả lời các câu hỏi:'
                            ),
                            'italic text-[0.94em] text-stone-800 whitespace-pre-wrap leading-relaxed'
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                // 3. NORMAL QUESTION
                const currentNum = questionCounter++;
                const cleanNum = item.number
                  ? item.number.replace(/^[^\d]*/, '').replace(/[^\d\w].*$/, '') ||
                    `${currentNum}`
                  : `${currentNum}`;
                const matrix =
                  item.matrix ||
                  deriveQuestionMatrix(
                    item.rawText,
                    item.choices,
                    headerConfig.subjectAndGrade
                  );
                const level = (matrix.level || 'NB') as CognitiveLevel;
                const levelMeta = LEVEL_META[level] || LEVEL_META.NB;
                const scoreVal = matrix.score !== undefined ? Number(matrix.score) : 0.25;
                const isDimmedByFilter = levelFilter !== null && levelFilter !== level;

                const cleanBody = stripLeadingLabelAndScore(item.rawText);
                const parsedMc = resolveChoicesForDisplay(
                  item,
                  cleanBody,
                  matrix.questionFormat
                );
                const selectionMode = getEffectiveSelectionMode(
                  item,
                  matrix.questionFormat
                );
                const selectedAnswers = Array.isArray(item.correctAnswers)
                  ? item.correctAnswers
                  : [];

                return (
                  <div
                    key={item.id}
                    data-paper-block-id={item.id}
                    onClick={() => onSelectQuestion?.(item.id)}
                    className={`group/block relative rounded-md px-2.5 py-1.5 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-amber-50/45 border-amber-400 ring-1 ring-amber-200'
                        : 'border-transparent hover:border-stone-200 hover:bg-stone-50/70'
                    } ${isDimmedByFilter ? 'opacity-30' : 'opacity-100'}`}
                  >
                    {renderQuickToolbar()}

                    {isEditingText ? (
                      renderInlineEditor()
                    ) : (
                      <div>
                        {/* First line + rich stem (preserves tables & resizable images) */}
                        {renderRichBlockBody(
                          item,
                          idx,
                          parsedMc ? parsedMc.stem : cleanBody,
                          'text-stone-900 whitespace-pre-wrap',
                          <>
                            {parsedMc?.displayStyle === 'dropdown_prefix' && (
                              <InlineBlankDropdown
                                value={selectedAnswers[0] || ''}
                                options={parsedMc.choices.map((c) => ({
                                  value: c.key,
                                  label:
                                    c.text && c.text !== c.key
                                      ? `${c.key} — ${c.text}`
                                      : c.key,
                                }))}
                                onChange={(val) => {
                                  handlePrefixDropdownChange(item, val);
                                  onSelectQuestion?.(item.id);
                                }}
                                tone={
                                  parsedMc.choices.every((c) => c.key === 'Đ' || c.key === 'S')
                                    ? 'boolean'
                                    : 'auto'
                                }
                                title="Nhấn để chọn đáp án đúng từ danh sách"
                                className="mr-1"
                              />
                            )}
                            <span className="font-bold text-stone-950 mr-1.5">
                              Câu {cleanNum}.
                            </span>

                            {/* INLINE COGNITIVE LEVEL BADGE (1-click switcher) */}
                            <span
                              className="relative inline-block mr-1.5 align-baseline"
                              data-level-popover
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenLevelPickerId(
                                    openLevelPickerId === item.id ? null : item.id
                                  );
                                  onSelectQuestion?.(item.id);
                                }}
                                className={`inline-flex items-center px-1.5 py-0.25 rounded border text-[0.76em] font-sans font-bold leading-tight cursor-pointer transition-colors ${levelMeta.badgeClass}`}
                                title={`Mức độ: ${levelMeta.full}. Nhấn để đổi nhanh!`}
                              >
                                {levelMeta.short}
                              </button>

                              {openLevelPickerId === item.id && (
                                <div
                                  className="absolute left-0 top-full mt-1 z-30 bg-white border border-stone-300 rounded-lg shadow-xl p-1 flex items-center gap-1 whitespace-nowrap font-sans"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {(['NB', 'TH', 'VD', 'VDC'] as CognitiveLevel[]).map(
                                    (opt) => {
                                      const om = LEVEL_META[opt];
                                      const active = opt === level;
                                      return (
                                        <button
                                          key={opt}
                                          type="button"
                                          onClick={() => {
                                            updateQuestionMatrixField(item, 'level', opt);
                                            setOpenLevelPickerId(null);
                                          }}
                                          className={`px-2 py-1 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                                            active
                                              ? om.activeBtnClass
                                              : om.badgeClass
                                          }`}
                                          title={om.full}
                                        >
                                          {om.short}
                                        </button>
                                      );
                                    }
                                  )}
                                </div>
                              )}
                            </span>

                            {/* Inline Score (click to edit quickly) */}
                            {editingScoreId === item.id ? (
                              <span
                                className="inline-flex items-center gap-0.5 mr-1.5 font-sans"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="number"
                                  autoFocus
                                  step={scoreScale === 100 ? '0.5' : '0.25'}
                                  min="0"
                                  max={scoreScale}
                                  value={editingScoreDraft}
                                  onChange={(e) => setEditingScoreDraft(e.target.value)}
                                  onBlur={() => commitEditScore(item)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitEditScore(item);
                                    if (e.key === 'Escape') setEditingScoreId(null);
                                  }}
                                  className="w-14 px-1 py-0 text-xs font-bold text-center border border-amber-500 rounded bg-white focus:outline-hidden"
                                />
                                <span className="text-[10px] text-stone-500">đ</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startEditScore(item.id, scoreVal);
                                  onSelectQuestion?.(item.id);
                                }}
                                className="font-bold text-[0.94em] text-stone-800 hover:text-amber-800 hover:bg-amber-100/70 rounded px-0.5 mr-1.5 cursor-pointer transition-colors"
                                title="Nhấn để sửa nhanh điểm số câu này"
                              >
                                {formatScoreBadge(scoreVal)}
                              </button>
                            )}
                          </>,
                          Boolean(parsedMc)
                        )}

                        {/* Clickable Choices: Buttons OR Statement Dropdowns (dropdown_prefix renders inline before Câu N.) */}
                        {parsedMc && parsedMc.displayStyle === 'dropdown_statements' && (
                          <div className="mt-1 space-y-1">
                            {parsedMc.choices.map((c) => {
                              const allKeys = parsedMc.choices.map((x) => x.key);
                              const stmtVal: string =
                                item.statementAnswers?.[c.key] ??
                                (selectedAnswers.includes(c.key) ? 'Đ' : '');
                              return (
                                <div
                                  key={c.key}
                                  className="flex items-baseline gap-0.5 leading-relaxed text-stone-900"
                                >
                                  <InlineBlankDropdown
                                    value={stmtVal}
                                    options={[
                                      { value: 'Đ', label: 'Đ — Đúng' },
                                      { value: 'S', label: 'S — Sai' },
                                    ]}
                                    onChange={(val) => {
                                      handleStatementAnswerChange(item, c.key, allKeys, val);
                                      onSelectQuestion?.(item.id);
                                    }}
                                    tone="boolean"
                                    title={`Chọn Đúng / Sai cho ý ${c.key})`}
                                    className="mr-0.5 shrink-0"
                                  />
                                  <span className="font-bold text-stone-950 mr-1 shrink-0">
                                    {c.key})
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <MathText text={c.text} />
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {parsedMc && parsedMc.displayStyle === 'buttons' && (
                          <div
                            className={`mt-1.5 pl-1 grid gap-x-2 gap-y-1 ${
                              parsedMc.layout === '4col'
                                ? 'grid-cols-2 sm:grid-cols-4'
                                : parsedMc.layout === '3col'
                                ? 'grid-cols-1 sm:grid-cols-3'
                                : parsedMc.layout === '2col'
                                ? 'grid-cols-1 sm:grid-cols-2'
                                : 'grid-cols-1'
                            }`}
                          >
                            {parsedMc.choices.map((c) => {
                              const isChosen = selectedAnswers.includes(c.key);
                              const sep = getChoiceKeySeparator(c.key, matrix.questionFormat);
                              return (
                                <button
                                  key={c.key}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleAnswerChoice(item, c.key, selectionMode);
                                    onSelectQuestion?.(item.id);
                                  }}
                                  className={`group/opt text-left flex items-start gap-1.5 px-1.5 py-0.5 rounded-md border transition-all cursor-pointer ${
                                    isChosen
                                      ? 'bg-emerald-100/90 border-emerald-400 text-emerald-950 shadow-2xs'
                                      : 'border-transparent hover:bg-emerald-50/70 hover:border-emerald-200 text-stone-900'
                                  }`}
                                  title={
                                    selectionMode === 'multiple'
                                      ? 'Nhấn để chọn / bỏ chọn đáp án đúng (chọn được nhiều đáp án)'
                                      : 'Nhấn để chọn đáp án đúng duy nhất'
                                  }
                                >
                                  <span
                                    className={`inline-flex items-center justify-center shrink-0 min-w-[1.35em] h-[1.35em] font-sans font-bold text-[0.82em] transition-colors mt-[0.12em] ${
                                      selectionMode === 'multiple'
                                        ? 'rounded'
                                        : 'rounded-full'
                                    } ${
                                      isChosen
                                        ? 'bg-emerald-600 text-white'
                                        : 'text-stone-900 group-hover/opt:bg-emerald-200/70'
                                    }`}
                                  >
                                    {c.key}
                                    {!isChosen ? sep : ''}
                                  </span>
                                  <span className={isChosen ? 'font-semibold' : ''}>
                                    <MathText text={c.text} />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Quick Question Format & Selection Mode Pills shown when selected */}
                        {isSelected && (
                          <div
                            className="mt-1.5 pt-1.5 border-t border-amber-200/70 flex flex-wrap items-center gap-1.5 font-sans text-[10px] no-print print:hidden"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="text-stone-500 font-medium inline-flex items-center gap-1">
                              <HelpCircle className="w-3 h-3" />
                              Dạng câu:
                            </span>
                            {FORMAT_OPTIONS.map((fmt) => {
                              const active = matrix.questionFormat === fmt.value;
                              return (
                                <button
                                  key={fmt.value}
                                  type="button"
                                  onClick={() =>
                                    updateQuestionMatrixField(
                                      item,
                                      'questionFormat',
                                      fmt.value
                                    )
                                  }
                                  className={`px-1.5 py-0.5 rounded border font-semibold cursor-pointer transition-colors ${
                                    active
                                      ? 'bg-stone-800 text-white border-stone-800'
                                      : 'bg-white text-stone-600 border-stone-300 hover:bg-stone-100'
                                  }`}
                                >
                                  {fmt.value}
                                </button>
                              );
                            })}

                            {parsedMc && (
                              <>
                                <span className="w-px h-3 bg-stone-300 mx-0.5" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const order: ChoiceDisplayStyle[] = [
                                      'buttons',
                                      'dropdown_prefix',
                                      'dropdown_statements',
                                    ];
                                    const curIdx = order.indexOf(parsedMc.displayStyle);
                                    const nextStyle = order[(curIdx + 1) % order.length];
                                    onUpdateQuestion(item.id, { choiceDisplay: nextStyle });
                                  }}
                                  className="px-1.5 py-0.5 rounded border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 font-semibold cursor-pointer transition-colors"
                                  title="Đổi kiểu trình bày phương án: Nút chọn ↔ Dropdown đầu câu ↔ Dropdown từng ý"
                                >
                                  {parsedMc.displayStyle === 'dropdown_prefix'
                                    ? 'Dropdown đầu câu'
                                    : parsedMc.displayStyle === 'dropdown_statements'
                                    ? 'Dropdown từng ý'
                                    : 'Nút chọn'}
                                </button>
                                {parsedMc.displayStyle === 'buttons' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextMode: 'single' | 'multiple' =
                                        selectionMode === 'single' ? 'multiple' : 'single';
                                      const nextAnswers =
                                        nextMode === 'single'
                                          ? selectedAnswers.slice(0, 1)
                                          : selectedAnswers;
                                      onUpdateQuestion(item.id, {
                                        selectionMode: nextMode,
                                        correctAnswers: nextAnswers,
                                      });
                                    }}
                                    className={`px-1.5 py-0.5 rounded border font-semibold cursor-pointer transition-colors ${
                                      selectionMode === 'multiple'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                                    }`}
                                    title="Chuyển giữa chế độ chọn 1 đáp án và chọn nhiều đáp án đúng"
                                  >
                                    {selectionMode === 'multiple'
                                      ? 'Nhiều đáp án'
                                      : '1 đáp án'}
                                  </button>
                                )}
                              </>
                            )}

                            {parsedMc?.displayStyle === 'dropdown_statements' &&
                            item.statementAnswers &&
                            Object.keys(item.statementAnswers).length > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
                                ĐA:{' '}
                                {parsedMc.choices
                                  .filter((c) => item.statementAnswers?.[c.key])
                                  .map((c) => `${c.key}-${item.statementAnswers?.[c.key]}`)
                                  .join(', ')}
                              </span>
                            ) : selectedAnswers.length > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
                                ĐA: {selectedAnswers.join(', ')}
                              </span>
                            ) : null}

                            {parsedMc?.source === 'normalized' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateQuestion(item.id, {
                                    cleanedQuestionText: undefined,
                                    choices: undefined,
                                    choiceDisplay: undefined,
                                    statementAnswers: undefined,
                                    correctAnswers: [],
                                  })
                                }
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 font-semibold cursor-pointer transition-colors"
                                title="Khôi phục cách trình bày gốc của câu hỏi này"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                                <span>Gỡ chuẩn hóa</span>
                              </button>
                            )}

                            <span className="ml-auto text-stone-400 italic truncate max-w-[180px]">
                              {matrix.topic || 'Chưa gán chuyên đề'}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* End of Exam */}
          {questions.length > 0 && (
            <div className="mt-8 pt-3 border-t border-stone-300 text-center text-[0.86em] font-bold tracking-widest text-stone-700 uppercase">
              ---------- HẾT ----------
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AnnotatedExamPaperView;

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
} from 'lucide-react';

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
  onBatchUpdateAnswers?: (
    updates: Array<{
      id: string;
      correctAnswers: string[];
      selectionMode: 'single' | 'multiple';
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

interface ParsedMcQuestion {
  stem: string;
  choices: Array<{ key: string; text: string }>;
  layout: '4col' | '2col' | '1col';
}

function parseMultipleChoiceDisplay(text: string): ParsedMcQuestion | null {
  if (!text) return null;

  // Match A. / B. / C. / D. either at start of line or separated by spaces
  const pattern = /(?:^|\s|\n)([ABCD])\.\s+/g;
  const matches: Array<{ key: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    matches.push({
      key: m[1],
      start: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  // Must find A, B, C, D in exact order (last 4 matches starting with A)
  const firstAIdx = matches.findIndex((x) => x.key === 'A');
  if (firstAIdx < 0) return null;
  const candidate = matches.slice(firstAIdx);
  const expected = ['A', 'B', 'C', 'D'];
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

  const maxLen = Math.max(...choices.map((c) => c.text.length));
  const layout: '4col' | '2col' | '1col' =
    maxLen <= 18 ? '4col' : maxLen <= 42 ? '2col' : '1col';

  return { stem, choices, layout };
}

function parseTrueFalseDisplay(text: string): ParsedMcQuestion | null {
  if (!text) return null;
  const pattern = /(?:^|\s|\n)([abcd])\)\s+/g;
  const matches: Array<{ key: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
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
  return { stem, choices, layout: '1col' };
}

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
  onBatchUpdateAnswers,
}) => {
  const [isAutoAnswering, setIsAutoAnswering] = useState(false);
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

  // Close level popover on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-level-popover]')) {
        setOpenLevelPickerId(null);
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
    onUpdateQuestion(id, { rawText: normalizeVietnameseText(editingTextDraft) });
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

  // Count eligible objective questions (Trắc nghiệm or Đúng/Sai)
  const objectiveQuestionsPayload = useMemo(() => {
    const payload: Array<{
      id: string;
      number: string;
      questionFormat: QuestionMatrixData['questionFormat'];
      clusterText: string;
      text: string;
    }> = [];
    let currentCluster = '';
    let qIdx = 1;
    for (const q of questions) {
      if (q.isSectionHeader) {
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
      if (m.questionFormat === 'Trắc nghiệm' || m.questionFormat === 'Đúng/Sai') {
        payload.push({
          id: q.id,
          number: qNum,
          questionFormat: m.questionFormat,
          clusterText: currentCluster,
          text: q.rawText,
        });
      }
    }
    return payload;
  }, [questions, headerConfig.subjectAndGrade]);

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

        {/* Right: AI Auto-Answer + Level filter pills + Zoom */}
        <div className="flex items-center gap-1.5 flex-wrap">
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
                    className={`absolute -top-3.5 right-1.5 z-20 flex items-center gap-0.5 bg-white border border-stone-300 shadow-md rounded-lg px-1 py-0.5 font-sans text-[10px] transition-opacity no-print print:hidden ${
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
                  return (
                    <div
                      key={item.id}
                      data-paper-block-id={item.id}
                      onClick={() => onSelectQuestion?.(item.id)}
                      className={`group/block relative mt-3 first:mt-1 rounded-r-md border-l-4 border-amber-400 px-3 py-1.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-50 ring-1 ring-amber-300'
                          : 'bg-amber-50/35 hover:bg-amber-50/80'
                      }`}
                    >
                      {renderQuickToolbar()}
                      {isEditingText ? (
                        renderInlineEditor()
                      ) : (
                        <div className="flex items-baseline justify-between gap-2">
                          <div
                            onDoubleClick={() => startEditText(item)}
                            className="font-bold text-[1.02em] text-stone-950 tracking-tight"
                            title="Nhấp đúp để sửa tiêu đề phần"
                          >
                            {normalizeVietnameseText(item.rawText || 'PHẦN MỚI')}
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-0.5 text-[9.5px] font-sans font-bold uppercase tracking-wide text-amber-800 bg-amber-100/90 border border-amber-200 px-1.5 py-0.25 rounded">
                            <Bookmark className="w-2.5 h-2.5" />
                            <span>Phần</span>
                          </span>
                        </div>
                      )}
                    </div>
                  );
                }

                // 2. QUESTION CLUSTER
                if (item.isQuestionCluster) {
                  return (
                    <div
                      key={item.id}
                      data-paper-block-id={item.id}
                      onClick={() => onSelectQuestion?.(item.id)}
                      className={`group/block relative my-2 rounded-md border border-sky-200 border-l-4 border-l-sky-500 px-3 py-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-sky-50 ring-1 ring-sky-400'
                          : 'bg-sky-50/55 hover:bg-sky-50'
                      }`}
                    >
                      {renderQuickToolbar()}
                      {isEditingText ? (
                        renderInlineEditor()
                      ) : (
                        <div
                          onDoubleClick={() => startEditText(item)}
                          className="italic text-[0.94em] text-stone-800 whitespace-pre-wrap leading-relaxed"
                          title="Nhấp đúp để sửa ngữ liệu câu hỏi chùm"
                        >
                          {normalizeVietnameseText(
                            item.rawText || 'Dựa vào ngữ liệu sau để trả lời các câu hỏi:'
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
                const parsedMc =
                  matrix.questionFormat === 'Trắc nghiệm'
                    ? parseMultipleChoiceDisplay(cleanBody)
                    : matrix.questionFormat === 'Đúng/Sai'
                    ? parseTrueFalseDisplay(cleanBody)
                    : null;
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
                        {/* First line: Câu X. [Biết/Hiểu/VD/VDC] (score) + stem */}
                        <div className="leading-relaxed">
                          <span className="font-bold text-stone-950 mr-1.5">
                            Câu {cleanNum}.
                          </span>

                          {/* INLINE COGNITIVE LEVEL BADGE (1-click switcher like screenshot!) */}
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

                          {/* Question stem */}
                          <span
                            onDoubleClick={() => startEditText(item)}
                            className="text-stone-900 whitespace-pre-wrap"
                            title="Nhấp đúp để sửa nội dung câu hỏi"
                          >
                            {parsedMc ? parsedMc.stem : cleanBody || (
                              <span className="italic text-stone-400">
                                (Chưa có nội dung câu hỏi — nhấp đúp để nhập)
                              </span>
                            )}
                          </span>
                        </div>

                        {/* Clickable Multiple-Choice (A/B/C/D) or True/False (a/b/c/d) Options */}
                        {parsedMc && (
                          <div
                            className={`mt-1.5 pl-1 grid gap-x-2 gap-y-1 ${
                              parsedMc.layout === '4col'
                                ? 'grid-cols-2 sm:grid-cols-4'
                                : parsedMc.layout === '2col'
                                ? 'grid-cols-1 sm:grid-cols-2'
                                : 'grid-cols-1'
                            }`}
                          >
                            {parsedMc.choices.map((c) => {
                              const isChosen = selectedAnswers.includes(c.key);
                              const sep = matrix.questionFormat === 'Đúng/Sai' ? ')' : '.';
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
                                    {c.text}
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
                              </>
                            )}

                            {selectedAnswers.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
                                ĐA: {selectedAnswers.join(', ')}
                              </span>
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

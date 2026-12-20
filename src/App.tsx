import React, { useState } from 'react';
import { ExamHeaderConfig, QuestionItem } from './types';
import { SAMPLE_EXAMS, buildQuestionsFromRawTexts } from './utils/sampleExams';
import ExamMatrixView from './components/ExamMatrixView';
import AnnotatedExamPaperView, { BlockKind } from './components/AnnotatedExamPaperView';
import ExamHeaderConfigModal from './components/ExamHeaderConfigModal';
import ImportExamModal, {
  MatrixPredictionResult,
  ScorePredictionResult,
} from './components/ImportExamModal';
import ShuffleExamModal from './components/ShuffleExamModal';
import UserMenu from './components/UserMenu';
import { exportMatrixToDocx } from './utils/docxExporter';
import {
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  Download,
  Printer,
  Sparkles,
  UploadCloud,
  Columns2,
} from 'lucide-react';

/**
 * Renumber questions strictly in sequential order (Câu 1, Câu 2, Câu 3...)
 * Section headers and question clusters are excluded from numbering.
 */
function renumberQuestionList(list: QuestionItem[]): QuestionItem[] {
  let counter = 1;
  return list.map((item) => {
    if (item.isSectionHeader || item.isQuestionCluster) {
      return { ...item, number: '' };
    }
    return { ...item, number: `Câu ${counter++}` };
  });
}

export default function App() {
  // Active header configuration
  const [headerConfig, setHeaderConfig] = useState<ExamHeaderConfig>(
    SAMPLE_EXAMS[0].header
  );

  // Questions and matrix items state
  const [questions, setQuestions] = useState<QuestionItem[]>(() =>
    renumberQuestionList(buildQuestionsFromRawTexts(SAMPLE_EXAMS[0].rawQuestions))
  );

  // Header, Import & Shuffle modal states
  const [isHeaderModalOpen, setIsHeaderModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isShuffleModalOpen, setIsShuffleModalOpen] = useState(false);
  const [isExportingWord, setIsExportingWord] = useState(false);

  // Side-by-side workspace state (Annotated Exam Paper + Matrix Table)
  const [viewMode, setViewMode] = useState<'split' | 'matrix' | 'paper'>('split');
  const [splitRatio, setSplitRatio] = useState<number>(43);
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const splitContainerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  React.useEffect(() => {
    if (!isResizingSplit) return;
    const handleMove = (e: MouseEvent) => {
      if (!splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.max(28, Math.min(68, pct)));
    };
    const handleUp = () => setIsResizingSplit(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isResizingSplit]);

  const scoreScale: 10 | 100 = headerConfig.scoreScale === 100 ? 100 : 10;

  const handleScoreScaleChange = (nextScale: 10 | 100) => {
    setHeaderConfig((prev) => ({ ...prev, scoreScale: nextScale }));
  };

  // Stage 1 callback: load detected structure immediately into matrix table
  const handleApplyImportStructure = (
    detectedHeader: Partial<ExamHeaderConfig>,
    items: QuestionItem[],
    detectedScoreScale: 10 | 100
  ) => {
    setHeaderConfig((prev) => ({
      ...prev,
      ...detectedHeader,
      scoreScale: detectedScoreScale,
    }));
    setQuestions(renumberQuestionList(items));
    setViewMode('split');
    setSelectedQuestionId(null);
  };

  // Stage 2 callback: merge AI-predicted topic, item type, YCCĐ, level, and grade
  const handleApplyImportMatrix = (predictions: MatrixPredictionResult[]) => {
    const byId = new Map<string, MatrixPredictionResult>();
    predictions.forEach((p) => {
      if (p.id) byId.set(p.id, p);
    });

    setQuestions((prev) =>
      prev.map((q) => {
        if (q.isSectionHeader || q.isQuestionCluster) return q;
        const pred = byId.get(q.id);
        if (!pred) return q;
        return {
          ...q,
          matrix: {
            topic: pred.topic || q.matrix?.topic || 'Chuyên đề chung',
            itemTypeDescription:
              pred.itemTypeDescription || q.matrix?.itemTypeDescription || '',
            assessmentObjective:
              pred.assessmentObjective || q.matrix?.assessmentObjective || '',
            level: pred.level || q.matrix?.level || 'NB',
            grade: pred.grade || q.matrix?.grade || '10',
            questionFormat: q.matrix?.questionFormat || 'Trắc nghiệm',
            score: q.matrix?.score ?? 0,
          },
        };
      })
    );
  };

  // Stage 3 callback: merge AI-predicted scores normalized to 10 or 100 scale
  const handleApplyImportScores = (
    scores: ScorePredictionResult[],
    finalScale: 10 | 100
  ) => {
    const byId = new Map<string, number>();
    scores.forEach((s) => {
      if (s.id) byId.set(s.id, s.score);
    });

    setHeaderConfig((prev) => ({ ...prev, scoreScale: finalScale }));
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.isSectionHeader || q.isQuestionCluster) return q;
        if (!byId.has(q.id)) return q;
        const nextScore = byId.get(q.id) ?? 0;
        return {
          ...q,
          matrix: q.matrix
            ? { ...q.matrix, score: nextScore }
            : {
                topic: 'Chuyên đề chung',
                itemTypeDescription: '',
                assessmentObjective: '',
                level: 'NB',
                grade: '10',
                questionFormat: 'Trắc nghiệm',
                score: nextScore,
              },
        };
      })
    );
  };

  // Load a sample preset
  const handleLoadSample = (sampleId: string) => {
    const found = SAMPLE_EXAMS.find((s) => s.id === sampleId) || SAMPLE_EXAMS[0];
    setHeaderConfig(found.header);
    const initialQuestions = buildQuestionsFromRawTexts(found.rawQuestions);
    setQuestions(renumberQuestionList(initialQuestions));
  };

  // Reset to an empty starting template
  const handleResetEmptyMatrix = () => {
    const emptyTemplate: QuestionItem[] = [
      {
        id: `sec-${Date.now()}-1`,
        number: '',
        rawText: 'PHẦN I. CÂU TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN (3.0 điểm)',
        isSectionHeader: true,
        status: 'completed',
      },
      {
        id: `q-${Date.now()}-1`,
        number: 'Câu 1',
        rawText: 'Nội dung câu hỏi...',
        status: 'completed',
        matrix: {
          topic: 'Chuyên đề 1',
          itemTypeDescription: 'Nhận biết khái niệm',
          assessmentObjective: 'Nhận biết các kiến thức cốt lõi',
          level: 'NB',
          grade: '6',
          questionFormat: 'Trắc nghiệm',
          score: 0.25,
        },
      },
      {
        id: `q-${Date.now()}-2`,
        number: 'Câu 2',
        rawText: 'Nội dung câu hỏi...',
        status: 'completed',
        matrix: {
          topic: 'Chuyên đề 1',
          itemTypeDescription: 'Thông hiểu tính chất',
          assessmentObjective: 'Giải thích được các hiện tượng cơ bản',
          level: 'TH',
          grade: '6',
          questionFormat: 'Trắc nghiệm',
          score: 0.25,
        },
      },
      {
        id: `sec-${Date.now()}-2`,
        number: '',
        rawText: 'PHẦN II. CÂU TRẮC NGHIỆM ĐÚNG SAI (4.0 điểm)',
        isSectionHeader: true,
        status: 'completed',
      },
      {
        id: `q-${Date.now()}-3`,
        number: 'Câu 3',
        rawText: 'Nội dung câu hỏi...',
        status: 'completed',
        matrix: {
          topic: 'Chuyên đề 2',
          itemTypeDescription: 'Đúng sai tổng hợp',
          assessmentObjective: 'Phân tích và đánh giá tính đúng sai của từng mệnh đề',
          level: 'VD',
          grade: '6',
          questionFormat: 'Đúng/Sai',
          score: 1.0,
        },
      },
    ];
    setQuestions(renumberQuestionList(emptyTemplate));
  };

  // Add row (question, section header, or question cluster) at any position
  const handleAddRow = (
    type: 'question' | 'section' | 'cluster',
    atIndex: number,
    presetData?: Partial<QuestionItem>
  ) => {
    let newItem: QuestionItem;
    const nowId = `item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    if (type === 'section') {
      const existingSections = questions.filter((q) => q.isSectionHeader).length;
      const defaultText =
        existingSections === 0
          ? 'PHẦN I. CÂU TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN (3.0 điểm)'
          : existingSections === 1
          ? 'PHẦN II. CÂU TRẮC NGHIỆM ĐÚNG SAI (4.0 điểm)'
          : existingSections === 2
          ? 'PHẦN III. CÂU TRẮC NGHIỆM TRẢ LỜI NGẮN (2.0 điểm)'
          : existingSections === 3
          ? 'PHẦN IV. TỰ LUẬN (1.0 điểm)'
          : `PHẦN ${existingSections + 1}.`;

      newItem = {
        id: nowId,
        number: '',
        rawText: presetData?.rawText || defaultText,
        isSectionHeader: true,
        status: 'completed',
        ...presetData,
      };
    } else if (type === 'cluster') {
      newItem = {
        id: nowId,
        number: '',
        rawText:
          presetData?.rawText ||
          'Dựa vào ngữ liệu / văn bản sau để trả lời các câu hỏi:',
        isQuestionCluster: true,
        status: 'completed',
        ...presetData,
      };
    } else {
      // Normal Question
      const prevQ = atIndex >= 0 && atIndex < questions.length ? questions[atIndex]?.matrix : undefined;
      const grade = prevQ?.grade || headerConfig.subjectAndGrade.match(/\d+/)?.[0] || '6';
      const topic = prevQ?.topic || 'Chuyên đề mới';

      newItem = {
        id: nowId,
        number: '',
        rawText: 'Nội dung câu hỏi...',
        status: 'completed',
        matrix: {
          topic,
          itemTypeDescription: prevQ?.itemTypeDescription || 'Bài tập nhận biết',
          assessmentObjective: 'Kiểm tra kiến thức cơ bản theo yêu cầu cần đạt',
          level: 'NB',
          grade,
          questionFormat: prevQ?.questionFormat || 'Trắc nghiệm',
          score: prevQ?.score || 0.25,
        },
        ...presetData,
      };
    }

    const nextList = [...questions];
    if (atIndex < 0) {
      nextList.unshift(newItem);
    } else {
      nextList.splice(atIndex + 1, 0, newItem);
    }

    setQuestions(renumberQuestionList(nextList));
  };

  // Delete row at any position
  const handleDeleteRow = (id: string) => {
    const nextList = questions.filter((q) => q.id !== id);
    setQuestions(renumberQuestionList(nextList));
  };

  // Move row up or down
  const handleMoveRow = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === questions.length - 1) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const nextList = [...questions];
    const [moved] = nextList.splice(index, 1);
    nextList.splice(targetIndex, 0, moved);

    setQuestions(renumberQuestionList(nextList));
  };

  // Duplicate row
  const handleDuplicateRow = (index: number) => {
    const target = questions[index];
    if (!target) return;

    const cloned: QuestionItem = {
      ...target,
      id: `clone-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      matrix: target.matrix ? { ...target.matrix } : undefined,
    };

    const nextList = [...questions];
    nextList.splice(index + 1, 0, cloned);
    setQuestions(renumberQuestionList(nextList));
  };

  // Reorder rows via drag-and-drop
  const handleReorderRows = (sourceIndex: number, destinationIndex: number) => {
    if (sourceIndex === destinationIndex) return;
    const nextList = [...questions];
    const [moved] = nextList.splice(sourceIndex, 1);
    nextList.splice(destinationIndex, 0, moved);
    setQuestions(renumberQuestionList(nextList));
  };

  // Update specific question field
  const handleUpdateQuestion = (id: string, partial: Partial<QuestionItem>) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, ...partial } : q))
    );
  };

  // Reclassify any block directly from the annotated exam paper (Phần <-> Chùm <-> Câu)
  const handleChangeBlockKind = (id: string, nextKind: BlockKind) => {
    setQuestions((prev) => {
      const idx = prev.findIndex((q) => q.id === id);
      if (idx < 0) return prev;
      const target = prev[idx];
      const nextList = [...prev];

      if (nextKind === 'section') {
        nextList[idx] = {
          ...target,
          isSectionHeader: true,
          isQuestionCluster: false,
          number: '',
        };
      } else if (nextKind === 'cluster') {
        nextList[idx] = {
          ...target,
          isSectionHeader: false,
          isQuestionCluster: true,
          number: '',
        };
      } else {
        // Convert to normal question (inherit grade/topic from nearest question if available)
        const nearestQ =
          prev
            .slice(0, idx)
            .reverse()
            .find((q) => !q.isSectionHeader && !q.isQuestionCluster) ||
          prev.slice(idx + 1).find((q) => !q.isSectionHeader && !q.isQuestionCluster);
        const fallbackGrade =
          nearestQ?.matrix?.grade ||
          headerConfig.subjectAndGrade.match(/\d+/)?.[0] ||
          '10';
        nextList[idx] = {
          ...target,
          isSectionHeader: false,
          isQuestionCluster: false,
          matrix: target.matrix || {
            topic: nearestQ?.matrix?.topic || 'Chuyên đề chung',
            itemTypeDescription: nearestQ?.matrix?.itemTypeDescription || '',
            assessmentObjective:
              'Kiểm tra kiến thức theo yêu cầu cần đạt',
            level: 'NB',
            grade: fallbackGrade,
            questionFormat: nearestQ?.matrix?.questionFormat || 'Trắc nghiệm',
            score: scoreScale === 100 ? 2.5 : 0.25,
          },
        };
      }

      return renumberQuestionList(nextList);
    });
  };

  // Merge a block's text into the immediately preceding block (fixes over-splitting by AI)
  const handleMergeWithPrevious = (id: string) => {
    setQuestions((prev) => {
      const idx = prev.findIndex((q) => q.id === id);
      if (idx <= 0) return prev;
      const prevItem = prev[idx - 1];
      const currItem = prev[idx];
      const mergedText = [prevItem.rawText, currItem.rawText]
        .map((t) => (t || '').trim())
        .filter(Boolean)
        .join('\n');

      const nextList = [...prev];
      nextList[idx - 1] = { ...prevItem, rawText: mergedText };
      nextList.splice(idx, 1);
      setSelectedQuestionId(prevItem.id);
      return renumberQuestionList(nextList);
    });
  };

  // Batch apply AI-predicted correct answers atomically
  const handleBatchUpdateAnswers = (
    updates: Array<{
      id: string;
      correctAnswers: string[];
      selectionMode: 'single' | 'multiple';
    }>
  ) => {
    const map = new Map(updates.map((u) => [u.id, u]));
    setQuestions((prev) =>
      prev.map((q) => {
        const hit = map.get(q.id);
        if (!hit) return q;
        const isTfStatements =
          q.matrix?.questionFormat === 'Đúng/Sai' &&
          (q.choiceDisplay === 'dropdown_statements' ||
            (Array.isArray(q.choices) &&
              q.choices.length >= 2 &&
              q.choices.every((c) => /^[a-h]$/i.test(String(c.key || '').trim()))));
        let nextStatementAnswers = q.statementAnswers;
        if (isTfStatements) {
          const keys =
            Array.isArray(q.choices) && q.choices.length >= 2
              ? q.choices.map((c) => String(c.key).trim())
              : ['a', 'b', 'c', 'd'];
          const trueSet = new Set(hit.correctAnswers.map((k) => k.toLowerCase()));
          nextStatementAnswers = {};
          for (const k of keys) {
            nextStatementAnswers[k] = trueSet.has(k.toLowerCase()) ? 'Đ' : 'S';
          }
        }
        return {
          ...q,
          correctAnswers: hit.correctAnswers,
          selectionMode: hit.selectionMode,
          ...(isTfStatements ? { statementAnswers: nextStatementAnswers } : {}),
        };
      })
    );
  };

  // Batch apply AI-normalized question structure (stem + choices + format + selectionMode + choiceDisplay)
  const handleBatchUpdateNormalized = (
    updates: Array<{
      id: string;
      isObjective: boolean;
      questionFormat: 'Trắc nghiệm' | 'Đúng/Sai' | 'Trả lời ngắn' | 'Tự luận';
      selectionMode: 'single' | 'multiple';
      choiceDisplay?: 'buttons' | 'dropdown_prefix' | 'dropdown_statements';
      stem: string;
      choices: Array<{ key: string; text: string }>;
    }>
  ) => {
    const map = new Map(updates.map((u) => [u.id, u]));
    setQuestions((prev) =>
      prev.map((q) => {
        const hit = map.get(q.id);
        if (!hit) return q;
        const baseMatrix = q.matrix || {
          topic: 'Chuyên đề chung',
          itemTypeDescription: '',
          assessmentObjective: '',
          level: 'NB' as const,
          grade: headerConfig.subjectAndGrade.match(/\d+/)?.[0] || '9',
          questionFormat: hit.questionFormat,
          score: 0.25,
        };
        if (!hit.isObjective || hit.choices.length < 2) {
          return {
            ...q,
            matrix: { ...baseMatrix, questionFormat: hit.questionFormat },
          };
        }
        const allowedKeys = new Set(hit.choices.map((c) => c.key));
        const filteredAnswers = (q.correctAnswers || []).filter((k) =>
          allowedKeys.has(k)
        );
        const filteredStatementAnswers: Record<string, 'Đ' | 'S'> | undefined =
          hit.choiceDisplay === 'dropdown_statements' && q.statementAnswers
            ? Object.fromEntries(
                Object.entries(q.statementAnswers).filter(([k]) => allowedKeys.has(k))
              )
            : undefined;
        return {
          ...q,
          cleanedQuestionText: hit.stem,
          choices: hit.choices,
          selectionMode: hit.selectionMode,
          choiceDisplay: hit.choiceDisplay,
          correctAnswers: filteredAnswers,
          ...(hit.choiceDisplay === 'dropdown_statements'
            ? { statementAnswers: filteredStatementAnswers }
            : { statementAnswers: undefined }),
          questionType: 'trac_nghiem',
          matrix: {
            ...baseMatrix,
            questionFormat: hit.questionFormat,
          },
        };
      })
    );
  };

  // Quick export Matrix to Word
  const handleQuickExportWord = async () => {
    try {
      setIsExportingWord(true);
      await exportMatrixToDocx(headerConfig, questions);
    } catch (err) {
      console.error('Lỗi khi xuất Word:', err);
      alert('Không thể tạo file Word. Vui lòng thử lại!');
    } finally {
      setIsExportingWord(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-stone-100 text-stone-900 select-none">
      {/* App Header (Top Navigation) */}
      <header
        className="h-14 bg-stone-900 text-white px-4 sm:px-6 flex items-center justify-between shrink-0 z-20 border-b border-stone-800 no-print print:hidden"
        data-print-hide="true"
      >
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-stone-950 flex items-center justify-center font-bold font-serif text-lg shadow-sm">
            ∑
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-white flex items-center gap-2 font-sans">
              <span>Thiết Kế Ma Trận Đề</span>
              <span className="text-[10px] uppercase font-semibold tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30 px-1.5 py-0.5 rounded">
                Chuẩn Bộ GD&ĐT
              </span>
            </h1>
          </div>
        </div>

        {/* Center View Mode Switcher: Song song / Đề / Ma trận */}
        <div className="hidden md:flex items-center bg-stone-800 p-1 rounded-xl border border-stone-700/80 shadow-inner">
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'split'
                ? 'bg-amber-500 text-stone-950 shadow-sm'
                : 'text-stone-300 hover:text-white hover:bg-stone-700/50'
            }`}
            title="Hiển thị song song Đề kiểm tra và Bảng ma trận"
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Song song</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('paper')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'paper'
                ? 'bg-amber-500 text-stone-950 shadow-sm'
                : 'text-stone-300 hover:text-white hover:bg-stone-700/50'
            }`}
            title="Chỉ hiển thị Đề kiểm tra đã nhận diện"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Đề kiểm tra</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('matrix')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'matrix'
                ? 'bg-amber-500 text-stone-950 shadow-sm'
                : 'text-stone-300 hover:text-white hover:bg-stone-700/50'
            }`}
            title="Chỉ hiển thị Bảng ma trận & đặc tả"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Ma trận &amp; Đặc tả</span>
          </button>
        </div>

        {/* Right Action Controls */}
        <div className="flex items-center gap-2">

          {/* AI Import Exam Button */}
          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-semibold shadow-sm"
            title="Import đề thi (.docx, .pdf, .txt hoặc dán) để AI tự động lập ma trận"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Import đề</span>
          </button>

          {/* Quick Header Config Trigger */}
          <button
            type="button"
            onClick={() => setIsHeaderModalOpen(true)}
            className="text-xs bg-stone-800 hover:bg-stone-700 text-stone-200 px-3 py-1.5 rounded-lg border border-stone-700 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
            title="Sửa tên trường, môn thi, lớp, thời gian làm bài..."
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Sửa form đề</span>
          </button>

          {/* Quick Export Word Button */}
          <button
            type="button"
            onClick={handleQuickExportWord}
            disabled={isExportingWord}
            className="text-xs bg-amber-500 hover:bg-amber-400 text-stone-950 px-3.5 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
            title="Xuất ma trận đề sang file Word"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {isExportingWord ? 'Đang xuất...' : 'Xuất Word Ma Trận'}
            </span>
            <span className="sm:hidden">Word</span>
          </button>
          <UserMenu />
        </div>
      </header>

      {/* Main Workspace Area: Side-by-side Annotated Exam Paper + Matrix Table */}
      <main className="flex-1 overflow-hidden relative">
        <div
          ref={splitContainerRef}
          className={`w-full h-full flex flex-col lg:flex-row overflow-hidden ${
            isResizingSplit ? 'select-none cursor-col-resize' : ''
          }`}
        >
          {/* Left Pane: AI-Analyzed & Annotated Exam Paper */}
          {(viewMode === 'split' || viewMode === 'paper') && (
            <div
              className={`${
                viewMode === 'paper'
                  ? 'w-full h-full'
                  : 'w-full h-[45%] lg:h-full lg:shrink-0 border-b lg:border-b-0 lg:border-r border-stone-300'
              } overflow-hidden print:hidden`}
              style={
                viewMode === 'split' && isDesktop
                  ? { flexBasis: `${splitRatio}%` }
                  : undefined
              }
            >
              <AnnotatedExamPaperView
                headerConfig={headerConfig}
                questions={questions}
                scoreScale={scoreScale}
                selectedQuestionId={selectedQuestionId}
                onSelectQuestion={setSelectedQuestionId}
                onUpdateQuestion={handleUpdateQuestion}
                onChangeBlockKind={handleChangeBlockKind}
                onMergeWithPrevious={handleMergeWithPrevious}
                onAddRow={handleAddRow}
                onDeleteRow={handleDeleteRow}
                onEditHeader={() => setIsHeaderModalOpen(true)}
                onOpenImportModal={() => setIsImportModalOpen(true)}
                onOpenShuffleModal={() => setIsShuffleModalOpen(true)}
                onBatchUpdateAnswers={handleBatchUpdateAnswers}
                onBatchUpdateNormalized={handleBatchUpdateNormalized}
              />
            </div>
          )}

          {/* Draggable Resize Handle (Desktop Split Mode) */}
          {viewMode === 'split' && (
            <div
              onMouseDown={() => setIsResizingSplit(true)}
              className="hidden lg:flex w-1.5 bg-stone-200 hover:bg-amber-400 active:bg-amber-500 cursor-col-resize items-center justify-center shrink-0 transition-colors z-10 print:hidden"
              title="Kéo để điều chỉnh độ rộng giữa Đề kiểm tra và Bảng ma trận"
            >
              <div className="w-0.5 h-10 bg-stone-400 rounded-full" />
            </div>
          )}

          {/* Right Pane: Exam Matrix & Specification Table */}
          {(viewMode === 'split' || viewMode === 'matrix') && (
            <div className="flex-1 min-w-0 h-full overflow-hidden">
              <ExamMatrixView
                headerConfig={headerConfig}
                questions={questions}
                onUpdateQuestion={handleUpdateQuestion}
                onAddRow={handleAddRow}
                onDeleteRow={handleDeleteRow}
                onMoveRow={handleMoveRow}
                onReorderRows={handleReorderRows}
                onDuplicateRow={handleDuplicateRow}
                onLoadSample={handleLoadSample}
                onResetEmptyMatrix={handleResetEmptyMatrix}
                onPrint={() => window.print()}
                onEditHeader={() => setIsHeaderModalOpen(true)}
                onUpdateHeaderConfig={(partial) =>
                  setHeaderConfig((prev) => ({ ...prev, ...partial }))
                }
                onOpenImportModal={() => setIsImportModalOpen(true)}
                scoreScale={scoreScale}
                onScoreScaleChange={handleScoreScaleChange}
                selectedQuestionId={selectedQuestionId}
                onSelectQuestion={setSelectedQuestionId}
              />
            </div>
          )}
        </div>
      </main>

      {/* Header Config Modal */}
      <ExamHeaderConfigModal
        isOpen={isHeaderModalOpen}
        onClose={() => setIsHeaderModalOpen(false)}
        config={headerConfig}
        onChange={(newConfig) => setHeaderConfig(newConfig)}
      />

      {/* AI Exam Import Modal */}
      <ImportExamModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        defaultHeader={headerConfig}
        onApplyStructure={handleApplyImportStructure}
        onApplyMatrixPredictions={handleApplyImportMatrix}
        onApplyScores={handleApplyImportScores}
      />

      {/* Shuffle Exam Modal */}
      <ShuffleExamModal
        isOpen={isShuffleModalOpen}
        onClose={() => setIsShuffleModalOpen(false)}
        headerConfig={headerConfig}
        questions={questions}
      />
    </div>
  );
}

// Extracts math expressions from MathType SVG images
export function extractLatexFromMathType(imgUrl: string): string | null {
  if (!imgUrl || typeof imgUrl !== 'string') return null;
  try {
    if (imgUrl.startsWith('data:image/svg+xml')) {
      let svgStr = '';
      if (imgUrl.includes(';base64,')) {
        const base64 = imgUrl.split(';base64,')[1];
        try {
          const binStr = atob(base64);
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
          svgStr = new TextDecoder('utf-8').decode(bytes);
        } catch {
          svgStr = atob(base64);
        }
      } else {
        svgStr = decodeURIComponent(imgUrl.split(',')[1] || '');
      }
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgStr, 'image/svg+xml');
      const textNodes = Array.from(doc.querySelectorAll('text, tspan'));
      const combined = textNodes.map((n) => n.textContent || '').join(' ').trim();
      if (combined) {
        return combined;
      }
    }
    return null;
  } catch {
    return null;
  }
}


import React, { useState, useEffect, useMemo } from 'react';
import { ExamHeaderConfig, QuestionItem, QuestionMatrixData } from '../types';
import { calculateMatrixStatistics, deriveQuestionMatrix } from '../utils/matrixHelper';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import {
  Printer,
  BookOpen,
  FileSpreadsheet,
  SlidersHorizontal,
  Download,
  Plus,
  Trash2,
  Copy,
  GripVertical,
  Bookmark,
  Sparkles,
  ChevronDown,
  Layers,
  RotateCcw,
  CheckCircle2,
  UploadCloud,
} from 'lucide-react';
import { exportMatrixToDocx } from '../utils/docxExporter';

interface ExamMatrixViewProps {
  headerConfig: ExamHeaderConfig;
  questions: QuestionItem[];
  onUpdateQuestion: (id: string, partial: Partial<QuestionItem>) => void;
  onAddRow?: (
    type: 'question' | 'section' | 'cluster',
    atIndex: number,
    presetData?: Partial<QuestionItem>
  ) => void;
  onDeleteRow?: (id: string) => void;
  onMoveRow?: (index: number, direction: 'up' | 'down') => void;
  onReorderRows?: (sourceIndex: number, destinationIndex: number) => void;
  onDuplicateRow?: (index: number) => void;
  onLoadSample?: (sampleId: string) => void;
  onResetEmptyMatrix?: () => void;
  onPrint?: () => void;
  onEditHeader?: () => void;
  onUpdateHeaderConfig?: (partial: Partial<ExamHeaderConfig>) => void;
  onOpenImportModal?: () => void;
  scoreScale?: 10 | 100;
  onScoreScaleChange?: (scale: 10 | 100) => void;
  selectedQuestionId?: string | null;
  onSelectQuestion?: (id: string | null) => void;
}

export default function ExamMatrixView({
  headerConfig,
  questions,
  onUpdateQuestion,
  onAddRow = () => {},
  onDeleteRow = () => {},
  onMoveRow = () => {},
  onReorderRows = () => {},
  onDuplicateRow = () => {},
  onLoadSample,
  onResetEmptyMatrix,
  onPrint,
  onEditHeader,
  onUpdateHeaderConfig,
  onOpenImportModal,
  scoreScale,
  onScoreScaleChange,
  selectedQuestionId,
  onSelectQuestion,
}: ExamMatrixViewProps) {
  const [isExportingWord, setIsExportingWord] = useState<boolean>(false);
  const [activeInsertMenuIndex, setActiveInsertMenuIndex] = useState<number | null>(null);
  const [isSectionPresetMenuOpen, setIsSectionPresetMenuOpen] = useState(false);
  const [isSampleMenuOpen, setIsSampleMenuOpen] = useState(false);

  // Drag and drop state for row reordering
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [dropPosition, setDropPosition] = useState<'top' | 'bottom' | null>(null);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIdx(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `${index}`);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedIdx === null || draggedIdx === index) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const pos = e.clientY < midY ? 'top' : 'bottom';
    setDragOverIdx(index);
    setDropPosition(pos);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    const related = e.relatedTarget as Node | null;
    if (!e.currentTarget.contains(related)) {
      setDragOverIdx(null);
      setDropPosition(null);
    }
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIdx === null || draggedIdx === targetIndex) {
      setDraggedIdx(null);
      setDragOverIdx(null);
      setDropPosition(null);
      return;
    }

    if (onReorderRows) {
      onReorderRows(draggedIdx, targetIndex);
    }

    setDraggedIdx(null);
    setDragOverIdx(null);
    setDropPosition(null);
  };

  const handleDragEnd = () => {
    setDraggedIdx(null);
    setDragOverIdx(null);
    setDropPosition(null);
  };

  // Department name (Tổ bộ môn / Tổ chuyên môn)
  const [departmentName, setDepartmentName] = useState<string>(
    headerConfig.departmentName || 'TỔ KHOA HỌC TỰ NHIÊN'
  );

  useEffect(() => {
    if (headerConfig.departmentName) {
      setDepartmentName(headerConfig.departmentName);
    }
  }, [headerConfig.departmentName]);

  // Bi-directional scroll-into-view when selecting a block in the annotated exam paper
  const matrixScrollRef = React.useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!selectedQuestionId || !matrixScrollRef.current) return;
    const row = matrixScrollRef.current.querySelector(
      `[data-matrix-row-id="${CSS.escape(selectedQuestionId)}"]`
    );
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedQuestionId]);

  // Format school name lines like the exam sheet
  const formattedSchoolLines = useMemo(() => {
    const raw = (headerConfig.schoolName || 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC').trim();
    if (/TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ[\s\n]+KINH\s+BẮC/i.test(raw)) {
      return ['TRƯỜNG PHỔ THÔNG QUỐC TẾ', 'KINH BẮC'];
    }
    if (raw.includes('\n')) {
      return raw.split('\n').map((l) => l.trim()).filter(Boolean);
    }
    return [raw];
  }, [headerConfig.schoolName]);

  // Derive matrix statistics dynamically from current questions
  const stats = calculateMatrixStatistics(questions, headerConfig.subjectAndGrade);
  const activeScale: 10 | 100 = scoreScale || headerConfig.scoreScale || 10;
  const isScoreMatched =
    stats.totalQuestions > 0 && Math.abs(stats.totalScore - activeScale) < 0.01;
  const formatScoreValue = (val: number) => {
    const rounded = Math.round(Number(val || 0) * 100) / 100;
    return activeScale === 100 ? `${rounded}` : rounded.toFixed(2);
  };

  // Handle inline change for a question's matrix property
  const handleMatrixChange = (
    questionId: string,
    field: keyof QuestionMatrixData,
    value: any
  ) => {
    const q = questions.find((item) => item.id === questionId);
    if (!q) return;

    const currentMatrix =
      q.matrix || deriveQuestionMatrix(q.rawText, q.choices, headerConfig.subjectAndGrade);

    const updatedMatrix: QuestionMatrixData = {
      ...currentMatrix,
      [field]: field === 'score' ? Number(value) || 0 : value,
    };

    onUpdateQuestion(questionId, { matrix: updatedMatrix });
  };

  const handlePrintMatrix = () => {
    if (onPrint) {
      onPrint();
    } else {
      window.print();
    }
  };

  // Section Header Presets
  const SECTION_PRESETS = [
    'PHẦN I. CÂU TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN (3.0 điểm)',
    'PHẦN II. CÂU TRẮC NGHIỆM ĐÚNG SAI (4.0 điểm)',
    'PHẦN III. CÂU TRẮC NGHIỆM TRẢ LỜI NGẮN (2.0 điểm)',
    'PHẦN IV. TỰ LUẬN (1.0 điểm)',
    'I. PHẦN ĐỌC HIỂU (4.0 điểm)',
    'II. PHẦN LÀM VĂN (6.0 điểm)',
  ];

  return (
    <div
      ref={matrixScrollRef}
      className="w-full h-full flex flex-col bg-stone-100/60 overflow-y-auto"
    >
      {/* Top Action Bar */}
      <div className="bg-white px-4 sm:px-6 py-3 border-b border-stone-200 shrink-0 flex flex-wrap items-center justify-between gap-3 shadow-2xs no-print print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
            <FileSpreadsheet className="w-4 h-4 text-amber-700" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-stone-900">
                Bảng Ma Trận Đề Kiểm Tra & Bản Đặc Tả
              </h2>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  isScoreMatched
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : 'bg-amber-100 text-amber-900 border-amber-200'
                }`}
                title={
                  isScoreMatched
                    ? `Tổng điểm khớp đúng thang ${activeScale}`
                    : `Tổng điểm hiện tại khác thang điểm mục tiêu ${activeScale}`
                }
              >
                {stats.totalQuestions} câu &bull; {formatScoreValue(stats.totalScore)}/{activeScale} điểm
              </span>

              {onScoreScaleChange && (
                <div className="inline-flex items-center bg-stone-100 p-0.5 rounded-lg border border-stone-200">
                  {([10, 100] as const).map((scale) => (
                    <button
                      key={scale}
                      type="button"
                      onClick={() => onScoreScaleChange(scale)}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                        activeScale === scale
                          ? 'bg-stone-900 text-white shadow-2xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                      title={`Đặt thang điểm chuẩn là ${scale}`}
                    >
                      Thang {scale}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-[11px] text-stone-500">
              Thêm, xóa, chèn phần, câu hỏi chùm và câu hỏi linh hoạt tại bất kỳ vị trí nào
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* AI Import Exam Button */}
          {onOpenImportModal && (
            <button
              type="button"
              onClick={onOpenImportModal}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-semibold shadow-2xs"
              title="Import file đề thi để AI tự động nhận diện cấu trúc, chuyên đề, mức độ và điểm số"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Import đề</span>
            </button>
          )}

          {/* Add Question Button */}
          <button
            type="button"
            onClick={() => onAddRow('question', questions.length - 1)}
            className="text-xs bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-semibold shadow-2xs"
            title="Thêm một câu hỏi mới vào cuối ma trận"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm câu hỏi</span>
          </button>

          {/* Add Section Header Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsSectionPresetMenuOpen(!isSectionPresetMenuOpen)}
              className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1 cursor-pointer font-medium"
              title="Thêm tiêu đề phần thi (Phần I, II, III...)"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-600" />
              <span>+ Tiêu đề phần</span>
              <ChevronDown className="w-3 h-3 text-stone-500" />
            </button>

            {isSectionPresetMenuOpen && (
              <div
                className="absolute right-0 mt-1 w-72 bg-white rounded-lg shadow-xl border border-stone-200 py-1.5 z-40 text-xs font-sans"
                onMouseLeave={() => setIsSectionPresetMenuOpen(false)}
              >
                <div className="px-3 py-1 font-semibold text-stone-500 text-[10px] uppercase border-b border-stone-100">
                  Chọn mẫu tiêu đề phần thi:
                </div>
                {SECTION_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      onAddRow('section', questions.length - 1, { rawText: preset });
                      setIsSectionPresetMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-amber-50 text-stone-800 transition-colors cursor-pointer truncate"
                  >
                    {preset}
                  </button>
                ))}
                <div className="border-t border-stone-100 mt-1 pt-1 px-3">
                  <button
                    type="button"
                    onClick={() => {
                      onAddRow('section', questions.length - 1, { rawText: 'PHẦN MỚI' });
                      setIsSectionPresetMenuOpen(false);
                    }}
                    className="w-full text-left py-1 text-amber-700 font-semibold hover:underline cursor-pointer"
                  >
                    + Tạo tiêu đề phần tùy chỉnh
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Add Question Cluster */}
          <button
            type="button"
            onClick={() => onAddRow('cluster', questions.length - 1)}
            className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
            title="Thêm khối thông tin câu hỏi chùm (ngữ liệu/đoạn trích dùng chung)"
          >
            <BookOpen className="w-3.5 h-3.5 text-sky-600" />
            <span>+ Câu hỏi chùm</span>
          </button>

          {/* Sample Preset Dropdown */}
          {onLoadSample && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsSampleMenuOpen(!isSampleMenuOpen)}
                className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-700 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1 cursor-pointer font-medium"
                title="Nạp cấu trúc ma trận mẫu"
              >
                <Layers className="w-3.5 h-3.5 text-stone-500" />
                <span>Nạp mẫu đề</span>
                <ChevronDown className="w-3 h-3 text-stone-400" />
              </button>

              {isSampleMenuOpen && (
                <div
                  className="absolute right-0 mt-1 w-60 bg-white rounded-lg shadow-xl border border-stone-200 py-1.5 z-40 text-xs font-sans"
                  onMouseLeave={() => setIsSampleMenuOpen(false)}
                >
                  <div className="px-3 py-1 font-semibold text-stone-500 text-[10px] uppercase border-b border-stone-100">
                    Mẫu ma trận có sẵn:
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSample('khtn_lop6_kinhbac');
                      setIsSampleMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-stone-100 text-stone-800 cursor-pointer"
                  >
                    Khoa học tự nhiên 6 (Kinh Bắc)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSample('toan_hoc_ky1_10');
                      setIsSampleMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-stone-100 text-stone-800 cursor-pointer"
                  >
                    Toán 10 - Học kỳ 1 (KNTT)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSample('ngu_van_giua_ky_11');
                      setIsSampleMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-stone-100 text-stone-800 cursor-pointer"
                  >
                    Ngữ văn 11 (Chùm đọc hiểu & Làm văn)
                  </button>
                  {onResetEmptyMatrix && (
                    <div className="border-t border-stone-100 mt-1 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onResetEmptyMatrix();
                          setIsSampleMenuOpen(false);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-rose-50 text-rose-700 cursor-pointer"
                      >
                        Tạo ma trận trống mới
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Export Word Button */}
          <button
            type="button"
            onClick={async () => {
              try {
                setIsExportingWord(true);
                await exportMatrixToDocx(headerConfig, questions);
              } catch (err) {
                console.error('Lỗi khi xuất Word ma trận:', err);
                alert('Không thể tạo file Word ma trận. Vui lòng kiểm tra lại nội dung.');
              } finally {
                setIsExportingWord(false);
              }
            }}
            disabled={isExportingWord}
            className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium shadow-2xs"
            title="Xuất ma trận đề sang file Word (.docx) đúng chuẩn Bộ GD&ĐT"
          >
            <Download className="w-3.5 h-3.5 text-stone-700" />
            <span>{isExportingWord ? 'Đang xuất...' : 'Xuất Word ma trận'}</span>
          </button>

          {/* Print Button */}
          <button
            type="button"
            onClick={handlePrintMatrix}
            className="text-xs bg-stone-900 hover:bg-black active:bg-black text-white px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-semibold shadow-2xs"
            title="In ma trận đề thi ra giấy hoặc xuất file PDF"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>In ma trận đề</span>
          </button>
        </div>
      </div>

      {/* Main Content Area (A4 Document Canvas for Matrix) */}
      <div className="flex-1 p-3 sm:p-6 overflow-y-auto flex justify-center items-start">
        <div
          id="printable-matrix-sheet"
          className="w-full max-w-[1020px] bg-white h-auto shadow-lg rounded-sm p-4 sm:p-8 mb-16 text-stone-900 border border-stone-200 transition-all font-serif print:m-0 print:p-0 print:shadow-none print:border-none print:max-w-none"
        >
          {/* Document Header theo đúng form đề thi */}
          <div className="border-b-2 border-stone-800 pb-4 mb-6 relative">
            {onEditHeader && (
              <button
                type="button"
                onClick={onEditHeader}
                className="absolute top-0 right-0 text-[11px] bg-stone-100 hover:bg-stone-200 text-stone-700 px-2.5 py-1 rounded border border-stone-300 transition-colors flex items-center gap-1 cursor-pointer no-print print:hidden font-sans shadow-2xs"
                title="Sửa thông tin trường, môn, lớp, thời gian thi..."
              >
                <SlidersHorizontal className="w-3 h-3 text-amber-600" />
                <span>Sửa form đề</span>
              </button>
            )}

            <div className="grid grid-cols-12 gap-2 text-center text-xs">
              {/* Cột trái: Tên trường & Tổ bộ môn */}
              <div className="col-span-5 flex flex-col items-center justify-start text-stone-900 leading-tight">
                <div className="font-bold text-xs sm:text-[13px] tracking-tight uppercase font-serif">
                  {formattedSchoolLines.map((line, idx) => (
                    <div key={idx} className="whitespace-nowrap">
                      {line}
                    </div>
                  ))}
                </div>

                {/* Thông tin Tổ bộ môn */}
                <div className="mt-1 w-full max-w-[260px]">
                  <input
                    type="text"
                    value={departmentName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDepartmentName(val);
                      onUpdateHeaderConfig?.({ departmentName: val });
                    }}
                    className="w-full text-center font-bold text-xs uppercase font-serif text-stone-800 bg-transparent hover:bg-stone-100 focus:bg-white focus:ring-1 focus:ring-amber-500 focus:outline-hidden px-1.5 py-0.5 rounded border border-transparent hover:border-stone-300 print:hidden"
                    placeholder="TỔ BỘ MÔN..."
                    title="Nhấp vào đây để chỉnh sửa tên tổ bộ môn"
                  />
                  <div className="hidden print:block text-center font-bold text-xs uppercase font-serif text-stone-800">
                    {departmentName || 'TỔ BỘ MÔN'}
                  </div>
                </div>

                <div className="w-20 sm:w-28 border-b-2 border-stone-800 mt-1" />
              </div>

              {/* Cột phải: Đề kiểm tra, Môn, Lớp, Thời gian */}
              <div className="col-span-7 flex flex-col items-center justify-start text-stone-900 leading-tight">
                <div className="font-bold text-xs sm:text-[13.5px] uppercase font-serif tracking-tight">
                  {headerConfig.examTitle}
                </div>
                <div className="font-bold text-xs sm:text-[13px] mt-1 font-serif">
                  {headerConfig.subjectAndGrade}
                </div>
                {headerConfig.duration && (
                  <div className="text-[11px] sm:text-xs text-stone-800 italic mt-0.5 font-serif">
                    Thời gian làm bài: {headerConfig.duration}{' '}
                    {headerConfig.durationNote ? `(${headerConfig.durationNote})` : ''}
                  </div>
                )}
                <div className="w-36 sm:w-48 border-b-2 border-stone-800 mt-1.5" />
              </div>
            </div>

            {/* Tiêu đề chính */}
            <div className="mt-5 text-center">
              <h1 className="text-base sm:text-lg font-bold text-stone-900 tracking-wide uppercase font-serif">
                BẢNG MA TRẬN & ĐẶC TẢ ĐỀ KIỂM TRA
              </h1>
            </div>
          </div>

          {/* 1. BẢNG CHI TIẾT (BẢNG MA TRẬN ĐẶC TẢ) */}
          <section className="mb-8">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs sm:text-sm font-bold tracking-wide uppercase text-stone-800 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-amber-700 print:hidden" />
                <span>BẢNG CHI TIẾT MA TRẬN ĐỀ KIỂM TRA</span>
              </h2>
              <div className="text-[11px] text-stone-500 font-sans print:hidden flex items-center gap-2">
                <span>
                  Tổng: <strong>{stats.totalQuestions} câu</strong>
                </span>
                <span>&bull;</span>
                <span>
                  Điểm: <strong>{formatScoreValue(stats.totalScore)}/{activeScale} đ</strong>
                </span>
              </div>
            </div>

            {/* Matrix Table with Row Operations */}
            <div className="overflow-x-auto border border-stone-800 rounded-xs">
              <table className="w-full text-xs text-stone-900 border-collapse table-auto">
                <thead>
                  <tr className="bg-stone-100/90 text-stone-900 font-bold border-b border-stone-800 text-center font-serif">
                    <th className="border-r border-stone-800 p-2 w-10 shrink-0">Câu</th>
                    <th className="border-r border-stone-800 p-2 w-36 min-w-[120px] break-words">
                      Chuyên đề/Bài theo SGK
                    </th>
                    <th className="border-r border-stone-800 p-2 w-32 min-w-[110px] break-words">
                      Dạng bài
                    </th>
                    <th className="border-r border-stone-800 p-2 min-w-[160px] break-words">
                      Nội dung kiểm tra / Yêu cầu cần đạt
                    </th>
                    <th className="border-r border-stone-800 p-2 w-16 shrink-0">Mức độ</th>
                    <th className="border-r border-stone-800 p-2 w-12 shrink-0">Lớp</th>
                    <th className="border-r border-stone-800 p-2 w-24 shrink-0">Dạng câu hỏi</th>
                    <th className="border-r border-stone-800 p-2 w-16 shrink-0">Điểm số</th>
                    <th className="p-2 w-24 shrink-0 no-print print:hidden font-sans text-[11px]">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-300">
                  {questions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-stone-400 italic font-sans">
                        Chưa có câu hỏi nào. Hãy nhấp &quot;+ Thêm câu hỏi&quot; hoặc &quot;+ Tiêu đề
                        phần&quot; ở trên để bắt đầu thiết kế ma trận!
                      </td>
                    </tr>
                  ) : (
                    questions.map((question, qIdx) => {
                      // 1. SECTION HEADER ROW
                      if (question.isSectionHeader) {
                        return (
                          <React.Fragment key={question.id}>
                            {/* Insert row divider before this row (hover trigger) */}
                            <tr className="no-print print:hidden group/divider">
                              <td colSpan={9} className="p-0 border-0 h-1 relative">
                                <div className="absolute inset-x-0 -top-2 h-4 flex items-center justify-center opacity-0 group-hover/divider:opacity-100 transition-opacity z-20 pointer-events-auto">
                                  <div className="bg-amber-600 text-white rounded-full px-2.5 py-0.5 shadow-md flex items-center gap-1.5 text-[10px] font-sans font-medium">
                                    <span className="text-amber-200">Chèn trước:</span>
                                    <button
                                      type="button"
                                      onClick={() => onAddRow('question', qIdx - 1)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      + Câu hỏi
                                    </button>
                                    <span>|</span>
                                    <button
                                      type="button"
                                      onClick={() => onAddRow('section', qIdx - 1)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      + Phần
                                    </button>
                                    <span>|</span>
                                    <button
                                      type="button"
                                      onClick={() => onAddRow('cluster', qIdx - 1)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      + Chùm
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>

                            <tr
                              data-matrix-row-id={question.id}
                              onClick={() => onSelectQuestion?.(question.id)}
                              draggable={true}
                              onDragStart={(e) => handleDragStart(e, qIdx)}
                              onDragOver={(e) => handleDragOver(e, qIdx)}
                              onDragLeave={handleDragLeave}
                              onDrop={(e) => handleDrop(e, qIdx)}
                              onDragEnd={handleDragEnd}
                              className={`bg-amber-50/90 border-y-2 border-stone-800 text-stone-900 font-serif transition-all ${
                                selectedQuestionId === question.id
                                  ? 'ring-2 ring-inset ring-amber-500 bg-amber-100/90'
                                  : ''
                              } ${
                                draggedIdx === qIdx ? 'opacity-30 bg-amber-200/50' : ''
                              } ${
                                dragOverIdx === qIdx && dropPosition === 'top'
                                  ? 'border-t-4 border-t-amber-600'
                                  : ''
                              } ${
                                dragOverIdx === qIdx && dropPosition === 'bottom'
                                  ? 'border-b-4 border-b-amber-600'
                                  : ''
                              }`}
                            >
                              <td colSpan={8} className="p-2 px-3 border-r border-stone-300">
                                <div className="flex items-center gap-2">
                                  <span className="shrink-0 bg-amber-200 text-amber-900 font-sans font-bold text-[10px] uppercase px-1.5 py-0.5 rounded-xs">
                                    Tiêu đề phần
                                  </span>
                                  <input
                                    type="text"
                                    value={question.rawText}
                                    onChange={(e) =>
                                      onUpdateQuestion(question.id, { rawText: e.target.value })
                                    }
                                    className="w-full bg-transparent text-xs sm:text-sm font-bold text-stone-900 focus:bg-white focus:ring-1 focus:ring-amber-500 focus:outline-hidden px-1.5 py-0.5 rounded border border-transparent hover:border-amber-300 print:hidden"
                                    placeholder="Tiêu đề phần (ví dụ: PHẦN I. TRẮC NGHIỆM KHÁCH QUAN (3.0 điểm))..."
                                  />
                                  <div className="hidden print:block text-xs sm:text-sm font-bold font-serif">
                                    {question.rawText}
                                  </div>
                                </div>
                              </td>
                              {/* Row action buttons */}
                              <td className="p-1 text-center no-print print:hidden align-middle">
                                <div className="flex items-center justify-center gap-1">
                                  <div
                                    draggable={true}
                                    onDragStart={(e) => handleDragStart(e, qIdx)}
                                    className="p-1 hover:bg-amber-200 active:bg-amber-300 rounded text-stone-400 hover:text-amber-900 cursor-grab active:cursor-grabbing transition-colors flex items-center justify-center select-none"
                                    title="Kéo thả để đổi thứ tự phần này"
                                  >
                                    <GripVertical className="w-4 h-4" />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onAddRow('question', qIdx)}
                                    className="p-1 hover:bg-amber-200 rounded text-amber-800 cursor-pointer"
                                    title="Chèn câu hỏi dưới phần này"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteRow(question.id)}
                                    className="p-1 hover:bg-rose-100 rounded text-rose-600 cursor-pointer"
                                    title="Xóa tiêu đề phần này"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          </React.Fragment>
                        );
                      }

                      // 2. QUESTION CLUSTER ROW
                      if (question.isQuestionCluster) {
                        return (
                          <React.Fragment key={question.id}>
                            <tr className="no-print print:hidden group/divider">
                              <td colSpan={9} className="p-0 border-0 h-1 relative">
                                <div className="absolute inset-x-0 -top-2 h-4 flex items-center justify-center opacity-0 group-hover/divider:opacity-100 transition-opacity z-20 pointer-events-auto">
                                  <div className="bg-sky-600 text-white rounded-full px-2.5 py-0.5 shadow-md flex items-center gap-1.5 text-[10px] font-sans font-medium">
                                    <span className="text-sky-200">Chèn trước:</span>
                                    <button
                                      type="button"
                                      onClick={() => onAddRow('question', qIdx - 1)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      + Câu hỏi
                                    </button>
                                    <span>|</span>
                                    <button
                                      type="button"
                                      onClick={() => onAddRow('section', qIdx - 1)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      + Phần
                                    </button>
                                    <span>|</span>
                                    <button
                                      type="button"
                                      onClick={() => onAddRow('cluster', qIdx - 1)}
                                      className="hover:underline cursor-pointer"
                                    >
                                      + Chùm
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>

                            <tr
                              draggable={true}
                              onDragStart={(e) => handleDragStart(e, qIdx)}
                              onDragOver={(e) => handleDragOver(e, qIdx)}
                              onDragLeave={handleDragLeave}
                              onDrop={(e) => handleDrop(e, qIdx)}
                              onDragEnd={handleDragEnd}
                              className={`bg-sky-50/90 border-y border-stone-400 text-stone-900 font-serif transition-all ${
                                selectedQuestionId === question.id
                                  ? 'ring-2 ring-inset ring-sky-500 bg-sky-100/80'
                                  : ''
                              } ${
                                draggedIdx === qIdx ? 'opacity-30 bg-sky-200/50' : ''
                              } ${
                                dragOverIdx === qIdx && dropPosition === 'top'
                                  ? 'border-t-4 border-t-sky-600'
                                  : ''
                              } ${
                                dragOverIdx === qIdx && dropPosition === 'bottom'
                                  ? 'border-b-4 border-b-sky-600'
                                  : ''
                              }`}
                              data-matrix-row-id={question.id}
                              onClick={() => onSelectQuestion?.(question.id)}
                            >
                              <td colSpan={8} className="p-2 px-3 border-r border-stone-300">
                                <div className="flex items-start gap-2">
                                  <span className="shrink-0 bg-sky-200 text-sky-900 font-sans font-bold text-[10px] uppercase px-1.5 py-0.5 rounded-xs mt-0.5">
                                    Câu hỏi chùm
                                  </span>
                                  <textarea
                                    rows={2}
                                    value={question.rawText}
                                    onChange={(e) =>
                                      onUpdateQuestion(question.id, { rawText: e.target.value })
                                    }
                                    className="w-full bg-transparent text-xs text-stone-900 italic focus:bg-white focus:ring-1 focus:ring-sky-500 focus:outline-hidden px-1.5 py-0.5 rounded border border-transparent hover:border-sky-300 resize-y print:hidden"
                                    placeholder="Thông tin câu hỏi chùm / Ngữ liệu đọc hiểu dùng chung cho nhiều câu hỏi..."
                                  />
                                  <div className="hidden print:block text-xs italic font-serif">
                                    {question.rawText}
                                  </div>
                                </div>
                              </td>
                              {/* Row action buttons */}
                              <td className="p-1 text-center no-print print:hidden align-middle">
                                <div className="flex items-center justify-center gap-1">
                                  <div
                                    draggable={true}
                                    onDragStart={(e) => handleDragStart(e, qIdx)}
                                    className="p-1 hover:bg-sky-200 active:bg-sky-300 rounded text-stone-400 hover:text-sky-900 cursor-grab active:cursor-grabbing transition-colors flex items-center justify-center select-none"
                                    title="Kéo thả để đổi thứ tự câu hỏi chùm này"
                                  >
                                    <GripVertical className="w-4 h-4" />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onAddRow('question', qIdx)}
                                    className="p-1 hover:bg-sky-200 rounded text-sky-800 cursor-pointer"
                                    title="Chèn câu hỏi thuộc chùm này"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteRow(question.id)}
                                    className="p-1 hover:bg-rose-100 rounded text-rose-600 cursor-pointer"
                                    title="Xóa câu hỏi chùm này"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          </React.Fragment>
                        );
                      }

                      // 3. NORMAL QUESTION ROW
                      const matrix =
                        question.matrix ||
                        deriveQuestionMatrix(
                          question.rawText,
                          question.choices,
                          headerConfig.subjectAndGrade
                        );

                      const cleanNum = question.number
                        ? question.number.replace(/^[^\d]*/, '').replace(/[^\d\w].*$/, '') ||
                          `${qIdx + 1}`
                        : `${qIdx + 1}`;

                      const levelColors: Record<string, string> = {
                        NB: 'text-blue-700 bg-blue-50 border-blue-200',
                        TH: 'text-emerald-700 bg-emerald-50 border-emerald-200',
                        VD: 'text-amber-700 bg-amber-50 border-amber-200',
                        VDC: 'text-rose-700 bg-rose-50 border-rose-200',
                      };

                      return (
                        <React.Fragment key={question.id}>
                          {/* Between-row hover divider to insert right here */}
                          <tr className="no-print print:hidden group/divider">
                            <td colSpan={9} className="p-0 border-0 h-1 relative">
                              <div className="absolute inset-x-0 -top-2 h-4 flex items-center justify-center opacity-0 group-hover/divider:opacity-100 transition-opacity z-20 pointer-events-auto">
                                <div className="bg-stone-800 text-white rounded-full px-2.5 py-0.5 shadow-md flex items-center gap-1.5 text-[10px] font-sans font-medium">
                                  <span className="text-stone-300">Chèn tại đây:</span>
                                  <button
                                    type="button"
                                    onClick={() => onAddRow('question', qIdx - 1)}
                                    className="hover:text-amber-300 underline cursor-pointer"
                                  >
                                    + Câu hỏi
                                  </button>
                                  <span>|</span>
                                  <button
                                    type="button"
                                    onClick={() => onAddRow('section', qIdx - 1)}
                                    className="hover:text-amber-300 underline cursor-pointer"
                                  >
                                    + Tiêu đề phần
                                  </button>
                                  <span>|</span>
                                  <button
                                    type="button"
                                    onClick={() => onAddRow('cluster', qIdx - 1)}
                                    className="hover:text-amber-300 underline cursor-pointer"
                                  >
                                    + Câu hỏi chùm
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>

                          <tr
                            data-matrix-row-id={question.id}
                            onClick={() => onSelectQuestion?.(question.id)}
                            draggable={true}
                            onDragStart={(e) => handleDragStart(e, qIdx)}
                            onDragOver={(e) => handleDragOver(e, qIdx)}
                            onDragLeave={handleDragLeave}
                            onDrop={(e) => handleDrop(e, qIdx)}
                            onDragEnd={handleDragEnd}
                            className={`transition-colors align-top group/qrow ${
                              selectedQuestionId === question.id
                                ? 'bg-amber-50/90 ring-2 ring-inset ring-amber-400'
                                : 'hover:bg-stone-50/70'
                            } ${
                              draggedIdx === qIdx ? 'opacity-30 bg-amber-100/50' : ''
                            } ${
                              dragOverIdx === qIdx && dropPosition === 'top'
                                ? 'border-t-2 border-t-amber-600'
                                : ''
                            } ${
                              dragOverIdx === qIdx && dropPosition === 'bottom'
                                ? 'border-b-2 border-b-amber-600'
                                : ''
                            }`}
                          >
                            {/* 1. Câu */}
                            <td className="border-r border-stone-300 p-2 text-center font-bold font-serif whitespace-nowrap bg-stone-50/30">
                              {cleanNum}
                            </td>

                            {/* 2. Chuyên đề/Bài theo SGK */}
                            <td className="border-r border-stone-300 p-1.5 align-top break-words">
                              <textarea
                                rows={2}
                                value={matrix.topic || ''}
                                onChange={(e) =>
                                  handleMatrixChange(question.id, 'topic', e.target.value)
                                }
                                className="w-full bg-transparent hover:bg-stone-100 focus:bg-white focus:ring-1 focus:ring-amber-500 focus:outline-hidden p-1 rounded font-serif text-xs border border-transparent hover:border-stone-300 resize-y leading-snug whitespace-pre-wrap break-words block print:hidden"
                                placeholder="Chuyên đề..."
                              />
                              <div className="hidden print:block font-serif text-xs leading-snug whitespace-pre-wrap break-words">
                                {matrix.topic || '—'}
                              </div>
                            </td>

                            {/* 3. Dạng bài */}
                            <td className="border-r border-stone-300 p-1.5 align-top break-words">
                              <textarea
                                rows={2}
                                value={matrix.itemTypeDescription || ''}
                                onChange={(e) =>
                                  handleMatrixChange(
                                    question.id,
                                    'itemTypeDescription',
                                    e.target.value
                                  )
                                }
                                className="w-full bg-transparent hover:bg-stone-100 focus:bg-white focus:ring-1 focus:ring-amber-500 focus:outline-hidden p-1 rounded font-serif text-xs border border-transparent hover:border-stone-300 resize-y leading-snug whitespace-pre-wrap break-words block print:hidden"
                                placeholder="Dạng bài..."
                              />
                              <div className="hidden print:block font-serif text-xs leading-snug whitespace-pre-wrap break-words">
                                {matrix.itemTypeDescription || '—'}
                              </div>
                            </td>

                            {/* 4. Nội dung kiểm tra */}
                            <td className="border-r border-stone-300 p-1.5 align-top break-words">
                              <textarea
                                rows={2}
                                value={matrix.assessmentObjective || ''}
                                onChange={(e) =>
                                  handleMatrixChange(
                                    question.id,
                                    'assessmentObjective',
                                    e.target.value
                                  )
                                }
                                className="w-full bg-transparent hover:bg-stone-100 focus:bg-white focus:ring-1 focus:ring-amber-500 focus:outline-hidden p-1 rounded font-serif text-xs border border-transparent hover:border-stone-300 resize-y leading-snug whitespace-pre-wrap break-words block print:hidden"
                                placeholder="Mục tiêu / nội dung kiểm tra..."
                              />
                              <div className="hidden print:block font-serif text-xs leading-snug whitespace-pre-wrap break-words">
                                {matrix.assessmentObjective || '—'}
                              </div>
                            </td>

                            {/* 5. Mức độ (NB, TH, VD, VDC) */}
                            <td className="border-r border-stone-300 p-1.5 text-center whitespace-nowrap">
                              <select
                                value={matrix.level || 'NB'}
                                onChange={(e) =>
                                  handleMatrixChange(question.id, 'level', e.target.value)
                                }
                                className={`w-full font-bold text-center text-xs p-1 rounded border cursor-pointer print:hidden ${
                                  levelColors[matrix.level || 'NB'] || 'bg-transparent'
                                }`}
                              >
                                <option value="NB">NB</option>
                                <option value="TH">TH</option>
                                <option value="VD">VD</option>
                                <option value="VDC">VDC</option>
                              </select>
                              <div className="hidden print:block font-bold text-center text-xs">
                                {matrix.level || 'NB'}
                              </div>
                            </td>

                            {/* 6. Lớp */}
                            <td className="border-r border-stone-300 p-1.5 text-center whitespace-nowrap">
                              <input
                                type="text"
                                value={matrix.grade || '6'}
                                onChange={(e) =>
                                  handleMatrixChange(question.id, 'grade', e.target.value)
                                }
                                className="w-full bg-transparent hover:bg-stone-100 focus:bg-white text-center font-bold text-xs p-1 rounded border border-transparent hover:border-stone-300 print:hidden"
                                placeholder="Lớp..."
                              />
                              <div className="hidden print:block font-bold text-center text-xs">
                                {matrix.grade || '—'}
                              </div>
                            </td>

                            {/* 7. Dạng câu hỏi */}
                            <td className="border-r border-stone-300 p-1.5 text-center">
                              <select
                                value={matrix.questionFormat || 'Trắc nghiệm'}
                                onChange={(e) =>
                                  handleMatrixChange(
                                    question.id,
                                    'questionFormat',
                                    e.target.value
                                  )
                                }
                                className="w-full bg-transparent hover:bg-stone-100 focus:bg-white text-xs p-1 rounded border border-transparent hover:border-stone-300 cursor-pointer font-serif print:hidden"
                              >
                                <option value="Trắc nghiệm">Trắc nghiệm</option>
                                <option value="Đúng/Sai">Đúng/Sai</option>
                                <option value="Trả lời ngắn">Trả lời ngắn</option>
                                <option value="Tự luận">Tự luận</option>
                              </select>
                              <div className="hidden print:block text-center text-xs font-serif">
                                {matrix.questionFormat || 'Trắc nghiệm'}
                              </div>
                            </td>

                            {/* 8. Điểm số */}
                            <td className="border-r border-stone-300 p-1.5 text-center whitespace-nowrap">
                              <input
                                type="number"
                                step={activeScale === 100 ? '0.5' : '0.25'}
                                min="0"
                                max={activeScale}
                                value={matrix.score !== undefined ? matrix.score : 0.25}
                                onChange={(e) =>
                                  handleMatrixChange(question.id, 'score', e.target.value)
                                }
                                className="w-16 bg-transparent hover:bg-stone-100 focus:bg-white text-center font-bold text-xs p-1 rounded border border-transparent hover:border-stone-300 print:hidden"
                              />
                              <div className="hidden print:block font-bold text-center text-xs">
                                {formatScoreValue(matrix.score !== undefined ? matrix.score : 0.25)}
                              </div>
                            </td>

                            {/* 9. Thao tác hàng (Action buttons) */}
                            <td className="p-1 text-center no-print print:hidden align-middle">
                              <div className="flex items-center justify-center gap-1">
                                <div
                                  draggable={true}
                                  onDragStart={(e) => handleDragStart(e, qIdx)}
                                  className="p-1 hover:bg-stone-200 active:bg-amber-200 rounded text-stone-400 hover:text-amber-800 cursor-grab active:cursor-grabbing transition-colors flex items-center justify-center select-none"
                                  title="Kéo thả để sắp xếp vị trí câu hỏi này"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onDuplicateRow(qIdx)}
                                  className="p-1 hover:bg-stone-200 rounded text-stone-600 cursor-pointer"
                                  title="Nhân bản dòng này"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onAddRow('question', qIdx)}
                                  className="p-1 hover:bg-amber-100 rounded text-amber-700 cursor-pointer"
                                  title="Chèn câu hỏi mới ngay bên dưới"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteRow(question.id)}
                                  className="p-1 hover:bg-rose-100 rounded text-rose-600 cursor-pointer"
                                  title="Xóa câu hỏi này"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Insert Button */}
            <div className="mt-3 flex items-center justify-center gap-2 no-print print:hidden">
              <button
                type="button"
                onClick={() => onAddRow('question', questions.length - 1)}
                className="text-xs bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold px-4 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5 text-amber-700" />
                <span>Thêm câu hỏi tiếp theo</span>
              </button>
              <button
                type="button"
                onClick={() => onAddRow('section', questions.length - 1)}
                className="text-xs bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-300 font-medium px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Bookmark className="w-3.5 h-3.5 text-amber-600" />
                <span>Thêm phần mới</span>
              </button>
            </div>
          </section>

          {/* 2. BẢNG THỐNG KÊ (GRID TỔNG HỢP) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {/* 2A. BẢNG THỐNG KÊ THEO CHUYÊN ĐỀ */}
            <div className="border border-stone-800 rounded-xs overflow-hidden">
              <div className="bg-stone-100 p-2 border-b border-stone-800 text-center font-bold text-xs uppercase font-serif tracking-wide text-stone-900">
                BẢNG THỐNG KÊ THEO CHUYÊN ĐỀ
              </div>
              <table className="w-full text-xs text-stone-900 border-collapse">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-300 text-center font-semibold font-serif">
                    <th className="border-r border-stone-300 p-2 text-left">
                      Tên chuyên đề/bài theo SGK
                    </th>
                    <th className="border-r border-stone-300 p-2 w-16">Số câu</th>
                    <th className="border-r border-stone-300 p-2 w-16">Điểm</th>
                    <th className="p-2 w-20">% trọng số điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {stats.byTopic.map((item, idx) => (
                    <tr key={`topic-${idx}`} className="hover:bg-stone-50/60">
                      <td className="border-r border-stone-300 p-2 font-serif text-left">
                        {item.topic}
                      </td>
                      <td className="border-r border-stone-300 p-2 text-center font-sans">
                        {item.count}
                      </td>
                      <td className="border-r border-stone-300 p-2 text-center font-sans font-medium">
                        {formatScoreValue(item.totalScore)}
                      </td>
                      <td className="p-2 text-center font-bold font-sans text-amber-900">
                        {item.percentage}%
                      </td>
                    </tr>
                  ))}
                  {stats.byTopic.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-stone-400 italic">
                        Chưa có dữ liệu chuyên đề.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-stone-100/70 border-t-2 border-stone-800 font-bold font-serif">
                    <td className="border-r border-stone-300 p-2 text-left">TỔNG CỘNG</td>
                    <td className="border-r border-stone-300 p-2 text-center font-sans">
                      {stats.totalQuestions}
                    </td>
                    <td className="border-r border-stone-300 p-2 text-center font-sans">
                      {formatScoreValue(stats.totalScore)}
                    </td>
                    <td className="p-2 text-center font-sans text-amber-900">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* 2B. BẢNG THỐNG KÊ THEO MỨC ĐỘ */}
            <div className="border border-stone-800 rounded-xs overflow-hidden">
              <div className="bg-stone-100 p-2 border-b border-stone-800 text-center font-bold text-xs uppercase font-serif tracking-wide text-stone-900">
                BẢNG THỐNG KÊ THEO MỨC ĐỘ
              </div>
              <table className="w-full text-xs text-stone-900 border-collapse">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-300 text-center font-semibold font-serif">
                    <th className="border-r border-stone-300 p-2 text-left">Mức độ</th>
                    <th className="border-r border-stone-300 p-2 w-16">Số câu</th>
                    <th className="border-r border-stone-300 p-2 w-16">Điểm</th>
                    <th className="p-2 w-20">% trọng số điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {stats.byLevel.map((item, idx) => (
                    <tr key={`level-${idx}`} className="hover:bg-stone-50/60">
                      <td className="border-r border-stone-300 p-2 font-serif text-left">
                        {item.label}
                      </td>
                      <td className="border-r border-stone-300 p-2 text-center font-sans">
                        {item.count}
                      </td>
                      <td className="border-r border-stone-300 p-2 text-center font-sans font-medium">
                        {formatScoreValue(item.totalScore)}
                      </td>
                      <td className="p-2 text-center font-bold font-sans text-emerald-900">
                        {item.percentage}%
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-stone-100/70 border-t-2 border-stone-800 font-bold font-serif">
                    <td className="border-r border-stone-300 p-2 text-left">TỔNG CỘNG</td>
                    <td className="border-r border-stone-300 p-2 text-center font-sans">
                      {stats.totalQuestions}
                    </td>
                    <td className="border-r border-stone-300 p-2 text-center font-sans">
                      {formatScoreValue(stats.totalScore)}
                    </td>
                    <td className="p-2 text-center font-sans text-emerald-900">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* 2C. BẢNG THỐNG KÊ THEO LỚP (CHỈ HIỂN THỊ NẾU CÓ TỪ 2 LỚP TRỞ LÊN) */}
          {stats.hasMultipleGrades && (
            <div className="border border-stone-800 rounded-xs overflow-hidden mb-6">
              <div className="bg-stone-100 p-2 border-b border-stone-800 text-center font-bold text-xs uppercase font-serif tracking-wide text-stone-900">
                BẢNG THỐNG KÊ THEO LỚP
              </div>
              <table className="w-full text-xs text-stone-900 border-collapse">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-300 text-center font-semibold font-serif">
                    <th className="border-r border-stone-300 p-2 text-left">Khối Lớp</th>
                    <th className="border-r border-stone-300 p-2 w-20">Số câu</th>
                    <th className="border-r border-stone-300 p-2 w-24">Tổng điểm</th>
                    <th className="p-2 w-32">% trọng số điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {stats.byGrade.map((item, idx) => (
                    <tr key={`grade-${idx}`} className="hover:bg-stone-50/60">
                      <td className="border-r border-stone-300 p-2 font-serif text-left font-bold">
                        Lớp {item.grade}
                      </td>
                      <td className="border-r border-stone-300 p-2 text-center font-sans">
                        {item.count}
                      </td>
                      <td className="border-r border-stone-300 p-2 text-center font-sans font-medium">
                        {formatScoreValue(item.totalScore)}
                      </td>
                      <td className="p-2 text-center font-bold font-sans text-blue-900">
                        {item.percentage}%
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-stone-100/70 border-t-2 border-stone-800 font-bold font-serif">
                    <td className="border-r border-stone-300 p-2 text-left">TỔNG CỘNG</td>
                    <td className="border-r border-stone-300 p-2 text-center font-sans">
                      {stats.totalQuestions}
                    </td>
                    <td className="border-r border-stone-300 p-2 text-center font-sans">
                      {formatScoreValue(stats.totalScore)}
                    </td>
                    <td className="p-2 text-center font-sans text-blue-900">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Signatures Block for Printed Document */}
          <div className="mt-8 pt-4 border-t border-stone-300 grid grid-cols-2 text-center text-xs font-serif leading-relaxed">
            <div>
              <div className="font-bold uppercase">NGƯỜI LẬP MA TRẬN</div>
              <div className="italic text-stone-500 mt-0.5">(Ký và ghi rõ họ tên)</div>
              <div className="h-16" />
            </div>
            <div>
              <div className="italic text-stone-500 mb-1">
                Ngày ..... tháng ..... năm 20...
              </div>
              <div className="font-bold uppercase">DUYỆT CỦA TỔ TRƯỞNG CHUYÊN MÔN</div>
              <div className="italic text-stone-500 mt-0.5">(Ký và ghi rõ họ tên)</div>
              <div className="h-16" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

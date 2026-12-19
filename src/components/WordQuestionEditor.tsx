import React, { useRef, useState } from 'react';
import { QuestionItem } from '../types';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import { RichWordTextEditor } from './RichWordTextEditor';
import {
  FileText,
  Upload,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Sparkles,
  Trash2,
  Split,
  Combine,
  Check,
  Bookmark,
  BookOpen,
  Plus,
  Scissors,
  Wand2,
} from 'lucide-react';

interface WordQuestionEditorProps {
  questions: QuestionItem[];
  isConvertingAll: boolean;
  onFileUpload: (file: File) => void;
  onLoadSample: (sampleId: string) => void;
  onConvertSingle: (questionId: string) => void;
  onRefineQuestionLayout?: (questionId: string) => void;
  refiningQuestionId?: string | null;
  onConvertAll: () => void;
  onUpdateQuestion: (id: string, partial: Partial<QuestionItem>) => void;
  onSplitQuestion: (id: string, splitPosition: number) => void;
  onMergeWithNext: (index: number) => void;
  onDeleteQuestion: (id: string) => void;
  onAddQuestion: (afterIndex: number) => void;
  onAddSectionHeader?: (afterIndex: number) => void;
  onAddQuestionCluster?: (afterIndex: number) => void;
  onOpenManualSplitter: () => void;
}

export const WordQuestionEditor: React.FC<WordQuestionEditorProps> = ({
  questions,
  isConvertingAll,
  onFileUpload,
  onLoadSample,
  onConvertSingle,
  onRefineQuestionLayout,
  refiningQuestionId,
  onConvertAll,
  onUpdateQuestion,
  onSplitQuestion,
  onMergeWithNext,
  onDeleteQuestion,
  onAddQuestion,
  onAddSectionHeader,
  onAddQuestionCluster,
  onOpenManualSplitter,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onFileUpload(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileUpload(file);
    }
  };

  const handleToggleIllustration = (questionId: string, imgIdx: number) => {
    const target = questions.find((q) => q.id === questionId);
    if (!target) return;

    const currentSettings = { ...(target.imageSettings || {}) };
    const prev = currentSettings[imgIdx] || {};
    const willBeIllustration = !prev.isIllustration;

    currentSettings[imgIdx] = {
      ...prev,
      isIllustration: willBeIllustration,
      width: prev.width || 220,
      align: prev.align || 'center',
      layout: prev.layout || 'inline',
    };

    onUpdateQuestion(questionId, {
      imageSettings: currentSettings,
    });
  };

  const handleRemoveImageFromQuestion = (questionId: string, imgIdx: number) => {
    const target = questions.find((q) => q.id === questionId);
    if (!target || !target.images) return;

    const updatedImages = target.images.filter((_, idx) => idx !== imgIdx);
    const updatedSettings: Record<number, any> = {};
    let newCounter = 0;

    target.images.forEach((_, idx) => {
      if (idx !== imgIdx) {
        if (target.imageSettings?.[idx]) {
          updatedSettings[newCounter] = target.imageSettings[idx];
        }
        newCounter++;
      }
    });

    const cleanRaw = target.rawText.replace(new RegExp(`\\[(?:img|image):${imgIdx}\\]`, 'g'), '');
    onUpdateQuestion(questionId, {
      images: updatedImages.length > 0 ? updatedImages : undefined,
      imageSettings: Object.keys(updatedSettings).length > 0 ? updatedSettings : undefined,
      rawText: cleanRaw,
    });
  };

  const pendingCount = questions.filter((q) => q.status === 'pending').length;
  const completedCount = questions.filter((q) => q.status === 'completed').length;

  return (
    <div className="flex flex-col h-full bg-stone-100/60 border-r border-stone-200">
      {/* Top Toolbar */}
      <div className="bg-white border-b border-stone-200 p-4 shrink-0 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-stone-700" />
              <span>Soạn thảo đề thi (Trực tiếp như Word)</span>
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Chỉnh sửa trực tiếp nội dung, in đậm, gạch chân, căn lề và công thức mà không cần thao tác nút phụ
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="hidden"
            />

            <button
              type="button"
              onClick={onOpenManualSplitter}
              className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium shadow-2xs"
              title="Phân cắt ranh giới câu hỏi thủ công giữa các đoạn văn bản / hình ảnh"
            >
              <Scissors className="w-3.5 h-3.5 text-stone-600" />
              <span className="font-semibold">Phân cắt thủ công</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
              title="Tải lên file Word .docx"
            >
              <Upload className="w-3.5 h-3.5 text-stone-600" />
              <span>Tải file Word</span>
            </button>
          </div>
        </div>

        {/* Sample presets / Status selector */}
        <div className="mt-3 pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onLoadSample('khtn_lop6_kinhbac')}
              className="px-2.5 py-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 cursor-pointer font-medium transition-colors flex items-center gap-1 shadow-2xs"
              title="Nạp đề mẫu KHTN 6"
            >
              <FileText className="w-3 h-3 text-stone-600" />
              <span>Đề mẫu KHTN 6</span>
            </button>

            <button
              type="button"
              onClick={() => onAddSectionHeader?.(-1)}
              className="px-2.5 py-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-900 border border-stone-300 cursor-pointer font-medium transition-colors flex items-center gap-1 shadow-2xs text-xs"
              title="Thêm Tiêu đề phần (ví dụ: I. PHẦN ĐỌC HIỂU (4.0 điểm)...)"
            >
              <Bookmark className="w-3.5 h-3.5 text-stone-700" />
              <span>+ Tiêu đề phần</span>
            </button>

            <button
              type="button"
              onClick={() => onAddQuestionCluster?.(-1)}
              className="px-2.5 py-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-900 border border-stone-300 cursor-pointer font-medium transition-colors flex items-center gap-1 shadow-2xs text-xs"
              title="Thêm thông tin câu hỏi chùm (ngữ liệu đọc hiểu dùng chung)"
            >
              <BookOpen className="w-3.5 h-3.5 text-stone-700" />
              <span>+ Câu hỏi chùm</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-stone-600">
            <span>
              Tổng số: <strong className="text-stone-900">{questions.length}</strong> mục
            </span>
            <span className="text-stone-300">|</span>
            <span className="text-emerald-700">
              Đã chuẩn hóa: <strong>{completedCount}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Questions Scrollable List */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`flex-1 overflow-y-auto p-4 space-y-4 transition-colors ${
          isDragOver ? 'bg-stone-200 ring-2 ring-stone-400 ring-inset' : ''
        }`}
      >
        {questions.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center border-2 border-dashed border-stone-300 rounded-xl bg-white">
            <Upload className="w-10 h-10 text-stone-400 mb-3" />
            <p className="font-semibold text-stone-800 text-sm">
              Kéo thả file Word (.docx) vào đây hoặc bấm nút tải lên
            </p>
            <p className="text-xs text-stone-500 mt-1 max-w-sm">
              Hệ thống sẽ tự động tách từng câu hỏi và trích xuất các công thức MathType
            </p>
            <div className="flex items-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => onLoadSample('khtn_lop6_kinhbac')}
                className="px-3.5 py-1.5 bg-stone-800 hover:bg-stone-900 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Nạp đề mẫu KHTN 6</span>
              </button>
            </div>
          </div>
        ) : (
          questions.map((question, index) => {
            // 1. TIÊU ĐỀ PHẦN (Ví dụ: I. PHẦN ĐỌC HIỂU (4,0 điểm))
            if (question.isSectionHeader) {
              return (
                <div
                  key={question.id}
                  className="relative bg-white rounded-xl border border-stone-300 shadow-xs transition-all"
                  style={{ zIndex: questions.length - index + 10 }}
                >
                  <div className="px-4 py-2 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-2 rounded-t-xl">
                    <div className="flex items-center gap-2">
                      <Bookmark className="w-4 h-4 text-stone-700" />
                      <span className="text-xs font-bold text-stone-900 uppercase tracking-wide">
                        Tiêu Đề Phần
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(question.id)}
                      className="p-1 rounded text-stone-400 hover:text-red-600 hover:bg-stone-100 transition-colors cursor-pointer"
                      title="Xóa tiêu đề phần này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-3 bg-white space-y-2">
                    <RichWordTextEditor
                      latexValue={question.rawText}
                      onChange={(val) => onUpdateQuestion(question.id, { rawText: val })}
                      placeholder="Nhập tiêu đề phần (ví dụ: I. PHẦN ĐỌC HIỂU (4,0 điểm))..."
                      minHeight="48px"
                      showColumns={false}
                      showPoints={true}
                      pointPresets={['4,0 điểm', '6,0 điểm', '2,0 điểm', '1,0 điểm']}
                    />
                  </div>

                  {/* Sub-bar */}
                  <div className="px-4 py-1.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[11px] text-stone-500 rounded-b-xl">
                    <span className="italic text-stone-500">Tiêu đề phần</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onAddSectionHeader?.(index)}
                        className="hover:text-stone-900 flex items-center gap-1 cursor-pointer font-medium text-stone-700"
                        title="Thêm tiêu đề phần bên dưới"
                      >
                        <Bookmark className="w-3 h-3" />
                        <span>+ Tiêu đề phần</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddQuestionCluster?.(index)}
                        className="hover:text-stone-900 flex items-center gap-1 cursor-pointer font-medium text-stone-700"
                        title="Thêm câu hỏi chùm bên dưới"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>+ Câu hỏi chùm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddQuestion(index)}
                        className="hover:text-stone-900 flex items-center gap-1 cursor-pointer text-stone-700"
                        title="Chèn thêm một câu hỏi trống bên dưới"
                      >
                        <Plus className="w-3 h-3" />
                        <span>+ Chèn câu hỏi</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            // 2. THÔNG TIN CÂU HỎI CHÙM (Ngữ liệu / văn bản / đọc hiểu dùng chung)
            if (question.isQuestionCluster) {
              return (
                <div
                  key={question.id}
                  className="relative bg-white rounded-xl border border-stone-300 shadow-xs transition-all"
                  style={{ zIndex: questions.length - index + 10 }}
                >
                  <div className="px-4 py-2 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-2 rounded-t-xl">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-stone-700" />
                      <span className="text-xs font-bold text-stone-900 uppercase tracking-wide">
                        Thông Tin Câu Hỏi Chùm
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(question.id)}
                      className="p-1 rounded text-stone-400 hover:text-red-600 hover:bg-stone-100 transition-colors cursor-pointer"
                      title="Xóa câu hỏi chùm này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-3 bg-white space-y-2">
                    <RichWordTextEditor
                      latexValue={question.rawText}
                      onChange={(val) => onUpdateQuestion(question.id, { rawText: val })}
                      placeholder="Nhập yêu cầu chung và nội dung ngữ liệu/văn bản/đoạn trích..."
                      minHeight="140px"
                      showColumns={true}
                      showPoints={false}
                      images={question.images}
                      imageSettings={question.imageSettings}
                      onToggleIllustration={(imgIdx) => handleToggleIllustration(question.id, imgIdx)}
                    />
                  </div>

                  {/* Sub-bar */}
                  <div className="px-4 py-1.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[11px] text-stone-500 rounded-b-xl">
                    <span className="italic text-stone-500">Thông tin ngữ liệu chung</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onAddSectionHeader?.(index)}
                        className="hover:text-stone-900 flex items-center gap-1 cursor-pointer font-medium text-stone-700"
                        title="Thêm tiêu đề phần bên dưới"
                      >
                        <Bookmark className="w-3 h-3" />
                        <span>+ Tiêu đề phần</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddQuestionCluster?.(index)}
                        className="hover:text-stone-900 flex items-center gap-1 cursor-pointer font-medium text-stone-700"
                        title="Thêm câu hỏi chùm bên dưới"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>+ Câu hỏi chùm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddQuestion(index)}
                        className="hover:text-stone-900 flex items-center gap-1 cursor-pointer text-stone-700"
                        title="Chèn thêm một câu hỏi trống bên dưới"
                      >
                        <Plus className="w-3 h-3" />
                        <span>+ Chèn câu hỏi</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            // 3. REGULAR QUESTION CARD: Direct WYSIWYG Editor without edit buttons!
            const isConverting = question.status === 'converting';
            const isCompleted = question.status === 'completed';
            const isError = question.status === 'error';

            return (
              <div
                key={question.id}
                className="relative bg-white rounded-xl border border-stone-300 shadow-xs transition-all"
                style={{ zIndex: questions.length - index + 10 }}
              >
                {/* Card Header: Question Number, Actions */}
                <div className="px-4 py-2 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={question.number || `Câu ${index + 1}`}
                      onChange={(e) => onUpdateQuestion(question.id, { number: e.target.value })}
                      className="text-xs font-bold text-stone-900 bg-white border border-stone-300 px-2 py-0.5 rounded w-24 focus:outline-none focus:ring-1 focus:ring-stone-400"
                      title="Sửa số thứ tự câu"
                    />

                    {isCompleted && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Đã chuẩn hóa</span>
                      </span>
                    )}
                    {isConverting && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-stone-800 animate-pulse">
                        <RefreshCw className="w-3 h-3 animate-spin" />
                        <span>Đang xử lý...</span>
                      </span>
                    )}
                    {isError && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-100 text-red-800">
                        <AlertCircle className="w-3 h-3" />
                        <span>Lỗi</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {/* Requirement 2: AI Hiệu Chỉnh Button (Tối ưu hóa trình bày trên giấy & loại bỏ table) */}
                    {onRefineQuestionLayout && (
                      <button
                        type="button"
                        onClick={() => onRefineQuestionLayout(question.id)}
                        disabled={refiningQuestionId === question.id || isConverting}
                        className="text-xs px-2.5 py-1 rounded border border-amber-600/70 bg-amber-50 hover:bg-amber-100 text-amber-900 transition-colors flex items-center gap-1 cursor-pointer font-medium shadow-2xs"
                        title="AI tối ưu hóa lại phần trình bày câu hỏi cho phù hợp với đề thi trên giấy và loại bỏ các table"
                      >
                        {refiningQuestionId === question.id ? (
                          <>
                            <RefreshCw className="w-3 h-3 animate-spin text-amber-700" />
                            <span>Đang hiệu chỉnh...</span>
                          </>
                        ) : (
                          <>
                            <Wand2 className="w-3 h-3 text-amber-700" />
                            <span>AI hiệu chỉnh</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* Convert single button */}
                    <button
                      type="button"
                      onClick={() => onConvertSingle(question.id)}
                      disabled={isConverting}
                      className={`text-xs px-2.5 py-1 rounded border transition-colors flex items-center gap-1 cursor-pointer font-medium ${
                        isCompleted
                          ? 'bg-stone-100 hover:bg-stone-200 text-stone-700 border-stone-300'
                          : 'bg-stone-800 hover:bg-stone-900 text-white border-stone-800'
                      }`}
                      title="Dùng AI kiểm tra chính tả, dấu câu và công thức chuẩn Bộ GD&ĐT"
                    >
                      {isConverting ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Đang sửa...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3 h-3" />
                          <span>{isCompleted ? 'Chuyển lại' : 'Chuẩn hóa AI'}</span>
                        </>
                      )}
                    </button>

                    {/* Merge with next */}
                    {index < questions.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onMergeWithNext(index)}
                        className="p-1 text-stone-500 hover:text-stone-800 hover:bg-stone-100 rounded transition-colors cursor-pointer"
                        title="Gộp nội dung câu này với câu liền sau"
                      >
                        <Combine className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Delete Question */}
                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(question.id)}
                      className="p-1 text-stone-400 hover:text-red-600 hover:bg-stone-100 rounded transition-colors cursor-pointer"
                      title="Xóa câu hỏi này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Direct WYSIWYG Document Editor Body (Requirement 1 & 2) */}
                <div className="p-3 bg-white space-y-3">
                  <RichWordTextEditor
                    latexValue={question.rawText}
                    onChange={(newVal) => onUpdateQuestion(question.id, { rawText: newVal })}
                    placeholder="Nhập hoặc chỉnh sửa nội dung câu hỏi..."
                    minHeight="100px"
                    showColumns={true}
                    showPoints={true}
                    showMath={true}
                    pointPresets={['0,25 điểm', '0,5 điểm', '1,0 điểm', '1,5 điểm', '2,0 điểm']}
                    onInsertPoint={(pt) => onUpdateQuestion(question.id, { point: pt })}
                    images={question.images}
                    imageSettings={question.imageSettings}
                    onToggleIllustration={(imgIdx) => handleToggleIllustration(question.id, imgIdx)}
                  />

                  {question.errorMessage && (
                    <div className="p-2.5 rounded bg-red-50 text-red-700 text-xs flex items-center gap-1.5 border border-red-200">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{question.errorMessage}</span>
                    </div>
                  )}
                </div>

                {/* Sub-bar */}
                <div className="px-4 py-1.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[11px] text-stone-500 rounded-b-xl">
                  <span>Vị trí #{index + 1}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onAddSectionHeader?.(index)}
                      className="hover:text-stone-900 flex items-center gap-1 cursor-pointer font-medium text-stone-700"
                      title="Thêm tiêu đề phần bên dưới"
                    >
                      <Bookmark className="w-3 h-3" />
                      <span>+ Tiêu đề phần</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddQuestionCluster?.(index)}
                      className="hover:text-stone-900 flex items-center gap-1 cursor-pointer font-medium text-stone-700"
                      title="Thêm câu hỏi chùm bên dưới"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>+ Câu hỏi chùm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddQuestion(index)}
                      className="hover:text-stone-900 flex items-center gap-1 cursor-pointer text-stone-700"
                      title="Chèn thêm một câu hỏi trống bên dưới"
                    >
                      <Plus className="w-3 h-3" />
                      <span>+ Chèn câu hỏi</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Preview Image Modal */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/70 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
          onClick={() => setPreviewImageUrl(null)}
        >
          <div
            className="bg-white p-4 rounded-xl max-w-2xl max-h-[85vh] overflow-auto shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <img src={previewImageUrl} alt="Zoom preview" className="max-w-full h-auto object-contain mx-auto" />
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              className="mt-3 px-3 py-1 bg-stone-800 text-white text-xs rounded block mx-auto cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WordQuestionEditor;

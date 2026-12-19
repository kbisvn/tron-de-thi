import React, { useState, useEffect } from 'react';
import { DocumentBlock } from '../types';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import InlineQuestionText from './InlineQuestionText';
import { Scissors, Check, X, AlertCircle, RefreshCw, Eye, Layers } from 'lucide-react';

interface ManualBoundarySplitterModalProps {
  isOpen: boolean;
  onClose: () => void;
  blocks: DocumentBlock[];
  onApplyBoundaries: (updatedBlocks: DocumentBlock[]) => void;
}

export default function ManualBoundarySplitterModal({
  isOpen,
  onClose,
  blocks,
  onApplyBoundaries,
}: ManualBoundarySplitterModalProps) {
  // Set of block indices that start a new question or section header
  const [startIndices, setStartIndices] = useState<Set<number>>(new Set());

  // Initialize or reset when blocks change or modal opens
  useEffect(() => {
    if (isOpen && blocks.length > 0) {
      const initial = new Set<number>();
      blocks.forEach((b, idx) => {
        if (b.isQuestionStart || b.isSectionHeader) {
          initial.add(idx);
        }
      });
      // Fallback: if no boundary was set, at least start index 0
      if (initial.size === 0) {
        initial.add(0);
      }
      setStartIndices(initial);
    }
  }, [isOpen, blocks]);

  if (!isOpen) return null;

  // Toggle boundary at block index
  const toggleBoundary = (index: number) => {
    if (index === 0) return; // First block is always the beginning
    setStartIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  // Reset to automatic detection
  const handleResetAuto = () => {
    const autoIndices = new Set<number>();
    blocks.forEach((b, idx) => {
      if (b.isQuestionStart || b.isSectionHeader) {
        autoIndices.add(idx);
      }
    });
    if (autoIndices.size === 0 && blocks.length > 0) {
      autoIndices.add(0);
    }
    setStartIndices(autoIndices);
  };

  // Clear all except block 0
  const handleClearAll = () => {
    const single = new Set<number>();
    if (blocks.length > 0) single.add(0);
    setStartIndices(single);
  };

  // Save and apply
  const handleApply = () => {
    let currentQ = 1;
    const updated = blocks.map((b, idx) => {
      const isStart = startIndices.has(idx);
      const isSec = b.isSectionHeader;
      let detectedNum: string | undefined = undefined;

      if (isStart) {
        if (isSec) {
          detectedNum = 'Tiêu đề phần';
        } else {
          detectedNum =
            b.detectedNumber && b.detectedNumber !== 'Tiêu đề phần'
              ? b.detectedNumber
              : `Câu ${currentQ++}`;
        }
      }

      return {
        ...b,
        text: normalizeVietnameseText(b.text),
        isQuestionStart: isStart,
        isSectionHeader: isSec,
        detectedNumber: detectedNum ? normalizeVietnameseText(detectedNum) : undefined,
      };
    });

    onApplyBoundaries(updated);
    onClose();
  };

  // Group blocks by question or section header for visual numbering
  let questionCounter = 0;
  let sectionCounter = 0;
  const questionNumberMap = new Map<number, { label: string; isSection: boolean }>();

  let currentBlockIsSection = false;
  blocks.forEach((b, idx) => {
    if (startIndices.has(idx)) {
      if (b.isSectionHeader) {
        currentBlockIsSection = true;
        sectionCounter++;
      } else {
        currentBlockIsSection = false;
        questionCounter++;
      }
    }
    questionNumberMap.set(idx, {
      label: currentBlockIsSection ? 'Tiêu đề phần' : `Câu ${Math.max(1, questionCounter)}`,
      isSection: currentBlockIsSection,
    });
  });

  const totalQuestionCount = Math.max(1, questionCounter);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-xl shadow-2xl border border-stone-200 w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Scissors className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-stone-900 flex items-center gap-2">
                <span>Xác nhận ranh giới câu hỏi thủ công</span>
                <span className="text-xs bg-blue-100 text-blue-800 font-semibold px-2 py-0.5 rounded-full border border-blue-200">
                  {totalQuestionCount} câu hỏi {sectionCounter > 0 && `+ ${sectionCounter} phần`} (từ {blocks.length} đoạn)
                </span>
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Quy ước: 1. Tiêu đề phần (PHẦN I, PART 1...) | 2. Câu hỏi (Câu 1, Bài 1...) | 3. Ý con/phương án (a, b, c, 1), 2), A, B, C, D)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetAuto}
              className="text-xs text-stone-600 hover:text-stone-900 hover:bg-stone-200/60 px-2.5 py-1.5 rounded-md transition-colors flex items-center gap-1 border border-stone-300 cursor-pointer"
              title="Khôi phục lại nhận diện tự động ban đầu"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Gợi ý tự động</span>
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="text-xs text-stone-600 hover:text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-md transition-colors border border-stone-300 cursor-pointer"
              title="Xóa tất cả ranh giới"
            >
              Xóa ranh giới
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-stone-400 hover:text-stone-700 p-1.5 rounded-lg hover:bg-stone-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Instructions banner */}
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 text-xs text-amber-900 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Quy ước thông minh:</strong> Các ý con như <em>1), 2), a), b), A., B., C., D.</em> được tự động gộp vào câu hỏi chính, không bị tách rời.
            </span>
          </div>
          <span className="font-semibold text-amber-800 hidden md:inline">
            Đang phân chia: {totalQuestionCount} câu hỏi
          </span>
        </div>

        {/* Scrollable Block List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-stone-100/70 space-y-3">
          {blocks.length === 0 ? (
            <div className="py-20 text-center text-stone-400">
              Chưa có dữ liệu đoạn văn bản nào để phân cắt.
            </div>
          ) : (
            blocks.map((block, idx) => {
              const isStart = startIndices.has(idx);
              const qInfo = questionNumberMap.get(idx);
              const isSec = block.isSectionHeader;
              const isSub = block.isSubItemOrChoice;

              return (
                <React.Fragment key={block.id || idx}>
                  {/* Boundary separator button between blocks (only for idx > 0) */}
                  {idx > 0 && (
                    <div className="my-2 flex flex-col items-center">
                      {isStart ? (
                        <button
                          type="button"
                          onClick={() => toggleBoundary(idx)}
                          className="w-full py-2 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer group"
                        >
                          <Scissors className="w-3.5 h-3.5 rotate-90 group-hover:scale-110 transition-transform" />
                          <span>✂ Ranh giới {isSec ? 'tiêu đề phần' : 'câu hỏi mới'} (bấm để hủy bỏ)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleBoundary(idx)}
                          className="w-full py-1.5 px-4 rounded-md border border-dashed border-stone-300 hover:border-blue-400 hover:bg-blue-50/60 text-stone-400 hover:text-blue-700 text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <span className="text-base leading-none font-bold">+</span>
                          <span>Bấm vào đây để đánh dấu bắt đầu câu hỏi mới</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Block Content Card */}
                  <div
                    className={`bg-white rounded-lg p-4 border transition-all shadow-2xs ${
                      isSec
                        ? 'border-l-4 border-l-purple-600 border-purple-200 bg-purple-50/20'
                        : isStart
                        ? 'border-l-4 border-l-blue-600 border-stone-200 ring-1 ring-blue-500/20'
                        : 'border-stone-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isSec ? (
                          <span className="text-xs font-bold px-2.5 py-0.5 rounded bg-purple-700 text-white flex items-center gap-1">
                            Tiêu đề phần {isStart && '(Khởi đầu phần)'}
                          </span>
                        ) : (
                          <span
                            className={`text-xs font-bold px-2 py-0.5 rounded ${
                              isStart
                                ? 'bg-blue-600 text-white'
                                : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {qInfo?.label || 'Câu'} {isStart && '(Đoạn mở đầu)'}
                          </span>
                        )}

                        <span className="text-[11px] text-stone-400 font-mono">
                          Đoạn #{idx + 1}
                        </span>

                        {block.detectedNumber && (
                          <span className="text-[11px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-medium">
                            Khớp: {normalizeVietnameseText(block.detectedNumber)}
                          </span>
                        )}

                        {isSub && (
                          <span className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-300 font-medium">
                            Ý trong câu / Phương án
                          </span>
                        )}
                      </div>

                      {/* MathType / Images indicator badge */}
                      {block.images && block.images.length > 0 && (
                        <span className="text-xs bg-purple-100 text-purple-800 px-2 py-0.5 rounded font-medium border border-purple-200 flex items-center gap-1">
                          <Eye className="w-3 h-3" />
                          {block.images.length} hình ảnh / MathType
                        </span>
                      )}
                    </div>

                    {/* Block Text with inline MathType / images */}
                    <div className="text-sm text-stone-800 leading-relaxed font-sans">
                      <InlineQuestionText text={normalizeVietnameseText(block.text)} images={block.images} />
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between shrink-0">
          <div className="text-xs text-stone-600">
            Tổng cộng: <strong className="text-blue-700">{totalQuestionCount} câu hỏi</strong>{' '}
            {sectionCounter > 0 && <span>và <strong className="text-purple-700">{sectionCounter} tiêu đề phần</strong></span>} sẽ được tạo ra
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-stone-700 hover:text-stone-900 bg-white hover:bg-stone-100 border border-stone-300 rounded-lg transition-colors cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Áp dụng & Phân chia {totalQuestionCount} câu hỏi</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

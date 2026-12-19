import React, { useState } from 'react';
import { ExamHeaderConfig, QuestionItem } from '../types';
import ExamHeaderDisplay from './ExamHeaderDisplay';
import { exportExamTemplateToDocx } from '../utils/docxExporter';
import { deriveQuestionMatrix } from '../utils/matrixHelper';
import { Printer, Download, SlidersHorizontal, FileText, CheckCircle2 } from 'lucide-react';

interface ExamTemplatePreviewProps {
  headerConfig: ExamHeaderConfig;
  questions: QuestionItem[];
  onOpenHeaderModal: () => void;
  onPrint?: () => void;
}

export const ExamTemplatePreview: React.FC<ExamTemplatePreviewProps> = ({
  headerConfig,
  questions,
  onOpenHeaderModal,
  onPrint,
}) => {
  const [isExporting, setIsExporting] = useState(false);

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
    } else {
      window.print();
    }
  };

  const handleExportDocx = async () => {
    try {
      setIsExporting(true);
      await exportExamTemplateToDocx(headerConfig, questions);
    } catch (err) {
      console.error('Lỗi khi xuất Word mẫu đề thi:', err);
      alert('Không thể tạo file Word mẫu đề thi. Vui lòng thử lại!');
    } finally {
      setIsExporting(false);
    }
  };

  const examFontSize = headerConfig.fontSize || '12pt';
  const examLineHeight = headerConfig.lineSpacing === 'compact' ? 1.25 : headerConfig.lineSpacing === 'relaxed' ? 1.8 : 1.5;

  let questionCounter = 1;

  return (
    <div className="w-full h-full flex flex-col bg-stone-100/60 overflow-y-auto">
      {/* Top Action Bar */}
      <div className="bg-white px-5 py-3 border-b border-stone-200 shrink-0 flex flex-wrap items-center justify-between gap-3 shadow-2xs no-print print:hidden">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
            <FileText className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
              <span>Mẫu Khung Đề Thi</span>
              <span className="text-[10px] uppercase font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                Khung trống chuẩn Bộ GD&ĐT
              </span>
            </h2>
            <p className="text-[11px] text-stone-500">
              Trang in & file Word mẫu không có nội dung câu hỏi để giáo viên tải về và soạn đề sau
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenHeaderModal}
            className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-700 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
            title="Sửa thông tin trường, môn, thời gian thi..."
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
            <span>Sửa form đề</span>
          </button>

          <button
            type="button"
            onClick={handleExportDocx}
            disabled={isExporting}
            className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium shadow-2xs"
            title="Tải mẫu đề thi trống dạng Word (.docx) để điền nội dung câu hỏi sau"
          >
            <Download className="w-3.5 h-3.5 text-stone-700" />
            <span>{isExporting ? 'Đang xuất...' : 'Xuất Word mẫu đề thi'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="text-xs bg-stone-900 hover:bg-black text-white px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-semibold shadow-2xs"
            title="In mẫu đề thi ra giấy hoặc lưu PDF"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>In mẫu đề thi</span>
          </button>
        </div>
      </div>

      {/* Main Content: A4 Printable Paper Sheet */}
      <div className="flex-1 p-4 sm:p-6 overflow-y-auto flex justify-center items-start">
        <div
          id="printable-exam-sheet"
          className="w-full max-w-[840px] bg-white min-h-[1050px] shadow-lg rounded-sm p-6 sm:p-12 mb-16 text-stone-900 border border-stone-200 transition-all font-serif print:m-0 print:p-0 print:shadow-none print:border-none print:max-w-none print:min-h-0"
          style={{
            fontSize: examFontSize,
            lineHeight: examLineHeight,
          }}
        >
          {/* Official Exam Header */}
          <ExamHeaderDisplay config={headerConfig} onEdit={onOpenHeaderModal} />

          {/* Exam Questions Container */}
          <div className="mt-4 space-y-4">
            {questions.length === 0 ? (
              <div className="py-20 text-center text-stone-400 italic font-sans text-sm">
                Chưa có câu hỏi nào trong ma trận. Hãy thêm phần và câu hỏi ở tab &quot;Bảng Ma Trận&quot;.
              </div>
            ) : (
              questions.map((question) => {
                // 1. SECTION HEADER
                if (question.isSectionHeader) {
                  return (
                    <div
                      key={question.id}
                      className="section-header-banner pt-3 pb-1 border-b border-stone-800 text-stone-950 font-bold font-serif text-[1.05em] uppercase mb-2 mt-5 first:mt-0 tracking-wide"
                    >
                      {question.rawText || 'PHẦN MỚI'}
                    </div>
                  );
                }

                // 2. QUESTION CLUSTER
                if (question.isQuestionCluster) {
                  return (
                    <div
                      key={question.id}
                      className="my-2 py-1 font-serif text-stone-900 text-xs sm:text-sm whitespace-pre-wrap"
                    >
                      {question.rawText || ''}
                    </div>
                  );
                }

                // 3. NORMAL QUESTION (Ghi: Câu X. (0,25đ) [Chuyên đề | Dạng bài | Dạng câu hỏi | Mức độ])
                const currentNum = questionCounter++;
                const cleanNum = question.number
                  ? question.number.replace(/^[^\d]*/, '').replace(/[^\d\w].*$/, '') || `${currentNum}`
                  : `${currentNum}`;
                const matrix = question.matrix || deriveQuestionMatrix(question.rawText, question.choices, headerConfig.subjectAndGrade);
                const scoreVal = matrix?.score !== undefined ? matrix.score : 0.25;
                const cleanScore = Math.round(scoreVal * 100) / 100;
                const scoreStr = cleanScore.toString().replace('.', ',');
                const scoreText = cleanScore < 1 ? `(${scoreStr}đ)` : `(${scoreStr} điểm)`;

                const noteParts: string[] = [];
                if (matrix?.topic) noteParts.push(matrix.topic.trim());
                if (matrix?.itemTypeDescription) noteParts.push(matrix.itemTypeDescription.trim());
                if (matrix?.questionFormat) noteParts.push(matrix.questionFormat.trim());
                if (matrix?.level) noteParts.push(matrix.level.trim());
                const specNote = noteParts.length > 0 ? `[${noteParts.join(' | ')}]` : '';

                return (
                  <div key={question.id} className="question-render-item py-1.5 text-stone-900 break-inside-avoid flex items-baseline flex-wrap gap-x-2">
                    <span className="font-bold text-xs sm:text-sm font-serif">
                      Câu {cleanNum}. {scoreText}
                    </span>
                    {specNote && (
                      <span className="text-stone-500 italic text-xs font-serif select-all bg-stone-50 px-1 py-0.5 rounded border border-stone-200/60">
                        {specNote}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* End of test banner */}
          <div className="text-center font-bold text-xs uppercase font-serif mt-12 pt-4 border-t border-stone-400 tracking-wider">
            ---------- HẾT ----------
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExamTemplatePreview;

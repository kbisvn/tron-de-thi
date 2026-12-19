import React, { useMemo } from 'react';
import { ExamHeaderConfig } from '../types';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';

interface ExamHeaderDisplayProps {
  config: ExamHeaderConfig;
  onEdit?: () => void;
  isPrintMode?: boolean;
}

export const ExamHeaderDisplay: React.FC<ExamHeaderDisplayProps> = ({
  config,
  onEdit,
  isPrintMode = false,
}) => {
  const schoolName = normalizeVietnameseText(config.schoolName || 'TRƯỜNG THPT CHUYÊN');
  const examTitle = normalizeVietnameseText(config.examTitle || 'ĐỀ KIỂM TRA HỌC KỲ');
  const subjectAndGrade = normalizeVietnameseText(config.subjectAndGrade || 'Môn: Khoa học tự nhiên');
  const duration = normalizeVietnameseText(config.duration || '60 phút');
  const durationNote = normalizeVietnameseText(config.durationNote || '');
  const noteText = normalizeVietnameseText(config.noteText || '');
  const examCode = normalizeVietnameseText(config.examCode || '');

  // Split or format school name lines cleanly so "TRƯỜNG PHỔ THÔNG QUỐC TẾ" is strictly on top and "KINH BẮC" is below
  const formattedSchoolLines = useMemo(() => {
    const raw = schoolName.trim();
    if (/TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ[\s\n]+KINH\s+BẮC/i.test(raw)) {
      return ['TRƯỜNG PHỔ THÔNG QUỐC TẾ', 'KINH BẮC'];
    }
    if (raw.includes('\n')) {
      return raw.split('\n').map((l) => l.trim()).filter(Boolean);
    }
    return [raw];
  }, [schoolName]);

  const isPaperSaver = !!config.savePaperMode;

  return (
    <div
      className={`exam-header-container relative group ${
        !isPrintMode
          ? isPaperSaver
            ? 'hover:bg-amber-50/40 p-2 rounded-lg border border-transparent hover:border-amber-200 transition-colors mb-2'
            : 'hover:bg-amber-50/40 p-3 rounded-lg border border-transparent hover:border-amber-200 transition-colors mb-3'
          : isPaperSaver
          ? 'p-0 mb-2'
          : 'p-0 mb-4'
      }`}
      onClick={!isPrintMode ? onEdit : undefined}
      title={!isPrintMode ? 'Nhấn để chỉnh sửa thông tin tiêu đề đề thi' : undefined}
    >
      {!isPrintMode && onEdit && (
        <button
          type="button"
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 text-xs bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded shadow transition-opacity flex items-center gap-1 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
          Sửa form đề
        </button>
      )}

      {/* Two-column Official Vietnamese Header Layout (Exact match to uploaded image) */}
      <div className="grid grid-cols-12 gap-2 items-start text-stone-900 leading-tight">
        {/* Left Column: School Name */}
        <div className="col-span-5 text-center flex flex-col items-center justify-start">
          <div
            className="font-bold tracking-tight uppercase font-serif leading-snug"
            style={{ fontSize: config.schoolNameFontSize || '13px' }}
          >
            {formattedSchoolLines.map((line, idx) => (
              <div key={idx} className="whitespace-nowrap">
                {line}
              </div>
            ))}
          </div>
          {/* Underline beneath school title, just like in image */}
          <div className="w-20 sm:w-28 border-b-2 border-stone-800 mt-1.5" />
        </div>

        {/* Right Column: Exam Title, Subject, Duration */}
        <div className="col-span-7 text-center flex flex-col items-center">
          <div className="font-bold text-sm sm:text-base uppercase font-serif tracking-tight">
            {examTitle}
          </div>
          <div className="font-bold text-xs sm:text-sm mt-0.5 font-serif">
            {subjectAndGrade}
          </div>
          <div className="text-[11px] sm:text-xs text-stone-800 italic mt-0.5 font-serif">
            Thời gian làm bài: {duration} {durationNote ? `(${durationNote})` : ''}
          </div>
          {/* Underline beneath exam title */}
          <div className="w-36 sm:w-48 border-b-2 border-stone-800 mt-1.5" />
        </div>
      </div>

      {/* Optional Exam Code */}
      {examCode && (
        <div className="flex justify-end mt-2">
          <div className="border border-stone-800 text-[11px] font-bold px-2 py-0.5 rounded font-mono">
            Mã đề: {examCode}
          </div>
        </div>
      )}

      {/* Student Information Section */}
      {config.showStudentInfo && (
        <div className={`${isPaperSaver ? 'mt-2 pt-1' : 'mt-3.5 pt-1.5'} text-xs sm:text-sm font-serif`}>
          <div className="grid grid-cols-12 gap-2 text-stone-800">
            <div className="col-span-7 flex items-baseline">
              <span className="font-medium whitespace-nowrap">Họ và tên thí sinh:</span>
              <span className="flex-1 border-b border-dotted border-stone-500 ml-1.5 min-h-[14px]" />
            </div>
            <div className="col-span-3 flex items-baseline">
              <span className="font-medium whitespace-nowrap">Lớp:</span>
              <span className="flex-1 border-b border-dotted border-stone-500 ml-1.5 min-h-[14px]" />
            </div>
            <div className="col-span-2 flex items-baseline">
              <span className="font-medium whitespace-nowrap">SBD:</span>
              <span className="flex-1 border-b border-dotted border-stone-500 ml-1.5 min-h-[14px]" />
            </div>
          </div>
        </div>
      )}

      {/* Score Box Table (if activated: Điểm số & Lời nhận xét, không có chữ ký) */}
      {config.showScoreBox && (
        <div className={`${isPaperSaver ? 'mt-1.5 text-[11px]' : 'mt-3 text-xs'} grid grid-cols-12 border border-stone-800 text-center font-serif`}>
          <div className="col-span-4 border-r border-stone-800 p-1 bg-stone-100/60">
            <div className="font-bold">ĐIỂM SỐ</div>
            <div className={`${isPaperSaver ? 'h-7' : 'h-10'} flex items-center justify-center text-stone-400 italic`}>
              (Số & Chữ)
            </div>
          </div>
          <div className="col-span-8 p-1 bg-stone-100/60">
            <div className="font-bold">LỜI NHẬN XÉT CỦA GIÁO VIÊN</div>
            <div className={isPaperSaver ? 'h-7' : 'h-10'} />
          </div>
        </div>
      )}

      {/* Note / Instruction */}
      {noteText && (
        <div className="mt-2 text-center text-[11px] italic text-stone-600 font-serif">
          ({noteText})
        </div>
      )}

      {/* Subtle separator below header - centered cleanly */}
      <div className="w-full flex justify-center mt-3 mb-1">
        <div className="w-full border-b border-stone-800" />
      </div>
    </div>
  );
};

export default ExamHeaderDisplay;

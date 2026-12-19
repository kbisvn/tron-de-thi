import React, { useState, useEffect } from 'react';
import { ExamHeaderConfig } from '../types';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import { X, Check, FileText, School, Clock, Sparkles } from 'lucide-react';

interface ExamHeaderConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ExamHeaderConfig;
  onChange: (updated: ExamHeaderConfig) => void;
}

const TEMPLATE_PRESETS = [
  {
    id: 'standard_vn' as const,
    title: 'form đề thi thcs-thpt',
    description: 'Trường THCS & THPT - 2 cột đối xứng chuẩn quy chế',
    preset: {
      schoolName: 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC',
      examTitle: 'ĐỀ KIỂM TRA CUỐI KÌ I NĂM HỌC 2026–2027',
      subjectAndGrade: 'Môn: Khoa học tự nhiên – Lớp 6',
      duration: '60 phút',
      durationNote: 'Không kể thời gian giao đề',
      showStudentInfo: true,
      showScoreBox: false,
    },
  },
  {
    id: 'math_science' as const,
    title: 'form đề thi tiểu học',
    description: 'Bao gồm khung Điểm số và Lời nhận xét của giáo viên',
    preset: {
      schoolName: 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC',
      examTitle: 'ĐỀ KIỂM TRA ĐỊNH KỲ NĂM HỌC 2026–2027',
      subjectAndGrade: 'Môn: Toán – Lớp 5',
      duration: '40 phút',
      durationNote: 'Không kể thời gian phát đề',
      showStudentInfo: true,
      showScoreBox: true,
    },
  },
  {
    id: 'english' as const,
    title: 'form đề thi ngoại ngữ',
    description: 'Trường KINH BAC INTERNATIONAL SCHOOL (English Exam)',
    preset: {
      schoolName: 'KINH BAC INTERNATIONAL SCHOOL',
      examTitle: 'MID-TERM EXAMINATION 2026–2027',
      subjectAndGrade: 'Subject: English Language – Grade 6',
      duration: '45 minutes',
      durationNote: 'Excluding distribution time',
      showStudentInfo: true,
      showScoreBox: false,
    },
  },
];

export const ExamHeaderConfigModal: React.FC<ExamHeaderConfigModalProps> = ({
  isOpen,
  onClose,
  config,
  onChange,
}) => {
  const [formData, setFormData] = useState<ExamHeaderConfig>({ ...config });

  useEffect(() => {
    if (isOpen) {
      setFormData({ ...config });
    }
  }, [isOpen, config]);

  if (!isOpen) return null;

  const handleApplyPreset = (presetKey: typeof TEMPLATE_PRESETS[number]['id']) => {
    const selected = TEMPLATE_PRESETS.find((t) => t.id === presetKey);
    if (selected) {
      setFormData((prev) => ({
        ...prev,
        templateId: presetKey,
        ...selected.preset,
      }));
    }
  };

  const handleSave = () => {
    onChange({
      ...formData,
      schoolName: normalizeVietnameseText(formData.schoolName),
      examTitle: normalizeVietnameseText(formData.examTitle),
      subjectAndGrade: normalizeVietnameseText(formData.subjectAndGrade),
      duration: normalizeVietnameseText(formData.duration),
      durationNote: normalizeVietnameseText(formData.durationNote),
      examCode: normalizeVietnameseText(formData.examCode || ''),
      noteText: normalizeVietnameseText(formData.noteText || ''),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-stone-200 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-stone-900">
                Tùy chỉnh Form tiêu đề đề kiểm tra
              </h3>
              <p className="text-xs text-stone-500">
                Chọn mẫu hoặc chỉnh sửa tên trường, môn thi, thời gian theo đúng quy chế
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-stone-400 hover:text-stone-600 p-1.5 rounded-lg hover:bg-stone-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Quick Presets */}
          <div>
            <label className="text-xs font-semibold text-stone-700 uppercase tracking-wider block mb-2">
              1. Chọn form mẫu đề có sẵn
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {TEMPLATE_PRESETS.map((tmpl) => {
                const isSelected = formData.templateId === tmpl.id;
                return (
                  <button
                    key={tmpl.id}
                    type="button"
                    onClick={() => handleApplyPreset(tmpl.id)}
                    className={`text-left p-3 rounded-lg border text-xs transition-all ${
                      isSelected
                        ? 'border-amber-600 bg-amber-50/70 text-amber-900 ring-1 ring-amber-600'
                        : 'border-stone-200 hover:border-stone-300 hover:bg-stone-50 text-stone-700'
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between mb-1">
                      <span>{tmpl.title}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-amber-600" />}
                    </div>
                    <p className="text-[11px] text-stone-500 line-clamp-2 leading-normal">
                      {tmpl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detailed Fields */}
          <div>
            <label className="text-xs font-semibold text-stone-700 uppercase tracking-wider block mb-3">
              2. Chỉnh sửa chi tiết các trường tiêu đề
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* School Name */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-stone-700 flex items-center gap-1.5">
                    <School className="w-3.5 h-3.5 text-stone-500" />
                    <span>Tên trường / Cơ sở giáo dục (Cột trái)</span>
                  </label>
                  {/* Font Size Selector for School Name (Requirement 4) */}
                  <div className="flex items-center gap-1 text-xs">
                    <span className="text-[11px] text-stone-500 font-medium">Cỡ chữ:</span>
                    <select
                      value={formData.schoolNameFontSize || '13pt'}
                      onChange={(e) => setFormData({ ...formData, schoolNameFontSize: e.target.value })}
                      className="px-2 py-0.5 rounded border border-stone-300 text-xs bg-white text-stone-800 font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
                    >
                      <option value="10pt">10pt (Nhỏ)</option>
                      <option value="11pt">11pt</option>
                      <option value="12pt">12pt (Vừa)</option>
                      <option value="13pt">13pt (Chuẩn)</option>
                      <option value="14pt">14pt (Lớn vừa)</option>
                      <option value="15pt">15pt (Lớn)</option>
                      <option value="16pt">16pt (Rất lớn)</option>
                    </select>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={formData.schoolName}
                  onChange={(e) => setFormData({ ...formData, schoolName: e.target.value })}
                  placeholder="Ví dụ: TRƯỜNG PHỔ THÔNG QUỐC TẾ KINH BẮC"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-sans font-medium"
                />
              </div>

              {/* Department Name */}
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Tổ bộ môn / Tổ chuyên môn (Hiển thị dưới tên trường)
                </label>
                <input
                  type="text"
                  value={formData.departmentName || ''}
                  onChange={(e) => setFormData({ ...formData, departmentName: e.target.value })}
                  placeholder="Ví dụ: TỔ KHOA HỌC TỰ NHIÊN hoặc TỔ CHUYÊN MÔN"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-sans"
                />
              </div>

              {/* Exam Title */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Tiêu đề kỳ thi (Dòng 1 cột phải)
                </label>
                <input
                  type="text"
                  value={formData.examTitle}
                  onChange={(e) => setFormData({ ...formData, examTitle: e.target.value })}
                  placeholder="ĐỀ KIỂM TRA CUỐI KÌ I NĂM HỌC 2026–2027"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-sans"
                />
              </div>

              {/* Subject & Grade */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Môn thi & Lớp (Dòng 2 cột phải)
                </label>
                <input
                  type="text"
                  value={formData.subjectAndGrade}
                  onChange={(e) => setFormData({ ...formData, subjectAndGrade: e.target.value })}
                  placeholder="Môn: Khoa học tự nhiên – Lớp 6"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-sans"
                />
              </div>

              {/* Duration */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-stone-500" />
                  Thời gian làm bài
                </label>
                <input
                  type="text"
                  value={formData.duration}
                  onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                  placeholder="60 phút"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Duration Note */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Chú thích thời gian
                </label>
                <input
                  type="text"
                  value={formData.durationNote}
                  onChange={(e) => setFormData({ ...formData, durationNote: e.target.value })}
                  placeholder="Không kể thời gian giao đề"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Exam Code */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Mã đề thi (để trống nếu không có)
                </label>
                <input
                  type="text"
                  value={formData.examCode}
                  onChange={(e) => setFormData({ ...formData, examCode: e.target.value })}
                  placeholder="Ví dụ: 101, 203..."
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Note / Instruction */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Lời dặn thí sinh
                </label>
                <input
                  type="text"
                  value={formData.noteText}
                  onChange={(e) => setFormData({ ...formData, noteText: e.target.value })}
                  placeholder="Thí sinh không được sử dụng tài liệu."
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* LaTeX Engine (Issue 4) */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Trình biên dịch LaTeX
                </label>
                <select
                  value={formData.latexEngine || 'xelatex'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      latexEngine: e.target.value as 'xelatex' | 'pdflatex',
                    })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                >
                  <option value="xelatex">XeLaTeX / LuaLaTeX (Hỗ trợ Unicode & tiếng Việt hoàn hảo)</option>
                  <option value="pdflatex">pdfLaTeX (Dùng gói vietnam truyền thống)</option>
                </select>
              </div>

              {/* Font Family */}
              <div>
                <label className="text-xs font-medium text-stone-700 mb-1 block">
                  Phông chữ Unicode chính
                </label>
                <select
                  value={formData.fontFamily || 'Times New Roman'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      fontFamily: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                >
                  <option value="Times New Roman">Times New Roman (Chuẩn văn bản sư phạm VN)</option>
                  <option value="DejaVu Serif">DejaVu Serif (Phổ biến trên Linux)</option>
                  <option value="Liberation Serif">Liberation Serif (Chuẩn mã nguồn mở)</option>
                </select>
              </div>
            </div>

            {/* Checkbox Options */}
            <div className="mt-4 pt-4 border-t border-stone-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.showStudentInfo}
                  onChange={(e) => setFormData({ ...formData, showStudentInfo: e.target.checked })}
                  className="rounded border-stone-300 text-amber-600 focus:ring-amber-500 h-4 w-4"
                />
                <span className="text-stone-800 text-xs sm:text-sm">
                  Hiển thị dòng thông tin thí sinh (Họ tên, Lớp, SBD)
                </span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.showScoreBox}
                  onChange={(e) => setFormData({ ...formData, showScoreBox: e.target.checked })}
                  className="rounded border-stone-300 text-amber-600 focus:ring-amber-500 h-4 w-4"
                />
                <span className="text-stone-800 text-xs sm:text-sm">
                  Hiển thị khung Điểm số & Lời nhận xét của giáo viên
                </span>
              </label>
            </div>
          </div>

          {/* Section 3: Paper Saving & Formatting Adjustments (Requirement 1) */}
          <div className="pt-4 border-t border-stone-200">
            <div className="flex items-center justify-between mb-3">
              <label className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                <span>3. Cấu hình định dạng & In tiết kiệm giấy (Font-size, Spacing)</span>
              </label>

              {/* 1-Click Super Paper Saver Preset */}
              <button
                type="button"
                onClick={() =>
                  setFormData((prev) => ({
                    ...prev,
                    fontSize: '10pt',
                    lineSpacing: 'compact',
                    questionSpacing: 'tight',
                    pageMargin: 'narrow',
                    choiceSpacing: 'compact',
                    savePaperMode: true,
                  }))
                }
                className="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 px-2.5 py-1 rounded-md font-semibold transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
                title="Tự động áp dụng cỡ chữ 10pt, giãn dòng gọn, lề hẹp để in vừa ít trang giấy nhất"
              >
                <span>⚡ Bật in siêu tiết kiệm giấy</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 bg-stone-50/70 p-3.5 rounded-lg border border-stone-200 text-xs">
              {/* Font Size */}
              <div>
                <label className="font-semibold text-stone-700 mb-1 block">
                  Cỡ chữ toàn bộ câu hỏi (font-size)
                </label>
                <select
                  value={formData.fontSize || '12pt'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      fontSize: e.target.value as any,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-stone-300 rounded bg-white text-stone-900 font-medium"
                >
                  <option value="10pt">10pt (Siêu tiết kiệm giấy)</option>
                  <option value="11pt">11pt (Gọn gàng vừa vặn)</option>
                  <option value="12pt">12pt (Chuẩn Bộ GD&ĐT)</option>
                  <option value="13pt">13pt (Lớn rõ - Tiểu học)</option>
                </select>
                <span className="text-[10px] text-stone-500 mt-0.5 block">
                  Giảm cỡ chữ giúp dồn được nhiều câu trên 1 trang
                </span>
              </div>

              {/* Line Spacing */}
              <div>
                <label className="font-semibold text-stone-700 mb-1 block">
                  Giãn dòng (line-spacing)
                </label>
                <select
                  value={formData.lineSpacing || 'normal'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      lineSpacing: e.target.value as any,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-stone-300 rounded bg-white text-stone-900 font-medium"
                >
                  <option value="compact">Gọn - 1.18x (Tiết kiệm diện tích)</option>
                  <option value="normal">Chuẩn - 1.35x (Dễ đọc tiêu chuẩn)</option>
                  <option value="relaxed">Thoáng - 1.55x (Rộng rãi)</option>
                </select>
                <span className="text-[10px] text-stone-500 mt-0.5 block">
                  Khoảng cách giữa các dòng văn bản
                </span>
              </div>

              {/* Question Spacing */}
              <div>
                <label className="font-semibold text-stone-700 mb-1 block">
                  Khoảng cách giữa các câu
                </label>
                <select
                  value={formData.questionSpacing || 'normal'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      questionSpacing: e.target.value as any,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-stone-300 rounded bg-white text-stone-900 font-medium"
                >
                  <option value="tight">Sát nhau - 4pt (Tiết kiệm tối đa)</option>
                  <option value="compact">Gọn - 8pt</option>
                  <option value="normal">Chuẩn - 14pt</option>
                  <option value="spacious">Thoáng - 20pt</option>
                </select>
                <span className="text-[10px] text-stone-500 mt-0.5 block">
                  Độ hở giữa các câu hỏi
                </span>
              </div>

              {/* Page Margins */}
              <div>
                <label className="font-semibold text-stone-700 mb-1 block">
                  Lề trang in (margins)
                </label>
                <select
                  value={formData.pageMargin || 'normal'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      pageMargin: e.target.value as any,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-stone-300 rounded bg-white text-stone-900 font-medium"
                >
                  <option value="narrow">Lề hẹp - 12mm (In được nhiều nội dung nhất)</option>
                  <option value="normal">Lề chuẩn - 20mm (Quy chế đề thi)</option>
                  <option value="wide">Lề rộng - 25mm</option>
                </select>
                <span className="text-[10px] text-stone-500 mt-0.5 block">
                  Lề trên, dưới, trái, phải của khổ giấy A4
                </span>
              </div>

              {/* Choice Spacing */}
              <div>
                <label className="font-semibold text-stone-700 mb-1 block">
                  Khoảng cách phương án (A, B, C, D)
                </label>
                <select
                  value={formData.choiceSpacing || 'normal'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      choiceSpacing: e.target.value as any,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-stone-300 rounded bg-white text-stone-900 font-medium"
                >
                  <option value="compact">Gọn gàng (Giảm cách dòng đáp án)</option>
                  <option value="normal">Chuẩn tiêu chuẩn</option>
                  <option value="spacious">Thoáng (Rộng rãi)</option>
                </select>
                <span className="text-[10px] text-stone-500 mt-0.5 block">
                  Khoảng cách giữa các phương án trắc nghiệm
                </span>
              </div>

              {/* Two-column layout checkbox */}
              <div className="flex flex-col justify-center">
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-stone-800">
                  <input
                    type="checkbox"
                    checked={!!formData.twoColumnLayout}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        twoColumnLayout: e.target.checked,
                      })
                    }
                    className="rounded border-stone-300 text-amber-600 focus:ring-amber-500 h-4 w-4"
                  />
                  <span>Bố cục 2 cột (Two-column)</span>
                </label>
                <span className="text-[10px] text-stone-500 mt-0.5">
                  Chia trang in thành 2 cột song song để tiết kiệm giấy
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-3.5 border-t border-stone-200 bg-stone-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm text-stone-600 hover:text-stone-800 font-medium hover:bg-stone-200/60 rounded-lg transition-colors cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 text-sm bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-lg shadow transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            Áp dụng tiêu đề
          </button>
        </div>
      </div>
    </div>
  );
};

export default ExamHeaderConfigModal;

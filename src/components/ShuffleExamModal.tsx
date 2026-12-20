import React, { useState, useMemo } from 'react';
import {
  X,
  Shuffle,
  Download,
  Lock,
  Unlock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileArchive,
  FileText,
  Sparkles,
} from 'lucide-react';
import { ExamHeaderConfig, QuestionItem } from '../types';
import {
  AnswerMarkMode,
  ShuffledExamVariant,
  getShuffleLockSummary,
  shuffleExamVariants,
} from '../utils/examShuffler';
import {
  downloadShuffledExamsZip,
  downloadSingleExamDocx,
} from '../utils/examDocxBuilder';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';

interface ShuffleExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  headerConfig: ExamHeaderConfig;
  questions: QuestionItem[];
}

const MARK_MODE_OPTIONS: Array<{
  value: AnswerMarkMode;
  label: string;
  desc: string;
}> = [
  {
    value: 'red_underline',
    label: 'Bôi đỏ + gạch chân',
    desc: 'Rõ ràng nhất khi in đen trắng lẫn màu',
  },
  {
    value: 'red',
    label: 'Bôi đỏ',
    desc: 'Chữ đáp án đúng in đậm màu đỏ',
  },
  {
    value: 'underline',
    label: 'Gạch chân',
    desc: 'Phù hợp khi photo/in đen trắng',
  },
  {
    value: 'highlight',
    label: 'Tô nền vàng',
    desc: 'Nổi bật như bút dạ quang',
  },
];

export const ShuffleExamModal: React.FC<ShuffleExamModalProps> = ({
  isOpen,
  onClose,
  headerConfig,
  questions,
}) => {
  const [variantCount, setVariantCount] = useState<2 | 4>(4);
  const [startCode, setStartCode] = useState<number>(101);
  const [shuffleChoices, setShuffleChoices] = useState<boolean>(true);
  const [keepFirstOriginal, setKeepFirstOriginal] = useState<boolean>(false);
  const [answerMarkMode, setAnswerMarkMode] = useState<AnswerMarkMode>('red_underline');

  const [variants, setVariants] = useState<ShuffledExamVariant[]>([]);
  const [activeCode, setActiveCode] = useState<string>('');
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [exportingCode, setExportingCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const lockSummary = useMemo(
    () => getShuffleLockSummary(questions, headerConfig.subjectAndGrade),
    [questions, headerConfig.subjectAndGrade]
  );

  const missingAnswerCount = useMemo(() => {
    let missing = 0;
    for (const q of questions) {
      if (q.isSectionHeader || q.isQuestionCluster) continue;
      if (q.matrix?.questionFormat === 'Trắc nghiệm' || q.matrix?.questionFormat === 'Đúng/Sai') {
        if (!q.correctAnswers || q.correctAnswers.length === 0) missing++;
      }
    }
    return missing;
  }, [questions]);

  if (!isOpen) return null;

  const activeVariant =
    variants.find((v) => v.code === activeCode) || variants[0] || null;

  const handleGenerate = () => {
    setFeedback(null);
    const safeStart = Number.isFinite(startCode) && startCode > 0 ? Math.floor(startCode) : 101;
    const generated = shuffleExamVariants(questions, {
      variantCount,
      startCode: safeStart,
      shuffleChoices,
      keepFirstOriginal,
      subjectAndGrade: headerConfig.subjectAndGrade,
    });
    setVariants(generated);
    setActiveCode(generated[0]?.code || '');
    setFeedback({
      type: 'success',
      message: `Đã tạo ${generated.length} mã đề (${generated.map((v) => v.code).join(', ')}) theo đúng quy tắc phần/chùm và khóa trộn.`,
    });
  };

  const handleDownloadZip = async () => {
    if (variants.length === 0 || isExportingZip) return;
    setIsExportingZip(true);
    setFeedback(null);
    try {
      await downloadShuffledExamsZip(headerConfig, variants, answerMarkMode);
      setFeedback({
        type: 'success',
        message: `Đã tải file ZIP gồm ${variants.length} đề học sinh, ${variants.length} đề kèm đáp án và 1 bảng đáp án tổng hợp.`,
      });
    } catch (err) {
      console.error('Lỗi xuất ZIP:', err);
      setFeedback({
        type: 'error',
        message: 'Không thể nén file ZIP đề trộn. Vui lòng thử lại.',
      });
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleDownloadSingle = async (
    variant: ShuffledExamVariant,
    withAnswer: boolean
  ) => {
    const key = `${variant.code}_${withAnswer ? 'ans' : 'clean'}`;
    setExportingCode(key);
    setFeedback(null);
    try {
      await downloadSingleExamDocx(headerConfig, variant.questions, {
        examCode: variant.code,
        answerMarkMode: withAnswer ? answerMarkMode : 'none',
      });
    } catch (err) {
      console.error('Lỗi xuất Word mã đề:', err);
      setFeedback({
        type: 'error',
        message: `Không thể tải mã đề ${variant.code}. Vui lòng thử lại.`,
      });
    } finally {
      setExportingCode(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 no-print print:hidden"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-stone-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500 text-stone-950 flex items-center justify-center">
              <Shuffle className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold leading-tight">
                Trộn đề thi &amp; Xuất Word (.zip)
              </h2>
              <p className="text-[11px] text-stone-300">
                Chỉ trộn trắc nghiệm trong cùng phần (không chùm) hoặc trong cùng một câu hỏi chùm
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-300 hover:text-white hover:bg-stone-800 cursor-pointer"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-stone-50/60">
          {/* Lock status summary banner */}
          <div className="bg-white border border-stone-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                <Unlock className="w-3.5 h-3.5" />
                {lockSummary.shuffleableQuestions} câu trắc nghiệm sẽ trộn
              </span>
              {lockSummary.lockedQuestions > 0 ||
              lockSummary.lockedSections > 0 ||
              lockSummary.lockedClusters > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 text-amber-900 border border-amber-200 font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  Đã khóa {lockSummary.lockedSections} phần, {lockSummary.lockedClusters} chùm ({lockSummary.lockedQuestions} câu giữ nguyên)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-stone-100 text-stone-600 font-medium">
                  Chưa khóa phần/chùm nào (có thể khóa trực tiếp trên đề kiểm tra)
                </span>
              )}
            </div>
            {missingAnswerCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded-md font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                Còn {missingAnswerCount} câu chưa chọn đáp án đúng
              </span>
            )}
          </div>

          {/* Options grid */}
          <div className="bg-white border border-stone-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-stone-800 mb-1.5">
                  Số lượng mã đề muốn trộn
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([2, 4] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setVariantCount(cnt)}
                      className={`py-2 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                        variantCount === cnt
                          ? 'bg-amber-500 text-stone-950 border-amber-500 shadow-xs'
                          : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      {cnt} mã đề
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-800 mb-1">
                  Mã đề bắt đầu
                </label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={startCode}
                  onChange={(e) => setStartCode(parseInt(e.target.value, 10) || 101)}
                  className="w-full px-3 py-1.5 text-sm font-semibold border border-stone-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-amber-300 focus:border-amber-500"
                />
                <p className="text-[11px] text-stone-500 mt-1">
                  Sẽ tạo các mã:{' '}
                  <strong>
                    {Array.from({ length: variantCount }, (_, i) => (startCode || 101) + i).join(', ')}
                  </strong>
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-start gap-2 text-xs text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleChoices}
                    onChange={(e) => setShuffleChoices(e.target.checked)}
                    className="mt-0.5 rounded border-stone-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>
                    <strong>Trộn thứ tự phương án A, B, C, D</strong>
                    <span className="block text-[11px] text-stone-500">
                      Tự bỏ qua các câu có đáp án &ldquo;Cả A và B&rdquo;, &ldquo;Tất cả đều đúng&rdquo;...
                    </span>
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepFirstOriginal}
                    onChange={(e) => setKeepFirstOriginal(e.target.checked)}
                    className="rounded border-stone-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Giữ mã đề đầu tiên ({startCode || 101}) theo đúng thứ tự đề gốc</span>
                </label>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-stone-800 mb-1.5">
                  Kiểu đánh dấu đáp án đúng trên bản Word kèm đáp án
                </label>
                <div className="space-y-1.5">
                  {MARK_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAnswerMarkMode(opt.value)}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                        answerMarkMode === opt.value
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                          : 'bg-white border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">{opt.label}</div>
                        <div className="text-[11px] text-stone-500">{opt.desc}</div>
                      </div>
                      <span
                        className={`text-xs font-serif font-bold shrink-0 px-2 py-0.5 rounded ${
                          opt.value === 'red'
                            ? 'text-red-600'
                            : opt.value === 'underline'
                            ? 'text-stone-900 underline decoration-2'
                            : opt.value === 'red_underline'
                            ? 'text-red-600 underline decoration-2'
                            : 'bg-yellow-200 text-stone-900'
                        }`}
                      >
                        A. Đúng
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Feedback banner */}
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Action button to generate */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleGenerate}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer shadow-sm transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>{variants.length > 0 ? 'Trộn lại bộ mã đề mới' : `Tạo ${variantCount} mã đề trộn`}</span>
            </button>

            {variants.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={isExportingZip}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-stone-300 text-white text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer shadow-sm transition-colors"
              >
                {isExportingZip ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang đóng gói ZIP...</span>
                  </>
                ) : (
                  <>
                    <FileArchive className="w-4 h-4" />
                    <span>Tải tất cả {variants.length} mã đề (.zip)</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Preview generated variants */}
          {variants.length > 0 && activeVariant && (
            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="bg-stone-100 px-3 py-2 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {variants.map((v) => (
                    <button
                      key={v.code}
                      type="button"
                      onClick={() => setActiveCode(v.code)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        activeVariant.code === v.code
                          ? 'bg-stone-900 text-white shadow-xs'
                          : 'bg-white text-stone-700 border border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      Mã đề {v.code}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDownloadSingle(activeVariant, false)}
                    disabled={exportingCode !== null}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-stone-50 border border-stone-300 text-[11px] font-semibold text-stone-800 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Đề sạch {activeVariant.code}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadSingle(activeVariant, true)}
                    disabled={exportingCode !== null}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3 h-3" />
                    <span>Đáp án {activeVariant.code}</span>
                  </button>
                </div>
              </div>

              <div className="p-4 grid grid-cols-1 lg:grid-cols-3 gap-4 max-h-72 overflow-y-auto">
                {/* Summary Answer Key */}
                <div className="lg:col-span-1 border border-stone-200 rounded-lg overflow-hidden self-start">
                  <div className="bg-stone-50 px-3 py-1.5 text-[11px] font-bold text-stone-800 border-b border-stone-200">
                    Đáp án nhanh — Mã {activeVariant.code}
                  </div>
                  {activeVariant.answerKey.length === 0 ? (
                    <div className="p-3 text-xs text-stone-500 italic">
                      Chưa có câu trắc nghiệm / Đúng-Sai.
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-100 text-xs">
                      {activeVariant.answerKey.map((entry) => (
                        <div
                          key={entry.number}
                          className="px-3 py-1.5 flex items-center justify-between"
                        >
                          <span className="font-semibold text-stone-700">
                            {entry.number}
                            {entry.originalNumber && entry.originalNumber !== entry.number && (
                              <span className="text-[10px] text-stone-400 font-normal ml-1">
                                (gốc: {entry.originalNumber})
                              </span>
                            )}
                          </span>
                          <span
                            className={`font-bold ${
                              entry.answers.length > 0 ? 'text-red-600' : 'text-stone-400'
                            }`}
                          >
                            {entry.answers.length > 0 ? entry.answers.join(', ') : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Preview question order */}
                <div className="lg:col-span-2 space-y-2 text-xs font-serif">
                  {activeVariant.questions.map((item) => {
                    if (item.isSectionHeader) {
                      return (
                        <div
                          key={`${activeVariant.code}-${item.id}`}
                          className="font-bold text-stone-900 bg-amber-50 border-l-2 border-amber-400 px-2.5 py-1 flex items-center justify-between gap-2"
                        >
                          <span>{normalizeVietnameseText(item.rawText)}</span>
                          {item.isShuffleLocked && (
                            <span className="font-sans text-[10px] text-amber-800 inline-flex items-center gap-0.5 shrink-0">
                              <Lock className="w-2.5 h-2.5" /> Đã khóa
                            </span>
                          )}
                        </div>
                      );
                    }
                    if (item.isQuestionCluster) {
                      return (
                        <div
                          key={`${activeVariant.code}-${item.id}`}
                          className="italic text-stone-700 bg-sky-50 border-l-2 border-sky-400 px-2.5 py-1 flex items-center justify-between gap-2"
                        >
                          <span className="line-clamp-2">
                            {normalizeVietnameseText(item.rawText)}
                          </span>
                          {item.isShuffleLocked && (
                            <span className="font-sans text-[10px] text-sky-800 not-italic inline-flex items-center gap-0.5 shrink-0">
                              <Lock className="w-2.5 h-2.5" /> Đã khóa
                            </span>
                          )}
                        </div>
                      );
                    }
                    const shortPreview = normalizeVietnameseText(item.rawText)
                      .replace(/\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/gi, '[Bảng số liệu]')
                      .replace(/\[(?:img|image):\d+\]/gi, '[Hình ảnh]')
                      .replace(/\s+/g, ' ')
                      .slice(0, 140);
                    return (
                      <div
                        key={`${activeVariant.code}-${item.id}`}
                        className="px-2 py-1 border-b border-stone-100 text-stone-800"
                      >
                        <strong className="mr-1">{item.number}.</strong>
                        <span>{shortPreview}{item.rawText.length > 140 ? '…' : ''}</span>
                        {item.correctAnswers && item.correctAnswers.length > 0 && (
                          <span className="ml-2 font-sans text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                            ĐA: {item.correctAnswers.join(', ')}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ShuffleExamModal;

import React, { useState } from 'react';
import { ExamHeaderConfig, QuestionItem, QuestionChoice } from '../types';
import ExamHeaderDisplay from './ExamHeaderDisplay';
import KatexRenderer from './KatexRenderer';
import ResizableIllustrationCard from './ResizableIllustrationCard';
import InteractiveExamTable from './InteractiveExamTable';
import ExamMatrixView from './ExamMatrixView';
import { stripQuestionPrefix, deduplicateScoreInText, normalizeVietnameseScoreInText } from '../utils/docxParser';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import { exportExamToDocx, exportMatrixToDocx } from '../utils/docxExporter';
import { extractLatexFromMathType } from '../App';
import {
  Printer,
  Eye,
  Sparkles,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Grid,
  FileSpreadsheet,
  Download,
} from 'lucide-react';

export function determineChoiceLayout(
  choices?: QuestionChoice[],
  override?: 'auto' | '1_row' | '2_rows' | '4_rows'
): '1_row' | '2_rows' | '4_rows' {
  if (override && override !== 'auto') {
    return override;
  }
  if (!choices || choices.length < 2) return '4_rows';

  const texts = choices.map((c) => (c.text || '').trim());
  const maxLen = Math.max(...texts.map((t) => t.length));
  const totalLen = texts.reduce((s, t) => s + t.length, 0);
  const hasNewlineOrDisplay = texts.some((t) => t.includes('\n') || t.includes('$$'));

  if (hasNewlineOrDisplay || maxLen > 52 || totalLen > 200) {
    return '4_rows';
  }
  if (maxLen <= 18 && totalLen <= 75) {
    return '1_row';
  }
  return '2_rows';
}

interface LatexRenderedExamProps {
  headerConfig: ExamHeaderConfig;
  questions: QuestionItem[];
  onOpenHeaderModal: () => void;
  onUpdateQuestion?: (id: string, partial: Partial<QuestionItem>) => void;
  onUpdateHeaderConfig?: (partial: Partial<ExamHeaderConfig>) => void;
}

export default function LatexRenderedExam({
  headerConfig,
  questions,
  onOpenHeaderModal,
  onUpdateQuestion,
  onUpdateHeaderConfig,
}: LatexRenderedExamProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'matrix'>('preview');
  const [latexEngine, setLatexEngine] = useState<'xelatex' | 'pdflatex'>(
    headerConfig.latexEngine || 'xelatex'
  );
  const [expandedCorrectionId, setExpandedCorrectionId] = useState<string | null>(null);
  const [isExportingWord, setIsExportingWord] = useState(false);

  // Generate full standalone LaTeX code for export or inspection (XeLaTeX / LuaLaTeX Unicode or pdfLaTeX)
  const generateStandaloneLatex = (): string => {
    let tex = `% ==============================================================================\n`;
    tex += `% ĐỀ KIỂM TRA CHUẨN HÓA BẰNG LATEX (${latexEngine === 'xelatex' ? 'Unicode / XeLaTeX / LuaLaTeX' : 'pdfLaTeX'})\n`;
    tex += `% Tự động tạo bởi hệ thống Chuẩn Hóa Đề Thi AI - Chuẩn Bộ GD&ĐT Việt Nam\n`;
    tex += `% ==============================================================================\n`;
    const fontSize = headerConfig.fontSize || '12pt';
    tex += `\\documentclass[${fontSize},a4paper]{article}\n\n`;

    if (latexEngine === 'xelatex') {
      tex += `% Cấu hình font Unicode cho XeLaTeX và LuaLaTeX (Hỗ trợ tiếng Việt đầy đủ)\n`;
      tex += `\\usepackage{fontspec}\n`;
      tex += `\\setmainfont{Times New Roman}[Ligatures=TeX]\n`;
    } else {
      tex += `% Cấu hình cho trình biên dịch pdfLaTeX truyền thống\n`;
      tex += `\\usepackage[utf8]{vietnam}\n`;
      tex += `\\usepackage{times}\n`;
    }

    tex += `\\usepackage{amsmath,amssymb,amsfonts}\n`;
    tex += `\\usepackage{geometry}\n`;

    // Paper-saving margin configuration (Yêu cầu 1: Tiết kiệm giấy in)
    const marginConfig = headerConfig.pageMargin || 'normal';
    if (marginConfig === 'narrow') {
      tex += `\\geometry{left=12mm,right=12mm,top=15mm,bottom=15mm}\n`;
    } else if (marginConfig === 'wide') {
      tex += `\\geometry{left=25mm,right=25mm,top=25mm,bottom=25mm}\n`;
    } else {
      tex += `\\geometry{left=20mm,right=20mm,top=20mm,bottom=20mm}\n`;
    }

    // Line spacing configuration
    tex += `\\usepackage{setspace}\n`;
    const lineSpacingConfig = headerConfig.lineSpacing || 'normal';
    if (lineSpacingConfig === 'compact') {
      tex += `\\setstretch{1.0}\n`;
    } else if (lineSpacingConfig === 'relaxed') {
      tex += `\\setstretch{1.3}\n`;
    } else {
      tex += `\\setstretch{1.15}\n`;
    }

    tex += `\\usepackage{enumitem}\n`;
    tex += `\\usepackage{tabularx}\n`;
    tex += `\\usepackage{graphicx}\n`;
    tex += `\\usepackage{wrapfig}\n`;
    tex += `\\usepackage{caption}\n`;
    tex += `\\usepackage{calc}\n`;
    tex += `\\usepackage{microtype}\n`;
    tex += `\\usepackage{multicol}\n`;
    tex += `\\usepackage{tasks}\n`;

    // Tasks choice spacing configuration
    const choiceSpacing = headerConfig.choiceSpacing || 'normal';
    const beforeSkip = choiceSpacing === 'compact' ? '1pt' : '2.5pt';
    const afterSkip = choiceSpacing === 'compact' ? '2pt' : '4pt';

    tex += `\\settasks{\n`;
    tex += `  label=\\textbf{\\Alph*.},\n`;
    tex += `  label-width=18pt,\n`;
    tex += `  item-indent=24pt,\n`;
    tex += `  column-sep=10pt,\n`;
    tex += `  before-skip=${beforeSkip},\n`;
    tex += `  after-skip=${afterSkip}\n`;
    tex += `}\n`;
    tex += `\\setlength{\\parindent}{0pt}\n`;

    // Question spacing configuration
    const qSpacing = headerConfig.questionSpacing || 'normal';
    const parSkip =
      qSpacing === 'tight'
        ? '2.5pt'
        : qSpacing === 'compact'
        ? '5pt'
        : qSpacing === 'spacious'
        ? '10pt'
        : '7pt';
    tex += `\\setlength{\\parskip}{${parSkip}}\n\n`;

    tex += `% Tự động đánh số trang chuẩn đề thi Việt Nam (Trang X/Y)\n`;
    tex += `\\usepackage{fancyhdr}\n`;
    tex += `\\usepackage{lastpage}\n`;
    tex += `\\pagestyle{fancy}\n`;
    tex += `\\fancyhf{}\n`;
    tex += `\\renewcommand{\\headrulewidth}{0pt}\n`;

    let schoolFooterLatex = headerConfig.schoolName.replace(/\n+/g, ' ').trim();
    if (/TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ/i.test(schoolFooterLatex)) {
      schoolFooterLatex = 'TRƯỜNG PHỔ THÔNG QUỐC TẾ KINH BẮC';
    } else if (/KINH\s+BAC\s+INTERNATIONAL\s+SCHOOL/i.test(schoolFooterLatex) || /INTERNATIONAL\s+BILINGUAL/i.test(schoolFooterLatex)) {
      schoolFooterLatex = 'KINH BAC INTERNATIONAL SCHOOL';
    }

    const examCodeLatex = headerConfig.examCode ? ` - Mã đề: ${escapeLatex(headerConfig.examCode)}` : '';
    tex += `\\lfoot{\\small\\textit{${escapeLatex(schoolFooterLatex)}}}\n`;
    tex += `\\rfoot{\\small\\textit{Trang \\thepage/\\pageref{LastPage}${examCodeLatex}}}\n\n`;

    tex += `\\begin{document}\n\n`;

    // Header in LaTeX
    let formattedSchoolName = headerConfig.schoolName;
    if (!formattedSchoolName.includes('\n') && /TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ[\s\n]+KINH\s+BẮC/i.test(formattedSchoolName)) {
      formattedSchoolName = 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC';
    }

    tex += `\\noindent\n`;
    tex += `\\begin{minipage}[t]{0.45\\textwidth}\n`;
    tex += `  \\begin{center}\n`;
    const schoolFontSizeVal = headerConfig.schoolNameFontSize ? parseInt(headerConfig.schoolNameFontSize, 10) : 12;
    tex += `    {\\fontsize{${schoolFontSizeVal}pt}{${schoolFontSizeVal + 2}pt}\\selectfont \\textbf{${escapeLatex(formattedSchoolName).replace(/\n/g, '\\\\\n    ')}}}\\\\\n`;
    tex += `    \\rule{3.5cm}{0.6pt}\n`;
    tex += `  \\end{center}\n`;
    tex += `\\end{minipage}\n`;
    tex += `\\hfill\n`;
    tex += `\\begin{minipage}[t]{0.5\\textwidth}\n`;
    tex += `  \\begin{center}\n`;
    tex += `    \\textbf{${escapeLatex(headerConfig.examTitle)}}\\\\\n`;
    tex += `    \\textbf{${escapeLatex(headerConfig.subjectAndGrade)}}\\\\\n`;
    tex += `    \\textit{Thời gian làm bài: ${headerConfig.duration} (${headerConfig.durationNote})}\\\\\n`;
    tex += `    \\rule{4.5cm}{0.6pt}\n`;
    tex += `  \\end{center}\n`;
    tex += `\\end{minipage}\n\n`;

    if (headerConfig.examCode) {
      tex += `\\begin{flushright}\n  \\fbox{\\textbf{Mã đề thi: ${headerConfig.examCode}}}\n\\end{flushright}\n\n`;
    }

    if (headerConfig.showStudentInfo) {
      tex += `\\vspace{0.3cm}\n`;
      tex += `\\noindent Họ và tên: \\dotfill Lớp: \\dotfill SBD: \\dotfill\\\\\n`;
    }

    if (headerConfig.showScoreBox) {
      tex += `\\vspace{0.25cm}\n`;
      tex += `\\noindent\n\\begin{tabularx}{\\textwidth}{|c|X|}\n\\hline\n`;
      tex += `\\textbf{ĐIỂM SỐ} & \\textbf{LỜI NHẬN XÉT CỦA GIÁO VIÊN} \\\\\n`;
      tex += `\\rule{0pt}{1.8cm} & \\\\\n`;
      tex += `\\hline\n\\end{tabularx}\n\\vspace{0.3cm}\n\n`;
    }

    tex += `\\vspace{0.4cm}\n\\hrule\n\\vspace{0.5cm}\n\n`;

    // Multi-column paper-saving layout (Yêu cầu 1)
    if (headerConfig.twoColumnLayout) {
      tex += `\\begin{multicols}{2}\n\n`;
    }

    // Helper to generate LaTeX figure code respecting layout (inline vs square/wrap) and float (Yêu cầu 6)
    const generateFigureLatex = (
      imgIdx: number,
      qIdx: number,
      setting: { layout?: 'inline' | 'square'; float?: 'left' | 'right'; width?: number; align?: 'left' | 'center' | 'right'; caption?: string } | undefined
    ): string => {
      const isSquare = setting?.layout === 'square';
      if (isSquare) {
        const floatDir = setting?.float === 'left' ? 'l' : 'r';
        const widthFraction = Math.min(0.65, Math.max(0.2, (setting?.width || 220) / 450)).toFixed(2);
        let figTex = `\n\\begin{wrapfigure}{${floatDir}}{${widthFraction}\\linewidth}\n`;
        figTex += `  \\centering\\includegraphics[width=\\linewidth]{hinh_cau_${qIdx + 1}_${imgIdx + 1}.png}\n`;
        if (setting?.caption) {
          figTex += `  \\caption{${escapeLatex(setting.caption)}}\n`;
        }
        figTex += `\\end{wrapfigure}\n`;
        return figTex;
      }

      // Inline environment
      const widthFraction = Math.min(1, Math.max(0.2, (setting?.width || 240) / 450)).toFixed(2);
      const env =
        setting?.align === 'left'
          ? 'flushleft'
          : setting?.align === 'right'
          ? 'flushright'
          : 'center';
      let figTex = `\n\\begin{${env}}\n`;
      figTex += `  \\includegraphics[width=${widthFraction}\\linewidth]{hinh_cau_${qIdx + 1}_${imgIdx + 1}.png}\n`;
      if (setting?.caption) {
        figTex += `  \\captionof{figure}{${escapeLatex(setting.caption)}}\n`;
      }
      figTex += `\\end{${env}}\n`;
      return figTex;
    };

    // Questions
    questions.forEach((q, idx) => {
      if (q.isSectionHeader) {
        tex += `\n\\vspace{0.4cm}\n\\noindent{\\large\\bfseries ${normalizeVietnameseText(q.rawText)}}\n\\par\\vspace{0.2cm}\n\n`;
        return;
      }

      if (q.isQuestionCluster) {
        tex += `\n\\vspace{0.25cm}\n\\noindent ${deduplicateScoreInText(normalizeVietnameseText(q.rawText))}\n\\par\\vspace{0.25cm}\n\n`;
        return;
      }

      let qNum = normalizeVietnameseText(q.number || `Câu ${idx + 1}`);
      qNum = qNum
        .replace(/\s*\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi, '')
        .replace(/[\.\:\-\)]+$/, '')
        .trim();
      tex += `% --- ${qNum} ---\n`;

      // Requirement 3: Context Information (Mục 2 trong cấu trúc 3 phần)
      if (q.contextInfo) {
        tex += `\\noindent\\textit{${escapeLatex(normalizeVietnameseText(q.contextInfo))}}\\par\\vspace{0.15cm}\n`;
      }

      if (q.status === 'completed' && q.fullLatex) {
        let fullLatexWithImages = deduplicateScoreInText(normalizeVietnameseText(q.fullLatex));
        if (q.images && q.images.length > 0) {
          fullLatexWithImages = fullLatexWithImages.replace(
            /\[(?:img|image):(\d+)\]/gi,
            (match, idxStr) => {
              const imgIdx = parseInt(idxStr, 10);
              const setting = q.imageSettings?.[imgIdx];
              // ONLY output figure/includegraphics for genuine illustrations!
              if (setting?.isIllustration) {
                return generateFigureLatex(imgIdx, idx, setting);
              }
              // MathType formula: extract to LaTeX math
              const rawImg = q.images?.[imgIdx] || '';
              const mathFormula = extractLatexFromMathType(rawImg);
              if (mathFormula) {
                return mathFormula;
              }
              return ''; // Never output includegraphics for math formulas!
            }
          );
        }
        tex += `${fullLatexWithImages}\n\n`;
      } else {
        const normalizedContent = normalizeVietnameseText(q.cleanedQuestionText || q.rawText);
        let textToUse = deduplicateScoreInText(stripQuestionPrefix(normalizedContent));

        // If textToUse does not contain any score, but q.point exists, prepend score into textToUse
        const hasScore = /\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/i.test(textToUse);
        if (!hasScore && q.point) {
          const normPt = normalizeVietnameseScoreInText(q.point.startsWith('(') ? q.point : `(${q.point})`);
          textToUse = `${normPt} ${textToUse}`;
        }
        textToUse = deduplicateScoreInText(textToUse);
        const renderedInLatex = new Set<number>();

        // Replace in-place illustration tags with LaTeX figure environments, or formulas with LaTeX math
        if (q.images && q.images.length > 0) {
          textToUse = textToUse.replace(/\[(?:img|image):(\d+)\]/gi, (match, idxStr) => {
            const imgIdx = parseInt(idxStr, 10);
            const setting = q.imageSettings?.[imgIdx];
            if (setting?.isIllustration) {
              renderedInLatex.add(imgIdx);
              return generateFigureLatex(imgIdx, idx, setting);
            }
            // MathType formula
            const rawImg = q.images?.[imgIdx] || '';
            const mathFormula = extractLatexFromMathType(rawImg);
            if (mathFormula) {
              return mathFormula;
            }
            return '';
          });
        }

        tex += `\\noindent\\textbf{${qNum}.} ${textToUse}\n\n`;
        if (q.choices && q.choices.length > 0) {
          const layout = determineChoiceLayout(q.choices, q.choiceLayout);
          const cols = layout === '1_row' ? 4 : layout === '2_rows' ? 2 : 1;
          tex += `\\begin{tasks}(${cols})\n`;
          q.choices.forEach((c) => {
            tex += `  \\task ${normalizeVietnameseText(c.text)}\n`;
          });
          tex += `\\end{tasks}\n\n`;
        }

        // Append any unreferenced illustration images to LaTeX output
        if (q.images && q.images.length > 0) {
          q.images.forEach((_, imgIdx) => {
            const setting = q.imageSettings?.[imgIdx];
            if (setting?.isIllustration && !renderedInLatex.has(imgIdx)) {
              tex += generateFigureLatex(imgIdx, idx, setting) + '\n\n';
            }
          });
        }
      }
    });

    if (headerConfig.twoColumnLayout) {
      tex += `\\end{multicols}\n\n`;
    }

    tex += `\\vfill\n`;
    tex += `\\begin{center}\n  \\textbf{--- HẾT ---}\n`;
    if (headerConfig.noteText) {
      tex += `  \\textit{(${escapeLatex(headerConfig.noteText)})}\n`;
    }
    tex += `\\end{center}\n\n`;
    tex += `\\end{document}\n`;

    return tex;
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const totalCorrections = questions.reduce(
    (acc, q) => acc + (q.corrections?.length || 0),
    0
  );

  return (
    <div className="flex flex-col h-full bg-stone-50 overflow-hidden">
      {/* Top Toolbar for Right Screen */}
      <div className="bg-white border-b border-stone-200 p-4 shrink-0 shadow-xs no-print print:hidden exam-toolbar" data-print-hide="true">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-600" />
              <span>Kết quả chuẩn hóa LaTeX</span>
            </h2>

            {/* View Mode Toggle */}
            <div className="inline-flex rounded-lg border border-stone-300 p-0.5 bg-stone-100 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-all cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white text-stone-900 shadow-2xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Trang in đề thi</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-all cursor-pointer ${
                  viewMode === 'matrix'
                    ? 'bg-white text-stone-900 shadow-2xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-600" />
                <span>Ma trận đề</span>
              </button>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenHeaderModal}
              className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-700 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Chọn form đề</span>
            </button>

            {/* Export Word Button (Requirement 8) */}
            <button
              type="button"
              onClick={async () => {
                try {
                  setIsExportingWord(true);
                  if (viewMode === 'matrix') {
                    await exportMatrixToDocx(headerConfig, questions);
                  } else {
                    await exportExamToDocx(headerConfig, questions);
                  }
                } catch (err) {
                  console.error('Lỗi khi xuất file Word:', err);
                  alert('Không thể tạo file Word. Vui lòng kiểm tra lại nội dung.');
                } finally {
                  setIsExportingWord(false);
                }
              }}
              disabled={isExportingWord}
              className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-800 px-3 py-1.5 rounded-lg border border-stone-300 transition-colors flex items-center gap-1.5 cursor-pointer font-medium shadow-2xs"
              title={viewMode === 'matrix' ? 'Xuất ma trận đề sang file Word (.docx)' : 'Xuất toàn bộ đề thi sang file Word (.docx)'}
            >
              <Download className="w-3.5 h-3.5 text-stone-700" />
              <span>{isExportingWord ? 'Đang xuất...' : viewMode === 'matrix' ? 'Xuất Word ma trận' : 'Xuất Word đề thi'}</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrintPdf}
              className="text-xs bg-stone-800 hover:bg-stone-900 active:bg-black text-white px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-semibold shadow-2xs"
              title={viewMode === 'matrix' ? 'In ma trận đề thi ra giấy hoặc xuất file PDF' : 'In đề thi trực tiếp hoặc lưu file PDF qua trình duyệt'}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{viewMode === 'matrix' ? 'In ma trận đề' : 'In đề thi'}</span>
            </button>
          </div>
        </div>

        {/* Informational Sub-bar */}
        <div className="mt-2.5 pt-2.5 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
          <div className="flex items-center gap-2">
            <span>
              {viewMode === 'matrix'
                ? 'Bảng đặc tả ma trận chi tiết & thống kê theo chuẩn Bộ Giáo dục và Đào tạo'
                : 'Hiển thị kết quả chuẩn hóa theo đúng thể thức đề thi Việt Nam'}
            </span>
            {totalCorrections > 0 && viewMode === 'preview' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium text-[11px]">
                <Sparkles className="w-3 h-3" />
                AI đã tự sửa {totalCorrections} lỗi chính tả, công thức & dấu câu
              </span>
            )}
          </div>
          <span className="text-[11px] text-stone-500 italic">
            *XeLaTeX Unicode &bull; Công thức MathType/KaTeX sắc nét
          </span>
        </div>
      </div>

      {/* Render Area */}
      <div className="flex-1 overflow-y-auto bg-stone-200/50 flex justify-center items-start">
        {viewMode === 'matrix' ? (
          /* Detailed Exam Matrix View */
          <ExamMatrixView
            headerConfig={headerConfig}
            questions={questions}
            onUpdateQuestion={(id, partial) => onUpdateQuestion?.(id, partial)}
            onPrint={handlePrintPdf}
            onEditHeader={onOpenHeaderModal}
            onUpdateHeaderConfig={onUpdateHeaderConfig}
          />
        ) : (
          /* Standard Rendered Vietnamese Exam Paper Sheet (A4 Proportion, Expands Fully) */
          <div className="p-4 sm:p-6 w-full flex justify-center print:p-0 print:m-0 print:block print:w-full exam-sheet-outer-container">
            {(() => {
              const isPaperSaver = !!headerConfig.savePaperMode;

              // Font size: pt unit works universally for screen (via px conversion or native pt) and print
              const examFontSize = headerConfig.fontSize || (isPaperSaver ? '10pt' : '12pt');

              // Line spacing: compact (1.25), relaxed (1.8), normal (1.5), paper saver (1.22)
              const examLineHeight = isPaperSaver
                ? 1.22
                : headerConfig.lineSpacing === 'compact'
                ? 1.25
                : headerConfig.lineSpacing === 'relaxed'
                ? 1.8
                : 1.5;

              // Question gap: tight (5.5pt), compact (8.5pt), normal (13pt), spacious (20pt), paper saver (4pt)
              const examQuestionGap = isPaperSaver
                ? '4pt'
                : headerConfig.questionSpacing === 'tight'
                ? '5.5pt'
                : headerConfig.questionSpacing === 'compact'
                ? '8.5pt'
                : headerConfig.questionSpacing === 'spacious'
                ? '20pt'
                : '13pt';

              // Page margin for printing:
              const printPageMargin = isPaperSaver
                ? '6mm 8mm 8mm 8mm'
                : headerConfig.pageMargin === 'narrow'
                ? '8mm 10mm 10mm 10mm'
                : headerConfig.pageMargin === 'wide'
                ? '22mm 20mm 25mm 20mm'
                : '12mm 15mm 15mm 15mm';

              // Page padding for on-screen preview:
              const pagePaddingClass = isPaperSaver
                ? 'p-3 sm:p-5'
                : headerConfig.pageMargin === 'narrow'
                ? 'p-4 sm:p-6'
                : headerConfig.pageMargin === 'wide'
                ? 'p-10 sm:p-14'
                : 'p-7 sm:p-10';

              // Question spacing class for on-screen preview:
              const questionSpacingClass = isPaperSaver
                ? 'space-y-1.5'
                : headerConfig.questionSpacing === 'tight'
                ? 'space-y-2'
                : headerConfig.questionSpacing === 'compact'
                ? 'space-y-3'
                : headerConfig.questionSpacing === 'spacious'
                ? 'space-y-7'
                : 'space-y-5';

              const layoutContainerClass = (headerConfig.twoColumnLayout || (isPaperSaver && headerConfig.twoColumnLayout !== false))
                ? `mt-4 sm:columns-2 gap-6 print-two-columns [column-rule:1px_solid_#e7e5e4] [&>*]:break-inside-avoid [&>*]:mb-4`
                : `mt-4 ${questionSpacingClass}`;

              return (
                <div
                  id="printable-exam-sheet"
                  className={`w-full max-w-[820px] bg-white h-auto min-h-[1120px] shadow-lg rounded-sm ${pagePaddingClass} mb-16 text-stone-900 border border-stone-200 transition-all font-serif ${isPaperSaver ? 'super-paper-saver' : ''} print:m-0 print:p-0 print:shadow-none print:border-none print:max-w-none print:min-h-0`}
                  style={{
                    ['--exam-font-size' as any]: examFontSize,
                    ['--exam-line-height' as any]: examLineHeight,
                    ['--exam-question-gap' as any]: examQuestionGap,
                    fontSize: examFontSize,
                    lineHeight: examLineHeight,
                  }}
                >
                  {/* Dynamic Print Styles according to form settings */}
                  <style dangerouslySetInnerHTML={{ __html: `
                    @page {
                      size: A4 portrait;
                      margin: ${printPageMargin};
                    }
                    @media print {
                      :root {
                        --exam-font-size: ${examFontSize} !important;
                        --exam-line-height: ${examLineHeight} !important;
                        --exam-question-gap: ${examQuestionGap} !important;
                        --exam-page-margin: ${printPageMargin} !important;
                      }
                      #printable-exam-sheet {
                        font-size: ${examFontSize} !important;
                        line-height: ${examLineHeight} !important;
                        --exam-font-size: ${examFontSize} !important;
                        --exam-line-height: ${examLineHeight} !important;
                        --exam-question-gap: ${examQuestionGap} !important;
                        width: 100% !important;
                        max-width: 100% !important;
                        margin: 0 !important;
                        padding: 0 !important;
                      }
                      #printable-exam-sheet .question-render-item,
                      #printable-exam-sheet .question-render-item > div,
                      #printable-exam-sheet .question-cluster-box,
                      #printable-exam-sheet .katex-rendered-content,
                      #printable-exam-sheet .exam-choice-container,
                      #printable-exam-sheet p {
                        font-size: ${examFontSize} !important;
                        line-height: ${examLineHeight} !important;
                      }
                      .question-render-item {
                        margin-bottom: ${examQuestionGap} !important;
                      }
                    }
                  `}} />

                  {/* Header of the Exam */}
                  <ExamHeaderDisplay
                    config={headerConfig}
                    onEdit={onOpenHeaderModal}
                  />

                  {/* Questions Container with Optional Two-Column & Spacing */}
                  <div className={layoutContainerClass}>
                    {questions.length === 0 ? (
                      <div className="py-20 text-center text-stone-400 italic font-sans text-sm">
                        Chưa có câu hỏi nào. Hãy tải file Word ở khung bên trái.
                      </div>
                    ) : (
                      questions.map((question, index) => {
                        // SECTION HEADER (TIÊU ĐỀ PHẦN)
                        if (question.isSectionHeader) {
                          return (
                            <div
                              key={question.id}
                              className="section-header-banner pt-3 pb-1 border-b border-stone-800/40 text-stone-950 font-bold font-serif text-[1.1em] mb-2 mt-4 first:mt-0"
                            >
                              <KatexRenderer
                                content={normalizeVietnameseText(question.rawText)}
                                className="tracking-wide font-bold"
                              />
                            </div>
                          );
                        }

                        // QUESTION CLUSTER BANNER (NGỮ LIỆU ĐỌC HIỂU / DÙNG CHO NHIỀU CÂU)
                        if (question.isQuestionCluster) {
                          return (
                            <div
                              key={question.id}
                              className="question-cluster-box my-3 py-1 font-serif text-stone-900 text-[1em] bg-transparent"
                            >
                              <KatexRenderer
                                content={deduplicateScoreInText(normalizeVietnameseText(question.rawText))}
                                images={question.images}
                              />
                            </div>
                          );
                        }

                        const isConverted = question.status === 'completed';
                        const rawContent = normalizeVietnameseText(question.cleanedQuestionText || question.rawText);

                        // Strip duplicate question prefix ("Câu 1.", "Bài 1:", etc.) while PRESERVING the score "(1,5 điểm)"
                        let displayText = deduplicateScoreInText(stripQuestionPrefix(rawContent));

                        // Check if score is already present inside question body; if not, prepend it
                        const hasScoreInBody = /\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/i.test(displayText);
                        if (!hasScoreInBody && question.point) {
                          const normPt = normalizeVietnameseScoreInText(
                            question.point.startsWith('(') ? question.point : `(${question.point})`
                          );
                          displayText = `${normPt} ${displayText}`;
                        }
                        displayText = deduplicateScoreInText(displayText);

                        // Normalize display question number to strictly "Bài 1" or "Câu 1" (WITHOUT point / score inside)
                        let displayQuestionNumber = normalizeVietnameseText(question.number || `Câu ${index + 1}`).trim();
                        displayQuestionNumber = displayQuestionNumber
                          .replace(/\s*\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi, '')
                          .replace(/[\.\:\-\)]+$/, '')
                          .trim();
                        const formattedHeaderNumber = displayQuestionNumber ? `${displayQuestionNumber}.` : `Câu ${index + 1}.`;

                        const hasCorrections = (question.corrections?.length || 0) > 0;
                        const isExpanded = expandedCorrectionId === question.id;

                        // Find all table blocks in displayText so they are never broken apart into code
                        const tableRegex = /(\\begin\{tabular\}(?:\[[^\]]*?\])?\{[^}]*?\}[\s\S]*?\\end\{tabular\}|<table[\s\S]*?<\/table>)/gi;
                        const inTableImageIndices = new Set<number>();
                        const tableMatches = Array.from(displayText.matchAll(tableRegex));
                        tableMatches.forEach((tm) => {
                          const imMatches = tm[0].matchAll(/\[(?:img|image):(\d+)\]/gi);
                          for (const im of imMatches) {
                            inTableImageIndices.add(parseInt(im[1], 10));
                          }
                          const dataImgMatches = tm[0].matchAll(/data-img-index=["'](\d+)["']/gi);
                          for (const im of dataImgMatches) {
                            inTableImageIndices.add(parseInt(im[1], 10));
                          }
                          if (question.images && question.images.length > 0) {
                            question.images.forEach((imgSrc, idx) => {
                              if (imgSrc && tm[0].includes(imgSrc)) {
                                inTableImageIndices.add(idx);
                              }
                            });
                          }
                        });

                        // Collect standalone illustration images (NOT inside a table) that should be rendered with resizable figure card
                        const standaloneIllustrationIndices = new Set<number>();
                        (question.images || []).forEach((_, idx) => {
                          const setting = question.imageSettings?.[idx];
                          if (setting?.isIllustration === true && !inTableImageIndices.has(idx)) {
                            standaloneIllustrationIndices.add(idx);
                          }
                        });

                        const renderedIllustrationIndices = new Set<number>();

                        // Combined pattern that matches complete tables OR standalone illustrations
                        let combinedPattern: RegExp;
                        if (standaloneIllustrationIndices.size > 0) {
                          const tokenList = Array.from(standaloneIllustrationIndices).join('|');
                          combinedPattern = new RegExp(
                            `(\\\\begin\\{tabular\\}(?:\\[[^\\]]*?\\])?\\{[^}]*?\\}[\\s\\S]*?\\\\end\\{tabular\\}|<table[\\s\\S]*?<\\/table>|\\[(?:img|image):(?:${tokenList})\\])`,
                            'gi'
                          );
                        } else {
                          combinedPattern = new RegExp(
                            `(\\\\begin\\{tabular\\}(?:\\[[^\\]]*?\\])?\\{[^}]*?\\}[\\s\\S]*?\\\\end\\{tabular\\}|<table[\\s\\S]*?<\\/table>)`,
                            'gi'
                          );
                        }

                        const contentSegments = displayText.split(combinedPattern);
                        let tableCounter = 0;

                        return (
                          <div
                            key={question.id}
                            className="question-render-item relative group text-stone-900"
                          >
                            {/* Requirement 3: Context Information (Mục 2 trong cấu trúc 3 mục) */}
                            {question.contextInfo && (
                              <div className="mb-2 py-1 text-stone-800 italic text-[0.9em] bg-transparent">
                                <KatexRenderer
                                  content={normalizeVietnameseText(question.contextInfo)}
                                  images={question.images}
                                />
                              </div>
                            )}

                            {/* Question Content: Display question number, followed by cleaned text with in-place score, illustrations & math */}
                            <div className="flex items-baseline gap-2">
                              <span className="font-bold whitespace-nowrap text-stone-900">
                                {formattedHeaderNumber}
                              </span>
                              <div className="flex-1 text-justify [text-align:justify] [text-justify:inter-word]">
                                {contentSegments.map((segment, segIdx) => {
                                  if (!segment) return null;

                                  const trimmedSegment = segment.trim();
                                  const isTable =
                                    trimmedSegment.startsWith('\\begin{tabular}') ||
                                    trimmedSegment.startsWith('<table');

                                  // 1. Table Block: Render interactive table with adjustable columns and corner-resizable images
                                  if (isTable) {
                                    const curTableIdx = tableCounter++;
                                    return (
                                      <InteractiveExamTable
                                        key={`table-${curTableIdx}-${segIdx}`}
                                        tableCode={trimmedSegment}
                                        tableIndex={curTableIdx}
                                        questionId={question.id}
                                        questionIndex={index}
                                        images={question.images}
                                        imageSettings={question.imageSettings}
                                        savedColumnWidths={question.tableColumnWidths?.[curTableIdx]}
                                        savedTableColumnWidths={question.tableColumnWidths}
                                        onUpdateQuestion={onUpdateQuestion}
                                      />
                                    );
                                  }

                                  // 2. Standalone Illustration Card
                                  const match = segment.match(/^\[(?:img|image):(\d+)\]$/i);
                                  if (match) {
                                    const imgIdx = parseInt(match[1], 10);
                                    const imgSrc = question.images?.[imgIdx];

                                    if (imgSrc) {
                                      renderedIllustrationIndices.add(imgIdx);
                                      return (
                                        <ResizableIllustrationCard
                                          key={`illus-${imgIdx}-${segIdx}`}
                                          questionId={question.id}
                                          questionIndex={index}
                                          imgIndex={imgIdx}
                                          src={imgSrc}
                                          setting={question.imageSettings?.[imgIdx]}
                                          allSettings={question.imageSettings}
                                          onUpdateQuestion={onUpdateQuestion}
                                          isConverted={isConverted}
                                          images={question.images}
                                        />
                                      );
                                    }
                                  }

                                  // 3. Regular text & math
                                  return (
                                    <KatexRenderer
                                      key={`text-${segIdx}`}
                                      content={segment}
                                      images={question.images}
                                      className="text-justify [text-align:justify] [text-justify:inter-word]"
                                    />
                                  );
                                })}
                              </div>
                            </div>

                            {/* Any unreferenced illustrations that were not placed inline in the text */}
                      {Array.from(standaloneIllustrationIndices)
                        .filter((idx) => !renderedIllustrationIndices.has(idx) && question.images?.[idx])
                        .map((imgIdx) => (
                          <div key={`unref-illus-${imgIdx}`} className="ml-4 sm:ml-6">
                            <ResizableIllustrationCard
                              questionId={question.id}
                              questionIndex={index}
                              imgIndex={imgIdx}
                              src={question.images![imgIdx]}
                              setting={question.imageSettings?.[imgIdx]}
                              allSettings={question.imageSettings}
                              onUpdateQuestion={onUpdateQuestion}
                              isConverted={isConverted}
                              images={question.images}
                            />
                          </div>
                        ))}

                      {/* Multiple Choice Options (if present) with smart responsive layout */}
                      {question.choices && question.choices.length > 0 && (() => {
                        const layout = determineChoiceLayout(question.choices, question.choiceLayout);
                        const isCompactChoice = isPaperSaver || headerConfig.choiceSpacing === 'compact';
                        const isSpaciousChoice = headerConfig.choiceSpacing === 'spacious';

                        const containerClass =
                          layout === '1_row'
                            ? isCompactChoice
                              ? 'grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-x-3 gap-y-0.5'
                              : isSpaciousChoice
                              ? 'grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-4'
                              : 'grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-2 sm:gap-3.5'
                            : layout === '2_rows'
                            ? isCompactChoice
                              ? 'grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-0.5'
                              : isSpaciousChoice
                              ? 'grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8 gap-y-3'
                              : 'grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-1.5'
                            : isCompactChoice
                            ? 'flex flex-col space-y-0.5'
                            : isSpaciousChoice
                            ? 'flex flex-col space-y-3'
                            : 'flex flex-col space-y-1.5';

                        const choiceMarginTopClass = isCompactChoice
                          ? 'mt-1.5 ml-3 sm:ml-5'
                          : isSpaciousChoice
                          ? 'mt-3.5 ml-4 sm:ml-6'
                          : 'mt-2.5 ml-4 sm:ml-6';

                        return (
                          <div className={choiceMarginTopClass}>
                            <div className={`${containerClass} exam-choice-container text-justify [text-align:justify]`}>
                              {question.choices.map((choice) => (
                                <div key={choice.key} className="flex items-baseline gap-1.5 text-justify [text-align:justify]">
                                  <span className="font-bold text-stone-900">
                                    {normalizeVietnameseText(choice.key)}.
                                  </span>
                                  <div className="flex-1 text-justify [text-align:justify]">
                                    <KatexRenderer content={normalizeVietnameseText(choice.text)} images={question.images} inline />
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Layout switcher for teacher/user convenience (hidden when printing) */}
                            <div className="flex items-center gap-1.5 text-[11px] text-stone-500 print:hidden mt-2 font-sans select-none">
                              <span className="text-stone-500 font-medium">Bố cục phương án:</span>
                              <div className="inline-flex rounded-md border border-stone-200 bg-stone-50 p-0.5 shadow-2xs">
                                <button
                                  type="button"
                                  onClick={() => onUpdateQuestion?.(question.id, { choiceLayout: '1_row' })}
                                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                    layout === '1_row'
                                      ? 'bg-amber-600 text-white shadow-2xs'
                                      : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                                  }`}
                                  title="4 phương án trên cùng 1 hàng, dàn đều"
                                >
                                  1 hàng
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQuestion?.(question.id, { choiceLayout: '2_rows' })}
                                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                    layout === '2_rows'
                                      ? 'bg-amber-600 text-white shadow-2xs'
                                      : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                                  }`}
                                  title="A, B ở trên; C, D ở dưới"
                                >
                                  2 hàng
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQuestion?.(question.id, { choiceLayout: '4_rows' })}
                                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                    layout === '4_rows'
                                      ? 'bg-amber-600 text-white shadow-2xs'
                                      : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                                  }`}
                                  title="Mỗi phương án trên 1 hàng riêng biệt"
                                >
                                  4 hàng
                                </button>
                              </div>
                              <span className="text-[10px] text-stone-400 italic">
                                ({question.choiceLayout ? 'Đã tùy chỉnh' : 'AI tự phán đoán'})
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Non-converted helper hint in preview (hidden when printing) */}
                      {!isConverted && (
                        <div className="mt-1 text-xs text-amber-700/80 italic font-sans print:hidden">
                          (Chưa chuẩn hóa qua AI - Nhấn "Chuyển sang LaTeX" ở cột trái để sửa chính tả & chuyển MathType)
                        </div>
                      )}

                      {/* AI Correction Details Badge (expandable, hidden when printing) */}
                      {hasCorrections && (
                        <div className="mt-2 print:hidden font-sans">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCorrectionId(isExpanded ? null : question.id)
                            }
                            className="inline-flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2 py-1 rounded-md border border-emerald-200 transition-colors cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3 text-emerald-600" />
                            <span>
                              AI đã sửa {question.corrections!.length} lỗi chính tả / dấu câu / MathType
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <ChevronDown className="w-3 h-3 text-emerald-600" />
                            )}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg text-xs space-y-1.5">
                              <div className="font-semibold text-emerald-900 mb-1">
                                Chi tiết các điều chỉnh đã thực hiện:
                              </div>
                              {question.corrections!.map((corr, cIdx) => (
                                <div
                                  key={cIdx}
                                  className="flex items-start gap-2 text-stone-700"
                                >
                                  <span className="text-emerald-700 font-bold">•</span>
                                  <div>
                                    <span className="line-through text-red-600 font-mono bg-red-50 px-1 rounded">
                                      {normalizeVietnameseText(corr.original)}
                                    </span>
                                    <span className="mx-1.5 text-stone-400">➔</span>
                                    <span className="text-emerald-700 font-mono font-semibold bg-emerald-100/70 px-1 rounded">
                                      {normalizeVietnameseText(corr.corrected)}
                                    </span>
                                    {corr.reason && (
                                      <span className="text-stone-500 ml-1.5 italic">
                                        ({normalizeVietnameseText(corr.reason)})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Exam End Marker */}
            <div className="mt-12 text-center text-xs text-stone-500">
              <p className="font-bold tracking-widest text-stone-700">--- HẾT ---</p>
              {headerConfig.noteText && (
                <p className="italic mt-1 text-[11px] text-stone-400">
                  ({normalizeVietnameseText(headerConfig.noteText)})
                </p>
              )}
            </div>

            {/* Page Number & School Footer */}
            <div className="mt-8 pt-3 border-t border-stone-300 flex items-center justify-between text-xs text-stone-500 font-serif">
              <span className="truncate max-w-[65%] font-medium">
                {(() => {
                  const raw = headerConfig.schoolName.trim();
                  if (/TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ/i.test(raw)) {
                    return 'TRƯỜNG PHỔ THÔNG QUỐC TẾ KINH BẮC';
                  }
                  if (/KINH\s+BAC\s+INTERNATIONAL\s+SCHOOL/i.test(raw) || /INTERNATIONAL\s+BILINGUAL/i.test(raw)) {
                    return 'KINH BAC INTERNATIONAL SCHOOL';
                  }
                  return normalizeVietnameseText(raw.replace(/\n+/g, ' ').trim());
                })()}
              </span>
              <span className="font-semibold text-stone-700 whitespace-nowrap">
                Trang 1/1 {headerConfig.examCode ? `• Mã đề: ${normalizeVietnameseText(headerConfig.examCode)}` : ''}
              </span>
            </div>
          </div>
        );
      })()}
    </div>
  )}
</div>
</div>
);
}

function escapeLatex(str: string): string {
  if (!str) return '';
  const normalized = normalizeVietnameseText(str);
  return normalized
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/[%$&_#]/g, '\\$&')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

function sanitizeFileName(str: string): string {
  return str
    .replace(/[^a-zA-Z0-9_\-\u00C0-\u024F\u1EA0-\u1EF9]/g, '_')
    .replace(/_+/g, '_')
    .substring(0, 30);
}

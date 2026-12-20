import React, { useState, useRef } from 'react';
import {
  X,
  UploadCloud,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  ClipboardPaste,
  Layers,
  Target,
  Calculator,
  ArrowRight,
} from 'lucide-react';
import { ExamHeaderConfig, QuestionItem, QuestionMatrixData } from '../types';
import { parseDocxFile } from '../utils/docxParser';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import { convertUnicodeScripts, htmlScriptsToText } from '../utils/math/scriptRuns';
import {
  classifyExamImages,
  ensureRasterPngForOcr,
} from '../utils/formulaImageClassifier';

export interface ImportedStructureItem {
  id: string;
  kind: 'section' | 'cluster' | 'question';
  label: string;
  number: string;
  text: string;
  questionFormat: QuestionMatrixData['questionFormat'];
  explicitScore: number | null;
  sectionTitle: string;
  clusterText: string;
  level?: QuestionMatrixData['level'];
}

export interface MatrixPredictionResult {
  id: string;
  topic: string;
  itemTypeDescription: string;
  assessmentObjective: string;
  level: QuestionMatrixData['level'];
  grade: string;
}

export interface ScorePredictionResult {
  id: string;
  score: number;
}

interface ImportExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultHeader: ExamHeaderConfig;
  onApplyStructure: (
    detectedHeader: Partial<ExamHeaderConfig>,
    items: QuestionItem[],
    detectedScoreScale: 10 | 100
  ) => void;
  onApplyMatrixPredictions: (predictions: MatrixPredictionResult[]) => void;
  onApplyScores: (scores: ScorePredictionResult[], scoreScale: 10 | 100) => void;
}

type StageState = 'idle' | 'running' | 'done' | 'error';

interface PipelineContext {
  header: Partial<ExamHeaderConfig>;
  detectedScale: 10 | 100;
  items: ImportedStructureItem[];
  sectionCount: number;
  clusterCount: number;
  questionCount: number;
  predictedCount: number;
  scoreTotal: number;
  scoreScaleUsed: 10 | 100;
  scoreRationale: string;
  ocrFormulaCount?: number;
  keptIllustrationCount?: number;
  usedFallback?: boolean;
}

const ACCEPTED_EXTENSIONS = ['.docx', '.pdf', '.txt', '.md'];

function formatScoreDisplay(score: number): string {
  const rounded = Math.round(score * 100) / 100;
  return Number.isInteger(rounded)
    ? `${rounded}`
    : rounded.toString().replace('.', ',');
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp.'));
    reader.readAsDataURL(file);
  });
}

export const ImportExamModal: React.FC<ImportExamModalProps> = ({
  isOpen,
  onClose,
  defaultHeader,
  onApplyStructure,
  onApplyMatrixPredictions,
  onApplyScores,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState<string>('');
  const [scalePreference, setScalePreference] = useState<'auto' | 10 | 100>('auto');
  const [isDragging, setIsDragging] = useState(false);

  const [stage1, setStage1] = useState<StageState>('idle');
  const [stage2, setStage2] = useState<StageState>('idle');
  const [stage3, setStage3] = useState<StageState>('idle');
  const [isRunning, setIsRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedStage, setFailedStage] = useState<1 | 2 | 3 | null>(null);

  const [ctx, setCtx] = useState<PipelineContext | null>(null);

  if (!isOpen) return null;

  const isCompleted = stage1 === 'done' && stage2 === 'done' && stage3 === 'done';

  const resetProgress = () => {
    setStage1('idle');
    setStage2('idle');
    setStage3('idle');
    setStatusMessage('');
    setErrorMsg(null);
    setFailedStage(null);
    setCtx(null);
  };

  const handleClose = () => {
    if (isRunning) return;
    onClose();
  };

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setErrorMsg(
        'Định dạng tệp chưa được hỗ trợ. Vui lòng chọn tệp .docx, .pdf hoặc .txt.'
      );
      return;
    }
    setSelectedFile(file);
    setErrorMsg(null);
    resetProgress();
  };

  const extractInputPayload = async (): Promise<{
    examText?: string;
    fileBase64?: string;
    fileMimeType?: string;
    fileName?: string;
    globalImages: string[];
  }> => {
    if (inputMode === 'paste') {
      const cleaned = convertUnicodeScripts(normalizeVietnameseText(pastedText)).trim();
      if (!cleaned) {
        throw new Error('Vui lòng dán nội dung đề thi trước khi phân tích.');
      }
      return { examText: cleaned, fileName: 'Đề thi dán trực tiếp', globalImages: [] };
    }

    if (!selectedFile) {
      throw new Error('Vui lòng chọn tệp đề thi (.docx, .pdf hoặc .txt).');
    }

    const ext = selectedFile.name
      .slice(selectedFile.name.lastIndexOf('.'))
      .toLowerCase();

    if (ext === '.pdf') {
      const base64 = await fileToBase64(selectedFile);
      return {
        fileBase64: base64,
        fileMimeType: 'application/pdf',
        fileName: selectedFile.name,
        globalImages: [],
      };
    }

    if (ext === '.txt' || ext === '.md') {
      const text = await selectedFile.text();
      const cleaned = convertUnicodeScripts(normalizeVietnameseText(text)).trim();
      if (!cleaned) {
        throw new Error('Tệp văn bản không có nội dung.');
      }
      return { examText: cleaned, fileName: selectedFile.name, globalImages: [] };
    }

    // .docx: preserve tables (\begin{tabular}...) AND collect a global image bank with unique [img:G] indices
    setStatusMessage('Đang trích xuất văn bản, bảng biểu và hình ảnh từ tệp Word (.docx)...');
    const parsed = await parseDocxFile(selectedFile);
    const globalImages: string[] = [];
    const blockTexts: string[] = [];

    for (const block of parsed.blocks || []) {
      let bText = normalizeVietnameseText(block.text || '').trim();
      const bImgs = Array.isArray(block.images) ? block.images : [];
      if (bImgs.length > 0) {
        const localToGlobal = new Map<number, number>();
        bImgs.forEach((url, localIdx) => {
          let gIdx = globalImages.indexOf(url);
          if (gIdx === -1) {
            gIdx = globalImages.length;
            globalImages.push(url);
          }
          localToGlobal.set(localIdx, gIdx);
        });
        bText = bText.replace(/\[(?:img|image):(\d+)\]/gi, (match, numStr) => {
          const localIdx = parseInt(numStr, 10);
          if (localToGlobal.has(localIdx)) {
            return `[img:${localToGlobal.get(localIdx)}]`;
          }
          return match;
        });
      }
      if (bText) {
        blockTexts.push(bText);
      }
    }

    const cleaned = blockTexts.join('\n\n').trim() || normalizeVietnameseText(parsed.fullText || '').trim();
    if (!cleaned) {
      throw new Error(
        'Không thể trích xuất nội dung văn bản từ tệp Word này. Hãy thử lưu lại dạng .docx hoặc dán nội dung.'
      );
    }
    return { examText: cleaned, fileName: selectedFile.name, globalImages };
  };

  const runStage3 = async (workingCtx: PipelineContext) => {
    setStage3('running');
    setFailedStage(null);
    setErrorMsg(null);
    const targetScale: 10 | 100 =
      scalePreference === 'auto' ? workingCtx.detectedScale : scalePreference;
    setStatusMessage(
      `Bước 3/3: AI đang dự đoán điểm số & chuẩn hóa theo thang điểm ${targetScale}...`
    );

    const questionItems = workingCtx.items.filter((i) => i.kind === 'question');

    const res = await fetch('/api/import-exam/predict-scores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scoreScale: targetScale,
        subjectAndGrade:
          workingCtx.header.subjectAndGrade || defaultHeader.subjectAndGrade,
        items: questionItems.map((q) => ({
          id: q.id,
          number: q.number,
          sectionTitle: q.sectionTitle,
          questionFormat: q.questionFormat,
          level: q.level || 'NB',
          explicitScore: q.explicitScore,
          text: q.text,
        })),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(
        data.error || 'Không thể dự đoán điểm số cho đề thi. Vui lòng thử lại.'
      );
    }

    const scores: ScorePredictionResult[] = Array.isArray(data.scores)
      ? data.scores
      : [];
    const finalScale: 10 | 100 = Number(data.scoreScale) === 100 ? 100 : 10;
    const total = Number(data.totalScore ?? finalScale);

    onApplyScores(scores, finalScale);

    const updatedCtx: PipelineContext = {
      ...workingCtx,
      scoreTotal: total,
      scoreScaleUsed: finalScale,
      scoreRationale: data.rationale || '',
    };
    setCtx(updatedCtx);
    setStage3('done');
    setStatusMessage('Hoàn tất! Ma trận đề thi đã sẵn sàng.');
  };

  const runStage2 = async (workingCtx: PipelineContext): Promise<PipelineContext> => {
    setStage2('running');
    setFailedStage(null);
    setErrorMsg(null);
    setStatusMessage(
      'Bước 2/3: AI đang dự đoán chuyên đề, dạng bài, yêu cầu cần đạt và mức độ...'
    );

    const questionItems = workingCtx.items.filter((i) => i.kind === 'question');

    const res = await fetch('/api/import-exam/predict-matrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subjectAndGrade:
          workingCtx.header.subjectAndGrade || defaultHeader.subjectAndGrade,
        examTitle: workingCtx.header.examTitle || defaultHeader.examTitle,
        items: questionItems.map((q) => ({
          id: q.id,
          number: q.number,
          sectionTitle: q.sectionTitle,
          clusterText: q.clusterText,
          questionFormat: q.questionFormat,
          text: q.text,
        })),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(
        data.error || 'Không thể dự đoán chuyên đề & mức độ. Vui lòng thử lại.'
      );
    }

    const predictions: MatrixPredictionResult[] = Array.isArray(data.predictions)
      ? data.predictions
      : [];

    onApplyMatrixPredictions(predictions);

    const levelById = new Map<string, QuestionMatrixData['level']>();
    predictions.forEach((p) => levelById.set(p.id, p.level));

    const updatedItems = workingCtx.items.map((item) =>
      item.kind === 'question'
        ? { ...item, level: levelById.get(item.id) || item.level || 'NB' }
        : item
    );

    const updatedCtx: PipelineContext = {
      ...workingCtx,
      items: updatedItems,
      predictedCount: predictions.length,
    };
    setCtx(updatedCtx);
    setStage2('done');
    return updatedCtx;
  };

  const runStage1 = async (): Promise<PipelineContext> => {
    setStage1('running');
    setStage2('idle');
    setStage3('idle');
    setFailedStage(null);
    setErrorMsg(null);

    const { globalImages, ...apiPayload } = await extractInputPayload();

    let ocrFormulaCount = 0;
    let keptIllustrationCount = 0;
    const illustrationIndexSet = new Set<number>();
    const unreadFormulaUrls = new Set<string>();

    if (globalImages.length > 0 && apiPayload.examText) {
      setStatusMessage(
        `Đang phân loại ${globalImages.length} ảnh trong đề (công thức MathType & hình minh họa)...`
      );
      const classified = await classifyExamImages(globalImages);
      classified.illustrationIndices.forEach((idx) => illustrationIndexSet.add(idx));

      const formulaIndices = classified.formulaIndices;
      if (formulaIndices.length > 0) {
        const batchSize = 14;
        const batches: number[][] = [];
        for (let i = 0; i < formulaIndices.length; i += batchSize) {
          batches.push(formulaIndices.slice(i, i + batchSize));
        }

        const latexByGlobalIdx = new Map<number, string>();
        let processedCount = 0;

        // Run up to 2 batches concurrently for speed without overloading API
        const concurrency = 2;
        for (let b = 0; b < batches.length; b += concurrency) {
          const wave = batches.slice(b, b + concurrency);
          await Promise.all(
            wave.map(async (indicesBatch) => {
              try {
                const payloadImages = await Promise.all(
                  indicesBatch.map(async (gIdx) => ({
                    id: String(gIdx),
                    dataUrl: await ensureRasterPngForOcr(globalImages[gIdx]),
                  }))
                );

                const ocrRes = await fetch('/api/import-exam/ocr-formulas', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ images: payloadImages }),
                });
                const ocrData = await ocrRes.json().catch(() => ({}));
                if (ocrRes.ok && ocrData.success && Array.isArray(ocrData.results)) {
                  ocrData.results.forEach((r: any) => {
                    const gIdx = parseInt(String(r?.id), 10);
                    if (!Number.isFinite(gIdx)) return;
                    if (r.isIllustration || !r.latex) {
                      illustrationIndexSet.add(gIdx);
                    } else {
                      latexByGlobalIdx.set(gIdx, String(r.latex).trim());
                    }
                  });
                }
              } catch (ocrErr) {
                console.warn('Bỏ qua 1 lô OCR công thức MathType bị lỗi:', ocrErr);
              } finally {
                processedCount += indicesBatch.length;
                setStatusMessage(
                  `Đang đọc công thức MathType sang LaTeX (${Math.min(
                    processedCount,
                    formulaIndices.length
                  )}/${formulaIndices.length})...`
                );
              }
            })
          );
        }

        if (latexByGlobalIdx.size > 0) {
          apiPayload.examText = apiPayload.examText.replace(
            /\[(?:img|image):(\d+)\]/gi,
            (match, numStr) => {
              const gIdx = parseInt(numStr, 10);
              const latex = latexByGlobalIdx.get(gIdx);
              if (latex) {
                return ` $${latex}$ `;
              }
              return match;
            }
          );
          // Clean minor extra spaces around replaced inline formulas
          apiPayload.examText = apiPayload.examText
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/\s+([,.;:?!])/g, '$1');
        }
        ocrFormulaCount = latexByGlobalIdx.size;
        formulaIndices.forEach((idx) => {
          if (!latexByGlobalIdx.has(idx) && !illustrationIndexSet.has(idx)) {
            unreadFormulaUrls.add(globalImages[idx]);
          }
        });
      }

      keptIllustrationCount = illustrationIndexSet.size;
    }

    setStatusMessage(
      'Bước 1/3: AI đang nhận diện tiêu đề phần, câu hỏi chùm, bảng biểu, hình ảnh, công thức, số câu và dạng câu hỏi...'
    );

    const res = await fetch('/api/import-exam/structure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(apiPayload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(
        data.error || 'Không thể nhận diện cấu trúc đề thi. Vui lòng thử lại.'
      );
    }

    const stamp = Date.now();
    let currentSectionTitle = '';
    let currentClusterText = '';
    let qCounter = 1;

    const structureItems: ImportedStructureItem[] = (data.items || []).map(
      (raw: any, idx: number) => {
        const kind: 'section' | 'cluster' | 'question' =
          raw.kind === 'section' || raw.kind === 'cluster' ? raw.kind : 'question';
        const id = `imp-${stamp}-${idx}`;

        if (kind === 'section') {
          currentSectionTitle = String(raw.text || '').trim();
          currentClusterText = '';
          return {
            id,
            kind,
            label: '',
            number: '',
            text: currentSectionTitle,
            questionFormat: 'Trắc nghiệm',
            explicitScore: null,
            sectionTitle: currentSectionTitle,
            clusterText: '',
          };
        }

        if (kind === 'cluster') {
          currentClusterText = String(raw.text || '').trim();
          return {
            id,
            kind,
            label: '',
            number: '',
            text: currentClusterText,
            questionFormat: 'Trắc nghiệm',
            explicitScore: null,
            sectionTitle: currentSectionTitle,
            clusterText: currentClusterText,
          };
        }

        const qNumber = `Câu ${qCounter++}`;
        return {
          id,
          kind: 'question',
          label: raw.label || qNumber,
          number: qNumber,
          text: String(raw.text || '').trim(),
          questionFormat: raw.questionFormat || 'Trắc nghiệm',
          explicitScore:
            typeof raw.explicitScore === 'number' && raw.explicitScore > 0
              ? raw.explicitScore
              : null,
          sectionTitle: currentSectionTitle,
          clusterText: currentClusterText,
        };
      }
    );

    const detectedHeader: Partial<ExamHeaderConfig> = {};
    if (data.header?.schoolName) detectedHeader.schoolName = data.header.schoolName;
    if (data.header?.examTitle) detectedHeader.examTitle = data.header.examTitle;
    if (data.header?.subjectAndGrade)
      detectedHeader.subjectAndGrade = data.header.subjectAndGrade;
    if (data.header?.duration) detectedHeader.duration = data.header.duration;
    if (data.header?.durationNote)
      detectedHeader.durationNote = data.header.durationNote;
    if (data.header?.examCode) detectedHeader.examCode = data.header.examCode;

    const detectedScale: 10 | 100 =
      Number(data.detectedScoreScale) === 100 ? 100 : 10;
    const resolvedScale: 10 | 100 =
      scalePreference === 'auto' ? detectedScale : scalePreference;

    const defaultGrade =
      (detectedHeader.subjectAndGrade || defaultHeader.subjectAndGrade).match(
        /\d+/
      )?.[0] || '10';

    // Helper to remap global [img:G] tokens in text into item-local images[] and [img:0..N]
    const attachImagesFromGlobal = (rawText: string) => {
      if (!globalImages || globalImages.length === 0) {
        return { text: rawText, images: undefined as string[] | undefined, imageSettings: undefined };
      }
      const localImages: string[] = [];
      const globalToLocal = new Map<number, number>();
      const remappedText = rawText.replace(/\[(?:img|image):(\d+)\]/gi, (match, numStr) => {
        const gIdx = parseInt(numStr, 10);
        if (gIdx >= 0 && gIdx < globalImages.length) {
          let lIdx = globalToLocal.get(gIdx);
          if (lIdx === undefined) {
            lIdx = localImages.length;
            localImages.push(globalImages[gIdx]);
            globalToLocal.set(gIdx, lIdx);
          }
          return `[img:${lIdx}]`;
        }
        return match;
      });
      if (localImages.length === 0) {
        return { text: rawText, images: undefined as string[] | undefined, imageSettings: undefined };
      }
      const settings: Record<number, { isIllustration: boolean; width: number; align: 'center' }> = {};
      localImages.forEach((_, idx) => {
        // Công thức dạng ảnh mà AI không đọc được vẫn phải nằm cùng dòng với chữ khi xuất Word
        const isIllustration = !unreadFormulaUrls.has(localImages[idx]);
        settings[idx] = { isIllustration, width: isIllustration ? 280 : 120, align: 'center' };
      });
      return { text: remappedText, images: localImages, imageSettings: settings };
    };

    // Convert to QuestionItem[] and load immediately into the matrix table
    const questionItems: QuestionItem[] = structureItems.map((item) => {
      if (item.kind === 'section') {
        return {
          id: item.id,
          number: '',
          rawText: item.text,
          isSectionHeader: true,
          status: 'completed',
        };
      }
      if (item.kind === 'cluster') {
        const withImgs = attachImagesFromGlobal(item.text);
        return {
          id: item.id,
          number: '',
          rawText: withImgs.text,
          images: withImgs.images,
          imageSettings: withImgs.imageSettings,
          isQuestionCluster: true,
          status: 'completed',
        };
      }
      const withImgs = attachImagesFromGlobal(item.text);
      return {
        id: item.id,
        number: item.number,
        rawText: withImgs.text,
        images: withImgs.images,
        imageSettings: withImgs.imageSettings,
        status: 'completed',
        matrix: {
          topic: 'Đang dự đoán...',
          itemTypeDescription: '...',
          assessmentObjective: 'Đang chờ AI dự đoán yêu cầu cần đạt...',
          level: 'NB',
          grade: defaultGrade,
          questionFormat: item.questionFormat,
          score: item.explicitScore ?? 0,
        },
      };
    });

    onApplyStructure(detectedHeader, questionItems, resolvedScale);

    const newCtx: PipelineContext = {
      header: detectedHeader,
      detectedScale,
      items: structureItems,
      sectionCount:
        data.summary?.sectionCount ??
        structureItems.filter((i) => i.kind === 'section').length,
      clusterCount:
        data.summary?.clusterCount ??
        structureItems.filter((i) => i.kind === 'cluster').length,
      questionCount:
        data.summary?.questionCount ??
        structureItems.filter((i) => i.kind === 'question').length,
      predictedCount: 0,
      scoreTotal: 0,
      scoreScaleUsed: resolvedScale,
      scoreRationale: '',
      ocrFormulaCount,
      keptIllustrationCount,
      usedFallback: Boolean(data.summary?.usedFallback),
    };

    setCtx(newCtx);
    setStage1('done');
    return newCtx;
  };

  const handleStartPipeline = async (startFromStage: 1 | 2 | 3 = 1) => {
    setIsRunning(true);
    setErrorMsg(null);
    setFailedStage(null);

    let currentStep: 1 | 2 | 3 = startFromStage;
    try {
      let workingCtx = ctx;
      if (startFromStage === 1 || !workingCtx) {
        currentStep = 1;
        workingCtx = await runStage1();
      }
      if (startFromStage <= 2) {
        currentStep = 2;
        workingCtx = await runStage2(workingCtx);
      }
      currentStep = 3;
      await runStage3(workingCtx);
    } catch (err: any) {
      if (currentStep === 1) setStage1('error');
      else if (currentStep === 2) setStage2('error');
      else setStage3('error');
      setFailedStage(currentStep);
      setErrorMsg(err?.message || 'Đã xảy ra lỗi khi phân tích đề thi.');
      setStatusMessage('');
    } finally {
      setIsRunning(false);
    }
  };

  const canStart =
    !isRunning &&
    ((inputMode === 'file' && selectedFile !== null) ||
      (inputMode === 'paste' && pastedText.trim().length > 0));

  const renderStageIcon = (state: StageState, DefaultIcon: React.FC<{ className?: string }>) => {
    if (state === 'running') {
      return <Loader2 className="w-4 h-4 text-amber-600 animate-spin" />;
    }
    if (state === 'done') {
      return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
    }
    if (state === 'error') {
      return <AlertCircle className="w-4 h-4 text-rose-600" />;
    }
    return <DefaultIcon className="w-4 h-4 text-stone-400" />;
  };

  const getStageCardStyle = (state: StageState) => {
    if (state === 'running') return 'border-amber-400 bg-amber-50/70';
    if (state === 'done') return 'border-emerald-300 bg-emerald-50/60';
    if (state === 'error') return 'border-rose-300 bg-rose-50/70';
    return 'border-stone-200 bg-stone-50/60';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4 no-print print:hidden"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-stone-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight">
                Import đề &amp; Tự động lập ma trận (AI)
              </h2>
              <p className="text-[11px] text-stone-300">
                Nhận diện cấu trúc &rarr; Dự đoán chuyên đề, YCCĐ, mức độ &rarr; Phân bổ điểm thang 10 / 100
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isRunning}
            className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Input Mode Switcher */}
          <div className="flex items-center gap-2 bg-stone-100 p-1 rounded-xl border border-stone-200">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => {
                setInputMode('file');
                setErrorMsg(null);
              }}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                inputMode === 'file'
                  ? 'bg-white text-stone-900 shadow-xs border border-stone-200/80'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Tải tệp (.docx, .pdf, .txt)</span>
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => {
                setInputMode('paste');
                setErrorMsg(null);
              }}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                inputMode === 'paste'
                  ? 'bg-white text-stone-900 shadow-xs border border-stone-200/80'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Dán nội dung đề thi</span>
            </button>
          </div>

          {/* File Dropzone or Paste Box */}
          {inputMode === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isRunning) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (isRunning) return;
                const file = e.dataTransfer.files?.[0] || null;
                handleFilePicked(file);
              }}
              onClick={() => {
                if (!isRunning) fileInputRef.current?.click();
              }}
              className={`border-2 border-dashed rounded-xl p-5 text-center transition-all cursor-pointer ${
                isDragging
                  ? 'border-amber-500 bg-amber-50'
                  : selectedFile
                  ? 'border-emerald-400 bg-emerald-50/40'
                  : 'border-stone-300 hover:border-amber-400 bg-stone-50/60'
              } ${isRunning ? 'opacity-70 cursor-not-allowed' : ''}`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  handleFilePicked(file);
                  e.target.value = '';
                }}
              />
              {selectedFile ? (
                <div className="flex items-center justify-center gap-3 text-left">
                  <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-stone-900 truncate">
                      {selectedFile.name}
                    </div>
                    <div className="text-xs text-stone-500">
                      {(selectedFile.size / 1024).toFixed(1)} KB &bull; Nhấn để chọn tệp khác
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <UploadCloud className="w-8 h-8 text-amber-600 mx-auto" />
                  <p className="text-sm font-semibold text-stone-800">
                    Kéo thả tệp đề thi vào đây hoặc nhấn để chọn
                  </p>
                  <p className="text-xs text-stone-500">
                    Hỗ trợ Word (.docx), PDF (.pdf) và văn bản (.txt)
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div>
              <textarea
                rows={6}
                disabled={isRunning}
                value={pastedText}
                onChange={(e) => {
                  setPastedText(e.target.value);
                  if (stage1 !== 'idle') resetProgress();
                }}
                onPaste={(e) => {
                  // Ô nhập chỉ giữ chữ thường: đổi chỉ số trên/dưới trong nội dung dán thành công thức
                  const converted = htmlScriptsToText(e.clipboardData.getData('text/html'));
                  if (!converted) return;
                  e.preventDefault();
                  const { selectionStart, selectionEnd, value } = e.currentTarget;
                  setPastedText(value.slice(0, selectionStart) + converted + value.slice(selectionEnd));
                  if (stage1 !== 'idle') resetProgress();
                }}
                placeholder={`Dán toàn bộ đề thi tại đây...\nVí dụ:\nPHẦN I. CÂU TRẮC NGHIỆM (3,0 điểm)\nCâu 1. ...\nA. ... B. ... C. ... D. ...`}
                className="w-full rounded-xl border border-stone-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-hidden p-3 text-xs sm:text-sm font-sans text-stone-900 resize-y bg-stone-50/40"
              />
            </div>
          )}

          {/* Target Score Scale Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5">
            <div className="text-xs font-semibold text-stone-700">
              Thang điểm tổng kết:
            </div>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { value: 'auto', label: 'Tự động (10 / 100)' },
                  { value: 10, label: 'Thang 10' },
                  { value: 100, label: 'Thang 100' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setScalePreference(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    scalePreference === opt.value
                      ? 'bg-amber-500 text-stone-950 border-amber-500 shadow-2xs'
                      : 'bg-white text-stone-600 border-stone-300 hover:bg-stone-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3-Stage Pipeline Status */}
          <div className="space-y-2">
            {/* Stage 1 */}
            <div className={`border rounded-xl p-3 transition-colors ${getStageCardStyle(stage1)}`}>
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 shrink-0">{renderStageIcon(stage1, Layers)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-900">
                      Bước 1: Nhận diện cấu trúc đề
                    </span>
                    {stage1 === 'done' && ctx && (
                      <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full shrink-0">
                        {ctx.sectionCount > 0 ? `${ctx.sectionCount} phần • ` : ''}
                        {ctx.clusterCount > 0 ? `${ctx.clusterCount} chùm • ` : ''}
                        {ctx.questionCount} câu
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-600 mt-0.5">
                    Xác định tiêu đề phần, câu hỏi chùm, công thức MathType, số lượng câu hỏi, dạng câu hỏi và nạp vào bảng ma trận.
                  </p>
                  {stage1 === 'done' && ctx && (ctx.ocrFormulaCount || ctx.keptIllustrationCount || ctx.usedFallback) ? (
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      {typeof ctx.ocrFormulaCount === 'number' && ctx.ocrFormulaCount > 0 && (
                        <span className="text-[10px] font-semibold text-indigo-800 bg-indigo-100 px-2 py-0.5 rounded-full">
                          Đã đọc {ctx.ocrFormulaCount} công thức MathType → LaTeX
                        </span>
                      )}
                      {typeof ctx.keptIllustrationCount === 'number' && ctx.keptIllustrationCount > 0 && (
                        <span className="text-[10px] font-semibold text-sky-800 bg-sky-100 px-2 py-0.5 rounded-full">
                          Giữ {ctx.keptIllustrationCount} hình minh họa
                        </span>
                      )}
                      {ctx.usedFallback && (
                        <span className="text-[10px] font-semibold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-full">
                          Đã dùng bộ tách cấu trúc dự phòng
                        </span>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Stage 2 */}
            <div className={`border rounded-xl p-3 transition-colors ${getStageCardStyle(stage2)}`}>
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 shrink-0">{renderStageIcon(stage2, Target)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-900">
                      Bước 2: Dự đoán chuyên đề, dạng bài, YCCĐ &amp; mức độ
                    </span>
                    {stage2 === 'done' && ctx && (
                      <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full shrink-0">
                        {ctx.predictedCount}/{ctx.questionCount} câu
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-600 mt-0.5">
                    Tự động gán chuyên đề/bài theo SGK, dạng bài, nội dung yêu cầu cần đạt, mức độ (NB/TH/VD/VDC) và lớp.
                  </p>
                </div>
              </div>
            </div>

            {/* Stage 3 */}
            <div className={`border rounded-xl p-3 transition-colors ${getStageCardStyle(stage3)}`}>
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 shrink-0">{renderStageIcon(stage3, Calculator)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-900">
                      Bước 3: Dự đoán điểm số &amp; tính tổng thang 10 / 100
                    </span>
                    {stage3 === 'done' && ctx && (
                      <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full shrink-0">
                        Tổng: {formatScoreDisplay(ctx.scoreTotal)} / {ctx.scoreScaleUsed} điểm
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-600 mt-0.5">
                    Phân bổ điểm hợp lý theo từng phần, dạng câu hỏi, mức độ và chuẩn hóa tổng điểm.
                  </p>
                  {stage3 === 'done' && ctx?.scoreRationale && (
                    <p className="text-[11px] text-emerald-900/80 italic mt-1 bg-white/70 border border-emerald-200/70 rounded-lg px-2 py-1">
                      {ctx.scoreRationale}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Live status message */}
          {isRunning && statusMessage && (
            <div className="flex items-center gap-2 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-amber-600 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Error banner */}
          {errorMsg && (
            <div className="flex items-start gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold">{errorMsg}</p>
                {failedStage && failedStage > 1 && (
                  <p className="text-[11px] text-rose-700 mt-0.5">
                    Dữ liệu từ các bước trước vẫn được giữ lại trên bảng ma trận.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-stone-500">
            Dữ liệu cũ trong bảng ma trận sẽ được thay thế khi Bước 1 hoàn tất.
          </div>

          <div className="flex items-center gap-2">
            {!isRunning && failedStage && (
              <button
                type="button"
                onClick={() => handleStartPipeline(failedStage)}
                className="text-xs bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 px-3 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Thử lại từ Bước {failedStage}</span>
              </button>
            )}

            {isCompleted ? (
              <button
                type="button"
                onClick={handleClose}
                className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              >
                <span>Xem bảng ma trận</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isRunning}
                  className="text-xs bg-white hover:bg-stone-100 text-stone-700 border border-stone-300 px-3.5 py-2 rounded-lg font-medium cursor-pointer disabled:opacity-40"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => handleStartPipeline(1)}
                  disabled={!canStart}
                  className="text-xs bg-amber-500 hover:bg-amber-400 disabled:bg-stone-300 disabled:text-stone-500 text-stone-950 px-4 py-2 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed shadow-xs transition-colors"
                >
                  {isRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang phân tích...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Bắt đầu Import &amp; Phân tích AI</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImportExamModal;

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  HeadingLevel,
} from 'docx';
import { saveAs } from 'file-saver';
import { ExamHeaderConfig, QuestionItem, ImageSetting } from '../types';
import { normalizeVietnameseText } from './vietnameseNormalizer';
import { stripQuestionPrefix } from './docxParser';
import { extractLatexFromMathType } from '../App';
import { calculateMatrixStatistics, deriveQuestionMatrix } from './matrixHelper';
import { determineChoiceLayout } from '../components/LatexRenderedExam';

/**
 * Convert pt strings ('10pt', '12pt', '14pt', etc.) to half-points for docx (20, 24, 28)
 */
function ptToDocxSize(ptStr?: string, defaultPt: number = 12): number {
  if (!ptStr) return defaultPt * 2;
  const num = parseInt(ptStr.replace(/[^\d]/g, ''), 10);
  return (isNaN(num) || num <= 0 ? defaultPt : num) * 2;
}

/**
 * Convert line spacing setting to docx line value
 */
function getDocxLineSpacing(spacing?: string): number {
  switch (spacing) {
    case 'compact':
      return 250; // 1.05x line spacing
    case 'relaxed':
      return 340; // 1.4x line spacing
    case 'normal':
    default:
      return 280; // ~1.18x line spacing (Vietnamese standard)
  }
}

/**
 * Convert align string to docx AlignmentType
 */
function getAlignmentType(align?: string): (typeof AlignmentType)[keyof typeof AlignmentType] {
  switch (align) {
    case 'left':
      return AlignmentType.LEFT;
    case 'right':
      return AlignmentType.RIGHT;
    case 'center':
    default:
      return AlignmentType.CENTER;
  }
}

/**
 * Convert base64 data to Uint8Array for docx ImageRun
 */
function base64ToUint8Array(base64: string): Uint8Array {
  const pureBase64 = base64.includes(',') ? base64.split(',')[1] : base64;
  const binaryString = atob(pureBase64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Prepares image binary data and dimensions for docx ImageRun.
 * Converts SVGs into crisp PNG via canvas so Word natively renders them.
 */
async function prepareImageData(
  imgSrc: string,
  targetWidthPx?: number,
  inlineMaxHeight?: number
): Promise<{ data: Uint8Array; width: number; height: number; type: 'png' | 'jpg' | 'gif' } | null> {
  try {
    if (!imgSrc || typeof imgSrc !== 'string') return null;

    let finalDataUrl = imgSrc;

    // Convert SVG to PNG for Microsoft Word compatibility
    if (
      imgSrc.startsWith('data:image/svg+xml') ||
      imgSrc.startsWith('<svg') ||
      imgSrc.includes('<svg')
    ) {
      finalDataUrl = await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const nw = img.naturalWidth || 400;
          const nh = img.naturalHeight || 200;
          canvas.width = nw;
          canvas.height = nh;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            resolve(canvas.toDataURL('image/png'));
          } else {
            resolve(imgSrc);
          }
        };
        img.onerror = () => resolve(imgSrc);
        img.src = imgSrc.startsWith('data:')
          ? imgSrc
          : `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(imgSrc)))}`;
      });
    }

    // Determine natural dimensions
    const dimensions = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve({
          width: img.naturalWidth || 300,
          height: img.naturalHeight || 150,
        });
      };
      img.onerror = () => resolve({ width: 300, height: 150 });
      img.src = finalDataUrl;
    });

    const aspect = dimensions.height / (dimensions.width || 1);

    let finalWidth: number;
    let finalHeight: number;

    if (inlineMaxHeight) {
      // Inline MathType formula image
      finalHeight = Math.min(inlineMaxHeight, Math.max(16, dimensions.height));
      finalWidth = Math.round(finalHeight / aspect);
      if (finalWidth > 350) finalWidth = 350;
    } else {
      // Illustration diagram
      finalWidth = targetWidthPx || Math.min(460, Math.max(100, dimensions.width));
      if (finalWidth > 480) finalWidth = 480;
      finalHeight = Math.round(finalWidth * aspect);
    }

    let imgType: 'png' | 'jpg' | 'gif' = 'png';
    if (finalDataUrl.includes('image/jpeg') || finalDataUrl.includes('image/jpg')) {
      imgType = 'jpg';
    } else if (finalDataUrl.includes('image/gif')) {
      imgType = 'gif';
    }

    const uint8 = base64ToUint8Array(finalDataUrl);
    return {
      data: uint8,
      width: finalWidth,
      height: finalHeight,
      type: imgType,
    };
  } catch (err) {
    console.warn('Failed to prepare image data for docx:', err);
    return null;
  }
}

/**
 * Distribute multiline formatting tags (like \textit{line1\nline2}) into individual lines
 */
function distributeMultilineFormatting(text: string): string {
  if (!text) return '';
  let res = text;
  let prev = '';
  let iter = 0;
  while (prev !== res && iter < 10) {
    prev = res;
    iter++;
    res = res.replace(/\\(textit|textbf|underline|emph)\{([^{}]+)\}/gs, (match, tag, inner) => {
      if (!inner.includes('\n')) return match;
      return inner
        .split('\n')
        .map((line: string) => (line.trim() ? `\\${tag}{${line}}` : ''))
        .join('\n');
    });
    res = res.replace(/<(b|strong|i|em|u)>([\s\S]*?)<\/\1>/gi, (match, tag, inner) => {
      if (!inner.includes('\n')) return match;
      return inner
        .split('\n')
        .map((line: string) => (line.trim() ? `<${tag}>${line}</${tag}>` : ''))
        .join('\n');
    });
  }
  return res;
}

/**
 * Clean LaTeX environment and layout wrappers for non-math text
 * DOES NOT remove or modify LaTeX formulas ($...$)
 */
function cleanNonMathLatex(text: string): string {
  if (!text) return '';
  return text
    .replace(/\\begin\{(?:multicols|center|flushright|flushleft|justify)\}(?:\{\d+\})?/gi, '')
    .replace(/\\end\{(?:multicols|center|flushright|flushleft|justify)\}/gi, '')
    .replace(/\\columnbreak/gi, '')
    .replace(/\\noindent/gi, '')
    .replace(/\\par/gi, '')
    .replace(/\\\\/g, ' ')
    .replace(/\\large\b/gi, '')
    .replace(/\\Large\b/gi, '')
    .replace(/\\small\b/gi, '')
    .replace(/\\normalsize\b/gi, '')
    .replace(/\\vspace\{[^}]*\}/gi, '')
    .replace(/\\hspace\{[^}]*\}/gi, '')
    .replace(/\\hfill/gi, '')
    .replace(/\\raggedleft/gi, '')
    .replace(/\\centering/gi, '')
    .replace(/\\raggedright/gi, '')
    .replace(/\\itshape/g, '')
    .replace(/\\bfseries/g, '');
}

/**
 * Parse text into formatted runs with full support for:
 * 1. Bold, Italic, Underline
 * 2. LaTeX formulas ($...$, $$...$$) preserved completely intact
 * 3. MathType formulas converted to LaTeX formula ($...$) or inline image
 * 4. Question Illustrations rendered as ImageRun
 */
async function parseFormattedRunsWithImages(
  text: string,
  fontSize: number,
  images: string[] = [],
  imageSettings: Record<number, ImageSetting> = {},
  forceItalics: boolean = false
): Promise<(TextRun | ImageRun)[]> {
  if (!text) return [new TextRun({ text: '', size: fontSize, font: 'Times New Roman' })];

  const processed = distributeMultilineFormatting(text);
  const runs: (TextRun | ImageRun)[] = [];

  // Tokenize by math formulas ($...$, $$...$$), inline images ([img:0], <img...>), and formatting tags
  const tokenRegex =
    /(\$\$[\s\S]*?\$\$|\$[^\$\n]+?\$|\\[\(][\s\S]*?\\[\)]|\\[\[][\s\S]*?\\[\]]|\[(?:img|image):(?:\d+|https?:\/\/[^\]]+|data:image\/[^\]]+)\]|<img\s+[^>]*?>|\\textbf\{[^{}]+\}|\\textit\{[^{}]+\}|\\underline\{[^{}]+\}|\\emph\{[^{}]+\}|\*\*[^*]+\*\*|\*[^*]+\*|<b>[\s\S]*?<\/b>|<strong>[\s\S]*?<\/strong>|<i>[\s\S]*?<\/i>|<em>[\s\S]*?<\/em>|<u>[\s\S]*?<\/u>)/g;

  const parts = processed.split(tokenRegex);

  for (const part of parts) {
    if (!part) continue;

    // 1. LATEX FORMULA: Preserve completely intact ($...$, $$...$$, etc.)
    if (
      (part.startsWith('$') && part.endsWith('$')) ||
      (part.startsWith('\\(') && part.endsWith('\\)')) ||
      (part.startsWith('\\[') && part.endsWith('\\]'))
    ) {
      runs.push(
        new TextRun({
          text: part,
          font: 'Times New Roman',
          size: fontSize,
          italics: false,
        })
      );
      continue;
    }

    // 2. INLINE IMAGE / MATHTYPE: [img:x] or <img ...>
    const imgTokenMatch = part.match(/^\[(?:img|image):(\d+)\]$/i) || part.match(/data-img-index=["'](\d+)["']/i);
    if (imgTokenMatch) {
      const idx = parseInt(imgTokenMatch[1], 10);
      const imgSrc = images[idx];
      if (imgSrc) {
        const setting = imageSettings[idx];
        const isIllus = setting?.isIllustration === true;

        if (!isIllus) {
          // Default: MathType / Symbol -> convert to LaTeX formula
          const extractedLatex = extractLatexFromMathType(imgSrc);
          if (extractedLatex) {
            runs.push(
              new TextRun({
                text: extractedLatex.startsWith('$') ? extractedLatex : `$${extractedLatex}$`,
                font: 'Times New Roman',
                size: fontSize,
                italics: false,
              })
            );
            continue;
          }

          // If not extracted, display MathType as an inline image (height ~22px)
          const imgData = await prepareImageData(imgSrc, undefined, 24);
          if (imgData) {
            runs.push(
              new ImageRun({
                data: imgData.data,
                transformation: { width: imgData.width, height: imgData.height },
                type: imgData.type,
              })
            );
            continue;
          }
        } else {
          // Illustration diagram
          const imgData = await prepareImageData(imgSrc, setting?.width || 220);
          if (imgData) {
            runs.push(
              new ImageRun({
                data: imgData.data,
                transformation: { width: imgData.width, height: imgData.height },
                type: imgData.type,
              })
            );
            continue;
          }
        }
      }
      continue;
    }

    // Direct <img src="..."> without index
    if (/^<img\s+[^>]*?>$/i.test(part)) {
      const srcMatch = part.match(/src=["']([^"']+)["']/i);
      if (srcMatch && srcMatch[1]) {
        const imgData = await prepareImageData(srcMatch[1], 220);
        if (imgData) {
          runs.push(
            new ImageRun({
              data: imgData.data,
              transformation: { width: imgData.width, height: imgData.height },
              type: imgData.type,
            })
          );
          continue;
        }
      }
      continue;
    }

    // 3. TEXT FORMATTING (Bold, Italic, Underline)
    if (part.startsWith('\\textbf{') && part.endsWith('}')) {
      const content = part.slice(8, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          bold: true,
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (
      (part.startsWith('\\textit{') && part.endsWith('}')) ||
      (part.startsWith('\\emph{') && part.endsWith('}'))
    ) {
      const content = part.startsWith('\\textit{') ? part.slice(8, -1) : part.slice(6, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          italics: true,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (part.startsWith('\\underline{') && part.endsWith('}')) {
      const content = part.slice(11, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          underline: {},
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (part.startsWith('**') && part.endsWith('**')) {
      const content = part.slice(2, -2);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          bold: true,
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (part.startsWith('*') && part.endsWith('*')) {
      const content = part.slice(1, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          italics: true,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (/^<(?:b|strong)>/i.test(part) && /<\/(?:b|strong)>$/i.test(part)) {
      const content = part.replace(/^<[^>]+>/, '').replace(/<[^>]+>$/, '');
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          bold: true,
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (/^<(?:i|em)>/i.test(part) && /<\/(?:i|em)>$/i.test(part)) {
      const content = part.replace(/^<[^>]+>/, '').replace(/<[^>]+>$/, '');
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          italics: true,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (/^<u>/i.test(part) && /<\/u>$/i.test(part)) {
      const content = part.replace(/^<[^>]+>/, '').replace(/<[^>]+>$/, '');
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          underline: {},
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else {
      // 4. REGULAR TEXT
      const cleaned = cleanNonMathLatex(part);
      if (cleaned) {
        runs.push(
          new TextRun({
            text: cleaned,
            italics: forceItalics,
            size: fontSize,
            font: 'Times New Roman',
          })
        );
      }
    }
  }

  return runs.length > 0
    ? runs
    : [
        new TextRun({
          text: cleanNonMathLatex(text),
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        }),
      ];
}

/**
 * Synchronous variant for tables and headers without images
 */
function parseFormattedRuns(
  text: string,
  fontSize: number,
  forceItalics: boolean = false
): TextRun[] {
  if (!text) return [new TextRun({ text: '', size: fontSize, font: 'Times New Roman' })];

  const processed = distributeMultilineFormatting(text);
  const runs: TextRun[] = [];

  const tokenRegex =
    /(\$\$[\s\S]*?\$\$|\$[^\$\n]+?\$|\\[\(][\s\S]*?\\[\)]|\\[\[][\s\S]*?\\[\]]|\\textbf\{[^{}]+\}|\\textit\{[^{}]+\}|\\underline\{[^{}]+\}|\\emph\{[^{}]+\}|\*\*[^*]+\*\*|\*[^*]+\*|<b>[\s\S]*?<\/b>|<strong>[\s\S]*?<\/strong>|<i>[\s\S]*?<\/i>|<em>[\s\S]*?<\/em>|<u>[\s\S]*?<\/u>)/g;

  const parts = processed.split(tokenRegex);

  for (const part of parts) {
    if (!part) continue;

    if (
      (part.startsWith('$') && part.endsWith('$')) ||
      (part.startsWith('\\(') && part.endsWith('\\)')) ||
      (part.startsWith('\\[') && part.endsWith('\\]'))
    ) {
      runs.push(
        new TextRun({
          text: part,
          font: 'Times New Roman',
          size: fontSize,
          italics: false,
        })
      );
      continue;
    }

    if (part.startsWith('\\textbf{') && part.endsWith('}')) {
      const content = part.slice(8, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          bold: true,
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (
      (part.startsWith('\\textit{') && part.endsWith('}')) ||
      (part.startsWith('\\emph{') && part.endsWith('}'))
    ) {
      const content = part.startsWith('\\textit{') ? part.slice(8, -1) : part.slice(6, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          italics: true,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (part.startsWith('\\underline{') && part.endsWith('}')) {
      const content = part.slice(11, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          underline: {},
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (part.startsWith('**') && part.endsWith('**')) {
      const content = part.slice(2, -2);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          bold: true,
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (part.startsWith('*') && part.endsWith('*')) {
      const content = part.slice(1, -1);
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          italics: true,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (/^<(?:b|strong)>/i.test(part) && /<\/(?:b|strong)>$/i.test(part)) {
      const content = part.replace(/^<[^>]+>/, '').replace(/<[^>]+>$/, '');
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          bold: true,
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (/^<(?:i|em)>/i.test(part) && /<\/(?:i|em)>$/i.test(part)) {
      const content = part.replace(/^<[^>]+>/, '').replace(/<[^>]+>$/, '');
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          italics: true,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else if (/^<u>/i.test(part) && /<\/u>$/i.test(part)) {
      const content = part.replace(/^<[^>]+>/, '').replace(/<[^>]+>$/, '');
      runs.push(
        new TextRun({
          text: cleanNonMathLatex(content),
          underline: {},
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        })
      );
    } else {
      const cleaned = cleanNonMathLatex(part);
      if (cleaned) {
        runs.push(
          new TextRun({
            text: cleaned,
            italics: forceItalics,
            size: fontSize,
            font: 'Times New Roman',
          })
        );
      }
    }
  }

  return runs.length > 0
    ? runs
    : [
        new TextRun({
          text: cleanNonMathLatex(text),
          italics: forceItalics,
          size: fontSize,
          font: 'Times New Roman',
        }),
      ];
}

type DocxAlignment = (typeof AlignmentType)[keyof typeof AlignmentType];

interface DocxContentBlock {
  type: 'paragraph' | 'table';
  text: string;
  alignment: DocxAlignment;
  tableData?: string[][];
}

function parseTabularToMatrix(tabularStr: string): string[][] {
  const innerBody = tabularStr
    .replace(/^\\begin\{tabular\}(?:\[[^\]]*?\])?\{[^}]*?\}/i, '')
    .replace(/\\end\{tabular\}$/i, '')
    .trim();

  const rawRows = innerBody
    .split(/\\\\/)
    .map((r: string) => r.replace(/\\hline/g, '').trim())
    .filter((r: string) => r.length > 0);

  const matrix: string[][] = [];
  let maxCols = 0;
  for (const rStr of rawRows) {
    const cells = rStr
      .split(/(?<!\\)&/)
      .map((c: string) => c.trim().replace(/\\&/g, '&'));
    if (cells.length > maxCols) maxCols = cells.length;
    matrix.push(cells);
  }
  for (const row of matrix) {
    while (row.length < maxCols) row.push('');
  }
  return matrix;
}

function parseHtmlTableToMatrix(htmlTableStr: string): string[][] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${htmlTableStr}</div>`, 'text/html');
  const rows = Array.from(doc.querySelectorAll('tr'));
  const matrix: string[][] = [];
  let maxCols = 0;
  for (const tr of rows) {
    const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
      (c.innerHTML || c.textContent || '').trim()
    );
    if (cells.length > maxCols) maxCols = cells.length;
    matrix.push(cells);
  }
  for (const row of matrix) {
    while (row.length < maxCols) row.push('');
  }
  return matrix;
}

async function createDocxTableFromMatrix(
  matrix: string[][],
  baseDocxFontSize: number,
  images?: string[],
  imageSettings?: Record<number, ImageSetting>
): Promise<Table> {
  const rowPromises = matrix.map(async (row) => {
    const cellPromises = row.map(async (cellText) => {
      const runs = await parseFormattedRunsWithImages(
        cellText,
        baseDocxFontSize,
        images,
        imageSettings,
        false
      );
      return new TableCell({
        margins: {
          top: 80,
          bottom: 80,
          left: 120,
          right: 120,
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 20, after: 20, line: 240 },
            children: runs,
          }),
        ],
      });
    });
    const cells = await Promise.all(cellPromises);
    return new TableRow({ children: cells });
  });

  const rows = await Promise.all(rowPromises);
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
    },
    rows,
  });
}

/**
 * Extract distinct logical paragraphs while preserving alignments and tables
 */
function extractParagraphBlocks(content: string): DocxContentBlock[] {
  const blocks: DocxContentBlock[] = [];
  if (!content) return blocks;

  const tableAndEnvRegex =
    /(\\begin\{tabular\}(?:\[[^\]]*?\])?\{[^}]*?\}[\s\S]*?\\end\{tabular\}|<table[\s\S]*?<\/table>|\\begin\{(?:flushright|center|flushleft|justify)\}[\s\S]*?\\end\{(?:flushright|center|flushleft|justify)\})/gi;
  const sections = content.split(tableAndEnvRegex);

  for (const sec of sections) {
    if (!sec || !sec.trim()) continue;

    if (/^\\begin\{tabular\}/i.test(sec)) {
      const tableData = parseTabularToMatrix(sec);
      if (tableData.length > 0) {
        blocks.push({
          type: 'table',
          text: '',
          alignment: AlignmentType.CENTER,
          tableData,
        });
      }
    } else if (/^<table/i.test(sec)) {
      const tableData = parseHtmlTableToMatrix(sec);
      if (tableData.length > 0) {
        blocks.push({
          type: 'table',
          text: '',
          alignment: AlignmentType.CENTER,
          tableData,
        });
      }
    } else if (/^\\begin\{flushright\}/i.test(sec)) {
      const inner = sec
        .replace(/\\begin\{flushright\}/gi, '')
        .replace(/\\end\{flushright\}/gi, '')
        .trim();
      const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        blocks.push({ type: 'paragraph', text: line, alignment: AlignmentType.RIGHT });
      }
    } else if (/^\\begin\{center\}/i.test(sec)) {
      const inner = sec
        .replace(/\\begin\{center\}/gi, '')
        .replace(/\\end\{center\}/gi, '')
        .trim();
      const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        blocks.push({ type: 'paragraph', text: line, alignment: AlignmentType.CENTER });
      }
    } else if (/^\\begin\{justify\}/i.test(sec)) {
      const inner = sec
        .replace(/\\begin\{justify\}/gi, '')
        .replace(/\\end\{justify\}/gi, '')
        .trim();
      const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        blocks.push({ type: 'paragraph', text: line, alignment: AlignmentType.JUSTIFIED });
      }
    } else if (/^\\begin\{flushleft\}/i.test(sec)) {
      const inner = sec
        .replace(/\\begin\{flushleft\}/gi, '')
        .replace(/\\end\{flushleft\}/gi, '')
        .trim();
      const lines = inner.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        blocks.push({ type: 'paragraph', text: line, alignment: AlignmentType.LEFT });
      }
    } else {
      const lines = sec.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        blocks.push({ type: 'paragraph', text: line, alignment: AlignmentType.JUSTIFIED });
      }
    }
  }

  return blocks;
}

/**
 * Main export function: Exports the full exam to a pristine Microsoft Word (.docx) file
 * 1. Preserves text styles (bold, italic, underline)
 * 2. MathType formulas, symbols, and equations are rendered as LaTeX ($...$)
 * 3. Question illustrations are embedded as images with alignment and captions
 * 4. Tables and options retain LaTeX formulas and formatting
 */
export async function exportExamToDocx(
  headerConfig: ExamHeaderConfig,
  questions: QuestionItem[]
): Promise<void> {
  const docParagraphs: (Paragraph | Table)[] = [];

  // Font sizes in half-points (e.g. 12pt = 24, 14pt = 28)
  const baseDocxFontSize = ptToDocxSize(headerConfig.fontSize, 12);
  const schoolDocxFontSize = ptToDocxSize(headerConfig.schoolNameFontSize, 12);
  const titleDocxFontSize = baseDocxFontSize + 2;
  const lineSpacingVal = getDocxLineSpacing(headerConfig.lineSpacing);

  // 1. Header Table (School Info on Left, Exam Info on Right)
  const schoolLines = (headerConfig.schoolName || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO\nTRƯỜNG THPT')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const leftCellParagraphs = schoolLines.map(
    (line) =>
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 20, after: 30, line: 240 },
        children: [
          new TextRun({
            text: line,
            bold: true,
            size: schoolDocxFontSize,
            font: 'Times New Roman',
          }),
        ],
      })
  );

  // Line divider under school name
  leftCellParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 60 },
      children: [
        new TextRun({
          text: '-------------------',
          bold: true,
          size: 18,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  const rightCellParagraphs = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 30, line: 240 },
      children: [
        new TextRun({
          text: headerConfig.examTitle.toUpperCase() || 'ĐỀ KIỂM TRA HỌC KỲ',
          bold: true,
          size: titleDocxFontSize,
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 30, line: 240 },
      children: [
        new TextRun({
          text: headerConfig.subjectAndGrade || 'MÔN: KHOA HỌC TỰ NHIÊN – LỚP 6',
          bold: true,
          size: baseDocxFontSize,
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 30, line: 240 },
      children: [
        new TextRun({
          text: `Thời gian làm bài: ${headerConfig.duration || '60 phút'} (${headerConfig.durationNote || 'Không kể thời gian giao đề'})`,
          italics: true,
          size: Math.max(18, baseDocxFontSize - 2),
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 60 },
      children: [
        new TextRun({
          text: '-------------------',
          size: 18,
          font: 'Times New Roman',
        }),
      ],
    }),
  ];

  if (headerConfig.examCode) {
    rightCellParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 20, after: 40 },
        children: [
          new TextRun({
            text: `Mã đề thi: ${headerConfig.examCode}`,
            bold: true,
            size: baseDocxFontSize,
            font: 'Times New Roman',
          }),
        ],
      })
    );
  }

  // Create Header Table without visible outer borders
  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 45, type: WidthType.PERCENTAGE },
            children: leftCellParagraphs,
          }),
          new TableCell({
            width: { size: 55, type: WidthType.PERCENTAGE },
            children: rightCellParagraphs,
          }),
        ],
      }),
    ],
  });

  docParagraphs.push(headerTable);

  // Student Info Line
  if (headerConfig.showStudentInfo) {
    docParagraphs.push(
      new Paragraph({
        spacing: { before: 100, after: 40, line: 260 },
        children: [
          new TextRun({
            text: 'Họ và tên thí sinh: ................................................................ Lớp: ......................... SBD: .........................',
            font: 'Times New Roman',
            size: baseDocxFontSize,
          }),
        ],
      })
    );
    docParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 10, after: 80, line: 240 },
        children: [
          new TextRun({
            text: '(Thí sinh không được sử dụng tài liệu. Giám thị không giải thích gì thêm.)',
            italics: true,
            font: 'Times New Roman',
            size: Math.max(18, baseDocxFontSize - 2),
          }),
        ],
      })
    );
  }

  // Divider line
  docParagraphs.push(
    new Paragraph({
      spacing: { before: 40, after: 140 },
      children: [
        new TextRun({
          text: '_________________________________________________________________________________',
          color: '888888',
          font: 'Times New Roman',
          size: 16,
        }),
      ],
    })
  );

  // Questions Content
  let questionCounter = 1;

  for (const q of questions) {
    // 1. SECTION HEADER (Tiêu đề phần)
    if (q.isSectionHeader) {
      docParagraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 80, line: lineSpacingVal },
          children: [
            new TextRun({
              text: cleanNonMathLatex(normalizeVietnameseText(q.rawText)),
              bold: true,
              size: baseDocxFontSize + 1,
              font: 'Times New Roman',
            }),
          ],
        })
      );
      continue;
    }

    // 2. QUESTION CLUSTER (Ngữ liệu đọc hiểu / chùm câu hỏi)
    if (q.isQuestionCluster) {
      const clusterBlocks = extractParagraphBlocks(normalizeVietnameseText(q.rawText));
      for (const cb of clusterBlocks) {
        if (cb.type === 'table' && cb.tableData && cb.tableData.length > 0) {
          docParagraphs.push(await createDocxTableFromMatrix(cb.tableData, baseDocxFontSize, q.images, q.imageSettings));
        } else {
          const runs = await parseFormattedRunsWithImages(
            cb.text,
            baseDocxFontSize,
            q.images,
            q.imageSettings
          );
          docParagraphs.push(
            new Paragraph({
              alignment: cb.alignment,
              spacing: { before: 30, after: 40, line: lineSpacingVal },
              children: runs,
            })
          );
        }
      }
      continue;
    }

    // 3. NORMAL QUESTION
    let qNum = normalizeVietnameseText(q.number || `Câu ${questionCounter++}`).trim();
    qNum = qNum.replace(/\s*\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi, '').trim();
    const formattedQNum = qNum.endsWith('.') ? qNum : `${qNum}.`;

    const rawContent = normalizeVietnameseText(q.cleanedQuestionText || q.rawText);
    const cleanedBody = stripQuestionPrefix(rawContent).trim();

    // Context Info (if any)
    if (q.contextInfo) {
      const ctxBlocks = extractParagraphBlocks(normalizeVietnameseText(q.contextInfo));
      for (const cb of ctxBlocks) {
        if (cb.type === 'table' && cb.tableData && cb.tableData.length > 0) {
          docParagraphs.push(await createDocxTableFromMatrix(cb.tableData, baseDocxFontSize, q.images, q.imageSettings));
        } else {
          const runs = await parseFormattedRunsWithImages(
            cb.text,
            baseDocxFontSize,
            q.images,
            q.imageSettings,
            true
          );
          docParagraphs.push(
            new Paragraph({
              alignment: cb.alignment,
              spacing: { before: 30, after: 30, line: lineSpacingVal },
              children: runs,
            })
          );
        }
      }
    }

    const blocks = extractParagraphBlocks(cleanedBody);
    const renderedIllustrationIndices = new Set<number>();

    // Track which images were rendered inline
    if (q.images && q.images.length > 0) {
      q.images.forEach((_, idx) => {
        const tokenPattern = new RegExp(`\\[(?:img|image):${idx}\\]`, 'i');
        if (tokenPattern.test(cleanedBody)) {
          renderedIllustrationIndices.add(idx);
        }
      });
    }

    if (blocks.length === 0) {
      docParagraphs.push(
        new Paragraph({
          spacing: { before: 100, after: 40, line: lineSpacingVal },
          alignment: AlignmentType.JUSTIFIED,
          children: [
            new TextRun({
              text: formattedQNum,
              bold: true,
              size: baseDocxFontSize,
              font: 'Times New Roman',
            }),
          ],
        })
      );
    } else {
      let isFirst = true;

      for (const block of blocks) {
        if (block.type === 'table' && block.tableData && block.tableData.length > 0) {
          if (isFirst) {
            isFirst = false;
            const qHeaderRuns: (TextRun | ImageRun)[] = [
              new TextRun({
                text: `${formattedQNum} `,
                bold: true,
                size: baseDocxFontSize,
                font: 'Times New Roman',
              }),
            ];
            if (q.point) {
              const ptStr = q.point.startsWith('(') ? q.point : `(${q.point})`;
              qHeaderRuns.push(
                new TextRun({
                  text: `${ptStr} `,
                  bold: true,
                  size: baseDocxFontSize,
                  font: 'Times New Roman',
                })
              );
            }
            docParagraphs.push(
              new Paragraph({
                spacing: { before: 110, after: 40, line: lineSpacingVal },
                alignment: AlignmentType.JUSTIFIED,
                children: qHeaderRuns,
              })
            );
          }
          docParagraphs.push(await createDocxTableFromMatrix(block.tableData, baseDocxFontSize, q.images, q.imageSettings));
          continue;
        }

        const blockRuns = await parseFormattedRunsWithImages(
          block.text,
          baseDocxFontSize,
          q.images,
          q.imageSettings
        );

        if (isFirst) {
          isFirst = false;
          const firstRuns: (TextRun | ImageRun)[] = [
            new TextRun({
              text: `${formattedQNum} `,
              bold: true,
              size: baseDocxFontSize,
              font: 'Times New Roman',
            }),
          ];

          // Score / Point
          const hasScoreInBlock = /\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/i.test(block.text);
          if (!hasScoreInBlock && q.point) {
            const ptStr = q.point.startsWith('(') ? q.point : `(${q.point})`;
            firstRuns.push(
              new TextRun({
                text: `${ptStr} `,
                bold: true,
                size: baseDocxFontSize,
                font: 'Times New Roman',
              })
            );
          }

          firstRuns.push(...blockRuns);

          docParagraphs.push(
            new Paragraph({
              spacing: { before: 110, after: 40, line: lineSpacingVal },
              alignment: block.alignment,
              children: firstRuns,
            })
          );
        } else {
          docParagraphs.push(
            new Paragraph({
              spacing: { before: 30, after: 40, line: lineSpacingVal },
              alignment: block.alignment,
              children: blockRuns,
            })
          );
        }
      }
    }

    // 4. EMBED UNREFERENCED ILLUSTRATION FIGURES (Stand-alone diagram with caption)
    if (q.images && q.images.length > 0) {
      for (let idx = 0; idx < q.images.length; idx++) {
        const setting = q.imageSettings?.[idx];
        const isIllus = setting?.isIllustration === true;

        if (isIllus && !renderedIllustrationIndices.has(idx)) {
          const imgSrc = q.images[idx];
          const imgData = await prepareImageData(imgSrc, setting?.width || 240);
          if (imgData) {
            docParagraphs.push(
              new Paragraph({
                alignment: getAlignmentType(setting?.align),
                spacing: { before: 60, after: setting?.caption ? 20 : 60 },
                children: [
                  new ImageRun({
                    data: imgData.data,
                    transformation: { width: imgData.width, height: imgData.height },
                    type: imgData.type,
                  }),
                ],
              })
            );

            if (setting?.caption) {
              docParagraphs.push(
                new Paragraph({
                  alignment: getAlignmentType(setting?.align),
                  spacing: { before: 0, after: 60 },
                  children: [
                    new TextRun({
                      text: setting.caption,
                      italics: true,
                      size: Math.max(16, baseDocxFontSize - 2),
                      font: 'Times New Roman',
                    }),
                  ],
                })
              );
            }
          }
        }
      }
    }

    // 5. CHOICES FOR MULTIPLE CHOICE QUESTIONS (Respects 1_row, 2_rows, or 4_rows layout)
    if (q.choices && q.choices.length > 0) {
      const choiceLayoutMode = determineChoiceLayout(q.choices, q.choiceLayout);

      if (choiceLayoutMode === '1_row' && q.choices.length === 4) {
        // 4 choices in 1 table row (borderless table)
        const cellPromises = q.choices.map(async (choice) => {
          const choiceRuns = await parseFormattedRunsWithImages(
            choice.text,
            baseDocxFontSize,
            q.images,
            q.imageSettings
          );
          return new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
            },
            children: [
              new Paragraph({
                spacing: { before: 20, after: 20, line: lineSpacingVal },
                children: [
                  new TextRun({
                    text: `${choice.key}. `,
                    bold: true,
                    size: baseDocxFontSize,
                    font: 'Times New Roman',
                  }),
                  ...choiceRuns,
                ],
              }),
            ],
          });
        });
        const cells = await Promise.all(cellPromises);
        docParagraphs.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
            },
            rows: [new TableRow({ children: cells })],
          })
        );
      } else if (choiceLayoutMode === '2_rows' && q.choices.length === 4) {
        // 2 choices per row in a 2x2 borderless table
        const row1Promises = [q.choices[0], q.choices[1]].map(async (choice) => {
          const choiceRuns = await parseFormattedRunsWithImages(
            choice.text,
            baseDocxFontSize,
            q.images,
            q.imageSettings
          );
          return new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
            },
            children: [
              new Paragraph({
                spacing: { before: 20, after: 20, line: lineSpacingVal },
                children: [
                  new TextRun({
                    text: `${choice.key}. `,
                    bold: true,
                    size: baseDocxFontSize,
                    font: 'Times New Roman',
                  }),
                  ...choiceRuns,
                ],
              }),
            ],
          });
        });
        const row2Promises = [q.choices[2], q.choices[3]].map(async (choice) => {
          const choiceRuns = await parseFormattedRunsWithImages(
            choice.text,
            baseDocxFontSize,
            q.images,
            q.imageSettings
          );
          return new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
            },
            children: [
              new Paragraph({
                spacing: { before: 20, after: 20, line: lineSpacingVal },
                children: [
                  new TextRun({
                    text: `${choice.key}. `,
                    bold: true,
                    size: baseDocxFontSize,
                    font: 'Times New Roman',
                  }),
                  ...choiceRuns,
                ],
              }),
            ],
          });
        });
        const row1Cells = await Promise.all(row1Promises);
        const row2Cells = await Promise.all(row2Promises);
        docParagraphs.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
            },
            rows: [
              new TableRow({ children: row1Cells }),
              new TableRow({ children: row2Cells }),
            ],
          })
        );
      } else {
        // 4_rows: 1 choice per paragraph
        for (const choice of q.choices) {
          const choiceRuns = await parseFormattedRunsWithImages(
            choice.text,
            baseDocxFontSize,
            q.images,
            q.imageSettings
          );
          docParagraphs.push(
            new Paragraph({
              indent: { left: 360 },
              spacing: { before: 20, after: 20, line: lineSpacingVal },
              children: [
                new TextRun({
                  text: `${choice.key}. `,
                  bold: true,
                  size: baseDocxFontSize,
                  font: 'Times New Roman',
                }),
                ...choiceRuns,
              ],
            })
          );
        }
      }
    }
  }

  // Build Word Document
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134, // ~2cm
              bottom: 1134,
              left: 1134,
              right: 1134,
            },
          },
        },
        children: docParagraphs,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveAs(blob, `De_Thi_${headerConfig.examTitle.replace(/\s+/g, '_') || 'Chuan'}.docx`);
}

/**
 * Export Exam Matrix to Word (.docx) - EXACT 100% replica of the on-screen ExamMatrixView:
 * - School & Department header with proper lines
 * - Exam Title, Subject & Grade, Duration
 * - Main Title: BẢNG MA TRẬN ĐỀ KIỂM TRA
 * - Table 1: BẢNG CHI TIẾT MA TRẬN ĐỀ KIỂM TRA with all 8 columns:
 *   (Câu, Chuyên đề/Bài theo SGK, Dạng bài, Nội dung kiểm tra, Mức độ, Lớp, Dạng câu hỏi, Điểm số)
 *   including Section Headers and Question Clusters spanning all 8 columns with subtle backgrounds!
 * - Table 2: BẢNG THỐNG KÊ TỔNG HỢP:
 *   + 2A: Bảng thống kê theo chuyên đề
 *   + 2B: Bảng thống kê theo mức độ
 *   + 2C: Bảng thống kê theo lớp (nếu có từ 2 khối lớp trở lên)
 * - Signatures block: Người lập ma trận & Duyệt của tổ trưởng chuyên môn
 */
export async function exportMatrixToDocx(
  headerConfig: ExamHeaderConfig,
  questions: QuestionItem[]
): Promise<void> {
  const docParagraphs: (Paragraph | Table)[] = [];

  // 1. Format school name lines like the exam sheet
  const rawSchool = (headerConfig.schoolName || 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC').trim();
  let schoolLines: string[];
  if (/TRƯỜNG\s+PHỔ\s+THÔNG\s+QUỐC\s+TẾ[\s\n]+KINH\s+BẮC/i.test(rawSchool)) {
    schoolLines = ['TRƯỜNG PHỔ THÔNG QUỐC TẾ', 'KINH BẮC'];
  } else if (rawSchool.includes('\n')) {
    schoolLines = rawSchool.split('\n').map((l) => l.trim()).filter(Boolean);
  } else {
    schoolLines = [rawSchool];
  }

  const deptName = (headerConfig.departmentName || 'TỔ KHOA HỌC TỰ NHIÊN').trim().toUpperCase();

  // Header Table: Left Cell (School + Dept) and Right Cell (Exam Title + Subject + Duration)
  const leftCellParagraphs: Paragraph[] = [
    ...schoolLines.map(
      (line) =>
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 20, after: 20, line: 240 },
          children: [
            new TextRun({
              text: line.toUpperCase(),
              bold: true,
              size: 21,
              font: 'Times New Roman',
            }),
          ],
        })
    ),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: deptName,
          bold: true,
          size: 20,
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 10, after: 40, line: 200 },
      children: [
        new TextRun({
          text: '____________________',
          bold: true,
          size: 16,
          font: 'Times New Roman',
        }),
      ],
    }),
  ];

  const rightCellParagraphs: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: (headerConfig.examTitle || 'ĐỀ KIỂM TRA ĐỊNH KỲ').toUpperCase(),
          bold: true,
          size: 22,
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: (headerConfig.subjectAndGrade || 'MÔN TOÁN').toUpperCase(),
          bold: true,
          size: 21,
          font: 'Times New Roman',
        }),
      ],
    }),
  ];

  if (headerConfig.duration) {
    const durNoteStr = headerConfig.durationNote ? ` (${headerConfig.durationNote})` : '';
    rightCellParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 10, after: 20, line: 220 },
        children: [
          new TextRun({
            text: `Thời gian làm bài: ${headerConfig.duration}${durNoteStr}`,
            italics: true,
            size: 19,
            font: 'Times New Roman',
          }),
        ],
      })
    );
  }

  rightCellParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 10, after: 40, line: 200 },
      children: [
        new TextRun({
          text: '____________________________',
          bold: true,
          size: 16,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 42, type: WidthType.PERCENTAGE },
            children: leftCellParagraphs,
          }),
          new TableCell({
            width: { size: 58, type: WidthType.PERCENTAGE },
            children: rightCellParagraphs,
          }),
        ],
      }),
    ],
  });

  docParagraphs.push(headerTable);

  // Main Title: BẢNG MA TRẬN ĐỀ KIỂM TRA
  docParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200, after: 180 },
      children: [
        new TextRun({
          text: 'BẢNG MA TRẬN ĐỀ KIỂM TRA',
          bold: true,
          size: 26,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  // Section 1 Header: BẢNG CHI TIẾT MA TRẬN ĐỀ KIỂM TRA
  const stats = calculateMatrixStatistics(questions, headerConfig.subjectAndGrade);

  docParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 140, after: 80 },
      children: [
        new TextRun({
          text: 'I. BẢNG CHI TIẾT MA TRẬN ĐỀ KIỂM TRA',
          bold: true,
          size: 22,
          font: 'Times New Roman',
        }),
        new TextRun({
          text: `   (Tổng cộng: ${stats.totalQuestions} câu - ${stats.totalScore.toFixed(2)} điểm)`,
          italics: true,
          size: 20,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  // Detailed Matrix Table (8 Columns)
  // Col widths: Câu (6%), Chuyên đề (20%), Dạng bài (16%), Nội dung (24%), Mức độ (8%), Lớp (6%), Dạng câu hỏi (12%), Điểm (8%)
  const matrixBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
    left: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
    right: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
    insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  };

  const matrixCellMargins = {
    top: 70,
    bottom: 70,
    left: 90,
    right: 90,
  };

  const matrixHeaderRow = new TableRow({
    tableHeader: true,
    children: [
      { text: 'Câu', width: 6, align: AlignmentType.CENTER },
      { text: 'Chuyên đề/Bài theo SGK', width: 20, align: AlignmentType.CENTER },
      { text: 'Dạng bài', width: 16, align: AlignmentType.CENTER },
      { text: 'Nội dung kiểm tra', width: 24, align: AlignmentType.CENTER },
      { text: 'Mức độ', width: 8, align: AlignmentType.CENTER },
      { text: 'Lớp', width: 6, align: AlignmentType.CENTER },
      { text: 'Dạng câu hỏi', width: 12, align: AlignmentType.CENTER },
      { text: 'Điểm số', width: 8, align: AlignmentType.CENTER },
    ].map(
      (col) =>
        new TableCell({
          width: { size: col.width, type: WidthType.PERCENTAGE },
          shading: { fill: 'F3F4F6' },
          margins: matrixCellMargins,
          children: [
            new Paragraph({
              alignment: col.align,
              spacing: { before: 20, after: 20, line: 220 },
              children: [
                new TextRun({
                  text: col.text,
                  bold: true,
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
          ],
        })
    ),
  });

  const matrixRows: TableRow[] = [matrixHeaderRow];

  questions.forEach((q, idx) => {
    // 1. SECTION HEADER
    if (q.isSectionHeader) {
      matrixRows.push(
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 8,
              width: { size: 100, type: WidthType.PERCENTAGE },
              shading: { fill: 'FEF3C7' }, // subtle amber
              margins: matrixCellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 40, after: 40, line: 240 },
                  children: [
                    new TextRun({
                      text: q.rawText,
                      bold: true,
                      size: 20,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
      return;
    }

    // 2. QUESTION CLUSTER
    if (q.isQuestionCluster) {
      matrixRows.push(
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 8,
              width: { size: 100, type: WidthType.PERCENTAGE },
              shading: { fill: 'F0F9FF' }, // subtle sky
              margins: matrixCellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 30, after: 30, line: 230 },
                  children: [
                    new TextRun({
                      text: q.rawText,
                      italics: true,
                      size: 19,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
      return;
    }

    // 3. NORMAL QUESTION ROW
    const matrix =
      q.matrix || deriveQuestionMatrix(q.rawText, q.choices, headerConfig.subjectAndGrade);

    const cleanNum =
      (q.number || `${idx + 1}`).replace(/^[^\d]*/, '').replace(/[^\d\w].*$/, '') || `${idx + 1}`;

    const scoreVal = matrix.score !== undefined ? matrix.score : 0.25;

    matrixRows.push(
      new TableRow({
        children: [
          // 1. Câu
          new TableCell({
            width: { size: 6, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: cleanNum,
                    bold: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 2. Chuyên đề/Bài theo SGK
          new TableCell({
            width: { size: 20, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: matrix.topic || '—',
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 3. Dạng bài
          new TableCell({
            width: { size: 16, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: matrix.itemTypeDescription || '—',
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 4. Nội dung kiểm tra
          new TableCell({
            width: { size: 24, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: matrix.assessmentObjective || '—',
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 5. Mức độ
          new TableCell({
            width: { size: 8, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: matrix.level || 'NB',
                    bold: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 6. Lớp
          new TableCell({
            width: { size: 6, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: matrix.grade || '12',
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 7. Dạng câu hỏi
          new TableCell({
            width: { size: 12, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: matrix.questionFormat || 'Trắc nghiệm',
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          // 8. Điểm số
          new TableCell({
            width: { size: 8, type: WidthType.PERCENTAGE },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: scoreVal.toFixed(2),
                    bold: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  });

  const detailMatrixTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: matrixBorders,
    rows: matrixRows,
  });

  docParagraphs.push(detailMatrixTable);

  // Section 2: BẢNG THỐNG KÊ
  docParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 260, after: 100 },
      children: [
        new TextRun({
          text: 'II. BẢNG THỐNG KÊ TỔNG HỢP',
          bold: true,
          size: 22,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  // Helper for small stat tables
  const makeStatTable = (
    title: string,
    col1Header: string,
    rowsData: { col1: string; count: number; score: number; pct: number }[],
    totalQuestions: number,
    totalScore: number
  ): (Paragraph | Table)[] => {
    const tableHeader = new TableRow({
      tableHeader: true,
      children: [
        { text: col1Header, width: 48, align: AlignmentType.LEFT },
        { text: 'Số câu', width: 16, align: AlignmentType.CENTER },
        { text: 'Điểm', width: 16, align: AlignmentType.CENTER },
        { text: '% trọng số', width: 20, align: AlignmentType.CENTER },
      ].map(
        (col) =>
          new TableCell({
            width: { size: col.width, type: WidthType.PERCENTAGE },
            shading: { fill: 'F3F4F6' },
            margins: matrixCellMargins,
            children: [
              new Paragraph({
                alignment: col.align,
                spacing: { before: 20, after: 20, line: 220 },
                children: [
                  new TextRun({
                    text: col.text,
                    bold: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          })
      ),
    });

    const bodyRows = rowsData.map(
      (r) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 48, type: WidthType.PERCENTAGE },
              margins: matrixCellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 20, after: 20, line: 220 },
                  children: [
                    new TextRun({
                      text: r.col1,
                      size: 19,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 16, type: WidthType.PERCENTAGE },
              margins: matrixCellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 20, after: 20, line: 220 },
                  children: [
                    new TextRun({
                      text: `${r.count}`,
                      size: 19,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 16, type: WidthType.PERCENTAGE },
              margins: matrixCellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 20, after: 20, line: 220 },
                  children: [
                    new TextRun({
                      text: r.score.toFixed(2),
                      size: 19,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 20, type: WidthType.PERCENTAGE },
              margins: matrixCellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 20, after: 20, line: 220 },
                  children: [
                    new TextRun({
                      text: `${r.pct}%`,
                      bold: true,
                      size: 19,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
    );

    // Footer row
    const footerRow = new TableRow({
      children: [
        new TableCell({
          width: { size: 48, type: WidthType.PERCENTAGE },
          shading: { fill: 'F3F4F6' },
          margins: matrixCellMargins,
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { before: 20, after: 20, line: 220 },
              children: [
                new TextRun({
                  text: 'TỔNG CỘNG',
                  bold: true,
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: 16, type: WidthType.PERCENTAGE },
          shading: { fill: 'F3F4F6' },
          margins: matrixCellMargins,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 20, after: 20, line: 220 },
              children: [
                new TextRun({
                  text: `${totalQuestions}`,
                  bold: true,
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: 16, type: WidthType.PERCENTAGE },
          shading: { fill: 'F3F4F6' },
          margins: matrixCellMargins,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 20, after: 20, line: 220 },
              children: [
                new TextRun({
                  text: totalScore.toFixed(2),
                  bold: true,
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: 20, type: WidthType.PERCENTAGE },
          shading: { fill: 'F3F4F6' },
          margins: matrixCellMargins,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 20, after: 20, line: 220 },
              children: [
                new TextRun({
                  text: '100%',
                  bold: true,
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
          ],
        }),
      ],
    });

    const statTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: matrixBorders,
      rows: [tableHeader, ...bodyRows, footerRow],
    });

    return [
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { before: 120, after: 60 },
        children: [
          new TextRun({
            text: title,
            bold: true,
            size: 20,
            font: 'Times New Roman',
          }),
        ],
      }),
      statTable,
    ];
  };

  // 2A: Thống kê theo chuyên đề
  docParagraphs.push(
    ...makeStatTable(
      '1. Bảng thống kê theo chuyên đề',
      'Tên chuyên đề/bài theo SGK',
      stats.byTopic.map((t) => ({
        col1: t.topic,
        count: t.count,
        score: t.totalScore,
        pct: t.percentage,
      })),
      stats.totalQuestions,
      stats.totalScore
    )
  );

  // 2B: Thống kê theo mức độ
  docParagraphs.push(
    ...makeStatTable(
      '2. Bảng thống kê theo mức độ nhận thức',
      'Mức độ',
      stats.byLevel.map((l) => ({
        col1: l.label,
        count: l.count,
        score: l.totalScore,
        pct: l.percentage,
      })),
      stats.totalQuestions,
      stats.totalScore
    )
  );

  // 2C: Thống kê theo lớp (nếu có từ 2 khối lớp trở lên)
  if (stats.hasMultipleGrades) {
    docParagraphs.push(
      ...makeStatTable(
        '3. Bảng thống kê theo khối lớp',
        'Khối Lớp',
        stats.byGrade.map((g) => ({
          col1: `Lớp ${g.grade}`,
          count: g.count,
          score: g.totalScore,
          pct: g.percentage,
        })),
        stats.totalQuestions,
        stats.totalScore
      )
    );
  }

  // Section 3: Signatures Block
  const sigTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 200, after: 30 },
                children: [
                  new TextRun({
                    text: 'NGƯỜI LẬP MA TRẬN',
                    bold: true,
                    size: 21,
                    font: 'Times New Roman',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 800 },
                children: [
                  new TextRun({
                    text: '(Ký và ghi rõ họ tên)',
                    italics: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 200, after: 20 },
                children: [
                  new TextRun({
                    text: 'Ngày ..... tháng ..... năm 20...',
                    italics: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 30 },
                children: [
                  new TextRun({
                    text: 'DUYỆT CỦA TỔ TRƯỞNG CHUYÊN MÔN',
                    bold: true,
                    size: 21,
                    font: 'Times New Roman',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 800 },
                children: [
                  new TextRun({
                    text: '(Ký và ghi rõ họ tên)',
                    italics: true,
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  docParagraphs.push(
    new Paragraph({ spacing: { before: 180, after: 60 }, children: [] }),
    sigTable
  );

  // Document Page Setup (A4 with 1.5cm margins = 850 dxa)
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 850,
              bottom: 850,
              left: 850,
              right: 850,
            },
          },
        },
        children: docParagraphs,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeTitle = (headerConfig.examTitle || 'De_Thi').replace(/[\\/:*?"<>|]+/g, '_').trim();
  saveAs(blob, `Ma_Tran_${safeTitle}.docx`);
}

/**
 * Xuất khung mẫu đề thi (không có nội dung câu hỏi) sang file Word (.docx)
 * Dành cho giáo viên tải mẫu đề thi về sau khi xây dựng ma trận và thêm nội dung sau.
 */
export async function exportExamTemplateToDocx(
  headerConfig: ExamHeaderConfig,
  questions: QuestionItem[]
): Promise<void> {
  const baseDocxFontSize = ptToDocxSize(headerConfig.fontSize, 12);
  const titleDocxFontSize = baseDocxFontSize + 2;
  const lineSpacingVal = getDocxLineSpacing(headerConfig.lineSpacing);

  const docParagraphs: (Paragraph | Table)[] = [];

  // 1. School name lines (Đề thi không ghi tổ chuyên môn)
  const schoolLines = (headerConfig.schoolName || 'TRƯỜNG THPT CHUYÊN')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const leftCellParagraphs: Paragraph[] = schoolLines.map(
    (line) =>
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 20, after: 20, line: 240 },
        children: [
          new TextRun({
            text: line.toUpperCase(),
            bold: true,
            size: baseDocxFontSize,
            font: 'Times New Roman',
          }),
        ],
      })
  );

  leftCellParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 60 },
      children: [
        new TextRun({
          text: '---------------',
          size: 18,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  // 2. Exam Title, Subject, Duration lines
  const rightCellParagraphs: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: (headerConfig.examTitle || 'ĐỀ KIỂM TRA ĐỊNH KỲ').toUpperCase(),
          bold: true,
          size: titleDocxFontSize,
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: headerConfig.subjectAndGrade || 'MÔN: KHOA HỌC TỰ NHIÊN',
          bold: true,
          size: baseDocxFontSize,
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 20, line: 240 },
      children: [
        new TextRun({
          text: `Thời gian làm bài: ${headerConfig.duration || '60 phút'} ${headerConfig.durationNote ? `(${headerConfig.durationNote})` : ''}`,
          italics: true,
          size: Math.max(18, baseDocxFontSize - 2),
          font: 'Times New Roman',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 60 },
      children: [
        new TextRun({
          text: '-------------------',
          size: 18,
          font: 'Times New Roman',
        }),
      ],
    }),
  ];

  if (headerConfig.examCode) {
    rightCellParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 20, after: 40 },
        children: [
          new TextRun({
            text: `Mã đề thi: ${headerConfig.examCode}`,
            bold: true,
            size: baseDocxFontSize,
            font: 'Times New Roman',
          }),
        ],
      })
    );
  }

  // Header Table
  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 45, type: WidthType.PERCENTAGE },
            children: leftCellParagraphs,
          }),
          new TableCell({
            width: { size: 55, type: WidthType.PERCENTAGE },
            children: rightCellParagraphs,
          }),
        ],
      }),
    ],
  });

  docParagraphs.push(headerTable);

  // Student info line
  if (headerConfig.showStudentInfo) {
    docParagraphs.push(
      new Paragraph({
        spacing: { before: 120, after: 40, line: 260 },
        children: [
          new TextRun({
            text: 'Họ và tên thí sinh: ................................................................ Lớp: ......................... SBD: .........................',
            font: 'Times New Roman',
            size: baseDocxFontSize,
          }),
        ],
      })
    );
  }

  // Score Box
  if (headerConfig.showScoreBox) {
    const scoreBoxTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 8, color: '000000' },
        bottom: { style: BorderStyle.SINGLE, size: 8, color: '000000' },
        left: { style: BorderStyle.SINGLE, size: 8, color: '000000' },
        right: { style: BorderStyle.SINGLE, size: 8, color: '000000' },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        insideVertical: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 35, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 20 },
                  children: [
                    new TextRun({ text: 'ĐIỂM SỐ', bold: true, size: baseDocxFontSize, font: 'Times New Roman' }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 20, after: 120 },
                  children: [
                    new TextRun({ text: '(Số và chữ)', italics: true, size: 18, font: 'Times New Roman' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 65, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 20 },
                  children: [
                    new TextRun({ text: 'LỜI NHẬN XÉT CỦA GIÁO VIÊN', bold: true, size: baseDocxFontSize, font: 'Times New Roman' }),
                  ],
                }),
                new Paragraph({
                  spacing: { before: 20, after: 120 },
                  children: [new TextRun({ text: '', size: baseDocxFontSize, font: 'Times New Roman' })],
                }),
              ],
            }),
          ],
        }),
      ],
    });

    docParagraphs.push(
      new Paragraph({ spacing: { before: 60, after: 40 }, children: [] }),
      scoreBoxTable
    );
  }

  // Note text
  if (headerConfig.noteText) {
    docParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 60, after: 60, line: 240 },
        children: [
          new TextRun({
            text: `(${headerConfig.noteText})`,
            italics: true,
            font: 'Times New Roman',
            size: Math.max(18, baseDocxFontSize - 2),
          }),
        ],
      })
    );
  }

  // Centered subtle horizontal separator line below student info / note
  docParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 40, after: 140 },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 6,
          color: '000000',
        },
      },
      children: [],
    })
  );

  // 3. Question Template Items - Chỉ ghi đơn giản: Câu 1. (0,25đ), Câu 2. (2,0 điểm)...
  let questionCounter = 1;

  for (const q of questions) {
    // 3A. Section Header
    if (q.isSectionHeader) {
      docParagraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 80, line: lineSpacingVal },
          children: [
            new TextRun({
              text: (q.rawText || 'PHẦN MỚI').toUpperCase(),
              bold: true,
              size: baseDocxFontSize + 1,
              font: 'Times New Roman',
            }),
          ],
        })
      );
      continue;
    }

    // 3B. Question Cluster (Ngữ liệu dùng chung)
    if (q.isQuestionCluster) {
      docParagraphs.push(
        new Paragraph({
          spacing: { before: 100, after: 60, line: lineSpacingVal },
          children: [
            new TextRun({
              text: q.rawText || '',
              size: baseDocxFontSize,
              font: 'Times New Roman',
            }),
          ],
        })
      );
      continue;
    }

    // 3C. Regular Question Item - Ghi: Câu X. (0,25đ) [Chuyên đề | Dạng bài | Dạng câu hỏi | Mức độ]
    const qNumStr = q.number || `Câu ${questionCounter++}`;
    const cleanNum = qNumStr.replace(/^[^\d]*/, '').replace(/[^\d\w].*$/, '') || `${questionCounter}`;
    const matrix = q.matrix || deriveQuestionMatrix(q.rawText, q.choices, headerConfig.subjectAndGrade);
    const scoreVal = matrix?.score !== undefined ? matrix.score : 0.25;
    const cleanScore = Math.round(scoreVal * 100) / 100;
    const scoreStr = cleanScore.toString().replace('.', ',');
    const scoreText = cleanScore < 1 ? `(${scoreStr}đ)` : `(${scoreStr} điểm)`;

    // Note parts: Topic | ItemType | Format | Level (để giáo viên biết hướng ra đề và dễ dàng xóa/thay thế)
    const noteParts: string[] = [];
    if (matrix?.topic) noteParts.push(matrix.topic.trim());
    if (matrix?.itemTypeDescription) noteParts.push(matrix.itemTypeDescription.trim());
    if (matrix?.questionFormat) noteParts.push(matrix.questionFormat.trim());
    if (matrix?.level) noteParts.push(matrix.level.trim());
    const specNote = noteParts.length > 0 ? ` [${noteParts.join(' | ')}]` : '';

    docParagraphs.push(
      new Paragraph({
        spacing: { before: 100, after: 60, line: lineSpacingVal },
        alignment: AlignmentType.LEFT,
        children: [
          new TextRun({
            text: `Câu ${cleanNum}. `,
            bold: true,
            size: baseDocxFontSize,
            font: 'Times New Roman',
          }),
          new TextRun({
            text: scoreText,
            bold: true,
            size: baseDocxFontSize,
            font: 'Times New Roman',
          }),
          ...(specNote
            ? [
                new TextRun({
                  text: specNote,
                  italics: true,
                  color: '555555',
                  size: baseDocxFontSize,
                  font: 'Times New Roman',
                }),
              ]
            : []),
        ],
      })
    );
  }

  // End of test banner
  docParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 240, after: 120 },
      children: [
        new TextRun({
          text: '---------- HẾT ----------',
          bold: true,
          size: baseDocxFontSize,
          font: 'Times New Roman',
        }),
      ],
    })
  );

  // Document Page Setup (A4)
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 850,
              bottom: 850,
              left: 850,
              right: 850,
            },
          },
        },
        children: docParagraphs,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeTitle = (headerConfig.examTitle || 'De_Thi').replace(/[\\/:*?"<>|]+/g, '_').trim();
  saveAs(blob, `Mau_De_Thi_${safeTitle}.docx`);
}

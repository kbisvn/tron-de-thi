import mammoth from 'mammoth';
import JSZip from 'jszip';
import { renderToSvg } from 'wmf-emf-renderer';
import { QuestionItem, ExamHeaderConfig, DocumentBlock } from '../types';
import { normalizeVietnameseText } from './vietnameseNormalizer';
import { ommlToLatex } from './math/ommlToLatex';
import { EQUATION_PROGID, readMathTypeObjects } from './math/mathtype';
import { Piece, piecesToText } from './math/scriptRuns';
import { symbolFontChar } from './math/symbols';

export interface ParseDocxResult {
  fullText: string;
  detectedHeader?: Partial<ExamHeaderConfig>;
  questions: QuestionItem[];
  blocks: DocumentBlock[];
}

// Regex to detect common question headers in Vietnamese and English exams, including points/scores variants
// Examples:
// - Câu 1. (1.0 điểm):
// - Câu 2. (1.0 điểm):
// - Bài 1 (1,5 điểm):
// - Bài 2 (1,5 điểm):
// Quy ước nhận diện cấu trúc đề thi Word:
// 1. Tiêu đề phần: PHẦN I, PHẦN 1, PART I, PART 1, SECTION 1., I. PHẦN TRẮC NGHIỆM...
export const SECTION_HEADER_REGEX =
  /^\s*(?:(?:PHẦN|PHAN|PART|SECTION)\s*(?:[0-9IVXLCDM]+|[A-Z]|THỨ\s+(?:NHẤT|HAI|BA|TƯ|NĂM|SÁU))\b|(?:[IVXLCDM]+)\s*[\.\:\-]\s*(?:PHẦN|PHAN|PART|SECTION)\b)/i;

// 2. Câu hỏi / bài tập: Câu 1, Question 1, Bài 1, Exercise 1, Bài tập 1...
// TUYỆT ĐỐI KHÔNG chứa số đơn thuần như 1) hay 1. (đây là ý trong câu theo quy ước 3)
export const QUESTION_HEADER_REGEX =
  /^\s*(?:(Câu|Question|Bài\s*tập|Bài|Exercise|Task|Problem|CÂU|QUESTION|BÀI|EXERCISE)\s*([0-9]+|[IVXLCDM]+[a-z]?)(?:[\.\:\-\s]*\(\s*([0-9]+[\,\.][0-9]+|[0-9]+)\s*(?:điểm|đ|pt|pts|marks?)\s*\))?[\.\:\-\)]*)/i;

// 3. Ý trong câu / phương án trả lời của câu hỏi:
// a), b), c), a., b., c., i), ii), iii), 1), 2), 3), 1., 2., 3., A., B., C., D., A), B), C), D)
export const SUB_ITEM_OR_CHOICE_REGEX =
  /^\s*(?:[a-dA-D]\s*[\.\)]|[a-z]\s*[\.\)]|[0-9]{1,2}\s*[\.\)]|[ivxlcdm]{1,4}\s*[\.\)])(?:\s+|$)/i;

/**
 * Standardize scores inside text to Vietnamese format, e.g. (1.0 điểm) -> (1,0 điểm)
 */
export function normalizeVietnameseScoreInText(text: string): string {
  if (!text) return '';
  return text.replace(
    /\(\s*([0-9]+)\.([0-9]+)\s*(điểm|đ|pt|pts|marks?)\s*\)/gi,
    '($1,$2 $3)'
  );
}

/**
 * Removes duplicate / repeated scores e.g. "(1,5 điểm (1,5 điểm)." or "(1,5 điểm) (1,5 điểm)"
 */
export function deduplicateScoreInText(text: string): string {
  if (!text) return '';
  let res = text;
  // Case 1: "(1,5 điểm (1,5 điểm)." or "(1,5 điểm (1,5 điểm))"
  res = res.replace(
    /\(\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\(+\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\)+/gi,
    '($1 điểm)'
  );
  // Case 2: "(1,5 điểm) (1,5 điểm)" or "(1,5 điểm). (1,5 điểm):"
  res = res.replace(
    /\(\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\)\s*[\.\:\-]?\s*\(\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi,
    '($1 điểm)'
  );
  // Case 3: Fix double opening or closing brackets like "((1,5 điểm))"
  res = res.replace(/\(+\s*([0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?))\s*\)+/gi, '($1)');
  // Case 4: Standardize decimal dot to comma: (1.5 điểm) -> (1,5 điểm)
  res = res.replace(/\(\s*([0-9]+)\.([0-9]+)\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi, '($1,$2 điểm)');
  return res;
}

/**
 * Helper to extract question number (strictly "Bài 1", "Câu 2") and move optional score into question body
 */
export function extractQuestionHeaderAndPoint(text: string): {
  cleanHeader: string;
  point?: string;
  bodyWithPoint?: string;
} {
  if (!text) return { cleanHeader: 'Câu 1' };
  let normalized = normalizeVietnameseScoreInText(normalizeVietnameseText(text));
  normalized = deduplicateScoreInText(normalized);

  // If section header:
  if (SECTION_HEADER_REGEX.test(normalized)) {
    return {
      cleanHeader: 'Tiêu đề phần',
      bodyWithPoint: normalized,
    };
  }

  // Extract Question Word + Number: strictly e.g. "Câu 1", "Question 1", "Bài 1", "Exercise 1"
  const prefixMatch = normalized.match(
    /^\s*(?:(Câu|Question|Bài\s*tập|Bài|Exercise|Task|Problem|CÂU|BÀI|QUESTION|EXERCISE)\s*([0-9]+|[IVXLCDM]+[a-z]?))(?:\s*[\.\:\-])?/i
  );

  let cleanHeader = 'Câu 1';
  let bodyWithPoint = normalized;

  if (prefixMatch) {
    const word = prefixMatch[1] || 'Câu';
    const num = prefixMatch[2] || '1';
    cleanHeader = `${word} ${num}`.trim();

    // Strip ONLY the prefix (e.g. "Bài 1." or "Bài 1:" or "Câu 1."), keeping the rest of the text
    bodyWithPoint = normalized.substring(prefixMatch[0].length).trim();
  }

  // Extract score if present in the text (either at beginning of body or elsewhere)
  const scoreMatch = bodyWithPoint.match(/\(\s*([0-9]+[\,\.][0-9]+|[0-9]+)\s*(?:điểm|đ|pt|pts|marks?)\s*\)/i);
  let point: string | undefined = undefined;
  if (scoreMatch) {
    point = scoreMatch[0].replace(/\./g, ',');
  }

  bodyWithPoint = deduplicateScoreInText(bodyWithPoint);

  return { cleanHeader, point, bodyWithPoint };
}

// Strip question prefix (e.g. "Bài 1." or "Câu 1:") while strictly preserving the score "(1,5 điểm)" in the text
export function stripQuestionPrefix(text: string): string {
  if (!text) return '';
  let cleaned = normalizeVietnameseScoreInText(normalizeVietnameseText(text)).trim();
  cleaned = deduplicateScoreInText(cleaned);

  // If section header, keep original text
  if (SECTION_HEADER_REGEX.test(cleaned)) {
    return cleaned;
  }

  // Strip prefix like "Bài 1." / "Bài 1:" / "Câu 1." when immediately followed by score e.g. (1,5 điểm)
  cleaned = cleaned.replace(
    /^\s*(?:(Câu|Question|Bài\s*tập|Bài|Exercise|Task|Problem|CÂU|BÀI|QUESTION|EXERCISE)\s*([0-9]+|[IVXLCDM]+[a-z]?))\s*[\.\:\-]?\s*(?=\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\))/i,
    ''
  );

  // Also strip normal question prefix without score, e.g. "Bài 1:" or "Câu 1."
  cleaned = cleaned.replace(
    /^\s*(?:(Câu|Question|Bài\s*tập|Bài|Exercise|Task|Problem|CÂU|BÀI|QUESTION|EXERCISE)\s*([0-9]+|[IVXLCDM]+[a-z]?))\s*[\.\:\-]+\s*/i,
    ''
  );

  return deduplicateScoreInText(cleaned.trim());
}

/**
 * Converts SVG string into PNG data URL using browser Canvas.
 * Falls back to base64 SVG data URL if canvas rendering fails.
 */
export async function convertSvgToPngDataUrl(svgString: string): Promise<string> {
  const fallbackSvgUrl = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgString)))}`;

  if (typeof document === 'undefined') {
    return fallbackSvgUrl;
  }

  return new Promise((resolve) => {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgString, 'image/svg+xml');
      const svgEl = doc.querySelector('svg');
      if (!svgEl) {
        resolve(fallbackSvgUrl);
        return;
      }

      let w = parseFloat(svgEl.getAttribute('width') || '0');
      let h = parseFloat(svgEl.getAttribute('height') || '0');
      if (!w || !h) {
        const viewBox = svgEl.getAttribute('viewBox');
        if (viewBox) {
          const parts = viewBox.trim().split(/\s+/).map(Number);
          w = parts[2] || 320;
          h = parts[3] || 160;
        } else {
          w = 320;
          h = 160;
        }
      }

      // Scale up small MathType formulas (2x) for crisp OCR, while capping giant WMF headers
      // so dozens/hundreds of formulas never exhaust browser canvas memory.
      const maxSide = 840;
      const desiredScale = 2;
      const rawMax = Math.max(w, h);
      const scale =
        rawMax * desiredScale > maxSide ? maxSide / Math.max(1, rawMax) : desiredScale;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(20, Math.round(w * scale));
      canvas.height = Math.max(14, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(fallbackSvgUrl);
        return;
      }

      const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      let settled = false;
      const finalize = (result: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
        resolve(result);
      };
      const timer = window.setTimeout(() => finalize(fallbackSvgUrl), 3000);

      img.onload = () => {
        try {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          finalize(canvas.toDataURL('image/png'));
        } catch {
          finalize(fallbackSvgUrl);
        }
      };

      img.onerror = () => {
        finalize(fallbackSvgUrl);
      };

      img.src = url;
    } catch {
      resolve(fallbackSvgUrl);
    }
  });
}

/**
 * Main DOCX Parser
 * 1. Unzips file and converts all embedded images:
 *    - Standard images (PNG, JPEG, GIF, SVG)
 *    - MathType / Office metafiles (WMF, EMF) converted to clean SVG/PNG
 * 2. Parses word/document.xml directly to preserve exact positions of all images,
 *    MathType objects, equation runs, and paragraphs.
 * 3. Normalizes all Vietnamese text (fixing split diacritics like QUÔ´C -> QUỐC, suâ´ t -> suất).
 */
export async function parseDocxFile(file: File): Promise<ParseDocxResult> {
  const arrayBuffer = await file.arrayBuffer();

  // 1. Extract all media files from word/media/
  const mediaImagesMap: Record<string, string> = {};
  let zip: JSZip | null = null;
  let equations: EmbeddedEquations = { latexByRid: {}, previewFiles: new Set() };
  let styleVert: Record<string, 'sup' | 'sub'> = {};

  try {
    zip = await JSZip.loadAsync(arrayBuffer);
    // Công thức MathType: đọc thẳng dữ liệu gốc, chỉ dùng ảnh + AI khi không đọc được
    equations = await readEmbeddedEquations(zip);
    styleVert = readScriptStyles((await zip.file('word/styles.xml')?.async('text')) || '');
    const mediaFiles = Object.keys(zip.files).filter(
      (path) => path.startsWith('word/media/') && !zip!.files[path].dir
    );

    for (const path of mediaFiles) {
      const fileInZip = zip.files[path];
      const filename = path.replace('word/media/', '').toLowerCase();
      const ext = filename.split('.').pop()?.toLowerCase();
      // Ảnh xem trước của công thức đã đổi được sang LaTeX thì không cần dựng lại
      if (equations.previewFiles.has(filename)) continue;

      try {
        if (ext === 'wmf' || ext === 'emf') {
          // Convert MathType / Windows Metafile to SVG, then to PNG
          const uint8 = await fileInZip.async('uint8array');
          const svg = renderToSvg(uint8);
          if (svg && svg.includes('<svg')) {
            const pngDataUrl = await convertSvgToPngDataUrl(svg);
            mediaImagesMap[filename] = pngDataUrl;
            // Also store without extension or normalized
            mediaImagesMap[filename.replace(/\.[^.]+$/, '')] = pngDataUrl;
          }
        } else {
          // Standard image formats: png, jpeg, jpg, gif, svg, webp
          let mime = 'image/png';
          if (ext === 'jpeg' || ext === 'jpg') mime = 'image/jpeg';
          else if (ext === 'gif') mime = 'image/gif';
          else if (ext === 'svg') mime = 'image/svg+xml';
          else if (ext === 'webp') mime = 'image/webp';

          const base64 = await fileInZip.async('base64');
          const dataUrl = `data:${mime};base64,${base64}`;
          mediaImagesMap[filename] = dataUrl;
          mediaImagesMap[filename.replace(/\.[^.]+$/, '')] = dataUrl;
        }
      } catch (err) {
        console.warn(`Could not process media image ${path}:`, err);
      }
    }
  } catch (e) {
    console.warn('Could not inspect zip media folder:', e);
  }

  // 2. Try parsing word/document.xml directly with relationship mapping
  if (zip) {
    try {
      const docXml = await zip.file('word/document.xml')?.async('text');
      const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('text');

      if (docXml) {
        const normalizedDocXml = normalizeVietnameseText(docXml);
        const directResult = parseDocxXmlDirectly(
          normalizedDocXml,
          relsXml || '',
          mediaImagesMap,
          equations.latexByRid,
          styleVert
        );
        if (directResult && directResult.questions.length > 0) {
          return directResult;
        }
      }
    } catch (err) {
      console.warn('Direct XML parsing failed, falling back to Mammoth:', err);
    }
  }

  // 3. Fallback: Extract HTML and images using Mammoth
  let htmlResult = '';
  let rawText = '';
  try {
    const options = {
      convertImage: mammoth.images.imgElement((image: any) => {
        return image.read('uint8array').then(async (imageBuffer: Uint8Array) => {
          const type = (image.contentType || '').toLowerCase();
          if (type.includes('wmf') || type.includes('emf')) {
            try {
              const svg = renderToSvg(imageBuffer);
              const png = await convertSvgToPngDataUrl(svg);
              return { src: png };
            } catch {
              // Ignore
            }
          }
          const base64 = btoa(
            Array.from(imageBuffer)
              .map((b) => String.fromCharCode(b))
              .join('')
          );
          return {
            src: `data:${image.contentType};base64,${base64}`,
          };
        });
      }),
    };

    const conv = await mammoth.convertToHtml({ arrayBuffer }, options);
    htmlResult = normalizeVietnameseText(conv.value || '');

    const raw = await mammoth.extractRawText({ arrayBuffer });
    rawText = normalizeVietnameseText(raw.value || '');
  } catch (err) {
    console.warn('Mammoth convert error, fallback to raw text:', err);
  }

  const allMediaImages = Array.from(new Set(Object.values(mediaImagesMap)));

  if (htmlResult) {
    return parseHtmlToBlocksAndQuestions(htmlResult, rawText, allMediaImages);
  }

  return parseRawTextToQuestions(rawText, allMediaImages);
}

interface EmbeddedEquations {
  /** r:id của đối tượng OLE -> LaTeX */
  latexByRid: Record<string, string>;
  /** tên tệp ảnh xem trước của các công thức đó */
  previewFiles: Set<string>;
}

const xmlLocalName = (el: Element) => el.localName || el.tagName.replace(/^.*:/, '');

/** Đọc thuộc tính theo tên, bỏ qua tiền tố (w:val, r:id...) */
function xmlAttr(el: Element, name: string): string | null {
  for (const a of Array.from(el.attributes)) {
    if (a.name.replace(/^.*:/, '') === name) return a.value;
  }
  return null;
}

function parseRelationships(relsXml: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\bId="([^"]+)"/)?.[1];
    const target = m[0].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) map[id] = target;
  }
  return map;
}

async function readEmbeddedEquations(zip: JSZip): Promise<EmbeddedEquations> {
  const result: EmbeddedEquations = { latexByRid: {}, previewFiles: new Set() };
  try {
    const docXml = await zip.file('word/document.xml')?.async('text');
    const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('text');
    if (!docXml || !relsXml || !docXml.includes('OLEObject')) return result;
    const rels = parseRelationships(relsXml);
    const found: Array<{ rid: string; target: string; previews: string[] }> = [];
    for (const m of docXml.matchAll(/<w:object\b[\s\S]*?<\/w:object>/g)) {
      const ole = m[0].match(/<o:OLEObject\b[^>]*>/)?.[0] || '';
      const progId = ole.match(/\bProgID="([^"]*)"/)?.[1] || '';
      const rid = ole.match(/\br:id="([^"]+)"/)?.[1];
      if (!rid || !rels[rid] || !EQUATION_PROGID.test(progId)) continue;
      const raw = rels[rid];
      const target = raw.startsWith('/') ? raw.slice(1) : `word/${raw}`.replace(/[^/]+\/\.\.\//g, '');
      const previews = Array.from(m[0].matchAll(/<v:imagedata\b[^>]*\br:id="([^"]+)"/g))
        .map((x) => (rels[x[1]] || '').replace(/^.*[\\/]/, '').toLowerCase())
        .filter(Boolean);
      found.push({ rid, target, previews });
    }
    const latexByTarget = await readMathTypeObjects(zip, found.map((f) => f.target));
    for (const f of found) {
      const latex = latexByTarget.get(f.target);
      if (latex) result.latexByRid[f.rid] = latex;
    }
    // Hai công thức có thể chung một ảnh: chỉ bỏ ảnh khi mọi công thức dùng nó đều đã đọc được
    for (const f of found) if (result.latexByRid[f.rid]) f.previews.forEach((p) => result.previewFiles.add(p));
    for (const f of found) if (!result.latexByRid[f.rid]) f.previews.forEach((p) => result.previewFiles.delete(p));
  } catch (err) {
    console.warn('Không đọc được công thức MathType nhúng:', err);
  }
  return result;
}

/** Kiểu ký tự (character style) có sẵn chỉ số trên/dưới */
function readScriptStyles(stylesXml: string): Record<string, 'sup' | 'sub'> {
  const map: Record<string, 'sup' | 'sub'> = {};
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const va = m[2].match(/<w:vertAlign\b[^>]*w:val="(superscript|subscript)"/)?.[1];
    if (va && /w:type="character"/.test(m[0])) map[m[1]] = va === 'superscript' ? 'sup' : 'sub';
  }
  return map;
}

/**
 * Direct Word XML parser for OpenXML documents.
 * Extracts paragraphs, text runs, equations, and images precisely.
 */
function parseDocxXmlDirectly(
  docXml: string,
  relsXml: string,
  mediaImagesMap: Record<string, string>,
  latexByRid: Record<string, string> = {},
  styleVert: Record<string, 'sup' | 'sub'> = {}
): ParseDocxResult | null {
  // Parse relationships to map rId -> media filename
  const relsMap: Record<string, string> = {};
  if (relsXml) {
    const relsMatches = Array.from(
      relsXml.matchAll(/<Relationship\s+[^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/gi)
    );
    for (const match of relsMatches) {
      const id = match[1];
      const target = match[2];
      const filename = target.replace(/^.*[\\\/]/, '').toLowerCase();
      relsMap[id] = filename;
    }
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(docXml, 'application/xml');

  // Check for XML parsing error
  if (xmlDoc.querySelector('parsererror')) {
    return null;
  }

  const imageUrlByRid = (rId: string | null): string | null => {
    const filename = rId ? relsMap[rId] : undefined;
    if (!filename) return null;
    return mediaImagesMap[filename] || mediaImagesMap[filename.replace(/\.[^.]+$/, '')] || null;
  };

  /**
   * Duyệt một đoạn văn theo đúng thứ tự trong Word và trả về văn bản có:
   * - công thức Word (OMML) và MathType -> $LaTeX$
   * - chữ định dạng chỉ số trên/dưới    -> $LaTeX$
   * - ảnh                               -> [img:n] (n do registerImage cấp)
   */
  const paragraphToText = (root: Element, registerImage: (url: string) => number): string => {
    const pieces: Piece[] = [];
    const visit = (el: Element, vert?: 'sup' | 'sub') => {
      const name = xmlLocalName(el);
      switch (name) {
        case 'pPr':
        case 'rPr':
        case 'instrText':
        case 'del':
        case 'moveFrom':
          return;
        case 'oMath':
          pieces.push({ kind: 'math', latex: ommlToLatex(el) });
          return;
        case 'AlternateContent': {
          // Choice và Fallback là hai bản của cùng một nội dung, chỉ lấy một
          const options = Array.from(el.children);
          const choice = options.find((c) => xmlLocalName(c) === 'Choice');
          const before = pieces.length;
          if (choice) Array.from(choice.children).forEach((c) => visit(c, vert));
          if (pieces.length === before) {
            options
              .filter((c) => xmlLocalName(c) === 'Fallback')
              .forEach((f) => Array.from(f.children).forEach((c) => visit(c, vert)));
          }
          return;
        }
        case 'r': {
          const rPr = Array.from(el.children).find((c) => xmlLocalName(c) === 'rPr');
          const prop = (n: string) => {
            const e = rPr && Array.from(rPr.children).find((c) => xmlLocalName(c) === n);
            return e ? xmlAttr(e, 'val') : null;
          };
          const va = prop('vertAlign');
          const v =
            va === 'superscript' ? 'sup' : va === 'subscript' ? 'sub' : va ? undefined : styleVert[prop('rStyle') || ''];
          Array.from(el.children).forEach((c) => visit(c, v));
          return;
        }
        case 't':
          pieces.push({ kind: 'text', text: el.textContent || '', vert });
          return;
        case 'tab':
        case 'ptab':
          pieces.push({ kind: 'text', text: ' ' });
          return;
        case 'br':
        case 'cr':
          pieces.push({ kind: 'text', text: xmlAttr(el, 'type') ? ' ' : '\n' });
          return;
        case 'noBreakHyphen':
          pieces.push({ kind: 'text', text: '-', vert });
          return;
        case 'sym':
          pieces.push({ kind: 'text', text: symbolFontChar(xmlAttr(el, 'char') || ''), vert });
          return;
        case 'object': {
          const ole = Array.from(el.getElementsByTagName('*')).find((e) => xmlLocalName(e) === 'OLEObject');
          const latex = ole ? latexByRid[xmlAttr(ole, 'id') || ''] : undefined;
          if (latex) {
            pieces.push({ kind: 'math', latex });
            return;
          }
          break;
        }
        case 'blip':
        case 'imagedata': {
          const url = imageUrlByRid(xmlAttr(el, name === 'blip' ? 'embed' : 'id'));
          if (url) pieces.push({ kind: 'raw', text: ` [img:${registerImage(url)}] ` });
          return;
        }
        case 'p':
          if (el !== root && pieces.length > 0) pieces.push({ kind: 'text', text: ' ' }); // đoạn trong hộp chữ
          break;
      }
      Array.from(el.children).forEach((c) => visit(c, vert));
    };
    visit(root);
    return piecesToText(pieces);
  };

  // Helper to parse Word <w:tbl> into LaTeX tabular
  const parseWordTableXml = (
    tbl: Element,
    assignedImages: Set<string>
  ): { tableLatex: string; imagesInTable: string[] } => {
    const trNodes = Array.from(tbl.children).filter(
      (c) => (c.localName || c.tagName.replace(/^.*:/, '')).toLowerCase() === 'tr'
    );
    if (trNodes.length === 0) return { tableLatex: '', imagesInTable: [] };

    const parsedRows: string[][] = [];
    const imagesInTable: string[] = [];
    let maxCols = 0;

    for (const tr of trNodes) {
      const tcNodes = Array.from(tr.children).filter(
        (c) => (c.localName || c.tagName.replace(/^.*:/, '')).toLowerCase() === 'tc'
      );
      if (tcNodes.length > maxCols) maxCols = tcNodes.length;

      const rowCells: string[] = [];
      for (const tc of tcNodes) {
        const cellPieces: string[] = [];
        const pNodes = Array.from(tc.getElementsByTagName('w:p'));
        const paras = pNodes.length > 0 ? pNodes : [tc];

        for (const p of paras) {
          cellPieces.push(
            paragraphToText(p, (url) => {
              let idx = imagesInTable.indexOf(url);
              if (idx === -1) {
                idx = imagesInTable.length;
                imagesInTable.push(url);
                assignedImages.add(url);
              }
              return idx;
            })
          );
        }
        let cellText = normalizeVietnameseText(cellPieces.join(' ').replace(/\s+/g, ' ')).trim();
        // Trong ô bảng, \\\\ và & là dấu ngắt hàng/cột của bảng nên công thức nhiều dòng dùng \\cr
        cellText = cellText.replace(/\\\\/g, '\\cr ').replace(/(?<!\\)&/g, '\\&');
        rowCells.push(cellText);
      }
      parsedRows.push(rowCells);
    }

    if (maxCols === 0) return { tableLatex: '', imagesInTable };

    const colSpec = Array(maxCols).fill('c').join('|');
    let tableLatex = `\\begin{tabular}{|${colSpec}|}\n\\hline\n`;
    for (const row of parsedRows) {
      while (row.length < maxCols) row.push('');
      tableLatex += row.join(' & ') + ' \\\\\n\\hline\n';
    }
    tableLatex += `\\end{tabular}\n`;

    return { tableLatex, imagesInTable };
  };

  // Find document body or root to inspect paragraphs and tables in sequential document order
  const body = xmlDoc.getElementsByTagName('w:body')[0] || xmlDoc.documentElement;
  const directChildren = Array.from(body.children);
  const elementsToProcess: Element[] = [];

  for (const child of directChildren) {
    const tagName = (child.localName || child.tagName.replace(/^.*:/, '')).toLowerCase();
    if (tagName === 'sdt') {
      const sdtContent = child.getElementsByTagName('w:sdtContent')[0] || child;
      const sdtChildren = Array.from(sdtContent.children);
      for (const sc of sdtChildren) {
        elementsToProcess.push(sc);
      }
    } else if (tagName === 'p' || tagName === 'tbl') {
      elementsToProcess.push(child);
    }
  }

  // Fallback if body.children didn't match
  if (elementsToProcess.length === 0) {
    const pNodesFallback = Array.from(xmlDoc.getElementsByTagName('w:p'));
    elementsToProcess.push(...pNodesFallback);
  }

  if (elementsToProcess.length === 0) {
    return null;
  }

  const blocks: DocumentBlock[] = [];
  const headerCandidates: string[] = [];
  const assignedImageUrls = new Set<string>();

  let blockIdx = 0;
  let hasFoundFirstQuestion = false;

  for (const el of elementsToProcess) {
    const tagName = (el.localName || el.tagName.replace(/^.*:/, '')).toLowerCase();

    // Table element <w:tbl>
    if (tagName === 'tbl') {
      const { tableLatex, imagesInTable } = parseWordTableXml(el, assignedImageUrls);
      if (tableLatex) {
        blocks.push({
          id: `block-${blockIdx}`,
          index: blockIdx,
          text: tableLatex,
          images: imagesInTable,
          isQuestionStart: false,
        });
        blockIdx++;
      }
      continue;
    }

    // Paragraph element <w:p>
    const p = el;
    const imagesInPara: string[] = [];
    const text = normalizeVietnameseText(
      paragraphToText(p, (url) => {
        let idx = imagesInPara.indexOf(url);
        if (idx === -1) {
          idx = imagesInPara.length;
          imagesInPara.push(url);
          assignedImageUrls.add(url);
        }
        return idx;
      })
    );

    // Skip empty paragraphs that have neither text nor images
    if (!text && imagesInPara.length === 0) {
      continue;
    }

    // Check if paragraph contains an embedded question or section header glued to the end of a sentence
    // e.g. "...các từ cực của ống dây.Câu 7. (2.0 điểm)" or "...hết.PHẦN II. TỰ LUẬN"
    const splitRegex = /(?<=[.!?;\n]|\s{2,})(?=(?:PHẦN|PHAN|PART|SECTION|Câu|Question|Bài\s*tập|Bài|Exercise|CÂU|BÀI|QUESTION|EXERCISE)\s*(?:[0-9]+|[IVXLCDM]+)[\.\:\-\s])/gi;
    const segments = text.split(splitRegex).map((s) => s.trim()).filter((s) => s.length > 0);

    if (segments.length === 0) {
      if (imagesInPara.length > 0) {
        blocks.push({
          id: `block-${blockIdx}`,
          index: blockIdx,
          text: '',
          images: imagesInPara,
          isQuestionStart: false,
          isSectionHeader: false,
          isSubItemOrChoice: false,
        });
        blockIdx++;
      }
      continue;
    }

    segments.forEach((segText, segIdx) => {
      // 1. Tiêu đề phần (PHẦN I, PHẦN 1, PART I, PART 1, SECTION 1., I. PHẦN TRẮC NGHIỆM...)
      const isSectionHeader = SECTION_HEADER_REGEX.test(segText);

      // 2. Câu hỏi / bài tập (Câu 1, Question 1, Bài 1, Exercise 1...)
      const questionMatch = !isSectionHeader && segText.match(QUESTION_HEADER_REGEX);
      const isQuestionStart = !!questionMatch;

      // 3. Ý trong câu / phương án (a, b, c, 1), 2), A., B., C., D. -> không tách thành câu mới)
      const isSubItem = !isSectionHeader && !isQuestionStart && SUB_ITEM_OR_CHOICE_REGEX.test(segText);

      // Cả tiêu đề phần và câu hỏi mới đều là điểm bắt đầu ranh giới khối (boundary start)
      const isBoundaryStart = isSectionHeader || isQuestionStart;

      if (isBoundaryStart) {
        hasFoundFirstQuestion = true;
      } else if (!hasFoundFirstQuestion && segText) {
        headerCandidates.push(segText);
      }

      let detectedNumber: string | undefined = undefined;
      if (isSectionHeader) {
        detectedNumber = 'Tiêu đề phần';
      } else if (isQuestionStart) {
        const extracted = extractQuestionHeaderAndPoint(segText);
        detectedNumber = extracted.cleanHeader;
      }

      blocks.push({
        id: `block-${blockIdx}`,
        index: blockIdx,
        text: segText,
        images: segIdx === 0 ? imagesInPara : [],
        isQuestionStart: isBoundaryStart,
        isSectionHeader,
        isSubItemOrChoice: isSubItem,
        detectedNumber,
      });

      blockIdx++;
    });
  }

  if (blocks.length === 0) {
    return null;
  }

  // Convert blocks to questions
  const questions = convertBlocksToQuestions(blocks);

  // If there are unassigned media images from the Word file, attach them to questions
  // so no illustration or diagram from the Word file is dropped
  const allMediaUrls = Array.from(new Set(Object.values(mediaImagesMap)));
  const unassignedImages = allMediaUrls.filter((url) => !assignedImageUrls.has(url));

  if (unassignedImages.length > 0 && questions.length > 0) {
    // If questions have text mentioning figures ("hình", "đồ thị", "sơ đồ"), distribute to them
    let unassignedIdx = 0;
    for (const q of questions) {
      if (/hình|đồ thị|sơ đồ|mạch điện/i.test(q.rawText) && unassignedIdx < unassignedImages.length) {
        q.images = q.images || [];
        q.images.push(unassignedImages[unassignedIdx]);
        unassignedIdx++;
      }
    }

    // Any remaining unassigned images are distributed to the first questions
    while (unassignedIdx < unassignedImages.length) {
      const targetQ = questions[unassignedIdx % questions.length];
      targetQ.images = targetQ.images || [];
      targetQ.images.push(unassignedImages[unassignedIdx]);
      unassignedIdx++;
    }
  }

  const detectedHeader = extractHeaderInfo(headerCandidates);

  return {
    fullText: blocks.map((b) => b.text).join('\n\n'),
    detectedHeader,
    questions,
    blocks,
  };
}

/**
 * Convert an HTML table element to a clean LaTeX tabular
 */
export function convertHtmlTableToLatexTabular(tableEl: HTMLElement): string {
  const rows = Array.from(tableEl.querySelectorAll('tr'));
  if (rows.length === 0) return '';
  let maxCols = 0;
  const parsedRows: string[][] = [];

  for (const row of rows) {
    const cells = Array.from(row.querySelectorAll('th, td'));
    if (cells.length > maxCols) maxCols = cells.length;
    const rowData = cells.map((cell) => {
      return (cell.textContent || '').trim().replace(/&/g, '\\&');
    });
    parsedRows.push(rowData);
  }

  if (maxCols === 0) return '';
  const colSpec = Array(maxCols).fill('c').join('|');
  let latex = `\\begin{tabular}{|${colSpec}|}\n\\hline\n`;
  for (const rData of parsedRows) {
    while (rData.length < maxCols) rData.push('');
    latex += rData.join(' & ') + ' \\\\\n\\hline\n';
  }
  latex += `\\end{tabular}\n`;
  return latex;
}

/**
 * Convert HTML paragraphs, images, tables into structured DocumentBlocks
 */
export function parseHtmlToBlocksAndQuestions(
  html: string,
  fallbackText: string,
  extraImages: string[] = []
): ParseDocxResult {
  const normalizedHtml = normalizeVietnameseText(html);
  const parser = new DOMParser();
  const doc = parser.parseFromString(normalizedHtml, 'text/html');
  const body = doc.body;

  const rawElements = Array.from(body.children);
  const blocks: DocumentBlock[] = [];
  const headerCandidates: string[] = [];

  let blockIndex = 0;
  let hasFoundFirstQuestion = false;

  for (const el of rawElements) {
    if (el.tagName.toLowerCase() === 'table') {
      const tableLatex = convertHtmlTableToLatexTabular(el as HTMLElement);
      if (tableLatex) {
        blocks.push({
          id: `block-${blockIndex}`,
          index: blockIndex,
          text: tableLatex,
          html: el.outerHTML,
          images: [],
          isQuestionStart: false,
        });
        blockIndex++;
        continue;
      }
    }

    // Replace <img> tags with inline markers [img:0], [img:1]
    const imgs: string[] = [];
    const clone = el.cloneNode(true) as HTMLElement;
    const imgEls = Array.from(clone.querySelectorAll('img'));
    for (const imgEl of imgEls) {
      const src = imgEl.getAttribute('src') || '';
      if (src) {
        let idx = imgs.indexOf(src);
        if (idx === -1) {
          idx = imgs.length;
          imgs.push(src);
        }
        const textNode = doc.createTextNode(` [img:${idx}] `);
        imgEl.parentNode?.replaceChild(textNode, imgEl);
      }
    }
    const text = normalizeVietnameseText((clone.textContent || '').trim());

    // Skip empty paragraphs without images
    if (!text && imgs.length === 0) continue;

    const splitRegex = /(?<=[.!?;\n]|\s{2,})(?=(?:PHẦN|PHAN|PART|SECTION|Câu|Question|Bài\s*tập|Bài|Exercise|CÂU|BÀI|QUESTION|EXERCISE)\s*(?:[0-9]+|[IVXLCDM]+)[\.\:\-\s])/gi;
    const segments = text.split(splitRegex).map((s) => s.trim()).filter((s) => s.length > 0);

    if (segments.length === 0) {
      if (imgs.length > 0) {
        blocks.push({
          id: `block-${blockIndex}`,
          index: blockIndex,
          text: '',
          html: el.outerHTML,
          images: imgs,
          isQuestionStart: false,
          isSectionHeader: false,
          isSubItemOrChoice: false,
        });
        blockIndex++;
      }
      continue;
    }

    segments.forEach((segText, segIdx) => {
      const isSectionHeader = SECTION_HEADER_REGEX.test(segText);
      const questionMatch = !isSectionHeader && segText.match(QUESTION_HEADER_REGEX);
      const isQuestionStart = !!questionMatch;
      const isSubItem = !isSectionHeader && !isQuestionStart && SUB_ITEM_OR_CHOICE_REGEX.test(segText);

      const isBoundaryStart = isSectionHeader || isQuestionStart;

      if (isBoundaryStart) {
        hasFoundFirstQuestion = true;
      } else if (!hasFoundFirstQuestion && segText) {
        headerCandidates.push(segText);
      }

      let detectedNumber: string | undefined = undefined;
      if (isSectionHeader) {
        detectedNumber = 'Tiêu đề phần';
      } else if (isQuestionStart) {
        const extracted = extractQuestionHeaderAndPoint(segText);
        detectedNumber = extracted.cleanHeader;
      }

      blocks.push({
        id: `block-${blockIndex}`,
        index: blockIndex,
        text: segText,
        html: el.outerHTML,
        images: segIdx === 0 ? imgs : [],
        isQuestionStart: isBoundaryStart,
        isSectionHeader,
        isSubItemOrChoice: isSubItem,
        detectedNumber,
      });

      blockIndex++;
    });
  }

  // If no elements parsed or no questions detected, fallback to paragraph text
  if (blocks.length === 0) {
    return parseRawTextToQuestions(fallbackText, extraImages);
  }

  // Convert blocks into questions
  const questions = convertBlocksToQuestions(blocks);

  // Distribute any extra media images if not present
  if (extraImages.length > 0 && questions.length > 0) {
    const existingImages = new Set(questions.flatMap((q) => q.images || []));
    const unattached = extraImages.filter((img) => !existingImages.has(img));
    if (unattached.length > 0) {
      unattached.forEach((img, idx) => {
        const targetQ = questions[idx % questions.length];
        targetQ.images = targetQ.images || [];
        targetQ.images.push(img);
      });
    }
  }

  const detectedHeader = extractHeaderInfo(headerCandidates);

  return {
    fullText: fallbackText || blocks.map((b) => b.text).join('\n\n'),
    detectedHeader,
    questions,
    blocks,
  };
}

/**
 * Group document blocks into questions based on isQuestionStart flags
 */
export function convertBlocksToQuestions(blocks: DocumentBlock[]): QuestionItem[] {
  const questions: QuestionItem[] = [];
  let currentGroup: DocumentBlock[] = [];
  let currentQuestionNumber = 'Câu 1';
  let questionIndex = 0;
  let isCurrentSectionHeader = false;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    if (block.isQuestionStart && currentGroup.length > 0) {
      // Push previous question / section header
      questions.push(
        buildQuestionFromBlocks(
          currentGroup,
          currentQuestionNumber,
          questionIndex,
          isCurrentSectionHeader
        )
      );
      if (!isCurrentSectionHeader) {
        questionIndex++;
      }
      currentGroup = [block];
      isCurrentSectionHeader = !!block.isSectionHeader;
      currentQuestionNumber =
        block.detectedNumber || (isCurrentSectionHeader ? 'Tiêu đề phần' : `Câu ${questionIndex + 1}`);
    } else {
      if (block.isQuestionStart) {
        isCurrentSectionHeader = !!block.isSectionHeader;
        currentQuestionNumber =
          block.detectedNumber || (isCurrentSectionHeader ? 'Tiêu đề phần' : `Câu ${questionIndex + 1}`);
      }
      currentGroup.push(block);
    }
  }

  if (currentGroup.length > 0) {
    questions.push(
      buildQuestionFromBlocks(
        currentGroup,
        currentQuestionNumber,
        questionIndex,
        isCurrentSectionHeader
      )
    );
  }

  // If questions is empty, create a single question from all blocks
  if (questions.length === 0 && blocks.length > 0) {
    const firstIsSec = !!blocks[0].isSectionHeader;
    questions.push(buildQuestionFromBlocks(blocks, firstIsSec ? 'Tiêu đề phần' : 'Câu 1', 0, firstIsSec));
  }

  return questions;
}

function buildQuestionFromBlocks(
  blocks: DocumentBlock[],
  headerNumber: string,
  index: number,
  isSectionHeader: boolean = false
): QuestionItem {
  // If section header, build a specialized section header QuestionItem
  if (isSectionHeader) {
    const rawText = blocks.map((b) => b.text).join('\n').trim();
    return {
      id: `section-${Date.now()}-${index}-${Math.random().toString(36).substring(2, 6)}`,
      number: 'Tiêu đề phần',
      rawText: normalizeVietnameseText(rawText),
      isSectionHeader: true,
      status: 'completed',
    };
  }

  const combinedImages: string[] = [];
  const textPieces: string[] = [];

  for (const block of blocks) {
    let blockText = block.text || '';
    const imageOffset = combinedImages.length;

    // Remap [img:localIdx] by adding imageOffset
    if (imageOffset > 0) {
      blockText = blockText.replace(
        /\[(?:img|image):(\d+)\]/gi,
        (match, idxStr) => {
          const localIdx = parseInt(idxStr, 10);
          return `[img:${localIdx + imageOffset}]`;
        }
      );
    }

    if (block.images && block.images.length > 0) {
      combinedImages.push(...block.images);
    }

    if (blockText) {
      textPieces.push(blockText);
    }
  }

  const combinedText = textPieces.join('\n');
  const normalizedCombined = deduplicateScoreInText(
    normalizeVietnameseScoreInText(normalizeVietnameseText(combinedText))
  );
  
  // Extract question number (e.g. "Bài 1") and move score (e.g. "(1,5 điểm)") into rawText
  const extracted = extractQuestionHeaderAndPoint(normalizedCombined);
  const cleanHeader =
    extracted.cleanHeader ||
    headerNumber
      .replace(/\s*\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi, '')
      .replace(/[\.\:\-]+$/, '')
      .trim() ||
    `Câu ${index + 1}`;

  // bodyWithPoint starts with the score, e.g. "(1,5 điểm): Hai ngăn của một kệ sách..."
  const finalRawText = extracted.bodyWithPoint || normalizedCombined;

  return {
    id: `q-${Date.now()}-${index}-${Math.random().toString(36).substring(2, 6)}`,
    number: cleanHeader,
    point: extracted.point,
    rawText: finalRawText,
    images: combinedImages.length > 0 ? combinedImages : undefined,
    status: 'pending',
  };
}

/**
 * Plain text parser fallback
 */
export function parseRawTextToQuestions(
  rawText: string,
  extraImages: string[] = []
): ParseDocxResult {
  const normalizedText = normalizeVietnameseText(
    rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  );
  const lines = normalizedText.split('\n');

  const headerCandidates: string[] = [];
  const blocks: DocumentBlock[] = [];

  let blockIdx = 0;
  let hasFoundFirst = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const isSectionHeader = SECTION_HEADER_REGEX.test(line);
    const questionMatch = !isSectionHeader && line.match(QUESTION_HEADER_REGEX);
    const isQuestionStart = !!questionMatch;
    const isSubItem = !isSectionHeader && !isQuestionStart && SUB_ITEM_OR_CHOICE_REGEX.test(line);

    const isBoundaryStart = isSectionHeader || isQuestionStart;

    if (isBoundaryStart) {
      hasFoundFirst = true;
    } else if (!hasFoundFirst) {
      headerCandidates.push(line);
    }

    let detectedNumber: string | undefined = undefined;
    if (isSectionHeader) {
      detectedNumber = 'Tiêu đề phần';
    } else if (isQuestionStart) {
      const extracted = extractQuestionHeaderAndPoint(line);
      detectedNumber = extracted.cleanHeader;
    }

    blocks.push({
      id: `block-${blockIdx}`,
      index: blockIdx,
      text: line,
      images: [],
      isQuestionStart: isBoundaryStart,
      isSectionHeader,
      isSubItemOrChoice: isSubItem,
      detectedNumber,
    });
    blockIdx++;
  }

  // If no lines matched as questions, chunk by paragraphs
  if (!blocks.some((b) => b.isQuestionStart)) {
    const paragraphs = normalizedText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const paraBlocks: DocumentBlock[] = paragraphs.map((p, idx) => ({
      id: `block-${idx}`,
      index: idx,
      text: p,
      images: [],
      isQuestionStart: true,
      detectedNumber: `Câu ${idx + 1}`,
    }));

    const questions = convertBlocksToQuestions(paraBlocks);
    if (extraImages.length > 0 && questions.length > 0) {
      extraImages.forEach((img, idx) => {
        const q = questions[idx % questions.length];
        q.images = q.images || [];
        q.images.push(img);
      });
    }

    return {
      fullText: normalizedText,
      detectedHeader: extractHeaderInfo(headerCandidates),
      questions,
      blocks: paraBlocks,
    };
  }

  const questions = convertBlocksToQuestions(blocks);
  if (extraImages.length > 0 && questions.length > 0) {
    extraImages.forEach((img, idx) => {
      const q = questions[idx % questions.length];
      q.images = q.images || [];
      q.images.push(img);
    });
  }

  return {
    fullText: normalizedText,
    detectedHeader: extractHeaderInfo(headerCandidates),
    questions,
    blocks,
  };
}

function extractHeaderInfo(candidates: string[]): Partial<ExamHeaderConfig> | undefined {
  const detected: Partial<ExamHeaderConfig> = {};

  for (const rawLine of candidates) {
    const hLine = normalizeVietnameseText(rawLine);
    if (/trường|thpt|thcs|tiểu học|đại học|học viện/i.test(hLine) && !detected.schoolName) {
      detected.schoolName = hLine.toUpperCase();
    }
    if (
      /đề kiểm tra|đề thi|kiểm tra định kỳ|học kỳ|giữa kỳ|cuối kỳ|cuối kì|giữa kì/i.test(hLine) &&
      !detected.examTitle
    ) {
      detected.examTitle = hLine.toUpperCase();
    }
    if (
      /môn|môn thi|khoa học|toán|vật lí|vật lý|hóa học|tiếng anh|ngữ văn/i.test(hLine) &&
      !detected.subjectAndGrade
    ) {
      detected.subjectAndGrade = hLine;
    }
    if (/thời gian/i.test(hLine) && !detected.duration) {
      const durMatch = hLine.match(/(\d+\s*phút)/i);
      if (durMatch) {
        detected.duration = durMatch[1];
      }
    }
  }

  return Object.keys(detected).length > 0 ? detected : undefined;
}

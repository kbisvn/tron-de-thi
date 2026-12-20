export interface ClassifiedImageInfo {
  index: number;
  dataUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  isFormula: boolean;
}

/**
 * Inspect natural pixel dimensions of an image data URL with a safety timeout.
 */
function measureImage(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !dataUrl) {
      resolve({ width: 0, height: 0 });
      return;
    }

    let settled = false;
    const finish = (w: number, h: number) => {
      if (settled) return;
      settled = true;
      resolve({ width: w, height: h });
    };

    const timer = window.setTimeout(() => finish(0, 0), 2500);
    const img = new Image();
    img.onload = () => {
      window.clearTimeout(timer);
      finish(img.naturalWidth || 0, img.naturalHeight || 0);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(0, 0);
    };
    img.src = dataUrl;
  });
}

/**
 * Decide whether an embedded image from a .docx exam is likely a MathType formula
 * vs a standalone illustration (diagram, chessboard, graph, map, photo).
 */
export function isLikelyFormulaImage(width: number, height: number, dataUrl: string): boolean {
  // SVG metafiles from WMF/EMF are overwhelmingly MathType equations unless very large
  const isSvg = /^data:image\/svg\+xml/i.test(dataUrl);
  if (width <= 0 || height <= 0) {
    return isSvg;
  }

  const area = width * height;
  const aspectRatio = width / Math.max(1, height);

  // Clearly large illustration / diagram / photo (e.g., chessboard, triangle figure, chart)
  if (height >= 175 && width >= 175 && aspectRatio < 2.4) {
    return false;
  }

  // Short horizontal inline equations (e.g. "85.(-51)+34.(-51)-19.(-51)", "3x + 20 = 5")
  if (height <= 120 && width <= 820) {
    return true;
  }

  // Wide single-line or two-line formula strip
  if (aspectRatio >= 2.5 && height <= 170) {
    return true;
  }

  // Small fractions / roots / single symbols / units (e.g. 1/2025, m², 40cm)
  if (area <= 24000) {
    return true;
  }

  return false;
}

/**
 * Classify a global bank of extracted exam images in bounded parallel batches.
 */
export async function classifyExamImages(
  images: string[]
): Promise<{
  items: ClassifiedImageInfo[];
  formulaIndices: number[];
  illustrationIndices: number[];
}> {
  if (!images || images.length === 0) {
    return { items: [], formulaIndices: [], illustrationIndices: [] };
  }

  const items: ClassifiedImageInfo[] = new Array(images.length);
  const concurrency = 12;

  for (let i = 0; i < images.length; i += concurrency) {
    const slice = images.slice(i, i + concurrency);
    await Promise.all(
      slice.map(async (dataUrl, offset) => {
        const idx = i + offset;
        const { width, height } = await measureImage(dataUrl);
        const aspectRatio = height > 0 ? width / height : 1;
        const isFormula = isLikelyFormulaImage(width, height, dataUrl);
        items[idx] = {
          index: idx,
          dataUrl,
          width,
          height,
          aspectRatio,
          isFormula,
        };
      })
    );
  }

  const formulaIndices: number[] = [];
  const illustrationIndices: number[] = [];
  items.forEach((info) => {
    if (info.isFormula) formulaIndices.push(info.index);
    else illustrationIndices.push(info.index);
  });

  return { items, formulaIndices, illustrationIndices };
}

/**
 * Convert SVG/WebP data URLs to a compact PNG data URL for multimodal OCR.
 * Standard PNG/JPEG/GIF data URLs are returned as-is.
 */
export async function ensureRasterPngForOcr(dataUrl: string): Promise<string> {
  if (!dataUrl) return dataUrl;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) {
    return dataUrl;
  }
  if (typeof window === 'undefined') return dataUrl;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (out: string) => {
      if (settled) return;
      settled = true;
      resolve(out);
    };
    const timer = window.setTimeout(() => finish(dataUrl), 2500);
    const img = new Image();
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const natW = Math.max(20, Math.min(800, img.naturalWidth || 240));
        const scale = img.naturalWidth > 0 ? natW / img.naturalWidth : 1;
        const natH = Math.max(16, Math.min(400, Math.round((img.naturalHeight || 60) * scale)));
        const canvas = document.createElement('canvas');
        canvas.width = natW;
        canvas.height = natH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(dataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, natW, natH);
        ctx.drawImage(img, 0, 0, natW, natH);
        finish(canvas.toDataURL('image/png'));
      } catch {
        finish(dataUrl);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(dataUrl);
    };
    img.src = dataUrl;
  });
}

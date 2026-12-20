import katex from 'katex';
import type JSZip from 'jszip';

/** ProgID của MathType và Equation Editor 3.0 */
export const EQUATION_PROGID = /^(Equation\.(DSMT\d*|3|2)|MathType)/i;

/** Dọn LaTeX do KBIS Math Editor sinh ra để KaTeX và AI đọc gọn hơn. */
export function tidyLatex(latex: string): string {
  return latex
    .replace(/\r?\n/g, ' ')
    .replace(/\\(overline|underline)([A-Za-z])/g, '\\$1{$2}')
    .replace(/\\overparen\b/g, '\\overset{\\frown}')
    .replace(/(?:\\,|~|\s)+$/g, '')
    .replace(/^(?:\\,|~|\s)+/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Đọc mọi công thức MathType nhúng (word/embeddings/oleObject*.bin) và đổi sang LaTeX
 * bằng bộ giải mã MTEF của KBIS Math Editor. Trả về: đường dẫn trong zip -> LaTeX.
 * Công thức nào không đọc được thì vắng mặt trong kết quả, nơi gọi sẽ dùng ảnh + AI như cũ.
 */
export async function readMathTypeObjects(
  zip: JSZip,
  targets: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (targets.length === 0) return out;

  const { KME } = await import('../../vendor/kme');
  for (const target of new Set(targets)) {
    try {
      const file = zip.file(target);
      if (!file) continue;
      const bytes = await file.async('uint8array');
      const parsed = KME.MTEF.fromOle(bytes);
      // Có ký tự riêng của font MathType mà Unicode không có: để AI đọc ảnh, tránh mất ký tự.
      if (parsed.warnings && parsed.warnings.length > 0) continue;
      const root = new KME.EquationRoot({ fontSize: 22 });
      KME.LatexImport.loadItems(root, parsed.items);
      const latex = tidyLatex(KME.LatexExport.toLatex(root, { dialect: 'standard' }) || '');
      if (!latex) continue;
      // Lệnh mà KaTeX không biết sẽ hỏng cả khi hiển thị lẫn khi xuất Word: để AI đọc ảnh
      katex.renderToString(latex, { throwOnError: true, strict: false });
      out.set(target, latex);
    } catch (err) {
      console.warn(`Không giải mã được MathType ${target}:`, err);
    }
  }
  return out;
}

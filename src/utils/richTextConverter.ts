import { ImageSetting } from '../types';

/**
 * Utility to convert between LaTeX text formatting (\textbf, \textit, \underline, multicols, columnbreak, alignments, tabular)
 * and rich WYSIWYG HTML for inline Word-like editing without showing raw LaTeX code to the user.
 * Strictly designed with NO colored backgrounds for black-and-white paper printing.
 *
 * All images/mathtype/symbols are rendered DIRECTLY INLINE as <img> tags in the text flow.
 * Default is MathType (purple/indigo theme). Clicking directly toggles to an Illustration diagram (green theme).
 * Moving images is seamlessly supported via standard keyboard shortcuts (Cut/Copy/Paste/Delete) and drag-and-drop.
 */

export function latexToRichHtml(
  latex: string,
  images: string[] = [],
  imageSettings: Record<number, ImageSetting> = {}
): string {
  if (!latex && (!images || images.length === 0)) return '';

  let html = latex || '';

  // Track referenced image indices so unreferenced ones can be placed inline at the end
  const referencedIndices = new Set<number>();

  // Convert [img:0], [image:0] tokens into inline <img> tags
  html = html.replace(/\[(?:img|image):(\d+)\]/gi, (match, idxStr) => {
    const idx = parseInt(idxStr, 10);
    referencedIndices.add(idx);
    const src = images[idx];
    if (!src) return '';
    const isIllus = !!imageSettings[idx]?.isIllustration;
    const title = isIllus
      ? '🖼️ Hình ảnh đề thi (Click để đổi sang MathType)'
      : '∑ Công thức MathType (Click để đổi sang Hình ảnh đề thi)';
    return `<img src="${src}" data-img-index="${idx}" class="exam-editor-img ${
      isIllus ? 'is-illustration' : 'is-mathtype'
    }" alt="${isIllus ? 'Hình minh họa' : 'MathType'}" title="${title}" draggable="true" />`;
  });

  // Also replace any existing <img ...> tags ensuring data-img-index is attached
  html = html.replace(/<img\s+([^>]*?)src=["']([^"']+)["']([^>]*?)>/gi, (match, before, src, after) => {
    const idxMatch = (before + ' ' + after).match(/data-img-index=["'](\d+)["']/i);
    let idx = idxMatch ? parseInt(idxMatch[1], 10) : images.indexOf(src);
    if (idx !== -1) referencedIndices.add(idx);
    const isIllus = idx !== -1 ? !!imageSettings[idx]?.isIllustration : false;
    const dataAttr = idx !== -1 ? `data-img-index="${idx}"` : '';
    const title = isIllus
      ? '🖼️ Hình ảnh đề thi (Click để đổi sang MathType)'
      : '∑ Công thức MathType (Click để đổi sang Hình ảnh đề thi)';
    return `<img src="${src}" ${dataAttr} class="exam-editor-img ${
      isIllus ? 'is-illustration' : 'is-mathtype'
    }" alt="${isIllus ? 'Hình minh họa' : 'MathType'}" title="${title}" draggable="true" />`;
  });

  // Convert LaTeX \begin{tabular} to HTML table
  html = html.replace(/\\begin\{tabular\}\{[^}]*?\}([\s\S]*?)\\end\{tabular\}/gi, (match, body) => {
    const rawRows = body
      .split(/\\\\/)
      .map((r: string) => r.replace(/\\hline/g, '').trim())
      .filter((r: string) => r.length > 0);

    if (rawRows.length === 0) return '';

    let tableHtml =
      '<table class="exam-table my-2.5 w-full border-collapse text-sm text-center" style="border-collapse: collapse; border: 1.5px solid #1c1917; width: 100%; margin: 8px 0;"><tbody>';

    rawRows.forEach((rowStr: string, rIdx: number) => {
      const cells = rowStr.split(/(?<!\\)&/).map((c: string) => c.trim().replace(/\\&/g, '&'));
      tableHtml += '<tr>';
      cells.forEach((cell: string) => {
        const isHeader = rIdx === 0;
        const tag = isHeader ? 'th' : 'td';
        tableHtml += `<${tag} style="border: 1px solid #1c1917; padding: 6px 10px; text-align: center; ${
          isHeader ? 'font-weight: bold; background-color: #f5f5f4;' : ''
        }">${cell}</${tag}>`;
      });
      tableHtml += '</tr>';
    });
    tableHtml += '</tbody></table>';
    return tableHtml;
  });

  // Protect multicols - NO colored background for clean black-and-white printing
  html = html
    .replace(
      /\\begin\{multicols\}\{2\}([\s\S]*?)\\end\{multicols\}/g,
      '<div class="exam-rich-multicol-2 my-2 py-1 border-l border-stone-300 pl-2" data-cols="2" style="column-count: 2; column-gap: 1.5rem; -webkit-column-count: 2; -webkit-column-gap: 1.5rem;">$1</div>'
    )
    .replace(
      /\\begin\{multicols\}\{3\}([\s\S]*?)\\end\{multicols\}/g,
      '<div class="exam-rich-multicol-3 my-2 py-1 border-l border-stone-300 pl-2" data-cols="3" style="column-count: 3; column-gap: 1.2rem; -webkit-column-count: 3; -webkit-column-gap: 1.2rem;">$1</div>'
    );

  // Column break badge
  html = html.replace(
    /\\columnbreak/g,
    '<span class="exam-col-break inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-stone-100 text-stone-800 border border-stone-400 select-none mx-1 my-0.5" contenteditable="false" data-colbreak="true">✂ Ngắt cột</span>'
  );

  // Alignments
  html = html
    .replace(/\\begin\{center\}([\s\S]*?)\\end\{center\}/g, '<div style="text-align: center;" data-align="center">$1</div>')
    .replace(/\\begin\{flushright\}([\s\S]*?)\\end\{flushright\}/g, '<div style="text-align: right;" data-align="right">$1</div>')
    .replace(/\\begin\{flushleft\}([\s\S]*?)\\end\{flushleft\}/g, '<div style="text-align: left;" data-align="left">$1</div>')
    .replace(/\\begin\{justify\}([\s\S]*?)\\end\{justify\}/g, '<div style="text-align: justify;" data-align="justify">$1</div>');

  // LaTeX text commands to HTML
  let prev = '';
  let iterations = 0;
  while (prev !== html && iterations < 8) {
    prev = html;
    iterations++;
    html = html
      .replace(/\\textbf\{([^{}]+)\}/g, '<strong>$1</strong>')
      .replace(/\\textit\{([^{}]+)\}/g, '<em>$1</em>')
      .replace(/\\underline\{([^{}]+)\}/g, '<u>$1</u>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\*])\*([^*]+)\*([^\*]|$)/g, '$1<em>$2</em>$3');
  }

  // If there are unreferenced images in the images array, append them inline at the end
  if (images && images.length > 0) {
    const unreferenced: string[] = [];
    images.forEach((src, idx) => {
      if (!referencedIndices.has(idx) && src) {
        const isIllus = !!imageSettings[idx]?.isIllustration;
        const title = isIllus
          ? '🖼️ Hình ảnh đề thi (Click để đổi sang MathType)'
          : '∑ Công thức MathType (Click để đổi sang Hình ảnh đề thi)';
        unreferenced.push(
          `<img src="${src}" data-img-index="${idx}" class="exam-editor-img ${
            isIllus ? 'is-illustration' : 'is-mathtype'
          }" alt="${isIllus ? 'Hình minh họa' : 'MathType'}" title="${title}" draggable="true" />`
        );
      }
    });
    if (unreferenced.length > 0) {
      html += ' ' + unreferenced.join(' ');
    }
  }

  // Preserve newlines as <br>
  html = html.replace(/\r?\n/g, '<br/>');

  return html;
}

export function richHtmlToLatex(html: string): string {
  if (!html) return '';

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild || doc.body;

  function traverse(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }

    const el = node as HTMLElement;
    const tagName = el.tagName.toLowerCase();

    // Check for inline images
    if (tagName === 'img') {
      const idxAttr = el.getAttribute('data-img-index');
      if (idxAttr !== null && idxAttr !== undefined && idxAttr !== '') {
        return ` [img:${idxAttr}] `;
      }
      const src = el.getAttribute('src') || '';
      if (src) {
        return ` [img:${src}] `;
      }
      return '';
    }

    // Check for column break badge
    if (el.getAttribute('data-colbreak') === 'true' || el.classList.contains('exam-col-break')) {
      return '\n\\columnbreak\n';
    }

    // Check for table element
    if (tagName === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      let maxCols = 0;
      const parsedRows: string[][] = [];
      for (const row of rows) {
        const cells = Array.from(row.querySelectorAll('th, td'));
        if (cells.length > maxCols) maxCols = cells.length;
        const rowData = cells.map((cell) => {
          let cText = '';
          cell.childNodes.forEach((child) => {
            cText += traverse(child);
          });
          return cText.trim().replace(/&/g, '\\&');
        });
        parsedRows.push(rowData);
      }
      if (maxCols === 0) return '';
      const colSpec = Array(maxCols).fill('c').join('|');
      let tex = `\n\\begin{tabular}{|${colSpec}|}\n\\hline\n`;
      for (const rData of parsedRows) {
        while (rData.length < maxCols) rData.push('');
        tex += rData.join(' & ') + ' \\\\\n\\hline\n';
      }
      tex += `\\end{tabular}\n`;
      return tex;
    }

    // Check for multicols container
    const cols = el.getAttribute('data-cols');
    if (cols === '2' || cols === '3') {
      let inner = '';
      el.childNodes.forEach((child) => {
        inner += traverse(child);
      });
      return `\n\\begin{multicols}{${cols}}\n${inner.trim()}\n\\end{multicols}\n`;
    }

    // Process children first
    let childText = '';
    el.childNodes.forEach((child) => {
      childText += traverse(child);
    });

    if (tagName === 'br') {
      return '\n';
    }

    // Check alignment
    const textAlign = el.style.textAlign || el.getAttribute('align') || el.getAttribute('data-align');
    if (textAlign === 'center' && childText.trim()) {
      return `\n\\begin{center}\n${childText.trim()}\n\\end{center}\n`;
    }
    if (textAlign === 'right' && childText.trim()) {
      return `\n\\begin{flushright}\n${childText.trim()}\n\\end{flushright}\n`;
    }
    if (textAlign === 'justify' && childText.trim()) {
      return `\n\\begin{justify}\n${childText.trim()}\n\\end{justify}\n`;
    }

    if (tagName === 'p' || tagName === 'div') {
      return childText ? `${childText}\n` : '\n';
    }

    const isBold =
      tagName === 'b' ||
      tagName === 'strong' ||
      el.style.fontWeight === 'bold' ||
      parseInt(el.style.fontWeight, 10) >= 700;

    const isItalic =
      tagName === 'i' ||
      tagName === 'em' ||
      el.style.fontStyle === 'italic';

    const isUnderline =
      tagName === 'u' ||
      el.style.textDecoration?.includes('underline') ||
      el.classList.contains('underline');

    let result = childText;

    if (isUnderline && result.trim()) {
      result = `\\underline{${result}}`;
    }
    if (isItalic && result.trim()) {
      result = `\\textit{${result}}`;
    }
    if (isBold && result.trim()) {
      result = `\\textbf{${result}}`;
    }

    return result;
  }

  let latex = traverse(root);

  // Clean up excessive blank lines (more than 2 consecutive newlines)
  latex = latex.replace(/\n{3,}/g, '\n\n').trim();

  return latex;
}

import React, { useMemo } from 'react';
import katex from 'katex';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import { standardizeVietnameseExamLatex, standardizeMathExpression } from '../utils/latexStandardizer';

interface KatexRendererProps {
  content: string;
  images?: string[];
  className?: string;
  inline?: boolean;
  onImageClick?: (imgIndex: number) => void;
}

// Define KaTeX macros for standard Vietnamese Math-Physics-Chemistry:
// \prescript{A}{Z}{\mathrm{X}} is defined via macro {}^{#1}_{#2}{#3} for KaTeX
const KATEX_EXAM_MACROS: Record<string, string> = {
  '\\prescript': '{}^{#1}_{#2}{#3}',
};

export const KatexRenderer: React.FC<KatexRendererProps> = ({
  content,
  images = [],
  className = '',
  inline = false,
  onImageClick,
}) => {
  const renderedHtml = useMemo(() => {
    if (!content) return '';

    // Normalize Vietnamese characters and standard 11 rules for math/physics/chemistry
    const normalizedVn = normalizeVietnameseText(content);
    const { standardized } = standardizeVietnameseExamLatex(normalizedVn);

    // Helper to render LaTeX tabular into print-ready HTML table
    const renderTabularLatex = (body: string): string => {
      const rawRows = body
        .split(/\\\\/)
        .map((r: string) => r.replace(/\\hline/g, '').trim())
        .filter((r: string) => r.length > 0);

      if (rawRows.length === 0) return '';

      let html =
        '<div class="my-3 overflow-x-auto"><table class="exam-table mx-auto border-collapse border border-stone-900 text-stone-900 text-xs sm:text-sm my-2 text-center" style="border-collapse: collapse; border: 1.5px solid #1c1917; margin: 8px auto; width: 95%; max-width: 100%;"><tbody>';

      rawRows.forEach((rowStr: string, rIdx: number) => {
        const cells = rowStr.split(/(?<!\\)&/).map((c: string) => c.trim().replace(/\\&/g, '&'));
        html += '<tr>';
        cells.forEach((cellText: string) => {
          const isHeader = rIdx === 0;
          const tag = isHeader ? 'th' : 'td';
          const fontClass = isHeader ? 'font-bold' : '';

          // Render any math inside cell
          let cellHtml = cellText.replace(/\$([^\$]+)\$/g, (_, math) => {
            try {
              return katex.renderToString(standardizeMathExpression(math), {
                displayMode: false,
                throwOnError: false,
                output: 'html',
                macros: KATEX_EXAM_MACROS,
              });
            } catch {
              return math;
            }
          });

          // Also replace [img:X] inside table cells if present
          cellHtml = cellHtml.replace(/\[(?:img|image):(\d+)\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr, 10);
            if (images && images[idx]) {
              return `<img src="${images[idx]}" alt="Hình ${idx + 1}" style="max-height: 120px; max-width: 100%; display: inline-block; object-fit: contain;" />`;
            }
            return '';
          });

          html += `<${tag} class="${fontClass} border border-stone-900 px-3 py-1.5" style="border: 1px solid #1c1917; padding: 6px 10px; text-align: center; ${
            isHeader ? 'font-weight: bold; background-color: #f5f5f4;' : ''
          }">${cellHtml}</${tag}>`;
        });
        html += '</tr>';
      });

      html += '</tbody></table></div>';
      return html;
    };

    // Extract tables (tabular and HTML tables) as placeholders before splitting math
    const tablePlaceholders: string[] = [];
    const textWithTablesExtracted = standardized.replace(
      /(\\begin\{tabular\}\{[^}]*?\}[\s\S]*?\\end\{tabular\}|<table[\s\S]*?<\/table>)/gi,
      (match) => {
        let renderedTableHtml = '';
        if (match.startsWith('<table')) {
          renderedTableHtml = `<div class="my-3 overflow-x-auto">${match}</div>`;
        } else {
          const innerBody = match
            .replace(/^\\begin\{tabular\}\{[^}]*?\}/i, '')
            .replace(/\\end\{tabular\}$/i, '');
          renderedTableHtml = renderTabularLatex(innerBody);
        }
        const idx = tablePlaceholders.length;
        tablePlaceholders.push(renderedTableHtml);
        return `___EXAM_TABLE_PLACEHOLDER_${idx}___`;
      }
    );

    // Regex to match $$...$$ (display math) and $...$ (inline math)
    // Avoid escaping \$
    const mathRegex = /(\$\$[\s\S]*?\$\$|\$[^\$\n]+?\$)/g;
    const parts = textWithTablesExtracted.split(mathRegex);

    const renderedParts = parts
      .map((part) => {
        if (!part) return '';

        // Display math ($$...$$)
        if (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) {
          const rawMath = part.slice(2, -2).trim();
          const math = standardizeMathExpression(rawMath);
          try {
            return katex.renderToString(math, {
              displayMode: true,
              throwOnError: false,
              output: 'html',
              macros: KATEX_EXAM_MACROS,
            });
          } catch (e) {
            console.warn('KaTeX display render error:', e);
            return `<span class="text-red-500">${escapeHtml(part)}</span>`;
          }
        }

        // Inline math ($...$)
        if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
          const rawMath = part.slice(1, -1).trim();
          const math = standardizeMathExpression(rawMath);
          try {
            return katex.renderToString(math, {
              displayMode: false,
              throwOnError: false,
              output: 'html',
              macros: KATEX_EXAM_MACROS,
            });
          } catch (e) {
            console.warn('KaTeX inline render error:', e);
            return `<span class="text-red-500">${escapeHtml(part)}</span>`;
          }
        }

        // Plain text with formatting: support Markdown (**bold**, *italic*, <u>underline</u>)
        // and standard LaTeX text markup (\textbf{}, \textit{}, \underline{}, multicols, columnbreak)
        let textWithFormatting = escapeHtml(part);

        // Alignment environments (Requirement 1: Căn phải, căn giữa, căn trái, justify trực quan không lộ mã LaTeX)
        textWithFormatting = textWithFormatting
          .replace(
            /\\begin\{flushright\}/g,
            '<div class="exam-align-right block w-full my-1.5 text-right" style="text-align: right !important; text-align-last: right !important;" align="right">'
          )
          .replace(/\\end\{flushright\}/g, '</div>')
          .replace(
            /\\begin\{center\}/g,
            '<div class="exam-align-center block w-full my-1.5 text-center" style="text-align: center !important; text-align-last: center !important;" align="center">'
          )
          .replace(/\\end\{center\}/g, '</div>')
          .replace(
            /\\begin\{flushleft\}/g,
            '<div class="exam-align-left block w-full my-1.5 text-left" style="text-align: left !important; text-align-last: left !important;" align="left">'
          )
          .replace(/\\end\{flushleft\}/g, '</div>')
          .replace(
            /\\begin\{justify\}/g,
            '<div class="exam-align-justify block w-full my-1.5 text-justify" style="text-align: justify !important; text-align-last: justify !important;" align="justify">'
          )
          .replace(/\\end\{justify\}/g, '</div>')
          .replace(/\\raggedleft\s*/g, '<div class="block w-full text-right" style="text-align: right !important;">')
          .replace(/\\centering\s*/g, '<div class="block w-full text-center" style="text-align: center !important;">')
          .replace(/\\raggedright\s*/g, '<div class="block w-full text-left" style="text-align: left !important;">')
          .replace(
            /\\hfill\s*([^\n\r<]+)/g,
            '<div class="exam-align-right block w-full my-1 text-right" style="text-align: right !important;" align="right">$1</div>'
          )
          .replace(/\\\\/g, '<br/>');

        // Multicolumn environment for question cluster (2 or 3 columns)
        textWithFormatting = textWithFormatting
          .replace(
            /\\begin\{multicols\}\{2\}/g,
            '<div class="exam-multicol-2 my-2 text-justify font-serif" style="column-count: 2; column-gap: 2rem; -webkit-column-count: 2; -webkit-column-gap: 2rem;">'
          )
          .replace(
            /\\begin\{multicols\}\{3\}/g,
            '<div class="exam-multicol-3 my-2 text-justify font-serif" style="column-count: 3; column-gap: 1.5rem; -webkit-column-count: 3; -webkit-column-gap: 1.5rem;">'
          )
          .replace(/\\end\{multicols\}/g, '</div>')
          .replace(
            /\\columnbreak/g,
            '<div class="break-after-column my-1" style="break-after: column; -webkit-column-break-after: always; page-break-after: always;"></div>'
          )
          .replace(/\\noindent/g, '')
          .replace(/\\par/g, '<br/>')
          .replace(/\\vspace\{[^}]+\}/g, '')
          .replace(/\\large\s*/g, '')
          .replace(/\\Large\s*/g, '');

        // Convert LaTeX text commands to HTML (iterative loop to handle nested e.g. \textbf{\textit{...}})
        let prev = '';
        let iterations = 0;
        while (prev !== textWithFormatting && iterations < 5) {
          prev = textWithFormatting;
          iterations++;
          textWithFormatting = textWithFormatting
            .replace(/\\textbf\{([^{}]+)\}/g, '<strong>$1</strong>')
            .replace(/\\textit\{([^{}]+)\}/g, '<em>$1</em>')
            .replace(
              /\\underline\{([^{}]+)\}/g,
              '<u class="underline decoration-1 underline-offset-2">$1</u>'
            )
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^\*])\*([^*]+)\*([^\*]|$)/g, '$1<em>$2</em>$3')
            .replace(
              /&lt;u&gt;(.*?)&lt;\/u&gt;/gi,
              '<u class="underline decoration-1 underline-offset-2">$1</u>'
            )
            .replace(/&lt;b&gt;(.*?)&lt;\/b&gt;/gi, '<strong>$1</strong>')
            .replace(/&lt;i&gt;(.*?)&lt;\/i&gt;/gi, '<em>$1</em>');
        }

        // Replace inline image tokens [img:0], [img:url]
        let textWithImages = textWithFormatting.replace(
          /\[(?:img|image):(\d+)\]/gi,
          (m, idxStr) => {
            const idx = parseInt(idxStr, 10);
            if (images && idx < images.length) {
              const src = images[idx];
              return `<span class="inline-flex items-center align-middle mx-1 my-0"><img src="${src}" alt="Công thức" class="max-h-6 inline-block object-contain align-middle" /></span>`;
            }
            return '';
          }
        );

        textWithImages = textWithImages.replace(
          /\[(?:img|image):(data:image\/[^\]]+|https?:\/\/[^\]]+)\]/gi,
          (m, src) => {
            return `<span class="inline-flex items-center align-middle mx-1 my-0"><img src="${src}" alt="Công thức" class="max-h-6 inline-block object-contain align-middle" /></span>`;
          }
        );

        // Plain text: preserve newlines as <br/> and clean up redundant linebreaks around block divs
        return textWithImages
          .replace(/\n/g, '<br/>')
          .replace(/<div([^>]*)><br\/>/g, '<div$1>')
          .replace(/<br\/><\/div>/g, '</div>')
          .replace(/<\/div><br\/>/g, '</div>');
      })
      .join('');

    // Restore table placeholders
    let finalHtml = renderedParts;
    tablePlaceholders.forEach((tblHtml, idx) => {
      finalHtml = finalHtml.replace(`___EXAM_TABLE_PLACEHOLDER_${idx}___`, tblHtml);
    });

    return finalHtml;
  }, [content, images]);

  const handleContainerClick = (e: React.MouseEvent) => {
    if (!onImageClick) return;
    const target = (e.target as HTMLElement).closest('[data-img-idx]');
    if (target) {
      const idxStr = target.getAttribute('data-img-idx');
      if (idxStr !== null) {
        const idx = parseInt(idxStr, 10);
        if (!isNaN(idx)) {
          e.stopPropagation();
          onImageClick(idx);
        }
      }
    }
  };

  if (inline) {
    return (
      <span
        onClick={handleContainerClick}
        className={`katex-rendered-content text-justify [text-align:justify] [text-justify:inter-word] ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <div
      onClick={handleContainerClick}
      className={`katex-rendered-content text-justify [text-align:justify] [text-justify:inter-word] ${className}`}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
};

function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return text.replace(/[&<>"']/g, (m) => map[m]);
}

export default KatexRenderer;

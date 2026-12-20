import React, { useMemo } from 'react';
import katex from 'katex';
import { standardizeMathExpression } from '../utils/latexStandardizer';

interface MathTextProps {
  text: string;
  className?: string;
}

const MACROS = { '\\prescript': '{}^{#1}_{#2}{#3}' };

const MATH_SPLIT_REGEX = /(\$\$[\s\S]*?\$\$|\$[^\$\n]+?\$)/g;

/**
 * Lightweight, safe React renderer for plain text containing inline ($...$)
 * or display ($$...$$) LaTeX expressions rendered via KaTeX.
 * Never alters alignment or strips plain text whitespace.
 */
export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  const nodes = useMemo(() => {
    if (!text) return null;
    if (!text.includes('$')) {
      return text;
    }

    const parts = text.split(MATH_SPLIT_REGEX);
    return parts.map((part, idx) => {
      if (!part) return null;

      if (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) {
        const raw = part.slice(2, -2).trim();
        try {
          const html = katex.renderToString(standardizeMathExpression(raw), {
            displayMode: true,
            throwOnError: false,
            output: 'html',
            macros: { ...MACROS },
          });
          return (
            <span
              key={idx}
              className="block my-1 overflow-x-auto text-center"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <span key={idx}>{part}</span>;
        }
      }

      if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
        const raw = part.slice(1, -1).trim();
        if (!raw) return <span key={idx}>{part}</span>;
        try {
          const html = katex.renderToString(standardizeMathExpression(raw), {
            displayMode: false,
            throwOnError: false,
            output: 'html',
            macros: { ...MACROS },
          });
          return (
            <span
              key={idx}
              className="inline-block align-baseline mx-[1px]"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <span key={idx}>{part}</span>;
        }
      }

      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  }, [text]);

  if (!className) {
    return <>{nodes}</>;
  }
  return <span className={className}>{nodes}</span>;
};

export default MathText;

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { latexToRichHtml, richHtmlToLatex } from '../utils/richTextConverter';
import { ImageSetting } from '../types';
import {
  Bold,
  Italic,
  Underline,
  Table as TableIcon,
  Columns2,
  Columns3,
  Scissors,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
} from 'lucide-react';

interface RichWordTextEditorProps {
  latexValue: string;
  onChange: (newLatex: string) => void;
  placeholder?: string;
  className?: string;
  minHeight?: string;
  showColumns?: boolean;
  showPoints?: boolean;
  showMath?: boolean;
  showTable?: boolean;
  pointPresets?: string[];
  onInsertPoint?: (pointStr: string) => void;
  images?: string[];
  imageSettings?: Record<number, ImageSetting>;
  onToggleIllustration?: (imgIndex: number) => void;
}

export const RichWordTextEditor: React.FC<RichWordTextEditorProps> = ({
  latexValue,
  onChange,
  placeholder = 'Nhập nội dung...',
  className = '',
  minHeight = '70px',
  showColumns = true,
  showPoints = true,
  showMath = true,
  showTable = true,
  pointPresets = ['0,5 điểm', '1,0 điểm', '1,5 điểm', '2,0 điểm'],
  onInsertPoint,
  images = [],
  imageSettings = {},
  onToggleIllustration,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const isInternalChangeRef = useRef<boolean>(false);
  const lastLatexRef = useRef<string>(latexValue);
  const tablePickerRef = useRef<HTMLDivElement>(null);

  const [showTablePicker, setShowTablePicker] = useState(false);
  const [hoveredRows, setHoveredRows] = useState(2);
  const [hoveredCols, setHoveredCols] = useState(2);

  // Close table picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (tablePickerRef.current && !tablePickerRef.current.contains(e.target as Node)) {
        setShowTablePicker(false);
      }
    };
    if (showTablePicker) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showTablePicker]);

  // Sync incoming latexValue to the contentEditable HTML ONLY if it changed externally
  useEffect(() => {
    if (!editorRef.current) return;
    if (isInternalChangeRef.current) {
      isInternalChangeRef.current = false;
      return;
    }

    if (latexValue !== lastLatexRef.current || !editorRef.current.innerHTML) {
      lastLatexRef.current = latexValue;
      const html = latexToRichHtml(latexValue, images, imageSettings);
      if (editorRef.current.innerHTML !== html) {
        editorRef.current.innerHTML = html;
      }
    }
  }, [latexValue, images, imageSettings]);

  // Handle user input inside the contentEditable div
  const handleInput = useCallback(() => {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    const newLatex = richHtmlToLatex(html);
    lastLatexRef.current = newLatex;
    isInternalChangeRef.current = true;
    onChange(newLatex);
  }, [onChange]);

  // Handle click on inline images to toggle between MathType and Illustration
  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target && target.tagName.toLowerCase() === 'img' && target.hasAttribute('data-img-index')) {
      // If the image is inside a table, keep it strictly in table cell, do not toggle to standalone illustration
      if (target.closest('table')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const idx = parseInt(target.getAttribute('data-img-index') || '0', 10);
      if (onToggleIllustration) {
        onToggleIllustration(idx);
      }
    }
  };

  const handleEditorPaste = () => {
    setTimeout(() => {
      handleInput();
    }, 25);
  };

  const handleEditorDrop = () => {
    setTimeout(() => {
      handleInput();
    }, 25);
  };

  // Execute formatting command without showing LaTeX code
  const execFormat = (cmd: string, val: string = '') => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(cmd, false, val);
    handleInput();
  };

  // Insert columns wrapper around selected text or current paragraph
  const handleWrapColumns = (cols: 2 | 3) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();

    const selection = window.getSelection();
    const selectedText = selection ? selection.toString() : '';

    const colsClass = cols === 2 ? 'exam-rich-multicol-2 border-l border-stone-400 pl-2' : 'exam-rich-multicol-3 border-l border-stone-400 pl-2';
    const styleCols = `column-count: ${cols}; column-gap: ${cols === 2 ? '1.5rem' : '1.2rem'}; -webkit-column-count: ${cols}; -webkit-column-gap: ${cols === 2 ? '1.5rem' : '1.2rem'};`;

    const htmlToInsert = `<div class="${colsClass} my-2" data-cols="${cols}" style="${styleCols}">${selectedText || 'Nội dung cột 1<br/>Nội dung cột 2'}</div><p><br/></p>`;

    document.execCommand('insertHTML', false, htmlToInsert);
    handleInput();
  };

  // Insert column break badge
  const handleInsertColumnBreak = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();

    const badge = `<span class="exam-col-break inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-stone-100 text-stone-800 border border-stone-400 select-none mx-1 my-0.5" contenteditable="false" data-colbreak="true">✂ Ngắt cột</span>&nbsp;`;
    document.execCommand('insertHTML', false, badge);
    handleInput();
  };

  // Insert math token $...$
  const handleInsertMath = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();

    const selection = window.getSelection();
    const selectedText = selection ? selection.toString().trim() : '';
    const mathFormula = selectedText ? `$${selectedText}$` : `$x$`;

    document.execCommand('insertText', false, ` ${mathFormula} `);
    handleInput();
  };

  // Insert score / point preset
  const handleInsertPointPreset = (pt: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();

    const formattedPoint = ` (${pt}) `;
    document.execCommand('insertText', false, formattedPoint);
    handleInput();
    if (onInsertPoint) {
      onInsertPoint(pt);
    }
  };

  // Insert HTML Table
  const handleInsertTable = (rows: number, cols: number) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();

    let tableHtml =
      '<table class="exam-table my-2.5 w-full border-collapse text-sm text-center" style="border-collapse: collapse; border: 1.5px solid #1c1917; width: 100%; margin: 8px 0;"><tbody>';

    for (let r = 0; r < rows; r++) {
      tableHtml += '<tr>';
      for (let c = 0; c < cols; c++) {
        const isHeader = r === 0;
        const tag = isHeader ? 'th' : 'td';
        tableHtml += `<${tag} style="border: 1px solid #1c1917; padding: 6px 10px; text-align: center; ${
          isHeader ? 'font-weight: bold; background-color: #f5f5f4;' : ''
        }">${isHeader ? `Cột ${c + 1}` : '&nbsp;'}</${tag}>`;
      }
      tableHtml += '</tr>';
    }
    tableHtml += '</tbody></table><p><br/></p>';

    document.execCommand('insertHTML', false, tableHtml);
    setShowTablePicker(false);
    handleInput();
  };

  return (
    <div className={`rich-word-editor-container border border-stone-300 rounded-lg bg-white ${className}`}>
      {/* Visual Word-Style Formatting Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1 p-1.5 bg-stone-100 border-b border-stone-300 rounded-t-lg text-xs select-none">
        <div className="flex flex-wrap items-center gap-1">
          {/* Text Style: Bold, Italic, Underline */}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('bold');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 font-bold transition-colors cursor-pointer flex items-center shadow-2xs"
            title="In đậm (Ctrl+B)"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('italic');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 italic transition-colors cursor-pointer flex items-center shadow-2xs"
            title="In nghiêng (Ctrl+I)"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('underline');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 underline transition-colors cursor-pointer flex items-center shadow-2xs"
            title="Gạch chân (Ctrl+U)"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>

          {/* Text Alignments */}
          <div className="h-4 w-px bg-stone-300 mx-0.5" />

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('justifyLeft');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 transition-colors cursor-pointer flex items-center shadow-2xs"
            title="Căn trái"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('justifyCenter');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 transition-colors cursor-pointer flex items-center shadow-2xs"
            title="Căn giữa"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('justifyRight');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 transition-colors cursor-pointer flex items-center shadow-2xs"
            title="Căn phải"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execFormat('justifyFull');
            }}
            className="p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 transition-colors cursor-pointer flex items-center shadow-2xs"
            title="Căn đều 2 bên (Justify)"
          >
            <AlignJustify className="w-3.5 h-3.5" />
          </button>

          {/* Math Formula Button */}
          {showMath && (
            <>
              <div className="h-4 w-px bg-stone-300 mx-0.5" />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleInsertMath();
                }}
                className="p-1 px-2 bg-white hover:bg-stone-200 border border-stone-300 text-stone-800 rounded font-serif font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                title="Chèn công thức toán ($...$)"
              >
                <span className="text-xs italic font-serif">fx</span>
                <span className="text-[10px]">$</span>
              </button>
            </>
          )}

          {/* Visual Insert Table Tool */}
          {showTable && (
            <>
              <div className="h-4 w-px bg-stone-300 mx-0.5" />
              <div className="relative inline-flex items-center" ref={tablePickerRef}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setShowTablePicker((prev) => !prev);
                  }}
                  className={`p-1 px-1.5 bg-white hover:bg-stone-200 rounded border border-stone-300 text-stone-800 transition-colors cursor-pointer flex items-center gap-1 shadow-2xs ${
                    showTablePicker ? 'bg-stone-200 border-stone-400 ring-1 ring-stone-400' : ''
                  }`}
                  title="Chèn bảng trực quan (Table)"
                >
                  <TableIcon className="w-3.5 h-3.5 text-stone-700" />
                  <span className="text-[11px] font-semibold">Bảng</span>
                </button>

                {/* Table Grid Popover Picker */}
                {showTablePicker && (
                  <div className="absolute top-full left-0 mt-1.5 bg-white rounded-xl shadow-2xl border border-stone-300 p-3 z-[9999] min-w-[225px] animate-in fade-in duration-100 select-none">
                    <div className="text-xs font-semibold text-stone-700 mb-2 flex items-center justify-between border-b border-stone-200 pb-1.5">
                      <span>Chèn bảng</span>
                      <span className="text-stone-900 font-bold bg-stone-100 px-1.5 py-0.5 rounded border border-stone-200 text-[11px]">
                        {hoveredCols} cột × {hoveredRows} dòng
                      </span>
                    </div>

                    {/* 5x5 Grid Selector */}
                    <div className="grid grid-cols-5 gap-1 p-1 bg-stone-50 rounded-lg border border-stone-200 mb-2.5">
                      {Array.from({ length: 5 }).map((_, r) =>
                        Array.from({ length: 5 }).map((_, c) => {
                          const isHighlighted = r < hoveredRows && c < hoveredCols;
                          return (
                            <div
                              key={`${r}-${c}`}
                              onMouseEnter={() => {
                                setHoveredRows(r + 1);
                                setHoveredCols(c + 1);
                              }}
                              onClick={() => handleInsertTable(r + 1, c + 1)}
                              className={`w-6 h-6 border rounded-xs cursor-pointer transition-colors ${
                                isHighlighted
                                  ? 'bg-stone-700 border-stone-800'
                                  : 'bg-white border-stone-300 hover:bg-stone-300'
                              }`}
                            />
                          );
                        })
                      )}
                    </div>

                    {/* Quick Presets */}
                    <div className="flex flex-wrap gap-1 text-[11px]">
                      <span className="text-stone-500 w-full text-[10px] font-medium mb-0.5">Chọn nhanh:</span>
                      {[
                        { r: 2, c: 2, label: '2×2' },
                        { r: 2, c: 3, label: '3×2' },
                        { r: 3, c: 3, label: '3×3' },
                        { r: 2, c: 4, label: '4×2' },
                        { r: 4, c: 4, label: '4×4' },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleInsertTable(preset.r, preset.c)}
                          className="px-2 py-0.5 bg-stone-100 hover:bg-stone-800 hover:text-white rounded border border-stone-300 font-medium transition-colors cursor-pointer text-[11px]"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Column Splitting Tools */}
          {showColumns && (
            <>
              <div className="h-4 w-px bg-stone-300 mx-0.5" />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleWrapColumns(2);
                }}
                className="p-1 px-1.5 bg-white hover:bg-stone-200 text-stone-800 rounded border border-stone-300 font-medium cursor-pointer flex items-center gap-1 shadow-2xs"
                title="Chia đoạn văn thành 2 cột"
              >
                <Columns2 className="w-3.5 h-3.5 text-stone-700" />
                <span className="text-[11px] font-semibold">2 Cột</span>
              </button>

              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleWrapColumns(3);
                }}
                className="p-1 px-1.5 bg-white hover:bg-stone-200 text-stone-800 rounded border border-stone-300 font-medium cursor-pointer flex items-center gap-1 shadow-2xs"
                title="Chia đoạn văn/bài thơ thành 3 cột"
              >
                <Columns3 className="w-3.5 h-3.5 text-stone-700" />
                <span className="text-[11px] font-semibold">3 Cột</span>
              </button>

              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleInsertColumnBreak();
                }}
                className="p-1 px-1.5 bg-white hover:bg-stone-200 text-stone-800 rounded border border-stone-300 font-medium cursor-pointer flex items-center gap-1 shadow-2xs"
                title="Chèn dấu ngắt cột"
              >
                <Scissors className="w-3.5 h-3.5 text-stone-600" />
                <span className="text-[11px]">Ngắt cột</span>
              </button>
            </>
          )}

          {/* Quick Points Preset */}
          {showPoints && pointPresets.length > 0 && (
            <>
              <div className="h-4 w-px bg-stone-300 mx-0.5" />
              <span className="text-[11px] text-stone-500 hidden sm:inline">Điểm:</span>
              <div className="flex items-center gap-1">
                {pointPresets.map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleInsertPointPreset(pt);
                    }}
                    className="px-1.5 py-0.5 bg-white hover:bg-stone-800 hover:text-white rounded border border-stone-300 text-stone-700 text-[11px] font-medium transition-colors cursor-pointer shadow-2xs"
                    title={`Chèn điểm (${pt})`}
                  >
                    {pt}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* WYSIWYG Editable Document Area */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onClick={handleEditorClick}
        onInput={handleInput}
        onBlur={handleInput}
        onKeyUp={handleInput}
        onPaste={handleEditorPaste}
        onDrop={handleEditorDrop}
        className="p-3 text-stone-900 font-serif text-xs sm:text-sm leading-relaxed focus:outline-none overflow-y-auto whitespace-pre-wrap select-text cursor-text bg-white rounded-b-lg"
        style={{ minHeight }}
        data-placeholder={placeholder}
      />
    </div>
  );
};

export default RichWordTextEditor;

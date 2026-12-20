import React, { useState, useEffect, useRef } from 'react';
import katex from 'katex';
import { Maximize2, MoveHorizontal, MoveVertical, Columns, RotateCcw, Minus, Plus } from 'lucide-react';
import { ImageSetting, QuestionItem } from '../types';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';
import { standardizeMathExpression } from '../utils/latexStandardizer';

interface InteractiveExamTableProps {
  tableCode: string;
  tableIndex: number;
  questionId: string;
  questionIndex: number;
  images?: string[];
  imageSettings?: Record<number, ImageSetting>;
  savedColumnWidths?: number[];
  savedTableColumnWidths?: Record<number, number[]>;
  savedRowHeights?: number[];
  savedTableRowHeights?: Record<number, number[]>;
  onUpdateQuestion?: (id: string, partial: Partial<QuestionItem>) => void;
  isPrintMode?: boolean;
}

export const InteractiveExamTable: React.FC<InteractiveExamTableProps> = ({
  tableCode,
  tableIndex,
  questionId,
  questionIndex: _qIdx,
  images = [],
  imageSettings = {},
  savedColumnWidths,
  savedTableColumnWidths,
  savedRowHeights,
  savedTableRowHeights,
  onUpdateQuestion,
  isPrintMode = false,
}) => {
  // Parse rows and columns from tableCode (either \begin{tabular} or <table>)
  const { rows, columnCount, isHeaderRow } = React.useMemo(() => {
    let rawRows: string[] = [];

    const trimmedCode = tableCode.trim();

    if (trimmedCode.includes('\\begin{tabular}')) {
      const innerBody = trimmedCode
        .replace(/^[\s\S]*?\\begin\{tabular\}(?:\[[^\]]*?\])?\{[^}]*?\}/i, '')
        .replace(/\\end\{tabular\}[\s\S]*?$/i, '');

      rawRows = innerBody
        .split(/\\\\/)
        .map((r) => r.replace(/\\hline/g, '').trim())
        .filter((r) => r.length > 0);
    } else if (trimmedCode.includes('<table')) {
      // Parse HTML table
      const trMatches = trimmedCode.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
      if (trMatches) {
        rawRows = trMatches.map((tr) => {
          const cells = Array.from(tr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)).map(
            (m) => m[1].trim()
          );
          return cells.join(' & ');
        });
      }
    }

    if (rawRows.length === 0) {
      return { rows: [], columnCount: 0, isHeaderRow: false };
    }

    let maxCols = 0;
    const parsedRows = rawRows.map((rowStr) => {
      const cells = rowStr.split(/(?<!\\)&/).map((c) => c.trim().replace(/\\&/g, '&'));
      if (cells.length > maxCols) maxCols = cells.length;
      return cells;
    });

    return {
      rows: parsedRows,
      columnCount: Math.max(1, maxCols),
      isHeaderRow: parsedRows.length > 1,
    };
  }, [tableCode]);

  // Calculate default equal column widths that sum to 100%
  const defaultWidths = React.useMemo(() => {
    if (columnCount <= 0) return [];
    if (savedColumnWidths && savedColumnWidths.length === columnCount) {
      return savedColumnWidths;
    }
    const equalWidth = Math.floor(100 / columnCount);
    const arr = Array(columnCount).fill(equalWidth);
    const remainder = 100 - equalWidth * columnCount;
    if (remainder > 0) arr[arr.length - 1] += remainder;
    return arr;
  }, [columnCount, savedColumnWidths]);

  const [columnWidths, setColumnWidths] = useState<number[]>(defaultWidths);

  useEffect(() => {
    if (savedColumnWidths && savedColumnWidths.length === columnCount) {
      setColumnWidths(savedColumnWidths);
    } else if (defaultWidths.length > 0) {
      setColumnWidths(defaultWidths);
    }
  }, [savedColumnWidths, defaultWidths, columnCount]);

  // Persist column widths to question
  const persistColumnWidths = (newWidths: number[]) => {
    setColumnWidths(newWidths);
    if (onUpdateQuestion && questionId) {
      onUpdateQuestion(questionId, {
        tableColumnWidths: {
          ...(savedTableColumnWidths || {}),
          [tableIndex]: newWidths,
        },
      });
    }
  };

  // Adjust a specific column width by delta percent
  const handleAdjustColumn = (colIdx: number, delta: number) => {
    if (columnCount <= 1) return;
    const newWidths = [...columnWidths];
    const minCol = 8;
    const maxCol = 100 - (columnCount - 1) * minCol;

    const currentVal = newWidths[colIdx];
    const targetVal = Math.max(minCol, Math.min(maxCol, currentVal + delta));
    const diff = targetVal - currentVal;
    if (diff === 0) return;

    // Distribute the inverse diff across remaining columns
    const otherCols = columnCount - 1;
    newWidths[colIdx] = targetVal;

    let remainingDiff = -diff;
    for (let i = 0; i < columnCount; i++) {
      if (i === colIdx) continue;
      const share = Math.round(remainingDiff / otherCols);
      newWidths[i] = Math.max(minCol, newWidths[i] + share);
      remainingDiff -= share;
    }

    // Normalize so sum is exactly 100%
    const currentSum = newWidths.reduce((a, b) => a + b, 0);
    const excess = 100 - currentSum;
    const adjustIdx = colIdx === 0 ? 1 : 0;
    newWidths[adjustIdx] = Math.max(minCol, newWidths[adjustIdx] + excess);

    persistColumnWidths(newWidths);
  };

  // Row heights state (0 = auto)
  const [rowHeights, setRowHeights] = useState<number[]>(() =>
    savedRowHeights && savedRowHeights.length > 0 ? savedRowHeights : []
  );
  const [resizingRowIndex, setResizingRowIndex] = useState<number | null>(null);
  const [dragLiveRowHeight, setDragLiveRowHeight] = useState<number | null>(null);
  const dragStartYRef = useRef<number>(0);
  const initialRowHeightRef = useRef<number>(36);

  useEffect(() => {
    if (savedRowHeights && Array.isArray(savedRowHeights)) {
      setRowHeights(savedRowHeights);
    } else {
      setRowHeights([]);
    }
  }, [savedRowHeights]);

  // Reset to equal column widths and auto row heights
  const handleResetEqualWidths = () => {
    const equalWidth = Math.floor(100 / columnCount);
    const arr = Array(columnCount).fill(equalWidth);
    const rem = 100 - equalWidth * columnCount;
    if (rem > 0) arr[arr.length - 1] += rem;
    setColumnWidths(arr);
    setRowHeights([]);
    if (onUpdateQuestion && questionId) {
      onUpdateQuestion(questionId, {
        tableColumnWidths: {
          ...(savedTableColumnWidths || {}),
          [tableIndex]: arr,
        },
        tableRowHeights: {
          ...(savedTableRowHeights || {}),
          [tableIndex]: [],
        },
      });
    }
  };

  // Dragging state for column divider resizing
  const [resizingColIndex, setResizingColIndex] = useState<number | null>(null);
  const [dragLiveWidths, setDragLiveWidths] = useState<number[] | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const dragStartXRef = useRef<number>(0);
  const initialColWidthsRef = useRef<number[]>([]);

  // Handle row bottom border mouse down to resize row height
  const handleRowResizeMouseDown = (rowIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const trEl = (e.currentTarget as HTMLElement).closest('tr');
    const measuredHeight = trEl ? Math.round(trEl.getBoundingClientRect().height) : 36;
    const startH = rowHeights[rowIdx] && rowHeights[rowIdx] > 0 ? rowHeights[rowIdx] : measuredHeight;

    dragStartYRef.current = e.clientY;
    initialRowHeightRef.current = startH;
    setResizingRowIndex(rowIdx);
    setDragLiveRowHeight(startH);

    let latestHeight = startH;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - dragStartYRef.current;
      const nextH = Math.max(26, Math.min(260, Math.round(initialRowHeightRef.current + deltaY)));
      latestHeight = nextH;
      setDragLiveRowHeight(nextH);
      setRowHeights((prev) => {
        const next = [...prev];
        while (next.length <= rowIdx) next.push(0);
        next[rowIdx] = nextH;
        return next;
      });
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setResizingRowIndex(null);
      setDragLiveRowHeight(null);

      setRowHeights((prev) => {
        const finalHeights = [...prev];
        while (finalHeights.length <= rowIdx) finalHeights.push(0);
        finalHeights[rowIdx] = latestHeight;
        if (onUpdateQuestion && questionId) {
          onUpdateQuestion(questionId, {
            tableRowHeights: {
              ...(savedTableRowHeights || {}),
              [tableIndex]: finalHeights,
            },
          });
        }
        return finalHeights;
      });
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Handle column separator mouse down
  const handleColResizeMouseDown = (colIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!tableRef.current) return;
    const tableRect = tableRef.current.getBoundingClientRect();
    const tablePixelWidth = tableRect.width;

    dragStartXRef.current = e.clientX;
    initialColWidthsRef.current = [...columnWidths];
    setResizingColIndex(colIdx);
    setDragLiveWidths([...columnWidths]);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaPx = moveEvent.clientX - dragStartXRef.current;
      const deltaPercent = (deltaPx / tablePixelWidth) * 100;

      const newWidths = [...initialColWidthsRef.current];
      const leftCol = colIdx;
      const rightCol = colIdx + 1;

      if (rightCol >= newWidths.length) return;

      const minColPercent = 8; // minimum 8% width per column
      const combined = newWidths[leftCol] + newWidths[rightCol];

      let newLeft = Math.round(newWidths[leftCol] + deltaPercent);
      newLeft = Math.max(minColPercent, Math.min(combined - minColPercent, newLeft));
      const newRight = combined - newLeft;

      newWidths[leftCol] = newLeft;
      newWidths[rightCol] = newRight;

      setColumnWidths(newWidths);
      setDragLiveWidths(newWidths);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setResizingColIndex(null);
      setDragLiveWidths(null);

      // Persist final column widths
      setColumnWidths((finalWidths) => {
        if (onUpdateQuestion && questionId) {
          onUpdateQuestion(questionId, {
            tableColumnWidths: {
              ...(savedTableColumnWidths || {}),
              [tableIndex]: finalWidths,
            },
          });
        }
        return finalWidths;
      });
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Corner resize for image inside table cell - strictly preserves image inside table, NEVER toggles to illustration
  const handleImageCornerResize = (
    imgIdx: number,
    currentWidth: number,
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const startW = currentWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      const delta = Math.max(deltaX, deltaY);
      const newWidth = Math.max(35, Math.min(420, Math.round(startW + delta)));

      if (onUpdateQuestion && questionId) {
        onUpdateQuestion(questionId, {
          imageSettings: {
            ...imageSettings,
            [imgIdx]: {
              ...imageSettings[imgIdx],
              width: newWidth,
              // Keep within table cell, never treat as standalone illustration card
              isIllustration: false,
            },
          },
        });
      }
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  if (rows.length === 0) {
    return null;
  }

  // Render a cell's text, images, and math
  const renderCellContent = (cellText: string) => {
    // Check if cell contains image token [img:X] or [image:X] or <img ...>
    const imgTokenMatch = cellText.match(/\[(?:img|image):(\d+)\]/i);
    const htmlImgMatch = cellText.match(/<img\s+[^>]*?src=["']([^"']+)["'][^>]*?>/i);

    let targetImgIdx: number | null = null;
    let targetImgSrc: string | null = null;

    if (imgTokenMatch) {
      targetImgIdx = parseInt(imgTokenMatch[1], 10);
      if (images && targetImgIdx < images.length) {
        targetImgSrc = images[targetImgIdx];
      }
    } else if (htmlImgMatch) {
      targetImgSrc = htmlImgMatch[1];
      const foundIdx = images.indexOf(targetImgSrc);
      targetImgIdx = foundIdx !== -1 ? foundIdx : 0;
    }

    if (targetImgSrc !== null && targetImgIdx !== null) {
      const setting = imageSettings[targetImgIdx] || {};
      const imgWidth = setting.width || 110;

      // Extract any remaining text inside cell before and after image
      const textWithoutImg = cellText
        .replace(/\[(?:img|image):\d+\]/gi, '')
        .replace(/<img[^>]*>/gi, '')
        .trim();

      return (
        <div className="flex flex-col items-center justify-center gap-1 w-full my-1">
          {textWithoutImg && (
            <div className="text-xs sm:text-sm text-stone-900 font-serif">
              {renderMathOrText(textWithoutImg)}
            </div>
          )}
          <div
            className="relative group/cellimg inline-block my-0.5 select-none"
            style={{ width: `${imgWidth}px`, maxWidth: '100%' }}
            onClick={(e) => {
              // Click inside cell image does NOT toggle to illustration or break table
              e.stopPropagation();
            }}
          >
            <img
              src={targetImgSrc}
              alt={`Hình ${targetImgIdx + 1}`}
              className="w-full h-auto object-contain rounded-xs border border-stone-200/80 bg-white shadow-2xs"
              style={{ width: `${imgWidth}px`, maxHeight: '180px' }}
              draggable={false}
            />
            {/* Corner Drag Handle to adjust image size inside table cell */}
            {!isPrintMode && (
              <div
                onMouseDown={(e) => handleImageCornerResize(targetImgIdx!, imgWidth, e)}
                className="no-print absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-white border border-stone-400 shadow-xs flex items-center justify-center cursor-nwse-resize hover:bg-amber-100 hover:border-amber-600 text-stone-600 hover:text-amber-800 z-10 transition-transform active:scale-125"
                title="Kéo góc để chỉnh kích thước ảnh trong bảng"
              >
                <Maximize2 className="w-2.5 h-2.5 rotate-90" />
              </div>
            )}
          </div>
        </div>
      );
    }

    return renderMathOrText(cellText);
  };

  const renderMathOrText = (rawStr: string) => {
    if (!rawStr) return null;

    // Check if cell has LaTeX math $...$
    if (rawStr.includes('$')) {
      const parts = rawStr.split(/(\$[^\$]+?\$)/g);
      return (
        <span>
          {parts.map((part, pIdx) => {
            if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
              const math = part.slice(1, -1).trim();
              try {
                const rendered = katex.renderToString(standardizeMathExpression(math), {
                  displayMode: false,
                  throwOnError: false,
                  output: 'html',
                });
                return (
                  <span
                    key={pIdx}
                    dangerouslySetInnerHTML={{ __html: rendered }}
                  />
                );
              } catch {
                return <span key={pIdx}>{part}</span>;
              }
            }
            return <span key={pIdx}>{normalizeVietnameseText(part)}</span>;
          })}
        </span>
      );
    }

    return <span>{normalizeVietnameseText(rawStr)}</span>;
  };

  return (
    <div className="interactive-exam-table-container my-3 w-full overflow-x-auto select-text font-serif">
      {/* Column Width Toolbar: Direct Controls for Each Column (Hidden in Print) */}
      {!isPrintMode && (
        <div className="no-print bg-stone-50 border border-stone-200 rounded-t-md px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-700 font-sans select-none mb-0">
          <div className="flex items-center gap-1.5 font-medium text-stone-800">
            <Columns className="w-3.5 h-3.5 text-amber-600" />
            <span className="font-semibold">Bảng {columnCount} cột:</span>
            <div className="flex items-center gap-1">
              {columnWidths.map((w, colIdx) => (
                <div
                  key={colIdx}
                  className="flex items-center gap-0.5 bg-white border border-stone-200 px-1.5 py-0.5 rounded shadow-2xs text-[11px]"
                >
                  <span className="text-stone-500 font-mono text-[10px]">C{colIdx + 1}:</span>
                  <span className="font-bold text-amber-800 min-w-7 text-center">{w}%</span>
                  <button
                    type="button"
                    onClick={() => handleAdjustColumn(colIdx, -5)}
                    className="p-0.5 hover:bg-stone-100 rounded text-stone-600 hover:text-stone-900 cursor-pointer"
                    title={`Giảm độ rộng cột ${colIdx + 1} (-5%)`}
                  >
                    <Minus className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdjustColumn(colIdx, 5)}
                    className="p-0.5 hover:bg-stone-100 rounded text-stone-600 hover:text-stone-900 cursor-pointer"
                    title={`Tăng độ rộng cột ${colIdx + 1} (+5%)`}
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-stone-500 flex items-center gap-1">
              <MoveHorizontal className="w-3 h-3 text-stone-400" />
              <span>Kéo vạch cột hoặc biên dưới hàng</span>
            </span>
            <button
              type="button"
              onClick={handleResetEqualWidths}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-[11px] font-medium cursor-pointer transition-colors shadow-2xs"
              title="Đặt lại độ rộng các cột chia đều nhau và chiều cao hàng tự động"
            >
              <RotateCcw className="w-3 h-3 text-stone-500" />
              <span>Đặt lại</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Dragging Tooltip */}
      {resizingColIndex !== null && dragLiveWidths && (
        <div className="no-print fixed top-12 left-1/2 -translate-x-1/2 px-3 py-1 bg-stone-900 text-white text-xs font-mono font-bold rounded-full shadow-xl z-50 flex items-center gap-2 animate-pulse">
          <MoveHorizontal className="w-3.5 h-3.5 text-amber-400" />
          <span>
            Cột {resizingColIndex + 1}: {dragLiveWidths[resizingColIndex]}% | Cột {resizingColIndex + 2}: {dragLiveWidths[resizingColIndex + 1]}%
          </span>
        </div>
      )}
      {resizingRowIndex !== null && dragLiveRowHeight !== null && (
        <div className="no-print fixed top-12 left-1/2 -translate-x-1/2 px-3 py-1 bg-stone-900 text-white text-xs font-mono font-bold rounded-full shadow-xl z-50 flex items-center gap-2 animate-pulse">
          <MoveVertical className="w-3.5 h-3.5 text-sky-400" />
          <span>
            Hàng {resizingRowIndex + 1}: {dragLiveRowHeight}px
          </span>
        </div>
      )}

      {/* Standard Table Element */}
      <table
        ref={tableRef}
        className="exam-table border-collapse border border-stone-900 text-stone-950 text-center w-full mx-auto"
        style={{
          borderCollapse: 'collapse',
          border: '1.5px solid #1c1917',
          width: '100%',
          tableLayout: 'fixed',
        }}
      >
        {/* Colgroup with dynamic width percentage for each column */}
        <colgroup>
          {columnWidths.map((w, colIdx) => (
            <col key={colIdx} style={{ width: `${w}%` }} />
          ))}
        </colgroup>

        <tbody>
          {rows.map((row, rIdx) => {
            const isHeader = isHeaderRow && rIdx === 0;
            const CellTag = isHeader ? 'th' : 'td';

            const customRowH = rowHeights[rIdx] && rowHeights[rIdx] > 0 ? rowHeights[rIdx] : undefined;

            return (
              <tr
                key={rIdx}
                className="hover:bg-amber-50/15 transition-colors"
                style={{ height: customRowH ? `${customRowH}px` : undefined }}
              >
                {row.map((cellText, cIdx) => (
                  <CellTag
                    key={cIdx}
                    className={`relative border border-stone-900 px-2.5 py-1.5 align-middle text-center ${
                      isHeader ? 'font-bold bg-stone-100 text-stone-950' : 'text-stone-900'
                    }`}
                    style={{
                      border: '1px solid #1c1917',
                      padding: '6px 8px',
                      wordBreak: 'break-word',
                      verticalAlign: 'middle',
                      height: customRowH ? `${customRowH}px` : undefined,
                    }}
                  >
                    {renderCellContent(cellText)}

                    {/* Resizable Column Divider on Right Edge (Except last column) */}
                    {!isPrintMode && cIdx < columnCount - 1 && (
                      <div
                        onMouseDown={(e) => handleColResizeMouseDown(cIdx, e)}
                        className={`no-print absolute top-0 bottom-0 -right-1.5 w-3 z-30 cursor-col-resize group/resizer flex items-center justify-center select-none transition-colors ${
                          resizingColIndex === cIdx
                            ? 'bg-amber-500/40'
                            : 'hover:bg-amber-500/30'
                        }`}
                        title="Kéo sang trái/phải để chỉnh độ rộng cột"
                      >
                        <div
                          className={`w-0.5 h-full transition-colors ${
                            resizingColIndex === cIdx
                              ? 'bg-amber-600 shadow-xs'
                              : 'bg-stone-300 group-hover/resizer:bg-amber-500'
                          }`}
                        />
                      </div>
                    )}

                    {/* Resizable Row Divider on Bottom Edge */}
                    {!isPrintMode && (
                      <div
                        onMouseDown={(e) => handleRowResizeMouseDown(rIdx, e)}
                        className={`no-print absolute left-0 right-0 -bottom-1.5 h-2.5 z-20 cursor-row-resize group/rowresizer flex items-center justify-center select-none transition-colors ${
                          resizingRowIndex === rIdx
                            ? 'bg-sky-500/35'
                            : 'hover:bg-sky-500/20'
                        }`}
                        title="Kéo lên/xuống để chỉnh chiều cao hàng"
                      >
                        <div
                          className={`h-0.5 w-full transition-colors ${
                            resizingRowIndex === rIdx
                              ? 'bg-sky-600 shadow-xs'
                              : 'bg-transparent group-hover/rowresizer:bg-sky-500'
                          }`}
                        />
                      </div>
                    )}
                  </CellTag>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default InteractiveExamTable;

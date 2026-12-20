import React, { useState, useEffect, useRef } from 'react';
import { ImageSetting, QuestionItem } from '../types';
import {
  GripHorizontal,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Upload,
  LayoutGrid,
  WrapText,
  MoveUp,
  MoveDown,
  SlidersHorizontal,
  X,
  Sparkles,
} from 'lucide-react';

interface ResizableIllustrationCardProps {
  questionId: string;
  questionIndex: number;
  imgIndex: number;
  src: string;
  setting?: ImageSetting;
  allSettings?: Record<number, ImageSetting>;
  onUpdateQuestion?: (id: string, partial: Partial<QuestionItem>) => void;
  isConverted?: boolean;
  images?: string[];
  /** Di chuyển ảnh trong đề; null = đã ở đầu/cuối đề */
  onMoveUp?: (() => void) | null;
  onMoveDown?: (() => void) | null;
  destinations?: Array<{ label: string; onSelect: () => void }>;
  onMoveDragStart?: () => void;
  onMoveDragEnd?: () => void;
}

export const ResizableIllustrationCard: React.FC<ResizableIllustrationCardProps> = ({
  questionId,
  questionIndex,
  imgIndex,
  src,
  setting = {},
  allSettings = {},
  onUpdateQuestion,
  isConverted: _isConverted = false,
  images,
  onMoveUp,
  onMoveDown,
  destinations,
  onMoveDragStart,
  onMoveDragEnd,
}) => {
  const canMove = Boolean(onMoveDragStart);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const initialWidth = setting.width || 240;
  const [width, setWidth] = useState<number>(initialWidth);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [_dragStartY, setDragStartY] = useState<number>(0);
  const [_dragStartWidth, setDragStartWidth] = useState<number>(initialWidth);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  // Close popup when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        setIsSettingsOpen(false);
      }
    };
    if (isSettingsOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isSettingsOpen]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Sync width when prop changes and not dragging
  useEffect(() => {
    if (!isDragging) {
      setWidth(setting.width || 240);
    }
  }, [setting.width, isDragging]);

  const align = setting.align || 'center';
  const caption = setting.caption || '';
  const layout = setting.layout || 'inline'; // 'inline' | 'square'
  const float = setting.float || (align === 'left' ? 'left' : 'right');

  // Handle Dragging along bottom edge to resize image
  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setIsDragging(true);
    setDragStartY(e.clientY);
    setDragStartWidth(width);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - e.clientY;
      const calculated = Math.round(width + deltaY * 1.25);
      const clamped = Math.max(70, Math.min(680, calculated));
      setWidth(clamped);
    };

    const onMouseUp = (upEvent: MouseEvent) => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setIsDragging(false);

      const deltaY = upEvent.clientY - e.clientY;
      const calculated = Math.round(width + deltaY * 1.25);
      const finalWidth = Math.max(70, Math.min(680, calculated));
      setWidth(finalWidth);

      if (onUpdateQuestion) {
        const updated = {
          ...allSettings,
          [imgIndex]: {
            ...setting,
            isIllustration: true,
            width: finalWidth,
            align,
            caption,
            layout,
            float,
          },
        };
        onUpdateQuestion(questionId, { imageSettings: updated });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleUpdateSetting = (partial: Partial<ImageSetting>) => {
    if (!onUpdateQuestion) return;
    const updated = {
      ...allSettings,
      [imgIndex]: {
        ...setting,
        isIllustration: true,
        ...partial,
      },
    };
    onUpdateQuestion(questionId, { imageSettings: updated });
  };

  // Move image index forward or backward in image array
  const handleMoveImage = (direction: 'up' | 'down') => {
    if (!images || !onUpdateQuestion) return;
    const targetIdx = direction === 'up' ? imgIndex - 1 : imgIndex + 1;
    if (targetIdx < 0 || targetIdx >= images.length) return;

    const newImages = [...images];
    const temp = newImages[imgIndex];
    newImages[imgIndex] = newImages[targetIdx];
    newImages[targetIdx] = temp;

    // Swap settings
    const newSettings = { ...allSettings };
    const curSetting = newSettings[imgIndex];
    const otherSetting = newSettings[targetIdx];
    if (otherSetting) newSettings[imgIndex] = otherSetting;
    else delete newSettings[imgIndex];
    if (curSetting) newSettings[targetIdx] = curSetting;
    else delete newSettings[targetIdx];

    onUpdateQuestion(questionId, {
      images: newImages,
      imageSettings: newSettings,
    });
  };

  // Determine layout styling classes
  const isSquare = layout === 'square';
  let layoutWrapperClass = '';
  if (isSquare) {
    if (float === 'left') {
      layoutWrapperClass = 'float-left mr-4 mb-3 clear-left';
    } else {
      layoutWrapperClass = 'float-right ml-4 mb-3 clear-right';
    }
  } else {
    layoutWrapperClass =
      align === 'left'
        ? 'my-3.5 flex flex-col items-start text-left'
        : align === 'right'
        ? 'my-3.5 flex flex-col items-end text-right'
        : 'my-3.5 flex flex-col items-center text-center';
  }

  // Hover handlers with debounce
  const handleButtonMouseEnter = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsSettingsOpen(true);
  };

  const handleButtonMouseLeave = () => {
    closeTimerRef.current = setTimeout(() => {
      setIsSettingsOpen(false);
    }, 350);
  };

  const handlePopupMouseEnter = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handlePopupMouseLeave = () => {
    closeTimerRef.current = setTimeout(() => {
      setIsSettingsOpen(false);
    }, 350);
  };

  return (
    <div className={`${layoutWrapperClass} group/illus relative select-none max-w-full`}>
      {/* Printable Image Container */}
      <div
        className="relative bg-transparent p-0 transition-all duration-150"
        style={{ width: `${width}px`, maxWidth: '100%' }}
      >
        <img
          src={src}
          alt={caption || `Hình minh họa câu ${questionIndex + 1}`}
          className={`w-full h-auto object-contain block mx-auto rounded-sm ${canMove ? 'cursor-grab active:cursor-grabbing' : ''}`}
          referrerPolicy="no-referrer"
          draggable={canMove}
          title={canMove ? 'Kéo ảnh tới vị trí mới trong đề' : undefined}
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', '');
            onMoveDragStart?.();
          }}
          onDragEnd={() => onMoveDragEnd?.()}
        />

        {canMove && (
          <div className="no-print print:hidden absolute top-1.5 left-1.5 z-20 flex items-center bg-white/95 border border-stone-300 rounded-md shadow-xs font-sans opacity-0 group-hover/illus:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              disabled={!onMoveUp}
              onClick={(e) => {
                e.stopPropagation();
                onMoveUp?.();
              }}
              className="p-1 text-stone-700 hover:text-amber-800 hover:bg-amber-50 rounded-l-md disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              title="Đưa ảnh lên một dòng (hết câu thì sang câu trên)"
              aria-label="Đưa ảnh lên"
            >
              <MoveUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!onMoveDown}
              onClick={(e) => {
                e.stopPropagation();
                onMoveDown?.();
              }}
              className="p-1 text-stone-700 hover:text-amber-800 hover:bg-amber-50 rounded-r-md border-l border-stone-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              title="Đưa ảnh xuống một dòng (hết câu thì sang câu dưới)"
              aria-label="Đưa ảnh xuống"
            >
              <MoveDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Caption Display */}
        {caption && (
          <div className="mt-1.5 text-center text-xs font-serif italic text-stone-700">
            {caption}
          </div>
        )}

        {/* Live Dragging Tooltip Badge */}
        {isDragging && (
          <div className="no-print absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-0.5 bg-stone-900 text-white rounded-full text-xs font-mono font-semibold shadow-lg z-30 flex items-center gap-1.5 whitespace-nowrap animate-pulse">
            <span>↔ Rộng: {width}px</span>
          </div>
        )}

        {/* Bottom Resize Handle: Click & hold to adjust image size */}
        {onUpdateQuestion && (
          <div
            onMouseDown={handleMouseDown}
            className="no-print absolute -bottom-3 left-2 right-2 h-6 flex items-center justify-center cursor-ns-resize z-20 group/handle opacity-0 group-hover/illus:opacity-100 transition-opacity"
            title="Kéo mép dưới lên/xuống để chỉnh cỡ ảnh to/nhỏ"
          >
            <div
              className={`h-3 px-2.5 rounded-full flex items-center gap-1 transition-all shadow-xs ${
                isDragging
                  ? 'bg-amber-600 text-white ring-2 ring-amber-400 scale-105'
                  : 'bg-white border border-stone-300 text-stone-600 hover:bg-amber-50 hover:border-amber-500 hover:text-amber-700'
              }`}
            >
              <GripHorizontal className="w-3.5 h-3.5" />
              <span className="text-[10px] font-mono font-medium leading-none">
                {width}px
              </span>
            </div>
          </div>
        )}

        {/* Requirement 3: Single Trigger Button for Image Settings */}
        {/* The controls (layout, align, caption) do NOT show up directly on the image */}
        {/* Instead, a single button appears on the image; clicking or hovering opens the popup */}
        {onUpdateQuestion && (
          <div
            className="no-print absolute top-1.5 right-1.5 z-20"
            onMouseEnter={handleButtonMouseEnter}
            onMouseLeave={handleButtonMouseLeave}
          >
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsSettingsOpen(true); // rê chuột đã mở sẵn, bấm không được đóng lại
              }}
              className={`px-2 py-1 rounded-md shadow-xs flex items-center gap-1 text-[11px] font-medium font-sans transition-all cursor-pointer ${
                isSettingsOpen
                  ? 'bg-amber-600 text-white ring-2 ring-amber-300 opacity-100'
                  : 'bg-white/95 hover:bg-white text-stone-700 hover:text-amber-900 border border-stone-300 opacity-0 group-hover/illus:opacity-100 hover:scale-105'
              }`}
              title="Click hoặc rê chuột vào để mở popup chỉnh Bố cục, Căn lề, Ghi chú"
            >
              <SlidersHorizontal className="w-3 h-3 text-amber-600" />
              <span>Bố cục</span>
            </button>

            {/* Settings Popup Menu (Only shown when user clicks or hovers near button) */}
            {isSettingsOpen && (
              <div
                ref={popupRef}
                onMouseEnter={handlePopupMouseEnter}
                onMouseLeave={handlePopupMouseLeave}
                className="absolute right-0 top-8 z-40 p-3.5 bg-white border border-stone-200 rounded-xl shadow-2xl w-72 sm:w-80 text-xs text-stone-700 font-sans select-none animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between pb-2 border-b border-stone-100 mb-2.5">
                  <span className="font-bold text-stone-900 flex items-center gap-1.5 text-xs">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                    <span>Cài đặt hình ảnh</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(false)}
                    className="p-1 rounded text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
                    title="Đóng popup"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-3">
                  {/* Bố cục Layout: inline vs square */}
                  <div>
                    <span className="text-[11px] font-semibold text-stone-600 block mb-1">
                      Bố cục hiển thị:
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateSetting({ layout: 'inline' })}
                        className={`px-2 py-1.5 rounded text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                          layout === 'inline'
                            ? 'bg-amber-600 text-white shadow-2xs font-semibold'
                            : 'bg-stone-50 border border-stone-200 hover:bg-stone-100 text-stone-700'
                        }`}
                        title="Inline: Đứng độc lập thành dòng riêng"
                      >
                        <LayoutGrid className="w-3.5 h-3.5" />
                        <span>Inline (Độc lập)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateSetting({ layout: 'square' })}
                        className={`px-2 py-1.5 rounded text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                          layout === 'square'
                            ? 'bg-amber-600 text-white shadow-2xs font-semibold'
                            : 'bg-stone-50 border border-stone-200 hover:bg-stone-100 text-stone-700'
                        }`}
                        title="Square: Văn bản bao bọc quanh ảnh (tiết kiệm diện tích giấy)"
                      >
                        <WrapText className="w-3.5 h-3.5" />
                        <span>Square (Bao quanh)</span>
                      </button>
                    </div>
                  </div>

                  {/* Vị trí Float hoặc Căn lề */}
                  {layout === 'square' ? (
                    <div>
                      <span className="text-[11px] font-semibold text-stone-600 block mb-1">
                        Vị trí đẩy ảnh:
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateSetting({ float: 'right' })}
                          className={`px-2 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer text-center ${
                            float === 'right'
                              ? 'bg-amber-600 text-white shadow-2xs font-semibold'
                              : 'bg-stone-50 border border-stone-200 hover:bg-stone-100 text-stone-700'
                          }`}
                          title="Float phải (Chữ ôm bên trái, ảnh bên phải)"
                        >
                          Bên Phải
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateSetting({ float: 'left' })}
                          className={`px-2 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer text-center ${
                            float === 'left'
                              ? 'bg-amber-600 text-white shadow-2xs font-semibold'
                              : 'bg-stone-50 border border-stone-200 hover:bg-stone-100 text-stone-700'
                          }`}
                          title="Float trái (Chữ ôm bên phải, ảnh bên trái)"
                        >
                          Bên Trái
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <span className="text-[11px] font-semibold text-stone-600 block mb-1">
                        Căn lề hình ảnh:
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['left', 'center', 'right'] as const).map((al) => (
                          <button
                            key={al}
                            type="button"
                            onClick={() => handleUpdateSetting({ align: al })}
                            className={`px-2 py-1.5 rounded text-xs cursor-pointer transition-colors flex items-center justify-center gap-1 ${
                              align === al
                                ? 'bg-amber-600 text-white shadow-2xs font-semibold'
                                : 'bg-stone-50 border border-stone-200 hover:bg-stone-100 text-stone-700'
                            }`}
                            title={al === 'left' ? 'Căn trái' : al === 'center' ? 'Căn giữa' : 'Căn phải'}
                          >
                            {al === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
                            {al === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
                            {al === 'right' && <AlignRight className="w-3.5 h-3.5" />}
                            <span>{al === 'left' ? 'Trái' : al === 'center' ? 'Giữa' : 'Phải'}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Kích thước chiều rộng hình ảnh (Width slider + presets) */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-semibold text-stone-600 mb-1">
                      <span>Độ rộng ảnh:</span>
                      <span className="text-amber-800 font-mono font-bold">{width}px</span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={480}
                      step={10}
                      value={width}
                      onChange={(e) => {
                        const newW = parseInt(e.target.value, 10);
                        setWidth(newW);
                        handleUpdateSetting({ width: newW });
                      }}
                      className="w-full accent-amber-600 cursor-pointer"
                    />
                    <div className="flex items-center justify-between gap-1 mt-1 text-[10px]">
                      {[120, 180, 240, 320].map((presetW) => (
                        <button
                          key={presetW}
                          type="button"
                          onClick={() => {
                            setWidth(presetW);
                            handleUpdateSetting({ width: presetW });
                          }}
                          className={`px-1.5 py-0.5 rounded border ${
                            width === presetW
                              ? 'bg-amber-100 border-amber-500 font-bold text-amber-900'
                              : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                          }`}
                        >
                          {presetW}px
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Chú thích hình ảnh (Caption) */}
                  <div>
                    <span className="text-[11px] font-semibold text-stone-600 block mb-1">
                      Chú thích hình ảnh (Caption):
                    </span>
                    <input
                      type="text"
                      value={caption}
                      onChange={(e) => handleUpdateSetting({ caption: e.target.value })}
                      placeholder="Ví dụ: Hình 1. Sơ đồ thí nghiệm..."
                      className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>

                  {destinations && destinations.length > 0 && (
                    <label className="block">
                      <span className="text-[11px] font-semibold text-stone-600 block mb-1">
                        Chuyển ảnh tới:
                      </span>
                      <select
                        value=""
                        onChange={(e) => {
                          const d = destinations[Number(e.target.value)];
                          setIsSettingsOpen(false);
                          d?.onSelect();
                        }}
                        className="w-full px-2 py-1.5 text-xs border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      >
                        <option value="" disabled>
                          Chọn câu hoặc phương án...
                        </option>
                        {destinations.map((d, i) => (
                          <option key={d.label} value={i}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Footer Actions: Di chuyển & Thay ảnh */}
                  <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                    {!canMove && images && images.length > 1 && (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-stone-500">Thứ tự:</span>
                        <button
                          type="button"
                          disabled={imgIndex === 0}
                          onClick={() => handleMoveImage('up')}
                          className="p-1 rounded text-stone-600 hover:text-amber-700 hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer border border-stone-200"
                          title="Đưa ảnh lên trước"
                        >
                          <MoveUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={imgIndex >= images.length - 1}
                          onClick={() => handleMoveImage('down')}
                          className="p-1 rounded text-stone-600 hover:text-amber-700 hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer border border-stone-200"
                          title="Đưa ảnh xuống sau"
                        >
                          <MoveDown className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {images && (
                      <div className="ml-auto">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file || !onUpdateQuestion || !images) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              const result = reader.result as string;
                              const newImages = [...images];
                              newImages[imgIndex] = result;
                              onUpdateQuestion(questionId, { images: newImages });
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1 rounded-md text-xs font-medium bg-stone-50 border border-stone-300 hover:bg-amber-50 hover:border-amber-400 hover:text-amber-800 text-stone-700 transition-colors flex items-center gap-1.5 cursor-pointer"
                          title="Thay thế hình vẽ này bằng tệp ảnh mới rõ nét hơn"
                        >
                          <Upload className="w-3.5 h-3.5 text-stone-600" />
                          <span>Thay ảnh</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ResizableIllustrationCard;

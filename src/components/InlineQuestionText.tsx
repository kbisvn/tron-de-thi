import React from 'react';
import { Maximize2, X, FileImage, Image as ImageIcon } from 'lucide-react';
import { normalizeVietnameseText } from '../utils/vietnameseNormalizer';

interface InlineQuestionTextProps {
  text: string;
  images?: string[];
  imageSettings?: Record<
    number,
    {
      isIllustration?: boolean;
      width?: number;
      align?: 'left' | 'center' | 'right';
      caption?: string;
    }
  >;
  onToggleIllustration?: (imgIndex: number) => void;
  onZoomImage?: (imgUrl: string) => void;
  onRemoveImage?: (imgIndex: number) => void;
  className?: string;
  imageClassName?: string;
}

/**
 * Renders question text with MathType equations and images placed EXACTLY INLINE.
 * By default, every image is classified as a MathType formula (violet/indigo theme with ∑).
 * Clicking directly on the image or its tag toggles it to an Illustration diagram (emerald green with 🖼️).
 */
export const InlineQuestionText: React.FC<InlineQuestionTextProps> = ({
  text,
  images = [],
  imageSettings = {},
  onToggleIllustration,
  onZoomImage,
  onRemoveImage,
  className = '',
  imageClassName = '',
}) => {
  if (!text) {
    if (images.length > 0) {
      return (
        <div className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
          {images.map((imgUrl, idx) => {
            const isIllustration = !!imageSettings[idx]?.isIllustration;
            return (
              <InlineImageBadge
                key={idx}
                imgUrl={imgUrl}
                imgIndex={idx}
                isIllustration={isIllustration}
                onToggle={onToggleIllustration}
                onZoom={onZoomImage}
                onRemove={onRemoveImage}
                customClass={imageClassName}
              />
            );
          })}
        </div>
      );
    }
    return null;
  }

  const normalized = normalizeVietnameseText(text);

  // Match: [img:0], [image:0], [img:data:...], <img ... src="..." ...>
  const tokenRegex =
    /(\[(?:img|image):(\d+)\]|\[(?:img|image):(data:image\/[^\]]+|https?:\/\/[^\]]+)\]|<img\s+[^>]*?src=["']([^"']+)["'][^>]*?>)/gi;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const referencedIndices = new Set<number>();

  let match: RegExpExecArray | null;
  let keyIndex = 0;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    const matchStart = match.index;
    const matchEnd = tokenRegex.lastIndex;

    // Push text preceding the match
    if (matchStart > lastIndex) {
      const textPiece = normalized.substring(lastIndex, matchStart);
      parts.push(
        <span key={`text-${keyIndex++}`} className="select-text">
          {textPiece}
        </span>
      );
    }

    // Determine the image URL or index
    let targetImgUrl: string | null = null;
    let targetIndex: number | null = null;

    if (match[2] !== undefined) {
      // It's [img:index]
      const idx = parseInt(match[2], 10);
      targetIndex = idx;
      referencedIndices.add(idx);
      if (images && idx < images.length) {
        targetImgUrl = images[idx];
      }
    } else if (match[3] !== undefined) {
      // It's [img:url]
      targetImgUrl = match[3];
    } else if (match[4] !== undefined) {
      // It's <img src="...">
      targetImgUrl = match[4];
    }

    if (targetImgUrl) {
      const imgIdx = targetIndex ?? 0;
      const isIllustration = !!imageSettings[imgIdx]?.isIllustration;
      parts.push(
        <InlineImageBadge
          key={`img-${keyIndex++}`}
          imgUrl={targetImgUrl}
          imgIndex={imgIdx}
          isIllustration={isIllustration}
          onToggle={onToggleIllustration}
          onZoom={onZoomImage}
          onRemove={onRemoveImage}
          customClass={imageClassName}
        />
      );
    } else if (targetIndex !== null) {
      // Fallback placeholder if index wasn't found in images array
      parts.push(
        <span
          key={`placeholder-${keyIndex++}`}
          className="inline-flex items-center gap-1 align-middle mx-1 px-1.5 py-0.5 bg-amber-50 border border-amber-200 text-amber-800 rounded text-xs font-mono"
        >
          <FileImage className="w-3 h-3" />
          <span>[Công thức {targetIndex + 1}]</span>
        </span>
      );
    }

    lastIndex = matchEnd;
  }

  // Push remaining text
  if (lastIndex < normalized.length) {
    const textPiece = normalized.substring(lastIndex);
    parts.push(
      <span key={`text-${keyIndex++}`} className="select-text">
        {textPiece}
      </span>
    );
  }

  // Check if there are unreferenced images that should be placed inline at the end
  const unreferencedImages = images
    .map((img, idx) => ({ img, idx }))
    .filter(({ idx }) => !referencedIndices.has(idx));

  return (
    <div className={`leading-relaxed whitespace-pre-wrap text-justify [text-align:justify] [text-justify:inter-word] ${className}`}>
      {parts}
      {unreferencedImages.length > 0 && (
        <span className="inline-flex items-center gap-1 ml-1.5">
          {unreferencedImages.map(({ img, idx }) => {
            const isIllustration = !!imageSettings[idx]?.isIllustration;
            return (
              <InlineImageBadge
                key={`unref-${idx}`}
                imgUrl={img}
                imgIndex={idx}
                isIllustration={isIllustration}
                onToggle={onToggleIllustration}
                onZoom={onZoomImage}
                onRemove={onRemoveImage}
                customClass={imageClassName}
              />
            );
          })}
        </span>
      )}
    </div>
  );
};

interface InlineImageBadgeProps {
  imgUrl: string;
  imgIndex: number;
  isIllustration: boolean;
  onToggle?: (index: number) => void;
  onZoom?: (imgUrl: string) => void;
  onRemove?: (index: number) => void;
  customClass?: string;
}

const InlineImageBadge: React.FC<InlineImageBadgeProps> = ({
  imgUrl,
  imgIndex,
  isIllustration,
  onToggle,
  onZoom,
  onRemove,
  customClass = '',
}) => {
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        onToggle?.(imgIndex);
      }}
      className={`inline-flex items-center align-middle mx-0.5 my-0 px-1 py-0.5 rounded transition-all cursor-pointer select-none group/inline-img relative ${
        isIllustration
          ? 'bg-emerald-50 hover:bg-emerald-100/90 border-2 border-emerald-500 ring-2 ring-emerald-200/50 shadow-2xs'
          : 'bg-indigo-50/60 hover:bg-indigo-100/80 border border-indigo-200 hover:border-indigo-400'
      } ${customClass}`}
      title={
        isIllustration
          ? `[Xanh lá: HÌNH MINH HỌA] sẽ hiển thị bên phải đề thi.\n👉 Click vào ảnh để đổi thành công thức MathType.`
          : `[Tím nhạt: CÔNG THỨC MATHTYPE] AI sẽ dịch sang LaTeX.\n👉 Click vào ảnh để đổi thành hình minh họa bên phải.`
      }
    >
      {/* The Image Itself - natural inline text height */}
      <img
        src={imgUrl}
        alt={isIllustration ? `Hình minh họa ${imgIndex + 1}` : `Công thức MathType ${imgIndex + 1}`}
        className="max-h-6 sm:max-h-6.5 inline-block object-contain bg-white/80 rounded-xs"
        referrerPolicy="no-referrer"
      />

      {/* Floating action buttons on hover - absolute so they never take horizontal space */}
      {((isIllustration && onZoom) || onRemove) && (
        <span className="opacity-0 group-hover/inline-img:opacity-100 absolute -top-3 -right-2 flex items-center gap-0.5 z-10 pointer-events-auto transition-opacity shadow-sm">
          {isIllustration && onZoom && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onZoom(imgUrl);
              }}
              className="p-0.5 bg-stone-800 hover:bg-stone-900 text-white rounded cursor-pointer"
              title="Phóng to hình minh họa"
            >
              <Maximize2 className="w-2.5 h-2.5" />
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(imgIndex);
              }}
              className="p-0.5 bg-red-600 hover:bg-red-700 text-white rounded cursor-pointer"
              title="Xóa ảnh"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </span>
      )}
    </span>
  );
};

export default InlineQuestionText;

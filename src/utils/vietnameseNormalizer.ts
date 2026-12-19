/**
 * Chuẩn hóa chuỗi văn bản theo chuẩn Unicode NFC:
 * Thay thế ký tự rời U+00B4 (´) và U+0060 (`) đứng sau nguyên âm bằng dấu tổ hợp
 * U+0301 / U+0300 rồi normalize('NFC') để các chữ có dấu chồng (Ố, Ế, Ề, Ắ, ố, ế...)
 * được ghép chuẩn thành ký tự Unicode đơn nhất.
 */
export function normalizeVietnameseText(text: string): string {
  if (!text) return '';

  let s = text;
  // Thay thế U+00B4 (´) và U+0060 (`) đứng rời sau nguyên âm/chữ cái bằng dấu tổ hợp U+0301 / U+0300
  // Bao gồm cả trường hợp có khoảng trắng giữa nguyên âm và dấu
  s = s.replace(/([a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])\s*[\u00B4\u02CA]/g, '$1\u0301');
  s = s.replace(/([a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])\s*[\u0060\u02CB]/g, '$1\u0300');

  // Thay thế bất kỳ ký tự U+00B4 và U+0060 đơn lẻ còn sót lại
  s = s.replace(/[\u00B4\u02CA]/g, '\u0301');
  s = s.replace(/[\u0060\u02CB]/g, '\u0300');

  return s.normalize('NFC');
}

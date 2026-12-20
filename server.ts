import express, { Request, Response } from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { normalizeVietnameseText } from "./src/utils/vietnameseNormalizer";
import { standardizeVietnameseExamLatex } from "./src/utils/latexStandardizer";
import { setupAuth } from "./server/auth";
import { keepAliveJson } from "./server/keepAlive";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
app.disable("x-powered-by");

// Các mô hình Gemini, thử lần lượt. Đổi bằng biến môi trường GEMINI_MODELS (cách nhau dấu phẩy).
const GEMINI_MODELS = (process.env.GEMINI_MODELS || "gemini-3.8-flash,gemini-3.5-flash-lite")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

// Đăng nhập đặt trước express.json để người chưa đăng nhập không gửi được dữ liệu lớn lên máy chủ
setupAuth(app);
app.use(express.json({ limit: "40mb" }));
app.use("/api", keepAliveJson);

// Initialize GoogleGenAI client lazily or with check
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// Font proxy route for Times New Roman MT Std fonts (ensures HTTPS mixed-content safety)
app.get("/api/fonts/:fontName", async (req: Request, res: Response) => {
  try {
    const { fontName } = req.params;
    // Map of known font names or sanitized path
    const targetUrl = `http://urlfiles.kbis.edu.vn/${encodeURIComponent(fontName)}`;
    const upstreamRes = await fetch(targetUrl);
    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).send("Font file not found");
    }
    const fontBuffer = await upstreamRes.arrayBuffer();
    res.setHeader("Content-Type", "font/woff2");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.send(Buffer.from(fontBuffer));
  } catch (err: any) {
    console.error("Error proxying font:", err?.message);
    res.status(500).send("Failed to proxy font");
  }
});

// Single Question AI Standardization
app.post("/api/standardize-question", async (req: Request, res: Response) => {
  try {
    const { rawText, questionNumber, images, imageSettings, subjectContext } = req.body;

    if (!rawText && (!images || images.length === 0)) {
      return res.status(400).json({ error: "Nội dung câu hỏi hoặc hình ảnh không hợp lệ." });
    }

    const ai = getGeminiClient();

    const normalizedInputRaw = normalizeVietnameseText(rawText || "");
    const normalizedQuestionNumber = normalizeVietnameseText(questionNumber || "");

    const systemPrompt = `Bạn là chuyên gia chuẩn hóa đề kiểm tra học kỳ theo chuẩn Bộ Giáo dục & Đào tạo Việt Nam và LaTeX (XeLaTeX/Unicode).
Nhiệm vụ của bạn:
1. Nhận vào câu hỏi (văn bản thô và/hoặc hình ảnh công thức toán học MathType, ký hiệu khoa học, hình minh họa).
2. QUY TẮC BẢO TOÀN NGUYÊN VẸN NỘI DUNG VÀ MÃ ĐỊNH DẠNG (BẮT BUỘC):
   - TUYỆT ĐỐI KHÔNG ĐƯỢC XÓA BỎ, CẮT BỚT, TÓM TẮT BẤT KỲ CÂU VĂN, ĐOẠN VĂN, BÀI THƠ, NGỮ LIỆU ĐỌC HIỂU, TRÍCH DẪN NGUỒN, HOẶC CÁC Ý a), b), c), d) NÀO CỦA ĐỀ BÀI!
   - TUYỆT ĐỐI KHÔNG ĐƯỢC CLEAR MÃ LATEX CỦA NGƯỜI DÙNG: Giữ nguyên vẹn mọi mã định dạng sẵn có như \\textbf{...}, \\textit{...}, \\underline{...}, \\begin{multicols}{...}, \\columnbreak, v.v. Không được xóa bỏ hoặc thay thế các định dạng này bằng chữ thường!
   - TOÀN BỘ nội dung câu hỏi và ngữ liệu dẫn nhập BẮT BUỘC PHẢI NẰM TRỌN VẸN TRONG "cleanedQuestionText". KHÔNG ĐƯỢC cắt đoạn văn sang contextInfo rồi xóa khỏi cleanedQuestionText! Đặt "contextInfo": "".
3. ĐẶC BIỆT CHÚ Ý VÀ SỬA TRIỆT ĐỂ LỖI TIẾNG VIỆT BỊ VỠ DẤU / TÁCH DẤU / TÁCH KÝ TỰ:
   - Sửa các từ bị tách dấu như: "QUÔ´C" -> "QUỐC", "suâ´ t" / "suâ´t" -> "suất", "Nê´ u" -> "Nếu", "đê´ n" -> "đến", "BĂ´C" -> "BẮC", "Cuô´i" / "Cuô´ i" / "CUÔ´" -> "Cuối" / "CUỐI", "ĐÊ\`" -> "ĐỀ".
   - Tất cả các nguyên âm có dấu rời: "à, ă, â, ê, ô, ơ, ư" và các dấu thanh (sắc, huyền, hỏi, ngã, nặng) phải ghép thành ký tự Unicode chuẩn (NFC), không có khoảng trắng sai lệch.
   - Sửa triệt để lỗi chính tả tiếng Việt (sai âm vần, dấu thanh, ngã/hỏi, d/gi/r, s/x, tr/ch), lỗi viết hoa đầu câu/danh từ riêng.
4. Sửa lỗi quy chuẩn trình bày văn bản (dấu câu: không có khoảng trắng trước dấu phẩy/chấm/hai chấm/chấm phẩy/chấm hỏi; có 1 khoảng trắng sau dấu; ngoặc đơn mở và đóng ôm sát ký tự bên trong).
5. QUY TẮC BẮT BUỘC VỀ TRÌNH BÀY LATEX TOÁN – VẬT LÝ – HÓA HỌC CHUẨN BỘ GD&ĐT VIỆT NAM (11 QUY TẮC):
   (1) Ký hiệu hạt nhân: BẮT BUỘC dùng \\prescript{A}{Z}{\\mathrm{X}}, TUYỆT ĐỐI KHÔNG dùng {}^{A}_{Z}X hay ^{A}_{Z}X hay _{Z}^{A}X.
       Ví dụ: \\prescript{235}{92}{\\mathrm{U}}, \\prescript{141}{56}{\\mathrm{Ba}}, \\prescript{93}{36}{\\mathrm{Kr}}, \\prescript{1}{0}{\\mathrm{n}}, \\prescript{4}{2}{\\mathrm{He}}.
   (2) Ký hiệu nguyên tố và công thức hóa học: BẮT BUỘC dùng chữ đứng \\mathrm{}.
       Ví dụ: \\mathrm{H_2O}, \\mathrm{CO_2}, \\mathrm{NaCl}, \\mathrm{Ba}, \\mathrm{Kr}, \\mathrm{U}, \\mathrm{Fe}, \\mathrm{Cu}, \\mathrm{CaCO_3}, \\mathrm{H_2SO_4}, \\mathrm{HCl}, \\mathrm{NaOH}, \\mathrm{O_2}, \\mathrm{N_2}.
       KHÔNG dùng H_2O, Ba, Kr ở dạng chữ toán học nghiêng.
   (3) Đơn vị vật lý: BẮT BUỘC dùng \\mathrm{} và tạo khoảng cách mỏng bằng \\,.
       Ví dụ: $20\\,\\mathrm{kg}$, $5\\,\\mathrm{m/s}$, $10\\,\\mathrm{N}$, $2\\,\\mathrm{J}$, $3\\,\\mathrm{atm}$, $25\\,^\\circ\\mathrm{C}$, $200\\,\\mathrm{MeV}$, $0{,}1897\\,\\mathrm{u}$, $25{,}0\\,\\mathrm{g}$, $1{,}81 \\cdot 10^{12}\\,\\mathrm{J}$.
   (4) Số thập phân tiếng Việt: Trong công thức toán LaTeX, số thập phân BẮT BUỘC dùng dấu phẩy bọc ngoặc nhọn {,}.
       Ví dụ: $1{,}81$, $9{,}8$, $0{,}1897$, $25{,}0$. TUYỆT ĐỐI KHÔNG dùng dấu chấm như $1.81$ hay $9.8$ trong đề thi tiếng Việt.
   (5) Phép nhân: Dùng \\times hoặc \\cdot, TUYỆT ĐỐI KHÔNG dùng chữ 'x', ký tự '*', hay dấu '.' thông thường.
       Ví dụ: $1{,}81 \\times 10^{12}$ hoặc $1{,}81 \\cdot 10^{12}$.
   (6) Hàm số và toán tử: Dùng các lệnh chuẩn có gạch chéo ngược: \\sin, \\cos, \\tan, \\cot, \\log, \\ln, \\exp, \\lim, \\max, \\min.
   (7) Vectơ: BẮT BUỘC dùng \\vec{} (ví dụ: \\vec{F}, \\vec{v}, \\vec{a}, \\vec{E}, \\vec{B}).
   (8) Phân số, căn, lũy thừa, chỉ số: Dùng đúng cú pháp \\frac{}{}, \\sqrt{}, ^{}, _{}.
   (9) Ký hiệu Hy Lạp và đại lượng đặc biệt: Dùng các lệnh chuẩn: \\alpha, \\beta, \\gamma, \\lambda, \\mu, \\Delta, \\Omega, \\theta, \\omega, \\pi.
   (10) Math Mode: Đặt tất cả ký hiệu và biểu thức vào math mode $...$ hoặc $$...$$. Chữ thông thường để ngoài math mode.
   (11) Ưu tiên \\mathrm{} cho mọi đơn vị và nguyên tố/công thức hóa học cần chữ đứng.
   - TUYỆT ĐỐI KHÔNG tự tạo ra số liệu hoặc đơn vị không có trong văn bản đề bài hoặc trong ảnh công thức!
   - Đọc CHÍNH XÁC tất cả biểu thức toán học, vật lý, hóa học, nhiệt độ, áp suất, khối lượng từ ảnh công thức MathType và CHUYỂN HẾT THÀNH CÔNG THỨC LATEX đặt trong $...$ hoặc $$...$$.
   - TUYỆT ĐỐI KHÔNG ĐƯỢC GIỮ NGUYÊN thẻ [img:X] nếu đó là công thức toán hoặc thông số vật lý/hóa học! Phải thay thế thẻ [img:X] bằng mã LaTeX tương ứng ngay trong dòng văn bản (inline math).
6. Phân biệt rõ RÀNG giữa HÌNH MINH HỌA và CÔNG THỨC MATHTYPE:
   - CHỈ giữ lại thẻ [img:X] khi ảnh đó được chỉ định là HÌNH MINH HỌA (đồ thị hàm số, sơ đồ mạch điện, hình vẽ thí nghiệm, hình học không gian).
   - Tất cả các ảnh còn lại là CÔNG THỨC MATHTYPE, BẮT BUỘC đọc nội dung và THAY THẾ HOÀN TOÀN bằng mã LaTeX $...$.
7. Xử lý câu hỏi trắc nghiệm & TỰ ĐỘNG LỰA CHỌN BỐ CỤC TRÌNH BÀY PHƯƠNG ÁN (choiceLayout):
   - Nếu là câu hỏi trắc nghiệm có 4 phương án A, B, C, D: tách các phương án ra mảng choices.
   - AI tự phán đoán và lựa chọn cách sắp xếp khoa học nhất theo 3 mức chuẩn của Bộ GD&ĐT:
     + "1_row": khi các phương án đều NGẮN (dưới 18 ký tự/phương án, số, đơn vị, từ đơn, công thức ngắn), bố trí tất cả 4 phương án trên cùng 1 hàng, dàn đều.
     + "2_rows": khi các phương án DÀI VỪA (khoảng 20-45 ký tự), bố trí 2 hàng: phương án A, B ở trên (hàng 1) và C, D ở dưới (hàng 2).
     + "4_rows": khi các phương án DÀI NHIỀU (câu văn dài, nhiều dòng), bố trí A, B, C, D trên 4 hàng riêng biệt.
8. QUAN TRỌNG VỀ ĐỊNH DẠNG CÂU HỎI VÀ ĐIỂM SỐ:
   - Các câu hỏi tự luận nếu có điểm số, BẮT BUỘC thiết lập đúng dạng chuẩn tiếng Việt với dấu phẩy:
     Ví dụ: "Câu 1. (2,0 điểm) Nội dung câu hỏi...." hoặc "Bài 1. (1,5 điểm) Nội dung câu hỏi...."
     TUYỆT ĐỐI dùng dấu phẩy cho điểm số (ví dụ: (1,0 điểm), (1,5 điểm), (2,0 điểm)), KHÔNG dùng dấu chấm như (1.0 điểm).
9. PHÂN LOẠI MA TRẬN ĐỀ THI CHI TIẾT (BẮT BUỘC):
   - Phân loại câu hỏi này vào ma trận đề thi chuẩn Bộ GD&ĐT Việt Nam:
     + topic: Tên chuyên đề hoặc bài học theo SGK (ví dụ: "Góc lượng giác", "Bất phương trình bậc hai", "Cấp số cộng", "Oxygen và không khí", "Đo chiều dài", "Tính chất của chất", "Tế bào - Đơn vị sự sống"...)
     + itemTypeDescription: Dạng bài tập cụ thể (ví dụ: "Bài toán thực tế", "Xác định số hạng", "Tính khối lượng riêng", "Phân loại vật thể", "Hiện tượng hoá học"...)
     + assessmentObjective: Mục tiêu kiểm tra / Yêu cầu cần đạt cụ thể (ví dụ: "Vận dụng công thức để giải quyết tình huống thực tế", "Nhận biết đơn vị đo hợp pháp"...)
     + level: "NB" (Nhận biết), "TH" (Thông hiểu), "VD" (Vận dụng), "VDC" (Vận dụng cao)
     + grade: Khối lớp (chỉ ghi số như "6", "10", "11", "12", suy luận theo ngữ cảnh đề bài hoặc đề môn học)
     + questionFormat: "Trắc nghiệm" (hoặc "Đúng/Sai", "Trả lời ngắn", "Tự luận")
     + score: Điểm số của câu hỏi (nếu trắc nghiệm thường 0.25; tự luận trích xuất từ đề như 1.0, 1.5, 2.0 hoặc mặc định hợp lý)
10. Trả về kết quả ĐÚNG ĐỊNH DẠNG JSON sau (không chứa markdown backticks ngoài JSON):
{
  "contextInfo": "",
  "point": "(2,0 điểm) nếu có",
  "cleanedQuestionText": "Toàn bộ nội dung câu hỏi đầy đủ 100%, bảo toàn các đoạn trích dẫn, thơ, ý a, b, c, giữ nguyên mã LaTeX \\textbf/\\textit sẵn có, sửa chính tả/dấu câu và chuyển công thức MathType sang $...$",
  "questionNumber": "${normalizedQuestionNumber || ''}",
  "questionType": "trac_nghiem" hoặc "tu_luan",
  "choiceLayout": "1_row" hoặc "2_rows" hoặc "4_rows",
  "choices": [
    {"key": "A", "text": "Nội dung phương án A (chứa $...$ nếu có)"},
    {"key": "B", "text": "Nội dung phương án B"},
    {"key": "C", "text": "Nội dung phương án C"},
    {"key": "D", "text": "Nội dung phương án D"}
  ],
  "matrix": {
    "topic": "Tên chuyên đề/Bài theo SGK",
    "itemTypeDescription": "Dạng bài",
    "assessmentObjective": "Nội dung kiểm tra cụ thể",
    "level": "NB",
    "grade": "6",
    "questionFormat": "Trắc nghiệm",
    "score": 0.25
  },
  "fullLatex": "Mã XeLaTeX chuẩn dùng gói tasks hoặc enumerate phù hợp với choiceLayout",
  "corrections": [
    {"original": "từ/cụm từ sai hoặc ký hiệu cũ", "corrected": "từ/ký hiệu đã chuẩn hóa", "reason": "Giải thích ngắn gọn"}
  ]
}`;

    // Build multimodal parts with explicit image labels
    const contentParts: any[] = [];
    const imageDescriptions: string[] = [];

    if (Array.isArray(images) && images.length > 0) {
      images.forEach((imgUri, idx) => {
        const isIllustration = !!imageSettings?.[idx]?.isIllustration;
        if (isIllustration) {
          imageDescriptions.push(`- Ảnh [img:${idx}]: LÀ HÌNH MINH HỌA / ĐỒ THỊ. BẮT BUỘC giữ nguyên ký hiệu [img:${idx}] đúng vị trí của nó trong văn bản câu hỏi, KHÔNG thay thế bằng công thức!`);
        } else {
          imageDescriptions.push(`- Ảnh [img:${idx}]: LÀ CÔNG THỨC MATHTYPE. Đọc biểu thức từ ảnh và thay thế [img:${idx}] bằng công thức LaTeX $...$ tương ứng.`);
        }

        if (typeof imgUri === 'string') {
          const match = imgUri.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            const mime = match[1].toLowerCase();
            const rawBase64 = match[2];

            if (mime === 'image/svg+xml') {
              try {
                const svgText = Buffer.from(rawBase64, 'base64').toString('utf-8');
                const textNodesMatches = Array.from(svgText.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi))
                  .map((m: any) => m[1].replace(/<[^>]+>/g, '').trim())
                  .filter(Boolean);
                const svgExtractedText = textNodesMatches.join(' ').trim();

                contentParts.push({
                  text: `[Dữ liệu SVG của công thức img:${idx} - ${
                    isIllustration ? 'HÌNH MINH HỌA' : 'CÔNG THỨC MATHTYPE'
                  }${svgExtractedText ? ` - Chữ trích xuất từ SVG: "${svgExtractedText}"` : ''}]:\n${svgText.slice(0, 4000)}`,
                });
              } catch {
                // Ignore decoding error
              }
            } else if (mime.includes('wmf') || mime.includes('emf')) {
              try {
                const { renderToSvg } = require('wmf-emf-renderer');
                const buf = Buffer.from(rawBase64, 'base64');
                const svg = renderToSvg(new Uint8Array(buf));
                if (svg && svg.includes('<svg')) {
                  const textNodesMatches = Array.from(svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi))
                    .map((m: any) => m[1].replace(/<[^>]+>/g, '').trim())
                    .filter(Boolean);
                  const svgExtractedText = textNodesMatches.join(' ').trim();

                  contentParts.push({
                    text: `[Dữ liệu vector SVG của công thức img:${idx} - ${
                      isIllustration ? 'HÌNH MINH HỌA' : 'CÔNG THỨC MATHTYPE'
                    }${svgExtractedText ? ` - Chữ trích xuất từ vector: "${svgExtractedText}"` : ''}]:\n${svg.slice(0, 4000)}`,
                  });
                }
              } catch (e) {
                // If WMF cannot be converted, describe it
                contentParts.push({
                  text: `[Công thức img:${idx} là tệp WMF/EMF chứa công thức toán/khoa học]`,
                });
              }
            } else {
              // Standard supported image formats (PNG, JPEG, WEBP, GIF)
              contentParts.push({
                text: `[Ảnh đính kèm img:${idx} - ${isIllustration ? 'HÌNH MINH HỌA' : 'CÔNG THỨC MATHTYPE'}]:`,
              });
              contentParts.push({
                inlineData: {
                  mimeType: mime,
                  data: rawBase64,
                },
              });
            }
          }
        }
      });
    }

    const promptText = `Môn học ngữ cảnh: ${subjectContext || "Khoa học / Toán / Vật lí / Chung"}
Số hiệu câu: ${normalizedQuestionNumber || "Câu hỏi"}

Danh sách hình ảnh và phân loại:
${imageDescriptions.length > 0 ? imageDescriptions.join("\n") : "Không có ảnh đính kèm."}

Nội dung câu hỏi cần chuẩn hóa:
"""
${normalizedInputRaw || "(Xem công thức trong hình ảnh đính kèm)"}
"""

HƯỚNG DẪN ĐẶC BIỆT:
- BẢO TOÀN 100% NỘI DUNG VÀ MÃ LATEX: Tuyệt đối không xóa bỏ, rút gọn hay tóm tắt bất kỳ câu chữ nào trong đề bài (kể cả đoạn trích dẫn đọc hiểu, trích thơ, nguồn xuất bản, các câu hỏi phụ a), b), c), d)).
- GIỮ NGUYÊN VẸN MÃ LATEX CỦA NGƯỜI DÙNG: Giữ nguyên các mã \\textbf{...}, \\textit{...}, \\underline{...} sẵn có. Tuyệt đối không clear hoặc xóa bỏ mã định dạng này!
- Toàn bộ nội dung đầy đủ 100% BẮT BUỘC nằm trong "cleanedQuestionText". Đặt "contextInfo": "".
- Cụm điểm số nếu có (ví dụ: (1,5 điểm), (2,0 điểm)): Hãy đặt ở ngay đầu nội dung câu hỏi "cleanedQuestionText" (ví dụ: "(1,5 điểm): Hai ngăn của một kệ sách..."). TUYỆT ĐỐI KHÔNG lặp lại cụm điểm số (không viết lặp kiểu "(1,5 điểm) (1,5 điểm)") và KHÔNG kèm chữ "Bài 1." hay "Câu 1." vào đầu "cleanedQuestionText".
- Đọc chính xác từng ký tự trong các ảnh công thức MathType (ví dụ: V_1 = V_2, T_1 > T_2, p_3, p_1, 20,0 atm, 25,0°C, 75,0°C v.v.).
- BẮT BUỘC thay thế tất cả các thẻ [img:X] là công thức toán học/MathType thành mã LaTeX $...$ tương ứng. KHÔNG ĐƯỢC để sót lại [img:X] công thức trong đề bài!
- Với ảnh là HÌNH MINH HỌA (đồ thị, sơ đồ, hình vẽ), GIỮ NGUYÊN thẻ [img:X] tại đúng vị trí trong đề bài để hệ thống chèn hình vẽ đúng chỗ!
- Tự động phán đoán choiceLayout:
  + "1_row" nếu các đáp án ngắn (dàn đều trên 1 hàng).
  + "2_rows" nếu các đáp án dài vừa (A, B trên hàng 1; C, D trên hàng 2).
  + "4_rows" nếu các đáp án dài nhiều (A, B, C, D trên các hàng riêng biệt).
- TUYỆT ĐỐI KHÔNG tự bịa ra số liệu hoặc đơn vị không có trong câu hỏi.`;

    contentParts.push({ text: promptText });

    // Call Gemini with candidate models & retry
    let responseText = "";
    const candidateModels = GEMINI_MODELS;
    let lastError: any = null;

    for (const modelName of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: contentParts,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        });
        responseText = response.text || "{}";
        if (responseText && responseText !== "{}") break;
      } catch (err: any) {
        console.warn(`Model ${modelName} failed:`, err?.message);
        lastError = err;
        await new Promise((r) => setTimeout(r, 600));
      }
    }

    if (!responseText || responseText === "{}") {
      throw lastError || new Error("Không nhận được dữ liệu hợp lệ từ AI.");
    }

    // Helper to safely parse JSON containing raw LaTeX backslashes (\frac, \circ, \text, etc.)
    const safeParseLatexJson = (raw: string): any => {
      let cleaned = raw.replace(/```(?:json)?/gi, "").trim();
      try {
        return JSON.parse(cleaned);
      } catch {
        // Fix unescaped backslashes that are invalid in JSON
        const sanitized = cleaned.replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, "\\\\");
        return JSON.parse(sanitized);
      }
    };

    let parsedData = safeParseLatexJson(responseText);

    // Heuristic layout determination
    const computeChoiceLayout = (choicesList: any[]): '1_row' | '2_rows' | '4_rows' => {
      if (!choicesList || choicesList.length < 2) return '4_rows';
      const texts = choicesList.map((c: any) => (c.text || '').trim());
      const maxLen = Math.max(...texts.map((t: string) => t.length));
      const totalLen = texts.reduce((s: number, t: string) => s + t.length, 0);
      const hasNewlineOrDisplay = texts.some((t: string) => t.includes('\n') || t.includes('$$'));
      if (hasNewlineOrDisplay || maxLen > 52 || totalLen > 200) {
        return '4_rows';
      }
      if (maxLen <= 18 && totalLen <= 75) {
        return '1_row';
      }
      return '2_rows';
    };

    if (Array.isArray(parsedData.choices) && parsedData.choices.length > 0) {
      if (!parsedData.choiceLayout || !['1_row', '2_rows', '4_rows'].includes(parsedData.choiceLayout)) {
        parsedData.choiceLayout = computeChoiceLayout(parsedData.choices);
      }
    }

    // Safeguard: Ensure no MathType [img:X] remains in text if it is NOT an illustration
    if (Array.isArray(images) && images.length > 0) {
      images.forEach((imgUri: string, idx: number) => {
        const isIllustration = !!imageSettings?.[idx]?.isIllustration;
        if (!isIllustration) {
          const tokenRegex = new RegExp(`\\[(?:img|image):${idx}\\]`, 'gi');
          if (
            (parsedData.cleanedQuestionText && tokenRegex.test(parsedData.cleanedQuestionText)) ||
            (parsedData.fullLatex && tokenRegex.test(parsedData.fullLatex))
          ) {
            // Extract formula from SVG text if present
            let formula = '';
            if (typeof imgUri === 'string' && imgUri.startsWith('data:image/svg+xml')) {
              try {
                let svgStr = '';
                if (imgUri.includes(';base64,')) {
                  const b64 = imgUri.split(';base64,')[1];
                  const bin = Buffer.from(b64, 'base64').toString('utf-8');
                  svgStr = bin;
                } else {
                  svgStr = decodeURIComponent(imgUri.split(',')[1] || '');
                }
                const match = svgStr.match(/<text[^>]*>([\s\S]*?)<\/text>/i);
                if (match) {
                  let txt = match[1].replace(/<[^>]+>/g, '').trim();
                  txt = txt.replace(/(\d+(?:,\d+)?)\s*atm/gi, '$1\\text{ atm}');
                  txt = txt.replace(/(\d+(?:,\d+)?)\s*[\^°]0?\s*C/gi, '$1^\\circ\\text{C}');
                  txt = txt.replace(/(\d+),(\d+)/g, '$1{,}$2');
                  formula = `$${txt}$`;
                }
              } catch {
                // Ignore
              }
            }

            if (formula) {
              if (parsedData.cleanedQuestionText) {
                parsedData.cleanedQuestionText = parsedData.cleanedQuestionText.replace(tokenRegex, formula);
              }
              if (parsedData.fullLatex) {
                parsedData.fullLatex = parsedData.fullLatex.replace(tokenRegex, formula);
              }
            }
          }
        }
      });
    }

    // Apply Vietnamese normalization and strict 11-rule LaTeX standardization
    const collectedCorrections = Array.isArray(parsedData.corrections) ? [...parsedData.corrections] : [];

    // Safeguard: If AI separated text into contextInfo, merge it back into cleanedQuestionText so nothing is lost!
    if (parsedData.contextInfo && parsedData.contextInfo.trim()) {
      const infoSnippet = parsedData.contextInfo.trim().slice(0, 30);
      if (!parsedData.cleanedQuestionText || !parsedData.cleanedQuestionText.includes(infoSnippet)) {
        parsedData.cleanedQuestionText = `${parsedData.contextInfo.trim()}\n\n${parsedData.cleanedQuestionText || ''}`.trim();
      }
      parsedData.contextInfo = '';
    }

    if (parsedData.cleanedQuestionText) {
      let cleanText = parsedData.cleanedQuestionText
        .replace(/^\s*(?:(Câu|Question|Bài|CÂU|BÀI|QUESTION|Task|Ex|Problem)\s*([0-9]+|[IVXLCDM]+[a-z]?)|(?:\b|^)([0-9]{1,3}))\s*[\.\:\-]?\s*(?=\(\s*[0-9]+(?:[\,\.][0-9]+)?\s*(?:điểm|đ|pt|pts|marks?)\s*\))/i, '')
        .replace(/^\s*(?:(Câu|Question|Bài|CÂU|BÀI|QUESTION|Task|Ex|Problem)\s*([0-9]+|[IVXLCDM]+[a-z]?)|(?:\b|^)([0-9]{1,3}))\s*[\.\:\-]+\s*/i, '')
        .trim();

      // Deduplicate repeated scores like "(1,5 điểm (1,5 điểm)."
      cleanText = cleanText.replace(/\(\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\(+\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\)+/gi, '($1 điểm)');
      cleanText = cleanText.replace(/\(\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\)\s*[\.\:\-]?\s*\(\s*([0-9]+(?:[\,\.][0-9]+)?)\s*(?:điểm|đ|pt|pts|marks?)\s*\)/gi, '($1 điểm)');

      // Critical Safeguard: If AI somehow deleted a major part of text (length dropped significantly)
      if (normalizedInputRaw && cleanText.length < normalizedInputRaw.length * 0.5) {
        console.warn('AI truncated text significantly! Restoring input content to prevent loss.');
        cleanText = normalizedInputRaw;
      }

      const vnNorm = normalizeVietnameseText(cleanText);
      const std = standardizeVietnameseExamLatex(vnNorm);
      parsedData.cleanedQuestionText = std.standardized;
      if (std.corrections.length > 0) {
        collectedCorrections.push(...std.corrections);
      }
    } else if (normalizedInputRaw) {
      // Fallback if AI returned empty
      parsedData.cleanedQuestionText = normalizedInputRaw;
    }
    if (parsedData.fullLatex) {
      const vnNorm = normalizeVietnameseText(parsedData.fullLatex);
      const std = standardizeVietnameseExamLatex(vnNorm);
      parsedData.fullLatex = std.standardized;
    }
    if (Array.isArray(parsedData.choices)) {
      parsedData.choices = parsedData.choices.map((c: any) => {
        const vnNorm = normalizeVietnameseText(c.text || "");
        const std = standardizeVietnameseExamLatex(vnNorm);
        if (std.corrections.length > 0) {
          collectedCorrections.push(...std.corrections);
        }
        return {
          ...c,
          text: std.standardized,
        };
      });
    }

    parsedData.corrections = collectedCorrections;

    res.json({
      success: true,
      result: parsedData,
    });
  } catch (error: any) {
    console.error("Lỗi khi chuẩn hóa câu hỏi:", error);
    res.status(500).json({
      error: error.message || "Không thể chuẩn hóa câu hỏi qua AI.",
    });
  }
});

// Batch standardization API
app.post("/api/standardize-batch", async (req: Request, res: Response) => {
  try {
    const { questions, subjectContext } = req.body;

    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: "Danh sách câu hỏi trống." });
    }

    const ai = getGeminiClient();

    const systemPrompt = `Bạn là trợ lý AI chuyên chuẩn hóa đề thi Việt Nam sang LaTeX.
Nhiệm vụ: Nhận một danh sách câu hỏi thô từ file Word, tự động sửa lỗi chính tả tiếng Việt, sửa quy chuẩn dấu câu, chuyển công thức toán/lý/hóa sang LaTeX KaTeX, tách câu trắc nghiệm (A, B, C, D) hoặc tự luận.
Trả về JSON định dạng:
{
  "questions": [
    {
      "id": "id của câu hỏi giữ nguyên từ request",
      "questionNumber": "chuỗi số thứ tự, ví dụ: Câu 1",
      "questionType": "trac_nghiem" hoặc "tu_luan",
      "cleanedQuestionText": "Văn bản đã sửa lỗi và có công thức $...$",
      "choices": [
        {"key": "A", "text": "Nội dung A"},
        {"key": "B", "text": "Nội dung B"},
        {"key": "C", "text": "Nội dung C"},
        {"key": "D", "text": "Nội dung D"}
      ],
      "corrections": [
        {"original": "từ sai", "corrected": "đã sửa", "reason": "lỗi"}
      ]
    }
  ]
}`;

    const promptPayload = {
      subjectContext: normalizeVietnameseText(subjectContext || "Đề thi chung"),
      questions: questions.map((q: any) => ({
        id: q.id,
        number: normalizeVietnameseText(q.number || ""),
        rawText: normalizeVietnameseText(q.rawText || ""),
      })),
    };

    const response = await ai.models.generateContent({
      model: GEMINI_MODELS[0],
      contents: JSON.stringify(promptPayload),
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    const responseText = response.text || "{}";
    const cleaned = responseText.replace(/```json\s*|```/g, "").trim();
    const parsedData = JSON.parse(cleaned);

    if (Array.isArray(parsedData.questions)) {
      parsedData.questions = parsedData.questions.map((q: any) => {
        const vnNorm = normalizeVietnameseText(q.cleanedQuestionText || "");
        const std = standardizeVietnameseExamLatex(vnNorm);
        const qCorrections = Array.isArray(q.corrections) ? [...q.corrections] : [];
        if (std.corrections.length > 0) {
          qCorrections.push(...std.corrections);
        }

        const choices = Array.isArray(q.choices)
          ? q.choices.map((c: any) => {
              const cNorm = normalizeVietnameseText(c.text || "");
              const cStd = standardizeVietnameseExamLatex(cNorm);
              if (cStd.corrections.length > 0) {
                qCorrections.push(...cStd.corrections);
              }
              return {
                ...c,
                text: cStd.standardized,
              };
            })
          : [];

        return {
          ...q,
          cleanedQuestionText: std.standardized,
          choices,
          corrections: qCorrections,
        };
      });
    }

    res.json({
      success: true,
      data: parsedData,
    });
  } catch (error: any) {
    console.error("Lỗi khi chuẩn hóa hàng loạt:", error);
    res.status(500).json({
      error: error.message || "Lỗi khi xử lý hàng loạt câu hỏi.",
    });
  }
});

// Single Question AI Layout Refinement & Table Elimination for Printed Paper Exams
app.post("/api/refine-question-layout", async (req: Request, res: Response) => {
  try {
    const { rawText, questionNumber, images, imageSettings, subjectContext } = req.body;

    if (!rawText && (!images || images.length === 0)) {
      return res.status(400).json({ error: "Nội dung câu hỏi hoặc hình ảnh không hợp lệ." });
    }

    const ai = getGeminiClient();
    const normalizedInputRaw = normalizeVietnameseText(rawText || "");
    const normalizedQuestionNumber = normalizeVietnameseText(questionNumber || "");

    const systemPrompt = `Bạn là chuyên gia sư phạm và thiết kế dàn trang đề thi in ấn trên giấy A4 chuẩn Bộ Giáo dục & Đào tạo Việt Nam.
Nhiệm vụ của bạn:
1. Nhận vào nội dung một câu hỏi (văn bản thô, mã LaTeX, bảng table, hình ảnh minh họa).
2. TỐI ƯU HÓA LẠI PHẦN TRÌNH BÀY CÂU HỎI CHO PHÙ HỢP VỚI ĐỀ THI IN TRÊN GIẤY VÀ LOẠI BỎ TOÀN BỘ CÁC BẢNG (TABLE):
   - LOẠI BỎ HOÀN TOÀN CÁC BẢNG (TABLE):
     + Tuyệt đối không dùng \\begin{tabular}...\\end{tabular} hay <table>...</table>!
     + Rất nhiều câu hỏi trắc nghiệm, bài nghe hoặc đọc hiểu từ đề online/Word có các bảng table thô cứng (ví dụ: bảng 5 hàng liệt kê 1. [img:0], 2. [img:1]...). Khi in trên giấy A4, bảng này gây tốn diện tích giấy, vỡ trang và không đúng quy chuẩn thể thức đề thi Việt Nam.
     + Hãy chuyển đổi bảng thành các mục câu hỏi rõ ràng, mạch lạc:
       Ví dụ nếu là bài nối tranh hoặc nghe chọn đúng sai:
       1. [img:0]  (   ) Đúng   (   ) Sai
       2. [img:1]  (   ) Đúng   (   ) Sai
       3. [img:2]  (   ) Đúng   (   ) Sai
       ...
       Hoặc dạng câu hỏi trắc nghiệm có phương án A, B, C, D rõ ràng.
     + Nếu có nhiều mục ngắn, có thể dùng 2 cột (\\begin{multicols}{2}...\\end{multicols}) để tiết kiệm tối đa diện tích giấy thi.
   - BẢO TOÀN 100% NỘI DUNG VÀ HÌNH ẢNH:
     + Giữ nguyên đầy đủ tất cả các thẻ [img:X] tương ứng với từng câu, tuyệt đối không làm mất bất kỳ ảnh nào!
     + Giữ nguyên toàn bộ văn bản yêu cầu của đề bài, câu hỏi, điểm số.
   - CHUẨN HÓA THỂ THỨC TIẾNG VIỆT & LATEX:
     + Sửa triệt để lỗi vỡ dấu, tách dấu tiếng Việt.
     + Đưa các công thức toán về $...$.
3. Trả về định dạng JSON duy nhất (không có markdown backticks ngoài JSON):
{
  "refinedQuestionText": "Văn bản câu hỏi đã tối ưu cho đề thi trên giấy, đã loại bỏ hoàn toàn table, có đầy đủ các thẻ [img:X]...",
  "choiceLayout": "1_row" | "2_rows" | "4_rows" | "auto",
  "choices": [
    {"key": "A", "text": "Nội dung A nếu có trắc nghiệm"},
    {"key": "B", "text": "Nội dung B nếu có trắc nghiệm"}
  ],
  "explanation": "Đã loại bỏ bảng table và định dạng lại các mục câu hỏi gọn gàng, tiết kiệm giấy thi"
}`;

    const contentParts: any[] = [];
    const imageDescriptions: string[] = [];

    if (Array.isArray(images) && images.length > 0) {
      images.forEach((imgUri, idx) => {
        const isIllustration = !!imageSettings?.[idx]?.isIllustration;
        imageDescriptions.push(`- Ảnh [img:${idx}]: ${isIllustration ? 'HÌNH MINH HỌA' : 'CÔNG THỨC/HÌNH ẢNH'}. Giữ nguyên thẻ [img:${idx}] đúng mục tương ứng.`);

        if (typeof imgUri === 'string' && imgUri.startsWith('data:')) {
          const match = imgUri.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            contentParts.push({
              text: `[Dữ liệu hình ảnh [img:${idx}] trong câu hỏi]:`,
            });
          }
        }
      });
    }

    const promptText = `NỘI DUNG CÂU HỎI CẦN HIỆU CHỈNH:
Số câu: "${normalizedQuestionNumber || '1'}"
Môn học: "${subjectContext || 'Chung'}"
Nội dung hiện tại:
"""
${normalizedInputRaw}
"""
${imageDescriptions.length > 0 ? `\nDANH SÁCH ẢNH:\n${imageDescriptions.join('\n')}` : ''}

YÊU CẦU:
Tối ưu hóa lại cách trình bày câu hỏi cho đề thi in giấy A4 và LOẠI BỎ TOÀN BỘ CÁC BẢNG (TABLE). Giữ nguyên vẹn tất cả thẻ [img:X] và nội dung đề bài!`;

    contentParts.push({ text: promptText });

    let responseText = "";
    const candidateModels = GEMINI_MODELS;
    let lastError: any = null;

    for (const modelName of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: contentParts,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        });
        responseText = response.text || "{}";
        if (responseText && responseText !== "{}") break;
      } catch (err: any) {
        console.warn(`Model ${modelName} failed for refine layout:`, err?.message);
        lastError = err;
        await new Promise((r) => setTimeout(r, 600));
      }
    }

    if (!responseText || responseText === "{}") {
      throw lastError || new Error("Không nhận được dữ liệu hợp lệ từ AI.");
    }

    const safeParseLatexJson = (raw: string): any => {
      let cleaned = raw.replace(/```(?:json)?/gi, "").trim();
      try {
        return JSON.parse(cleaned);
      } catch {
        const sanitized = cleaned.replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, "\\\\");
        return JSON.parse(sanitized);
      }
    };

    const parsedData = safeParseLatexJson(responseText);

    let refinedText = parsedData.refinedQuestionText || normalizedInputRaw;
    refinedText = normalizeVietnameseText(refinedText);

    // Safeguard: Ensure no table tag remains
    refinedText = refinedText
      .replace(/\\begin\{tabular\}(?:\[[^\]]*?\])?\{[^}]*?\}/gi, '')
      .replace(/\\end\{tabular\}/gi, '')
      .replace(/\\hline/g, '')
      .replace(/<\/?table[^>]*>/gi, '')
      .replace(/<\/?tr[^>]*>/gi, '\n')
      .replace(/<\/?t[hd][^>]*>/gi, ' ');

    res.json({
      success: true,
      result: {
        refinedQuestionText: refinedText.trim(),
        choiceLayout: parsedData.choiceLayout,
        choices: parsedData.choices,
        explanation: parsedData.explanation || "Đã tối ưu hóa trình bày câu hỏi cho đề thi trên giấy và loại bỏ bảng table.",
      },
    });
  } catch (error: any) {
    console.error("Lỗi khi AI hiệu chỉnh bố cục câu hỏi:", error);
    res.status(500).json({
      error: error.message || "Không thể hiệu chỉnh câu hỏi qua AI.",
    });
  }
});

// =========================================================================
// AI EXAM IMPORT PIPELINE (3 Stages via Gemini Interactions API)
// =========================================================================

type QuestionFormatType = 'Trắc nghiệm' | 'Đúng/Sai' | 'Trả lời ngắn' | 'Tự luận';
type CognitiveLevelType = 'NB' | 'TH' | 'VD' | 'VDC';

const VALID_QUESTION_FORMATS = new Set<QuestionFormatType>([
  'Trắc nghiệm',
  'Đúng/Sai',
  'Trả lời ngắn',
  'Tự luận',
]);

const VALID_LEVELS = new Set<CognitiveLevelType>(['NB', 'TH', 'VD', 'VDC']);

function normalizeQuestionFormat(val: any): QuestionFormatType {
  const s = String(val || '').trim().toLowerCase();
  if (s.includes('đúng') || s.includes('sai') || s.includes('true/false')) return 'Đúng/Sai';
  if (s.includes('trả lời ngắn') || s.includes('điền') || s.includes('short')) return 'Trả lời ngắn';
  if (s.includes('tự luận') || s.includes('essay') || s.includes('làm văn') || s.includes('giải bài')) return 'Tự luận';
  if (VALID_QUESTION_FORMATS.has(val as QuestionFormatType)) return val as QuestionFormatType;
  return 'Trắc nghiệm';
}

function normalizeCognitiveLevel(val: any): CognitiveLevelType {
  const s = String(val || '').trim().toUpperCase();
  if (VALID_LEVELS.has(s as CognitiveLevelType)) return s as CognitiveLevelType;
  if (s.includes('CAO')) return 'VDC';
  if (s.includes('VẬN DỤNG') || s.includes('VAN DUNG')) return 'VD';
  if (s.includes('THÔNG HIỂU') || s.includes('THONG HIEU') || s.includes('HIỂU')) return 'TH';
  return 'NB';
}

function extractHttpStatusAndMessage(err: any): { status: number; message: string } {
  const rawMsg = String(err?.message || err || 'Lỗi không xác định từ AI.');
  const statusFromErr = Number(err?.status || err?.statusCode || err?.code);

  if (rawMsg.includes('GEMINI_API_KEY is not configured')) {
    return {
      status: 500,
      message:
        'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng báo bộ phận CNTT.',
    };
  }
  if (
    statusFromErr === 429 ||
    /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(rawMsg)
  ) {
    return {
      status: 429,
      message:
        'Vượt quá giới hạn gọi AI (429 / Quota). Vui lòng đợi ít giây rồi thử lại.',
    };
  }
  if (
    statusFromErr === 403 ||
    /403|PERMISSION_DENIED|API_KEY_INVALID|invalid api key/i.test(rawMsg)
  ) {
    return {
      status: 403,
      message:
        'Khóa API Gemini không hợp lệ hoặc bị từ chối quyền truy cập. Vui lòng báo bộ phận CNTT.',
    };
  }
  if (statusFromErr === 400 || /INVALID_ARGUMENT/i.test(rawMsg)) {
    return {
      status: 400,
      message: `Dữ liệu gửi tới AI không hợp lệ: ${rawMsg}`,
    };
  }
  return {
    status: statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 500,
    message: rawMsg,
  };
}

function safeParseStructuredJson<T = any>(rawText: string): T {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new Error('AI trả về nội dung rỗng.');
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const startIdx = cleaned.indexOf('{');
    const endIdx = cleaned.lastIndexOf('}');
    if (startIdx >= 0 && endIdx > startIdx) {
      const slice = cleaned.slice(startIdx, endIdx + 1);
      try {
        return JSON.parse(slice) as T;
      } catch {
        const sanitized = slice.replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\');
        return JSON.parse(sanitized) as T;
      }
    }
    throw new Error('Không thể đọc dữ liệu JSON từ phản hồi của AI.');
  }
}

async function runGeminiStructured<T>(params: {
  systemInstruction: string;
  input: any;
  schema: Record<string, any>;
  thinkingLevel?: 'low' | 'medium' | 'high';
}): Promise<T> {
  const ai = getGeminiClient();
  const maxRetries = 2;
  let lastError: any;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const interaction = await (ai.interactions.create as any)({
        // Lần thử cuối chuyển sang mô hình dự phòng
        model: attempt === maxRetries ? GEMINI_MODELS[GEMINI_MODELS.length - 1] : GEMINI_MODELS[0],
        system_instruction: params.systemInstruction,
        input: params.input,
        store: false,
        generation_config: {
          thinking_level: params.thinkingLevel || 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
      });

      const outputText =
        typeof interaction?.output_text === 'string'
          ? interaction.output_text
          : '';
      return safeParseStructuredJson<T>(outputText);
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || err?.statusCode || err?.code || 0);
      const isTransient =
        status === 429 ||
        status >= 500 ||
        /timeout|ECONNRESET|fetch failed|overloaded|unavailable/i.test(
          String(err?.message || '')
        );
      if (attempt < maxRetries && isTransient) {
        const delayMs = 800 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

// Helper to normalize predicted scores so they sum strictly to scoreScale (10 or 100)
function normalizeScoresToScale(
  rawEntries: Array<{ id: string; score: number }>,
  scoreScale: 10 | 100
): Array<{ id: string; score: number }> {
  if (rawEntries.length === 0) return [];

  const sanitized = rawEntries.map((e) => ({
    id: e.id,
    score: Number.isFinite(e.score) && e.score >= 0 ? e.score : 0,
  }));

  const currentSum = sanitized.reduce((s, e) => s + e.score, 0);

  let scaled = sanitized;
  if (currentSum <= 0) {
    // Even fallback only when AI returned all zeros
    const even = scoreScale / sanitized.length;
    scaled = sanitized.map((e) => ({ id: e.id, score: even }));
  } else if (Math.abs(currentSum - scoreScale) > 0.001) {
    const ratio = scoreScale / currentSum;
    scaled = sanitized.map((e) => ({ id: e.id, score: e.score * ratio }));
  }

  // Round to neat increments: 0.05 (or 0.01) for scale 10; 0.5 (or 0.1) for scale 100
  const roundTo = (v: number, decimals: number) => {
    const factor = Math.pow(10, decimals);
    return Math.round(v * factor) / factor;
  };

  const decimals = scoreScale === 100 ? 1 : 2;
  const rounded = scaled.map((e) => ({
    id: e.id,
    score: Math.max(0, roundTo(e.score, decimals)),
  }));

  const roundedSum = roundTo(
    rounded.reduce((s, e) => s + e.score, 0),
    decimals
  );
  const diff = roundTo(scoreScale - roundedSum, decimals);

  if (Math.abs(diff) > 0 && rounded.length > 0) {
    // Adjust the item with the largest score so percentage distortion is smallest
    let targetIdx = rounded.length - 1;
    let maxScore = -1;
    for (let i = 0; i < rounded.length; i++) {
      if (rounded[i].score >= maxScore) {
        maxScore = rounded[i].score;
        targetIdx = i;
      }
    }
    const adjusted = roundTo(rounded[targetIdx].score + diff, decimals);
    if (adjusted >= 0) {
      rounded[targetIdx].score = adjusted;
    }
  }

  return rounded;
}

// Rule-based fallback splitter for dense MathType/LaTeX exams if AI returns empty or times out
function fallbackSplitExamStructure(rawText: string) {
  const lines = normalizeVietnameseText(rawText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sectionRe =
    /^(?:PHẦN\s+[IVX\d]+[.:]?|[IVX]+[.)]\s*(?:PHẦN|PHÂN\s*MÔN|TRẮC\s*NGHIỆM|TỰ\s*LUẬN|ĐỌC\s*HIỂU|LÀM\s*VĂN)|\d+[.)]\s*(?:Phần\s+)?(?:Trắc\s*nghiệm|Tự\s*luận|Đúng\s*\/?\s*Sai|Trả\s*lời\s*ngắn))/i;
  const questionRe = /^(?:Câu|Bài|Question)\s+(\d+)\s*([.:)\-–]?)\s*(.*)$/i;
  const adminRe = /^(?:Họ\s+và\s+tên|Số\s+báo\s+danh|SBD|Thí\s+sinh\s+không|Giám\s+thị|-*\s*HẾT\s*-*)/i;
  const scoreRe = /\(\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:điểm|đ|pts?)\s*\)/i;

  const items: any[] = [];
  let currentItem: any = null;
  let currentFormat: 'Trắc nghiệm' | 'Đúng/Sai' | 'Trả lời ngắn' | 'Tự luận' = 'Trắc nghiệm';

  const flush = () => {
    if (currentItem && currentItem.text.trim()) {
      const txt = currentItem.text.trim();
      if (currentItem.kind === 'question') {
        const hasABCD = /(?:^|\s)A\.\s+[\s\S]*?(?:^|\s)B\.\s+/m.test(txt);
        const hasTF = /(?:^|\s)a\)\s+[\s\S]*?(?:^|\s)b\)\s+/m.test(txt);
        if (hasABCD) currentItem.questionFormat = 'Trắc nghiệm';
        else if (hasTF && currentFormat === 'Đúng/Sai') currentItem.questionFormat = 'Đúng/Sai';
        else currentItem.questionFormat = currentFormat;
        const sm = txt.match(scoreRe);
        if (sm) {
          const val = parseFloat(sm[1].replace(',', '.'));
          if (Number.isFinite(val) && val > 0) currentItem.explicitScore = val;
        }
      }
      items.push(currentItem);
    }
    currentItem = null;
  };

  for (const line of lines) {
    if (adminRe.test(line)) continue;
    if (sectionRe.test(line) && line.length < 140) {
      flush();
      if (/tự\s*luận/i.test(line)) currentFormat = 'Tự luận';
      else if (/đúng\s*\/?\s*sai/i.test(line)) currentFormat = 'Đúng/Sai';
      else if (/trả\s*lời\s*ngắn/i.test(line)) currentFormat = 'Trả lời ngắn';
      else if (/trắc\s*nghiệm/i.test(line)) currentFormat = 'Trắc nghiệm';
      items.push({
        kind: 'section',
        label: '',
        text: line,
        questionFormat: currentFormat,
        explicitScore: null,
      });
      continue;
    }

    const qMatch = line.match(questionRe);
    if (qMatch) {
      flush();
      currentItem = {
        kind: 'question',
        label: `Câu ${qMatch[1]}`,
        text: line,
        questionFormat: currentFormat,
        explicitScore: null,
      };
      continue;
    }

    if (currentItem) {
      currentItem.text += '\n' + line;
    }
  }
  flush();

  return {
    header: {
      schoolName: '',
      examTitle: '',
      subjectAndGrade: '',
      duration: '',
      durationNote: '',
      examCode: '',
    },
    detectedScoreScale: 10,
    items,
  };
}

// Batch OCR MathType / equation images into clean inline LaTeX before Stage 1 structure analysis
app.post('/api/import-exam/ocr-formulas', async (req: Request, res: Response) => {
  try {
    const { images } = req.body || {};
    if (!Array.isArray(images) || images.length === 0) {
      return res.json({ success: true, results: [] });
    }

    const batch = images.slice(0, 18);
    const inputParts: any[] = [
      {
        type: 'text',
        text: `Bạn nhận được ${batch.length} ảnh trích từ đề thi Word/MathType Việt Nam. Hãy nhận diện từng ảnh theo đúng thứ tự ID [F0], [F1], ... và chuyển mỗi CÔNG THỨC / BIỂU THỨC / SỐ / ĐƠN VỊ thành mã LaTeX chuẩn (KHÔNG bọc dấu $ ở ngoài trường "latex"). Nếu ảnh là HÌNH VẼ MINH HỌA (bàn cờ, đồ thị, tam giác, bản đồ, hình ảnh thực tế, bảng biểu phức tạp) thì đặt isIllustration = true và latex = "".`,
      },
    ];

    const validIds: string[] = [];
    for (let i = 0; i < batch.length; i++) {
      const entry = batch[i];
      const id = String(entry?.id ?? i);
      const dataUrl = String(entry?.dataUrl || '');
      if (!dataUrl.startsWith('data:image/')) continue;

      const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.\-]+);base64,(.+)$/);
      if (!mimeMatch) continue;

      const mime = mimeMatch[1].toLowerCase();
      const base64Data = mimeMatch[2];
      validIds.push(id);

      if (mime.includes('svg')) {
        try {
          const svgStr = Buffer.from(base64Data, 'base64').toString('utf-8');
          const txt = Array.from(svgStr.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi))
            .map((m) => m[1].replace(/<[^>]+>/g, '').trim())
            .filter(Boolean)
            .join(' ');
          inputParts.push({
            type: 'text',
            text: `ID="${id}" (dữ liệu SVG vector${txt ? `, chữ trích: "${txt}"` : ''}): ${svgStr.slice(0, 3000)}`,
          });
        } catch {
          inputParts.push({ type: 'text', text: `ID="${id}" (SVG không đọc được)` });
        }
      } else {
        const supportedMime =
          mime === 'image/jpg' ? 'image/jpeg' : mime;
        inputParts.push({ type: 'text', text: `ID="${id}":` });
        inputParts.push({
          type: 'image',
          mime_type: supportedMime,
          data: base64Data,
        });
      }
    }

    if (validIds.length === 0) {
      return res.json({ success: true, results: [] });
    }

    const systemInstruction = `Bạn là chuyên gia nhận diện công thức MathType sang LaTeX cho đề thi Toán, Vật lý, Hóa học Việt Nam.
QUY TẮC:
1. Trả về đúng từng phần tử với "id" khớp chính xác ID đầu vào.
2. Nếu ảnh là công thức, số, biến, phân số, căn thức, lũy thừa, đơn vị (ví dụ: 2025, -156+x, x=-26, \\frac{1}{2025}, 12\\text{ m}, 131\\text{ m}^2, 100\\,000\\text{ đồng/m}^2, 85\\cdot(-51)+34\\cdot(-51)-19\\cdot(-51), 3x+20=5, E1):
   - "isIllustration": false
   - "latex": biểu thức LaTeX sạch, KHÔNG bao gồm dấu $ hoặc $$.
3. Nếu ảnh là HÌNH MINH HỌA (bàn cờ vua, sơ đồ, biểu đồ, hình học phẳng/không gian, bản đồ, tranh vẽ, bảng số liệu lớn):
   - "isIllustration": true
   - "latex": ""
4. Tuyệt đối không bịa thêm ký tự không có trong ảnh. Giữ dấu thập phân kiểu Việt Nam (dấu phẩy nếu ảnh dùng dấu phẩy).`;

    const schema = {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              isIllustration: { type: 'boolean' },
              latex: { type: 'string' },
            },
            required: ['id', 'isIllustration', 'latex'],
          },
        },
      },
      required: ['results'],
    };

    const parsed = await runGeminiStructured<any>({
      systemInstruction,
      input: inputParts,
      schema,
      thinkingLevel: 'low',
    });

    const rawList = Array.isArray(parsed?.results) ? parsed.results : [];
    const results = rawList
      .map((r: any) => {
        const id = String(r?.id || '').trim();
        const isIllustration = Boolean(r?.isIllustration);
        const latex = String(r?.latex || '')
          .trim()
          .replace(/^\$+|\$+$/g, '')
          .trim();
        return {
          id,
          isIllustration: isIllustration || !latex,
          latex: isIllustration ? '' : latex,
        };
      })
      .filter((r: { id: string }) => r.id.length > 0);

    res.json({ success: true, results });
  } catch (err: any) {
    console.error('Lỗi AI OCR công thức MathType:', err);
    const mapped = extractHttpStatusAndMessage(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Stage 1: Detect exam structure (header, sections, clusters, questions, question formats)
app.post('/api/import-exam/structure', async (req: Request, res: Response) => {
  try {
    const { examText, fileBase64, fileMimeType, fileName } = req.body || {};

    const cleanText = typeof examText === 'string' ? normalizeVietnameseText(examText).trim() : '';
    const hasPdf =
      typeof fileBase64 === 'string' &&
      fileBase64.length > 20 &&
      typeof fileMimeType === 'string' &&
      fileMimeType.includes('pdf');

    if (!cleanText && !hasPdf) {
      return res.status(400).json({
        error: 'Vui lòng tải lên tệp đề thi (.docx, .pdf, .txt) hoặc dán nội dung đề.',
      });
    }

    const systemInstruction = `Bạn là chuyên gia phân tích cấu trúc đề kiểm tra Việt Nam (theo chuẩn Bộ GD&ĐT).
Nhiệm vụ (BƯỚC 1): Đọc toàn bộ đề thi được cung cấp và trích xuất CHÍNH XÁC cấu trúc đề theo đúng thứ tự xuất hiện:
1. Thông tin tiêu đề đề (header): tên trường (schoolName), tiêu đề kỳ thi (examTitle), môn & lớp (subjectAndGrade), thời gian làm bài (duration, ví dụ "90 phút" hoặc "45 phút"), ghi chú thời gian (durationNote), mã đề (examCode). Nếu không có trường nào thì để chuỗi rỗng "".
2. Thang điểm dự đoán (detectedScoreScale): trả về 100 nếu đề thi dùng thang điểm 100 (tổng điểm ghi 100 điểm hoặc điểm từng câu lớn cộng lại ~100), ngược lại trả về 10.
3. Danh sách các phần tử theo đúng thứ tự trong đề (items), mỗi phần tử có kind thuộc {"section", "cluster", "question"}:
   - "section": TIÊU ĐỀ PHẦN hoặc TIÊU ĐỀ MỤC CON của đề thi (ví dụ: "PHẦN I. CÂU TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN (3,0 điểm)", "I. PHÂN MÔN LỊCH SỬ (6,0 điểm)", "1. Trắc nghiệm (2,0 điểm)", "2. Tự luận (4,0 điểm)", "II. PHẦN TỰ LUẬN (6,0 điểm)", "A. ĐỌC HIỂU", "B. LÀM VĂN").
     * TUYỆT ĐỐI KHÔNG ĐƯỢC GỘP hai dòng tiêu đề (phần lớn và mục con) thành một dòng nối bằng dấu "-"! Ví dụ nếu trong đề gốc có dòng "I. PHÂN MÔN LỊCH SỬ (6,0 điểm)" và dòng bên dưới là "1. Trắc nghiệm (2,0 điểm)", thì PHẢI trả về HAI phần tử "section" RIÊNG BIỆT theo đúng thứ tự trên dưới như trong đề gốc.
     * Mọi dòng tiêu đề mục con như "1. Trắc nghiệm (2,0 điểm)", "2. Tự luận (4,0 điểm)", "1. Phần trắc nghiệm (1,0 điểm)", "2. Phần tự luận (3,0 điểm)" BẮT BUỘC là kind = "section", TUYỆT ĐỐI KHÔNG xếp vào "cluster".
     * Giữ nguyên thông tin điểm của phần/mục nếu có trong tiêu đề.
   - "cluster": CHỈ dùng cho CÂU HỎI CHÙM / NGỮ LIỆU DÙNG CHUNG (đoạn văn đọc hiểu, bài thơ, tình huống thí nghiệm, bảng số liệu, biểu đồ kèm chỉ dẫn như "Đọc đoạn trích sau và trả lời các câu hỏi từ 1 đến 4:", "Dựa vào thông tin dưới đây để trả lời các câu 5, 6:"). Không coi đây là câu hỏi tính điểm và không dùng cho tiêu đề mục con.
   - "question": MỖI CÂU HỎI RIÊNG BIỆT ("Câu 1", "Câu 2", "Bài 1", "Question 1"...).
     * Đối với câu Đúng/Sai gồm 4 ý a), b), c), d): giữ nguyên là MỘT phần tử question duy nhất với questionFormat = "Đúng/Sai".
     * Đối với câu Tự luận có các ý con a), b), c): giữ nguyên là MỘT phần tử question duy nhất với questionFormat = "Tự luận" (trừ khi đề đánh số "Câu 1", "Câu 2" riêng biệt).
     * Đối với câu có 4 phương án A, B, C, D: questionFormat = "Trắc nghiệm".
     * Đối với câu điền đáp số/kết quả ngắn (không có A, B, C, D và không phải tự luận trình bày): questionFormat = "Trả lời ngắn".
     * QUY TẮC BẮT BUỘC VỀ BẢNG BIỂU, CÔNG THỨC TOÁN & HÌNH ẢNH:
       - Công thức toán, lý, hóa trong PDF hoặc còn ở dạng chữ thường: viết thành LaTeX đặt trong $...$ (phân số \\frac{}{}, căn \\sqrt{}, vectơ \\vec{}...). Mọi chỉ số trên và chỉ số dưới cũng viết như công thức: x² -> $x^{2}$, H₂SO₄ -> $\\mathrm{H_{2}SO_{4}}$, cm³ -> $\\mathrm{cm^{3}}$, u₁ -> $u_{1}$.
       - Nếu đề gốc có công thức LaTeX $...$ hoặc $$...$$ (đã chuyển đổi từ MathType): BẮT BUỘC GIỮ NGUYÊN CHÍNH XÁC từng ký tự công thức đó ngay trong "text" đúng vị trí (không xóa, không bỏ dấu $, không tự sửa số liệu).
       - Nếu đề gốc có BẢNG SỐ LIỆU / BẢNG BIỂU (dạng \\begin{tabular}...\\end{tabular}, <table>...</table> hoặc bảng trong PDF): BẮT BUỘC GIỮ NGUYÊN cấu trúc bảng dạng \\begin{tabular}{|c|c|...}\\n\\hline\\nCột 1 & Cột 2 \\\\\\n\\hline\\nGiá trị 1 & Giá trị 2 \\\\\\n\\hline\\n\\end{tabular} ngay trong "text" đúng vị trí! TUYỆT ĐỐI KHÔNG được tóm tắt hay chuyển bảng thành câu văn dạng dấu ":" và ";" (ví dụ KHÔNG viết "EU: 15276; Hoa Kỳ: 20937")!
       - Nếu đề gốc có thẻ hình ảnh [img:0], [img:1], ...: BẮT BUỘC GIỮ NGUYÊN chính xác các thẻ [img:X] đó ngay đúng vị trí trong "text" (không xóa, không đổi số X).
     * Giữ ĐẦY ĐỦ nội dung câu hỏi trong "text" (bao gồm bảng biểu, thẻ [img:X], công thức $...$, các ý a/b/c/d và phương án A/B/C/D; tối đa ~4000 ký tự mỗi câu nếu câu có bảng dài).
     * "label": nhãn ngắn như "Câu 1", "Câu 2", "Bài 1" cho question; để "" cho section/cluster.
     * "explicitScore": nếu đề ghi rõ điểm số của riêng câu hỏi này (vd "(0,25 điểm)", "(2,0đ)", "(1,5 pts)"), trả về số thực dương (dùng dấu chấm, vd 0.25, 2.0, 1.5). Nếu không ghi rõ điểm riêng thì để null.
QUY TẮC QUAN TRỌNG:
- Phải nhận diện ĐẦY ĐỦ tất cả câu hỏi trong đề, KHÔNG bỏ sót câu cuối và KHÔNG tự bịa thêm câu hỏi không có trong đề.
- Giữ nguyên thứ tự và phân cấp từng dòng tiêu đề đúng như file gốc (không gộp dòng tiêu đề mục con vào tiêu đề phần lớn).
- Bỏ qua các dòng hành chính như "Họ và tên thí sinh...", "SBD...", "HẾT", "Giám thị không giải thích gì thêm".
- Trả về đúng JSON schema.`;

    const inputParts: any[] = [];
    if (hasPdf) {
      inputParts.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: fileBase64,
      });
    }
    const textPrompt = cleanText
      ? `Hãy phân tích cấu trúc đề thi sau${fileName ? ` (tệp: ${fileName})` : ''}:\n\n${cleanText.slice(0, 120000)}`
      : `Hãy phân tích cấu trúc đề thi trong tệp PDF đính kèm${fileName ? ` (${fileName})` : ''}.`;
    inputParts.push({ type: 'text', text: textPrompt });

    const schema = {
      type: 'object',
      properties: {
        header: {
          type: 'object',
          properties: {
            schoolName: { type: 'string' },
            examTitle: { type: 'string' },
            subjectAndGrade: { type: 'string' },
            duration: { type: 'string' },
            durationNote: { type: 'string' },
            examCode: { type: 'string' },
          },
          required: [
            'schoolName',
            'examTitle',
            'subjectAndGrade',
            'duration',
            'durationNote',
            'examCode',
          ],
        },
        detectedScoreScale: {
          type: 'integer',
          enum: [10, 100],
        },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['section', 'cluster', 'question'],
              },
              label: { type: 'string' },
              text: { type: 'string' },
              questionFormat: {
                type: 'string',
                enum: ['Trắc nghiệm', 'Đúng/Sai', 'Trả lời ngắn', 'Tự luận'],
              },
              explicitScore: {
                type: ['number', 'null'],
              },
            },
            required: ['kind', 'label', 'text', 'questionFormat', 'explicitScore'],
          },
        },
      },
      required: ['header', 'detectedScoreScale', 'items'],
    };

    let parsed: any = null;
    let usedFallback = false;
    try {
      parsed = await runGeminiStructured<any>({
        systemInstruction,
        input: inputParts,
        schema,
        thinkingLevel: 'medium',
      });
    } catch (aiErr) {
      if (!cleanText) {
        throw aiErr;
      }
      console.warn('AI Bước 1 lỗi trên đề dài/nhiều công thức, chuyển sang bộ tách dự phòng:', aiErr);
      usedFallback = true;
      parsed = fallbackSplitExamStructure(cleanText);
    }

    let rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    if (rawItems.length === 0 && cleanText) {
      usedFallback = true;
      parsed = fallbackSplitExamStructure(cleanText);
      rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    }

    const subSectionHeaderRegex =
      /^(?:\d+(?:\.\d+)*[.)]\s*)(?:Phần\s+)?(?:Trắc\s*nghiệm|Tự\s*luận|Đúng\s*\/?\s*Sai|Trả\s*lời\s*ngắn|Đọc\s*hiểu|Làm\s*văn|Câu\s*hỏi\s*trắc\s*nghiệm|Câu\s*hỏi\s*tự\s*luận)/i;
    const mergedSectionRegex =
      /^((?:PHẦN\s+[IVX\d]+|[IVX]+[.)])\s*[^–\-]+?)\s*[-–]\s*(\d+(?:\.\d+)*[.)]\s*(?:Phần\s+)?(?:Trắc\s*nghiệm|Tự\s*luận|Đúng\s*\/?\s*Sai|Trả\s*lời\s*ngắn|Đọc\s*hiểu|Làm\s*văn).*)$/i;

    const items: any[] = [];
    for (const item of rawItems) {
      let kind: 'section' | 'cluster' | 'question' =
        item?.kind === 'section' || item?.kind === 'cluster'
          ? item.kind
          : 'question';
      const text = normalizeVietnameseText(String(item?.text || '')).trim();
      const label = normalizeVietnameseText(String(item?.label || '')).trim();
      if (!text) continue;

      // Reclassify mistakenly tagged sub-section headers (e.g. "2. Tự luận (4,0 điểm)") as section
      if (kind === 'cluster' && subSectionHeaderRegex.test(text) && text.length < 120) {
        kind = 'section';
      }

      // Split mistakenly merged parent + sub-section headers onto separate lines as in the original exam
      if (kind === 'section') {
        const mergedMatch = text.match(mergedSectionRegex);
        if (mergedMatch) {
          const parentPart = mergedMatch[1].trim();
          const subPart = mergedMatch[2].trim();
          items.push({
            kind: 'section',
            label: '',
            text: parentPart,
            questionFormat: 'Trắc nghiệm',
            explicitScore: null,
          });
          items.push({
            kind: 'section',
            label: '',
            text: subPart,
            questionFormat: 'Trắc nghiệm',
            explicitScore: null,
          });
          continue;
        }
      }

      const explicitScore =
        typeof item?.explicitScore === 'number' &&
        Number.isFinite(item.explicitScore) &&
        item.explicitScore > 0
          ? item.explicitScore
          : null;

      items.push({
        kind,
        label: kind === 'question' ? label : '',
        text,
        questionFormat: normalizeQuestionFormat(item?.questionFormat),
        explicitScore: kind === 'question' ? explicitScore : null,
      });
    }

    const detectedScoreScale: 10 | 100 =
      parsed?.detectedScoreScale === 100 ? 100 : 10;

    const header = {
      schoolName: normalizeVietnameseText(String(parsed?.header?.schoolName || '')).trim(),
      examTitle: normalizeVietnameseText(String(parsed?.header?.examTitle || '')).trim(),
      subjectAndGrade: normalizeVietnameseText(
        String(parsed?.header?.subjectAndGrade || '')
      ).trim(),
      duration: normalizeVietnameseText(String(parsed?.header?.duration || '')).trim(),
      durationNote: normalizeVietnameseText(
        String(parsed?.header?.durationNote || '')
      ).trim(),
      examCode: normalizeVietnameseText(String(parsed?.header?.examCode || '')).trim(),
    };

    const sectionCount = items.filter((i: any) => i.kind === 'section').length;
    const clusterCount = items.filter((i: any) => i.kind === 'cluster').length;
    const questionCount = items.filter((i: any) => i.kind === 'question').length;

    if (questionCount === 0) {
      return res.status(400).json({
        error:
          'Không phát hiện được câu hỏi nào trong đề thi. Vui lòng kiểm tra lại nội dung tệp tải lên.',
      });
    }

    res.json({
      success: true,
      header,
      detectedScoreScale,
      summary: { sectionCount, clusterCount, questionCount, usedFallback },
      items,
    });
  } catch (err: any) {
    console.error('Lỗi AI Bước 1 (Nhận diện cấu trúc đề):', err);
    const mapped = extractHttpStatusAndMessage(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Stage 2: Predict topic, item type, assessment objective, cognitive level, and grade
app.post('/api/import-exam/predict-matrix', async (req: Request, res: Response) => {
  try {
    const { subjectAndGrade, examTitle, items } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'Danh sách câu hỏi rỗng, không thể dự đoán ma trận.',
      });
    }

    const systemInstruction = `Bạn là chuyên gia xây dựng ma trận đề kiểm tra theo Chương trình GDPT 2018 (Bộ GD&ĐT Việt Nam).
Nhiệm vụ (BƯỚC 2): Với MỖI câu hỏi được gửi vào (có mã "id"), hãy dự đoán chính xác thông tin đặc tả ma trận:
- "id": giữ NGUYÊN CHÍNH XÁC id đầu vào.
- "topic": Tên chuyên đề hoặc bài học theo SGK GDPT 2018 (ngắn gọn, rõ ràng, ví dụ: "Góc lượng giác", "Cấp số cộng", "Đo chiều dài", "Đọc hiểu truyện ngắn", "Tế bào - Đơn vị cơ bản của sự sống"). Các câu cùng chuyên đề phải dùng tên thống nhất y hệt nhau để bảng thống kê gom nhóm chuẩn!
- "itemTypeDescription": Dạng bài tập / kỹ năng cụ thể (ngắn gọn 3-8 từ, ví dụ: "Nhận biết khái niệm", "Tính toán áp dụng công thức", "Phân tích biểu đồ", "Bài toán thực tế", "Nghị luận văn học").
- "assessmentObjective": Nội dung yêu cầu cần đạt theo chuẩn Bộ GD&ĐT (1 câu súc tích bắt đầu bằng động từ hành động như: "Nhận biết được...", "Giải thích được...", "Vận dụng được...", "Phân tích được...").
- "level": Mức độ nhận thức, CHỈ chọn 1 trong 4 giá trị:
  * "NB": Nhận biết (nhớ lại, nhận diện trực tiếp khái niệm/công thức/chi tiết).
  * "TH": Thông hiểu (giải thích, chuyển đổi, tính toán cơ bản 1 bước, rút ý nghĩa).
  * "VD": Vận dụng (áp dụng kiến thức giải quyết tình huống/bài toán nhiều bước, phân tích).
  * "VDC": Vận dụng cao (bài toán tổng hợp khó, sáng tạo, tối ưu, chứng minh, đánh giá sâu).
- "grade": Khối lớp dạng số (ví dụ "6", "7", "8", "9", "10", "11", "12"). Suy luận từ môn/lớp của đề hoặc kiến thức từng câu.
Trả về đúng JSON schema, đầy đủ tất cả id được cung cấp.`;

    const schema = {
      type: 'object',
      properties: {
        predictions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              topic: { type: 'string' },
              itemTypeDescription: { type: 'string' },
              assessmentObjective: { type: 'string' },
              level: { type: 'string', enum: ['NB', 'TH', 'VD', 'VDC'] },
              grade: { type: 'string' },
            },
            required: [
              'id',
              'topic',
              'itemTypeDescription',
              'assessmentObjective',
              'level',
              'grade',
            ],
          },
        },
      },
      required: ['predictions'],
    };

    const chunkSize = 25;
    const allPredictions: Array<{
      id: string;
      topic: string;
      itemTypeDescription: string;
      assessmentObjective: string;
      level: CognitiveLevelType;
      grade: string;
    }> = [];
    const knownTopics: string[] = [];

    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize).map((q: any) => ({
        id: String(q.id || ''),
        number: String(q.number || ''),
        sectionTitle: String(q.sectionTitle || ''),
        clusterText: q.clusterText ? String(q.clusterText).slice(0, 350) : '',
        questionFormat: String(q.questionFormat || 'Trắc nghiệm'),
        text: String(q.text || '').slice(0, 700),
      }));

      const contextText = [
        subjectAndGrade ? `Môn/Lớp: ${subjectAndGrade}` : '',
        examTitle ? `Kỳ thi: ${examTitle}` : '',
        knownTopics.length > 0
          ? `Các chuyên đề đã đặt tên ở các câu trước (ưu tiên dùng lại tên giống hệt nếu cùng nội dung): ${knownTopics.slice(0, 30).join('; ')}`
          : '',
        `Hãy dự đoán ma trận cho ${chunk.length} câu hỏi sau:\n${JSON.stringify(chunk)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const parsed = await runGeminiStructured<any>({
        systemInstruction,
        input: contextText,
        schema,
        thinkingLevel: 'medium',
      });

      const preds = Array.isArray(parsed?.predictions) ? parsed.predictions : [];
      for (const p of preds) {
        const topic = normalizeVietnameseText(String(p?.topic || 'Chuyên đề chung')).trim();
        if (topic && !knownTopics.includes(topic)) {
          knownTopics.push(topic);
        }
        allPredictions.push({
          id: String(p?.id || ''),
          topic,
          itemTypeDescription: normalizeVietnameseText(
            String(p?.itemTypeDescription || '')
          ).trim(),
          assessmentObjective: normalizeVietnameseText(
            String(p?.assessmentObjective || '')
          ).trim(),
          level: normalizeCognitiveLevel(p?.level),
          grade: String(p?.grade || '').replace(/[^\d]/g, '') ||
            String(subjectAndGrade || '').match(/\d+/)?.[0] ||
            '10',
        });
      }
    }

    res.json({
      success: true,
      predictions: allPredictions,
    });
  } catch (err: any) {
    console.error('Lỗi AI Bước 2 (Dự đoán ma trận):', err);
    const mapped = extractHttpStatusAndMessage(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Stage 3: Predict scores for each question and normalize total to scale 10 or 100
app.post('/api/import-exam/predict-scores', async (req: Request, res: Response) => {
  try {
    const { scoreScale: rawScale, subjectAndGrade, items } = req.body || {};
    const scoreScale: 10 | 100 = Number(rawScale) === 100 ? 100 : 10;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'Danh sách câu hỏi rỗng, không thể dự đoán điểm số.',
      });
    }

    const compactItems = items.map((q: any) => ({
      id: String(q.id || ''),
      number: String(q.number || ''),
      sectionTitle: String(q.sectionTitle || ''),
      questionFormat: String(q.questionFormat || 'Trắc nghiệm'),
      level: String(q.level || 'NB'),
      explicitScore:
        typeof q.explicitScore === 'number' && Number.isFinite(q.explicitScore)
          ? q.explicitScore
          : null,
      textPreview: String(q.text || '').slice(0, 220),
    }));

    const systemInstruction = `Bạn là chuyên gia phân bổ điểm số đề kiểm tra Việt Nam (chuẩn Bộ GD&ĐT).
Nhiệm vụ (BƯỚC 3): Phân bổ điểm số ("score") cho TỪNG câu hỏi sao cho TỔNG ĐIỂM của tất cả câu hỏi BẰNG ĐÚNG ${scoreScale} điểm (thang điểm ${scoreScale}).
QUY TẮC BẮT BUỘC:
1. Nếu tiêu đề phần (sectionTitle) ghi rõ tổng điểm của phần đó (ví dụ "(3,0 điểm)", "(4,0 điểm)", "(30 điểm)"), thì tổng điểm các câu trong phần đó PHẢI ưu tiên bằng đúng tổng điểm của phần.
2. Nếu câu hỏi có "explicitScore" khác null và hợp lý với thang điểm ${scoreScale}, hãy giữ đúng điểm số đó (hoặc quy đổi tương ứng nếu đề ghi thang 10 mà người dùng chọn thang 100, hoặc ngược lại).
3. Với các câu không ghi rõ điểm, phân bổ hợp lý theo dạng câu hỏi và mức độ:
   - Thang điểm 10: ưu tiên các bước đẹp như 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0... (Trắc nghiệm thường 0.25 hoặc 0.5; Đúng/Sai thường 1.0; Trả lời ngắn thường 0.5; Tự luận thường 1.0 - 4.0 tuỳ mức độ NB/TH/VD/VDC).
   - Thang điểm 100: ưu tiên các số nguyên hoặc .5 đẹp (ví dụ 2, 2.5, 5, 10, 15, 20... tương ứng gấp 10 lần thang 10).
4. Tổng tất cả giá trị "score" PHẢI cộng lại bằng ĐÚNG ${scoreScale}.
5. Giữ nguyên chính xác "id" đầu vào, không bỏ sót bất kỳ câu nào.`;

    const schema = {
      type: 'object',
      properties: {
        scores: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              score: { type: 'number' },
            },
            required: ['id', 'score'],
          },
        },
        rationale: { type: 'string' },
      },
      required: ['scores', 'rationale'],
    };

    const parsed = await runGeminiStructured<any>({
      systemInstruction,
      input: [
        subjectAndGrade ? `Môn/Lớp: ${subjectAndGrade}` : '',
        `Thang điểm mục tiêu: ${scoreScale}`,
        `Số lượng câu hỏi: ${compactItems.length}`,
        `Danh sách câu hỏi:\n${JSON.stringify(compactItems)}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema,
      thinkingLevel: 'medium',
    });

    const aiMap = new Map<string, number>();
    if (Array.isArray(parsed?.scores)) {
      for (const entry of parsed.scores) {
        const id = String(entry?.id || '');
        const score = Number(entry?.score);
        if (id && Number.isFinite(score) && score >= 0) {
          aiMap.set(id, score);
        }
      }
    }

    const orderedRaw = compactItems.map((item) => ({
      id: item.id,
      score: aiMap.has(item.id)
        ? (aiMap.get(item.id) as number)
        : scoreScale / compactItems.length,
    }));

    const normalizedScores = normalizeScoresToScale(orderedRaw, scoreScale);
    const totalScore = Number(
      normalizedScores.reduce((sum, s) => sum + s.score, 0).toFixed(2)
    );

    res.json({
      success: true,
      scoreScale,
      totalScore,
      rationale: normalizeVietnameseText(String(parsed?.rationale || '')).trim(),
      scores: normalizedScores,
    });
  } catch (err: any) {
    console.error('Lỗi AI Bước 3 (Dự đoán điểm số):', err);
    const mapped = extractHttpStatusAndMessage(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Auto-fill correct answers for multiple-choice / Đúng-Sai / normalized objective questions via Gemini Interactions API
app.post('/api/auto-answer-questions', async (req: Request, res: Response) => {
  try {
    const { subjectAndGrade, items } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'Không có câu hỏi trắc nghiệm nào để tự động điền đáp án.',
      });
    }

    const systemInstruction = `Bạn là giáo viên chuyên môn giỏi tại Việt Nam (chuẩn chương trình GDPT 2018).
Nhiệm vụ: Giải và xác định CHÍNH XÁC đáp án đúng cho từng câu hỏi trắc nghiệm / Đúng-Sai được cung cấp.
QUY TẮC:
1. Giữ nguyên chính xác "id" đầu vào.
2. Nếu câu hỏi có danh sách "choices" (ví dụ [{key:"A", text:"..."}, {key:"B", text:"..."}, ...] hoặc [{key:"Đ", text:"Đúng"}, {key:"S", text:"Sai"}] hoặc A..G):
   - CHỈ ĐƯỢC chọn key nằm trong danh sách "choices" đó!
   - Với câu chọn một đáp án đúng: "selectionMode": "single", "correctAnswers": mảng 1 phần tử.
   - Với câu chọn nhiều đáp án đúng: "selectionMode": "multiple", "correctAnswers": mảng các key đúng.
3. Với câu trắc nghiệm tiêu chuẩn (không có "choices" kèm theo):
   - Một lựa chọn (A, B, C, D): "selectionMode": "single", "correctAnswers": ví dụ ["B"].
   - Nhiều lựa chọn: "selectionMode": "multiple", "correctAnswers": ví dụ ["A", "C"].
4. Với câu Đúng/Sai nhiều mệnh đề a), b), c), d):
   - "selectionMode": "multiple"
   - "correctAnswers": mảng các ký tự mệnh đề ĐÚNG viết thường (ví dụ ["a", "c"]). Nếu tất cả mệnh đề đều sai thì trả về [].
5. Đọc kỹ tiêu đề phần ("sectionTitle") và ngữ liệu câu hỏi chùm ("clusterText") nếu có trước khi chọn đáp án.
6. Nếu là câu nghe hiểu không có audio / không đủ thông tin để xác định chắc chắn (ví dụ ghép hình chỉ có chữ "Hình A"), có thể bỏ qua hoặc trả về [] cho correctAnswers thay vì đoán bừa vô căn cứ nếu không có dữ kiện.
7. Trả về đúng JSON schema.`;

    const schema = {
      type: 'object',
      properties: {
        answers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              selectionMode: {
                type: 'string',
                enum: ['single', 'multiple'],
              },
              correctAnswers: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['id', 'selectionMode', 'correctAnswers'],
          },
        },
      },
      required: ['answers'],
    };

    const chunkSize = 20;
    const allAnswers: Array<{
      id: string;
      selectionMode: 'single' | 'multiple';
      correctAnswers: string[];
    }> = [];

    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize).map((q: any) => ({
        id: String(q.id || ''),
        number: String(q.number || ''),
        questionFormat: String(q.questionFormat || 'Trắc nghiệm'),
        sectionTitle: q.sectionTitle ? String(q.sectionTitle).slice(0, 200) : '',
        clusterText: q.clusterText ? String(q.clusterText).slice(0, 700) : '',
        text: String(q.text || '').slice(0, 1200),
        choices: Array.isArray(q.choices)
          ? q.choices
              .map((c: any) => ({
                key: String(c?.key || '').trim(),
                text: String(c?.text || '').trim().slice(0, 200),
              }))
              .filter((c: { key: string; text: string }) => c.key.length > 0)
          : [],
      }));

      const prompt = [
        subjectAndGrade ? `Môn/Lớp: ${subjectAndGrade}` : '',
        `Hãy xác định đáp án đúng cho ${chunk.length} câu hỏi sau:\n${JSON.stringify(chunk)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const parsed = await runGeminiStructured<any>({
        systemInstruction,
        input: prompt,
        schema,
        thinkingLevel: 'medium',
      });

      const list = Array.isArray(parsed?.answers) ? parsed.answers : [];
      for (const a of list) {
        const id = String(a?.id || '');
        if (!id) continue;
        const srcItem = chunk.find((c) => c.id === id);
        const isTrueFalse =
          srcItem?.questionFormat === 'Đúng/Sai' &&
          (!srcItem.choices ||
            srcItem.choices.length === 0 ||
            srcItem.choices.every((c: { key: string }) => ['a', 'b', 'c', 'd'].includes(c.key)));
        const customKeys =
          srcItem && Array.isArray(srcItem.choices) && srcItem.choices.length >= 2
            ? srcItem.choices.map((c: { key: string }) => c.key)
            : [];
        const allowedKeys =
          customKeys.length > 0
            ? customKeys
            : isTrueFalse
            ? ['a', 'b', 'c', 'd']
            : ['A', 'B', 'C', 'D'];
        const allowedLowerMap = new Map<string, string>(
          allowedKeys.map((k: string) => [k.toLowerCase(), k])
        );

        const mode: 'single' | 'multiple' =
          isTrueFalse || a?.selectionMode === 'multiple' ? 'multiple' : 'single';
        const cleaned: string[] = Array.isArray(a?.correctAnswers)
          ? Array.from(
              new Set<string>(
                a.correctAnswers
                  .map((x: unknown): string => {
                    const s = String(x || '').trim();
                    if (!s) return '';
                    const exact = allowedLowerMap.get(s.toLowerCase());
                    if (exact) return exact;
                    const first = allowedLowerMap.get(s[0].toLowerCase());
                    return first || '';
                  })
                  .filter((k: string) => k.length > 0)
              )
            ).sort()
          : [];

        allAnswers.push({
          id,
          selectionMode: mode,
          correctAnswers: mode === 'single' ? cleaned.slice(0, 1) : cleaned,
        });
      }
    }

    res.json({
      success: true,
      answers: allAnswers,
    });
  } catch (err: any) {
    console.error('Lỗi AI tự động điền đáp án trắc nghiệm:', err);
    const mapped = extractHttpStatusAndMessage(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// AI normalize non-standard multiple-choice / objective question formatting into clickable choices
app.post('/api/normalize-question-structure', async (req: Request, res: Response) => {
  try {
    const { subjectAndGrade, items } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'Không có câu hỏi nào để AI chuẩn hóa cấu trúc.',
      });
    }

    const systemInstruction = `Bạn là chuyên gia số hóa đề kiểm tra Việt Nam và ngoại ngữ (Tiếng Anh, Tiếng Trung, Toán, KHTN, Xã hội...).
Nhiệm vụ: Nhận diện các câu hỏi có TÍNH CHẤT TRẮC NGHIỆM / LỰA CHỌN ĐÁP ÁN dù giáo viên trình bày KHÔNG theo chuẩn "A. ... B. ... C. ... D. ...", rồi tách chuẩn thành phần dẫn câu hỏi ("stem") và mảng phương án lựa chọn ("choices") để người dùng có thể CLICK chọn đáp án đúng ngay trên giao diện.

CÁC DẠNG KHÔNG CHUẨN BẮT BUỘC NHẬN DIỆN TỐT:
1. Trắc nghiệm thiếu dấu chấm hoặc chỉ có 2/3/4+ phương án:
   Ví dụ: "11. A 买两个   B 买三个   C 少买一点儿"
   -> isObjective: true, questionFormat: "Trắc nghiệm", selectionMode: "single", stem: "", choices: [{key:"A", text:"买两个"}, {key:"B", text:"买三个"}, {key:"C", text:"少买一点儿"}]
   Ví dụ: "28. 学汉语时要多听... ★学汉语时不能： A 说错 B 说不好 C 怕说错"
   -> stem giữ nguyên toàn bộ đoạn văn + câu hỏi "★学汉语时不能：" (bỏ phần A/B/C ở cuối), choices: A, B, C.
   Hoặc dạng "A) ...", "A: ...", "(A) ...", các phương án tách bằng khoảng trắng/xuống dòng.
2. Câu hỏi Đúng/Sai ĐƠN LẺ (phán đoán đúng/sai một mệnh đề):
   Ví dụ tiêu đề phần/chùm ghi "phán đoán đúng (v) sai (x)" hoặc cuối câu có "( )" / "[ ]" / "Đúng/Sai":
   "6. ★ 周经理换办公室了。（ ）"
   -> isObjective: true, questionFormat: "Trắc nghiệm", selectionMode: "single", choiceDisplay: "dropdown_prefix", stem: "★ 周经理换办公室了。", choices: [{key:"Đ", text:"Đúng (v)"}, {key:"S", text:"Sai (x)"}]
   (Nếu đề không ghi (v)/(x) thì text chỉ cần "Đúng" / "Sai").
3. Câu hỏi Đúng/Sai NHIỀU mệnh đề a), b), c), d) (ví dụ PHẦN II đề THPT 2025: "Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai"):
   -> isObjective: true, questionFormat: "Đúng/Sai", selectionMode: "multiple", choiceDisplay: "dropdown_statements", stem: phần dẫn, choices: [{key:"a", text:"..."}, {key:"b", text:"..."}, {key:"c", text:"..."}, {key:"d", text:"..."}].
4. Câu hỏi ghép hình / chọn đáp án từ danh sách chung cho nhiều câu hỏi (matching A-E, A-F, ...):
   Ví dụ phần/chùm ghi "Nghe đoạn hội thoại và chọn hình ảnh tương ứng" với các hình A, B, C, D, E và câu 1..5 chỉ có số câu hoặc ô vuông □:
   -> isObjective: true, questionFormat: "Trắc nghiệm", selectionMode: "single", choiceDisplay: "dropdown_prefix", stem: giữ nguyên (ví dụ "Chọn hình ảnh tương ứng với nội dung nghe" nếu trống hoàn toàn), choices: [{key:"A", text:"Hình A"}, {key:"B", text:"Hình B"}, {key:"C", text:"Hình C"}, {key:"D", text:"Hình D"}, {key:"E", text:"Hình E"}].
5. Câu hỏi điền từ vào chỗ trống từ NGÂN HÀNG TỪ chung trong ngữ liệu chùm (word bank / cloze):
   Ví dụ ngữ liệu chùm có: "A.重要 B.电梯 C.班 D.离开 E.以前 F同事 G.刚才" (dù thiếu dấu chấm như "F同事"), và câu 21..27 có chỗ trống "( )":
   -> isObjective: true, questionFormat: "Trắc nghiệm", selectionMode: "single", choiceDisplay: "dropdown_prefix", stem: giữ nguyên câu có chỗ trống (lưu ý KHÔNG nhầm tên nhân vật hội thoại "A:" / "B:" thành phương án trắc nghiệm!), choices: [{key:"A", text:"重要"}, {key:"B", text:"电梯"}, ..., {key:"G", text:"刚才"}].
6. Câu hỏi TỰ LUẬN THỰC SỰ (sắp xếp từ thành câu, dịch Việt-Trung, viết đoạn văn, giải toán tự luận, trả lời ngắn không có danh sách lựa chọn):
   -> isObjective: false, giữ nguyên questionFormat ("Tự luận" hoặc "Trả lời ngắn"), choiceDisplay: "buttons", stem: "", choices: [].

QUY TẮC CHỌN "choiceDisplay":
- "dropdown_prefix": DÙNG CHO (a) câu hỏi chùm chọn đáp án từ một danh sách phương án cho trước dùng chung cho nhiều câu hỏi (ghép hình A–E, ngân hàng từ A–G, nối tiêu đề/nhân vật...), VÀ (b) câu hỏi Đúng/Sai đơn lẻ (Đ/S).
- "dropdown_statements": DÙNG CHO câu hỏi Đúng/Sai nhiều ý a), b), c), d) (mỗi ý cần chọn Đúng hoặc Sai qua dropdown).
- "buttons": DÙNG CHO câu hỏi trắc nghiệm riêng lẻ có các phương án riêng A/B/C/(D).

QUY TẮC BẢO TOÀN BẮT BUỘC:
- Giữ nguyên chính xác "id" đầu vào.
- BẢO TOÀN TUYỆT ĐỐI mọi bảng \\begin{tabular}...\\end{tabular} và placeholder hình ảnh [img:X] trong "stem" (không được xóa hoặc tóm tắt bảng/ảnh).
- KHÔNG nhầm nhãn người nói trong hội thoại (ví dụ "A: ...", "B: ...") thành lựa chọn trắc nghiệm!
- KHÔNG tự dịch hoặc thay đổi nội dung ngôn ngữ gốc (tiếng Trung, tiếng Anh, tiếng Việt...) trong stem và choices.
- Xóa phần số câu lặp ở đầu stem (ví dụ "Câu 11.", "11.") nếu có.
- Với choices: key ngắn gọn (A, B, C, D, E, F, G, H hoặc Đ, S hoặc a, b, c, d), KHÔNG kèm dấu chấm/ngoặc trong trường "key".
- Trả về đúng JSON schema.`;

    const schema = {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              isObjective: { type: 'boolean' },
              questionFormat: {
                type: 'string',
                enum: ['Trắc nghiệm', 'Đúng/Sai', 'Trả lời ngắn', 'Tự luận'],
              },
              selectionMode: {
                type: 'string',
                enum: ['single', 'multiple'],
              },
              choiceDisplay: {
                type: 'string',
                enum: ['buttons', 'dropdown_prefix', 'dropdown_statements'],
              },
              stem: { type: 'string' },
              choices: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    key: { type: 'string' },
                    text: { type: 'string' },
                  },
                  required: ['key', 'text'],
                },
              },
            },
            required: [
              'id',
              'isObjective',
              'questionFormat',
              'selectionMode',
              'choiceDisplay',
              'stem',
              'choices',
            ],
          },
        },
      },
      required: ['results'],
    };

    const chunkSize = 18;
    const normalizedResults: Array<{
      id: string;
      isObjective: boolean;
      questionFormat: 'Trắc nghiệm' | 'Đúng/Sai' | 'Trả lời ngắn' | 'Tự luận';
      selectionMode: 'single' | 'multiple';
      choiceDisplay: 'buttons' | 'dropdown_prefix' | 'dropdown_statements';
      stem: string;
      choices: Array<{ key: string; text: string }>;
    }> = [];

    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize).map((q: any) => ({
        id: String(q.id || ''),
        number: String(q.number || ''),
        currentFormat: String(q.questionFormat || ''),
        sectionTitle: q.sectionTitle ? String(q.sectionTitle).slice(0, 300) : '',
        clusterText: q.clusterText ? String(q.clusterText).slice(0, 1200) : '',
        text: String(q.text || '').slice(0, 2500),
      }));

      const prompt = [
        subjectAndGrade ? `Môn/Lớp: ${subjectAndGrade}` : '',
        `Hãy phân tích và chuẩn hóa cấu trúc trắc nghiệm cho ${chunk.length} câu hỏi sau:\n${JSON.stringify(chunk)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const parsed = await runGeminiStructured<any>({
        systemInstruction,
        input: prompt,
        schema,
        thinkingLevel: 'medium',
      });

      const list = Array.isArray(parsed?.results) ? parsed.results : [];
      for (const r of list) {
        const id = String(r?.id || '');
        if (!id) continue;
        const cleanedChoices = Array.isArray(r?.choices)
          ? r.choices
              .map((c: any) => ({
                key: String(c?.key || '').trim().replace(/[.:)\]]+$/, ''),
                text: String(c?.text || '').trim(),
              }))
              .filter((c: { key: string; text: string }) => c.key.length > 0 && c.text.length > 0)
          : [];

        const isObjective = Boolean(r?.isObjective) && cleanedChoices.length >= 2;
        const format: 'Trắc nghiệm' | 'Đúng/Sai' | 'Trả lời ngắn' | 'Tự luận' =
          r?.questionFormat === 'Đúng/Sai' ||
          r?.questionFormat === 'Trả lời ngắn' ||
          r?.questionFormat === 'Tự luận'
            ? r.questionFormat
            : 'Trắc nghiệm';

        const mode: 'single' | 'multiple' =
          format === 'Đúng/Sai' || r?.selectionMode === 'multiple' ? 'multiple' : 'single';

        const isBoolDS =
          cleanedChoices.length === 2 &&
          cleanedChoices.every((c: { key: string; text: string }) => c.key === 'Đ' || c.key === 'S');
        const isTfStatements =
          format === 'Đúng/Sai' &&
          cleanedChoices.every((c: { key: string; text: string }) => /^[a-h]$/i.test(c.key));
        const isImageMatching =
          cleanedChoices.length >= 2 &&
          cleanedChoices.every((c: { key: string; text: string }) =>
            /^Hình\s+[A-Z0-9]+$/i.test(c.text.trim())
          );

        let choiceDisplay: 'buttons' | 'dropdown_prefix' | 'dropdown_statements' = 'buttons';
        if (
          r?.choiceDisplay === 'dropdown_prefix' ||
          r?.choiceDisplay === 'dropdown_statements' ||
          r?.choiceDisplay === 'buttons'
        ) {
          choiceDisplay = r.choiceDisplay;
        }
        // Enforce deterministic presentation for True/False and image matching
        if (isObjective) {
          if (isTfStatements) {
            choiceDisplay = 'dropdown_statements';
          } else if (isBoolDS || isImageMatching) {
            choiceDisplay = 'dropdown_prefix';
          }
        } else {
          choiceDisplay = 'buttons';
        }

        normalizedResults.push({
          id,
          isObjective,
          questionFormat: isObjective ? format : format,
          selectionMode: mode,
          choiceDisplay,
          stem: String(r?.stem || '').trim(),
          choices: isObjective ? cleanedChoices : [],
        });
      }
    }

    res.json({
      success: true,
      results: normalizedResults,
    });
  } catch (err: any) {
    console.error('Lỗi AI chuẩn hóa cấu trúc trắc nghiệm:', err);
    const mapped = extractHttpStatusAndMessage(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

let serverInstance: any = null;

async function startServer() {
  try {
    if (process.env.NODE_ENV !== "production") {
      const isHmrDisabled = process.env.DISABLE_HMR === "true";
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: isHmrDisabled ? false : undefined,
          watch: isHmrDisabled ? null : {},
        },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(process.cwd(), "dist");
      app.use(express.static(distPath));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }

    const listenWithRetry = (retries = 5, delay = 500) => {
      serverInstance = app
        .listen(PORT, "0.0.0.0", () => {
          console.log(`Server đang chạy trên http://0.0.0.0:${PORT}`);
        })
        .on("error", (err: any) => {
          if (err.code === "EADDRINUSE" && retries > 0) {
            console.warn(`Port ${PORT} bận, thử lại sau ${delay}ms... (còn ${retries} lần)`);
            setTimeout(() => {
              listenWithRetry(retries - 1, delay);
            }, delay);
          } else {
            console.error("Lỗi khởi động server listener:", err);
            process.exit(1);
          }
        });
    };

    listenWithRetry();
  } catch (error) {
    console.error("Không thể khởi động server:", error);
    process.exit(1);
  }
}

process.on("SIGTERM", () => {
  if (serverInstance) {
    serverInstance.close(() => process.exit(0));
  } else {
    process.exit(0);
  }
});

process.on("SIGINT", () => {
  if (serverInstance) {
    serverInstance.close(() => process.exit(0));
  } else {
    process.exit(0);
  }
});

startServer();

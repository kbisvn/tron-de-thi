export interface ExamHeaderConfig {
  schoolName: string;
  departmentName?: string;
  examTitle: string;
  subjectAndGrade: string;
  duration: string;
  durationNote: string;
  examCode: string;
  showStudentInfo: boolean;
  showScoreBox: boolean;
  templateId: 'standard_vn' | 'math_science' | 'english' | 'formal_evaluation';
  latexEngine: 'xelatex' | 'pdflatex';
  fontFamily: string;
  noteText: string;
  // Cỡ chữ riêng cho Tên trường / cơ sở giáo dục (cột trái)
  schoolNameFontSize?: string; // Ví dụ: '10pt', '11pt', '12pt', '13pt', '14pt', '15pt', '16pt'
  // Cấu hình định dạng & in tiết kiệm giấy
  fontSize?: '10pt' | '11pt' | '12pt' | '13pt'; // Cỡ chữ (mặc định '12pt')
  lineSpacing?: 'compact' | 'normal' | 'relaxed'; // Giãn dòng: compact (1.18), normal (1.35), relaxed (1.55)
  questionSpacing?: 'tight' | 'compact' | 'normal' | 'spacious'; // Cách giữa các câu: tight (4pt), compact (8pt), normal (14pt), spacious (20pt)
  pageMargin?: 'narrow' | 'normal' | 'wide'; // Lề trang in: narrow (12mm), normal (20mm), wide (25mm)
  choiceSpacing?: 'compact' | 'normal' | 'spacious'; // Khoảng cách phương án: compact (gọn), normal (chuẩn), spacious (thoáng)
  twoColumnLayout?: boolean; // Chia 2 cột để in tiết kiệm giấy
  savePaperMode?: boolean; // Bật chế độ siêu tiết kiệm giấy
  scoreScale?: 10 | 100; // Thang điểm chuẩn hóa của đề (10 hoặc 100)
}

export interface QuestionChoice {
  key: string;
  text: string;
}

export interface CorrectionDetail {
  original: string;
  corrected: string;
  reason: string;
}

export interface ImageSetting {
  isIllustration?: boolean; // true = Hình minh họa (chuyển sang bên phải), false = Công thức MathType (chuyển sang LaTeX)
  width?: number; // Kích thước chiều rộng theo px (mặc định 220)
  align?: 'left' | 'center' | 'right'; // Căn lề hình ảnh (mặc định 'center')
  caption?: string; // Ghi chú hình (ví dụ "Hình 1")
  layout?: 'inline' | 'square'; // 'inline' (In line with text) hoặc 'square' (văn bản bao quanh)
  float?: 'left' | 'right'; // Khi chọn square: float bên trái hoặc bên phải (mặc định 'right')
}

export interface QuestionMatrixData {
  topic: string; // Chuyên đề/Bài theo SGK
  itemTypeDescription?: string; // Dạng bài
  assessmentObjective: string; // Nội dung kiểm tra
  level: 'NB' | 'TH' | 'VD' | 'VDC'; // Mức độ (Nhận biết, Thông hiểu, Vận dụng, Vận dụng cao)
  grade: string; // Lớp (ví dụ: "6", "10", "11", "12")
  questionFormat: 'Trắc nghiệm' | 'Đúng/Sai' | 'Trả lời ngắn' | 'Tự luận'; // Dạng câu hỏi
  score: number; // Điểm số
}

export interface QuestionItem {
  id: string;
  number: string;
  rawText: string;
  isSectionHeader?: boolean; // true = Tiêu đề phần (ví dụ: I. PHẦN ĐỌC HIỂU (4.0 điểm))
  isQuestionCluster?: boolean; // true = Thông tin câu hỏi chùm (ngữ liệu/văn bản/đọc hiểu dùng chung cho nhiều câu hỏi)
  columnCount?: 1 | 2 | 3; // Cột hiển thị (1 cột, 2 cột, 3 cột)
  contextInfo?: string; // Thông tin câu hỏi / Ngữ cảnh dữ liệu chung (nếu có)
  point?: string; // Điểm số ví dụ "2,0 điểm" hay "1,5 điểm"
  matrix?: QuestionMatrixData; // Dữ liệu phân loại ma trận đề chi tiết
  images?: string[]; // Base64 data URIs for MathType equations, diagrams, illustration pictures
  imageSettings?: Record<number, ImageSetting>; // Cấu hình phân loại, kích cỡ & layout từng ảnh
  status: 'pending' | 'converting' | 'completed' | 'error';
  questionType?: 'trac_nghiem' | 'tu_luan';
  cleanedQuestionText?: string;
  choices?: QuestionChoice[];
  choiceLayout?: 'auto' | '1_row' | '2_rows' | '4_rows'; // 1 hàng (ngắn), 2 hàng (dài vừa), 4 hàng (dài nhiều)
  tableColumnWidths?: Record<number, number[]>; // Tùy chỉnh độ rộng các cột trong bảng table (tỷ lệ %)
  tableRowHeights?: Record<number, number[]>; // Tùy chỉnh chiều cao từng hàng trong bảng table (px)
  isShuffleLocked?: boolean; // Khóa tiêu đề phần / câu hỏi chùm không cho trộn trắc nghiệm
  fullLatex?: string;
  corrections?: CorrectionDetail[];
  errorMessage?: string;
  correctAnswers?: string[]; // Ví dụ: ['A'] hoặc ['A', 'C'] cho trắc nghiệm nhiều lựa chọn / ['a', 'c'] cho Đúng/Sai
  selectionMode?: 'single' | 'multiple'; // Chế độ chọn một hoặc nhiều đáp án đúng
  choiceDisplay?: 'buttons' | 'dropdown_prefix' | 'dropdown_statements'; // Kiểu hiển thị đáp án: nút chọn, dropdown trước câu, hoặc dropdown từng ý a/b/c/d
  statementAnswers?: Record<string, 'Đ' | 'S'>; // Trạng thái Đúng ('Đ') / Sai ('S') rõ ràng cho từng ý a), b), c), d)
}

export interface DocumentBlock {
  id: string;
  index: number;
  text: string;
  html?: string;
  images: string[];
  isQuestionStart: boolean;
  detectedNumber?: string;
  isSectionHeader?: boolean;
  isSubItemOrChoice?: boolean;
}

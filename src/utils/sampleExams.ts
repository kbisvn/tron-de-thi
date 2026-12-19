import { ExamHeaderConfig, QuestionItem } from '../types';
import { deriveQuestionMatrix } from './matrixHelper';

export interface PresetExam {
  id: string;
  name: string;
  description: string;
  header: ExamHeaderConfig;
  rawQuestions: string[];
  questionImages?: Record<number, string[]>;
}

// Sample MathType equations converted into clean image data URLs
const MATHTYPE_IMG_ATM_20 =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5MCIgaGVpZ2h0PSIyNiIgdmlld0JveD0iMCAwIDkwIDI2Ij48cmVjdCB3aWR0aD0iOTAiIGhlaWdodD0iMjYiIHJ4PSI0IiBmaWxsPSIjZmZmZmZmIiBzdHJva2U9IiM5NGEzYjgiLz48dGV4dCB4PSIxMCIgeT0iMTgiIGZvbnQtZmFtaWx5PSJUaW1lcyBOZXcgUm9tYW4sIHNlcmlmIiBmb250LXNpemU9IjE1IiBmb250LXdlaWdodD0iYm9sZCIgZmlsbD0iIzBmMTcyYSI+MjAsMCBhdG08L3RleHQ+PC9zdmc+';
const MATHTYPE_IMG_DEG_25 =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4MCIgaGVpZ2h0PSIyNiIgdmlld0JveD0iMCAwIDgwIDI2Ij48cmVjdCB3aWR0aD0iODAiIGhlaWdodD0iMjYiIHJ4PSI0IiBmaWxsPSIjZmZmZmZmIiBzdHJva2U9IiM5NGEzYjgiLz48dGV4dCB4PSIxMCIgeT0iMTgiIGZvbnQtZmFtaWx5PSJUaW1lcyBOZXcgUm9tYW4sIHNlcmlmIiBmb250LXNpemU9IjE1IiBmb250LXdlaWdodD0iYm9sZCIgZmlsbD0iIzBmMTcyYSI+MjUsMMKwQzwvdGV4dD48L3N2Zz4=';
const MATHTYPE_IMG_DEG_75 =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4MCIgaGVpZ2h0PSIyNiIgdmlld0JveD0iMCAwIDgwIDI2Ij48cmVjdCB3aWR0aD0iODAiIGhlaWdodD0iMjYiIHJ4PSI0IiBmaWxsPSIjZmZmZmZmIiBzdHJva2U9IiM5NGEzYjgiLz48dGV4dCB4PSIxMCIgeT0iMTgiIGZvbnQtZmFtaWx5PSJUaW1lcyBOZXcgUm9tYW4sIHNlcmlmIiBmb250LXNpemU9IjE1IiBmb250LXdlaWdodD0iYm9sZCIgZmlsbD0iIzBmMTcyYSI+NzUsMMKwQzwvdGV4dD48L3N2Zz4=';

export const SAMPLE_EXAMS: PresetExam[] = [
  {
    id: 'khtn_lop6_kinhbac',
    name: 'Đề KHTN 6 - Trường Phổ Thông Quốc Tế Kinh Bắc',
    description: 'Đề thi Khoa học tự nhiên đúng theo mẫu tiêu đề đính kèm trong yêu cầu',
    header: {
      schoolName: 'TRƯỜNG PHỔ THÔNG QUỐC TẾ\nKINH BẮC',
      departmentName: 'TỔ KHOA HỌC TỰ NHIÊN',
      examTitle: 'ĐỀ KIỂM TRA CUỐI KÌ I NĂM HỌC 2026–2027',
      subjectAndGrade: 'Môn: Khoa học tự nhiên – Lớp 6',
      duration: '60 phút',
      durationNote: 'Không kể thời gian giao đề',
      examCode: '101',
      showStudentInfo: true,
      showScoreBox: false,
      templateId: 'standard_vn',
      latexEngine: 'xelatex',
      fontFamily: 'Times New Roman',
      noteText: 'Thí sinh không được sử dụng tài liệu. Giám thị không giải thích gì thêm.',
      fontSize: '12pt',
      lineSpacing: 'normal',
      questionSpacing: 'normal',
      pageMargin: 'normal',
      choiceSpacing: 'normal',
      twoColumnLayout: false,
      savePaperMode: false,
    },
    rawQuestions: [
      `PHẦN I. Thí sinh trả lời từ câu 1 đến câu 6. Mỗi câu hỏi thí sinh chỉ chọn một phương án.`,

      `Câu 1. Đơn vị nào sau đây là đơn vị đo chiều dài trong hệ đo lường hợp pháp của nước ta ?
A. Ki-lô-gam (kg)
B. Mét (m)
C. Giây (s)
D. Lít (l)`,

      `Câu 2. Để đo khối lượng của một vật nặng khoảng 500g , ta nên sử dụng loại cân nào sau đây để có độ chính xác cao nhất ?
A. Cân tạ
B. Cân y tế
C. Cân đồng hồ có ĐCNN 5g
D. Cân tiểu li có GHĐ 100g`,

      `Câu 3. Chất nào sau đây là chất khí ở điều kiện thường và chiếm khoảng 21% thể tích không khí ?
A. Khí nitrogen ( N2 )
B. Khí oxygen ( O2 )
C. Khí carbon dioxide ( CO2 )
D. Khí hydrogen ( H2 )`,

      `Câu 4. Vật thể nào sau đây là vật thể nhân tạo ?
A. Cây bạch đàn
B. Con cá vàng
C. Cây cầu bê tông cốt thép
D. Dòng sông Hồng`,

      `Câu 5. Quá trình nào sau đây thể hiện tính chất hoá học của chất ?
A. Đinh sắt để trong không khí ẩm bị gỉ sét tạo thành chất màu nâu đỏ .
B. Nước đá tan thành nước lỏng khi nhiệt độ tăng .
C. Hoà tan muối ăn vào nước thu được dung dịch nước muối .
D. Thuỷ tinh bị nung nóng chảy ra rồi uốn thành hình ống nghiệm .`,

      `Câu 6. Đơn vị cơ bản cấu tạo nên mọi cơ thể sống là gì ?
A. Cơ quan
B. Tế bào
C. Hệ cơ quan
D. Mô`,

      `PHẦN II. Thí sinh trả lời từ câu 7 đến câu 8.`,

      `Câu 7. (2,0 điểm) Một hòn đá có khối lượng m = 600g và có thể tích V = 240 cm3 .
a) Hãy tính khối lượng riêng D của hòn đá theo đơn vị g/cm3 và kg/m3 .
b) Biết công thức liên hệ giữa trọng lượng và khối lượng là P = 10 . m . Tính trọng lượng của hòn đá trên .`,

      `Câu 8. (1,5 điểm) Nêu hai biện pháp cụ thể mà em và gia đình có thể thực hiện để giảm thiểu ô nhiễm không khí tại nơi em sinh sống .`
    ]
  },
  {
    id: 'vatly_12_thpt',
    name: 'Đề Vật lí 12 - Hạt nhân & Nhiệt học (Chuẩn THPT)',
    description: 'Đề mẫu THPT chứa hạt nhân U-235, Ba-141, Kr-93, đơn vị MeV, u, J chuẩn Bộ GD&ĐT',
    header: {
      schoolName: 'SỞ GIÁO DỤC VÀ ĐÀO TẠO\nTRƯỜNG THPT CHUYÊN',
      departmentName: 'TỔ VẬT LÝ – CÔNG NGHỆ',
      examTitle: 'ĐỀ KHẢO SÁT CHẤT LƯỢNG HỌC KỲ II NĂM HỌC 2026–2027',
      subjectAndGrade: 'Môn: VẬT LÍ – Lớp 12',
      duration: '50 phút',
      durationNote: 'Không kể thời gian phát đề',
      examCode: '204',
      showStudentInfo: true,
      showScoreBox: false,
      templateId: 'standard_vn',
      latexEngine: 'xelatex',
      fontFamily: 'Times New Roman',
      noteText: 'Cho biết: 1 u = 931,5 MeV/c^2; số Avogadro N_A = 6,02 · 10^23 mol^-1; 1 eV = 1,60 · 10^-19 J.',
      fontSize: '12pt',
      lineSpacing: 'normal',
      questionSpacing: 'normal',
      pageMargin: 'normal',
      choiceSpacing: 'normal',
      twoColumnLayout: false,
      savePaperMode: false,
    },
    rawQuestions: [
      `PHẦN I. Thí sinh trả lời từ câu 1 đến câu 2. Mỗi câu hỏi thí sinh chỉ chọn một phương án.`,

      `Câu 1. Một lượng khí lý tưởng ở trạng thái ban đầu có áp suất 20,0 atm và nhiệt độ 25,0 °C được nung nóng đẳng tích đến nhiệt độ 75,0 °C. Áp suất của khối khí sau khi nung nóng là bao nhiêu?
A. 23,4 atm
B. 25,0 atm
C. 28,1 atm
D. 30,0 atm`,

      `PHẦN II. Thí sinh trả lời từ câu 2 đến câu 2. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.`,

      `Câu 2. Hạt nhân 235 92 U hấp thụ một neutron nhiệt rồi vỡ ra thành hai hạt nhân 141 56 Ba và 93 36 Kr kèm theo giải phóng một số hạt neutron mới. Biết rằng tổng khối lượng các hạt trước phản ứng lớn hơn tổng khối lượng các hạt sau phản ứng là 0,1897 u.
A. Quá trình này giải phóng kèm theo 3 hạt neutron mới.
B. Phản ứng phân hạch là nguồn gốc năng lượng của các ngôi sao.
C. Năng lượng tỏa ra sau phản ứng là 200 MeV.
D. Năng lượng tỏa ra khi 25,0 g 235 92 U phân hạch hoàn toàn theo phản ứng trên là 1,81 · 10^12 J.`
    ]
  }
];

export function buildQuestionsFromRawTexts(
  texts: string[],
  imagesMap?: Record<number, string[]>,
  subjectContext?: string
): QuestionItem[] {
  let questionCounter = 0;

  return texts.map((text, idx) => {
    const trimmed = text.trim();
    const isSection = /^(?:Phần|PHẦN|Part|PART|Section|SECTION|[IVXLCDM]+\.\s*Phần|[IVXLCDM]+\.\s*PHẦN)\s*[\d\wIVXLCDM]*/i.test(trimmed);
    const isCluster =
      /^(?:Đọc\s+(?:kĩ\s+)?(?:bài\s+thơ|đoạn\s+trích|văn\s+bản)|Dựa\s+vào\s+ngữ\s+liệu|\\textbf\{\\textit\{Đọc)/i.test(trimmed) ||
      trimmed.includes('\\begin{multicols}');

    if (isSection) {
      return {
        id: `sec-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
        number: '',
        rawText: trimmed,
        status: 'completed',
        isSectionHeader: true,
      };
    }

    if (isCluster) {
      return {
        id: `cluster-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
        number: '',
        rawText: trimmed,
        status: 'completed',
        isQuestionCluster: true,
        columnCount: trimmed.includes('multicols}{3}') ? 3 : trimmed.includes('multicols}{2}') ? 2 : 1,
      };
    }

    questionCounter++;
    const match = trimmed.match(/^(?:Câu|Question|Bài|CÂU|BÀI|QUESTION|Task|Ex|Problem)\s*([\d\w]+)[\.\:\s\-]/i);
    const num = match ? `Câu ${match[1]}` : `Câu ${questionCounter}`;

    const matrix = deriveQuestionMatrix(
      trimmed,
      undefined,
      subjectContext || 'Môn: Khoa học tự nhiên – Lớp 6'
    );

    return {
      id: `q-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
      number: num,
      rawText: trimmed,
      images: imagesMap && imagesMap[idx] ? imagesMap[idx] : undefined,
      status: 'pending',
      matrix,
    };
  });
}

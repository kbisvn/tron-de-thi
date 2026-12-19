import { QuestionItem, QuestionMatrixData } from '../types';
import { normalizeVietnameseText } from './vietnameseNormalizer';

/**
 * Heuristically or rule-based derive matrix classification if AI output is not available
 */
export function deriveQuestionMatrix(
  rawText: string,
  choices?: { key: string; text: string }[],
  subjectContext?: string,
  existingMatrix?: QuestionMatrixData
): QuestionMatrixData {
  if (existingMatrix && existingMatrix.topic && existingMatrix.assessmentObjective) {
    return existingMatrix;
  }

  const text = normalizeVietnameseText(rawText || '');
  const ctx = normalizeVietnameseText(subjectContext || '');

  // 1. Detect Grade
  let grade = '6';
  const gradeMatch =
    ctx.match(/(?:Lớp|Khối|Grade|lop|khoi)\s*(\d{1,2})/i) ||
    text.match(/(?:Lớp|Khối|Grade|lop|khoi)\s*(\d{1,2})/i);
  if (gradeMatch) {
    grade = gradeMatch[1];
  } else if (/Toán\s*12|Vật lí\s*12|Hóa\s*12/i.test(ctx)) {
    grade = '12';
  } else if (/11/i.test(ctx)) {
    grade = '11';
  } else if (/10/i.test(ctx)) {
    grade = '10';
  }

  // 2. Detect Question Format
  let questionFormat: QuestionMatrixData['questionFormat'] = 'Trắc nghiệm';
  const hasChoices = (choices && choices.length >= 2) || /[A-D]\.\s+[^\n]+/i.test(text);
  const isTrueFalse = /đúng\s*[\/\-]?\s*sai|đúng\s*hay\s*sai/i.test(text);
  const isShortAnswer = /điền|trả\s*lời\s*ngắn|kết\s*quả\s*là/i.test(text);
  const isEssay = /tự\s*luận|hãy\s*tính|chứng\s*minh|giải\s*thích\s*vì\s*sao|nêu\s*(?:hai|ba|các)?\s*biện\s*pháp/i.test(text);

  if (hasChoices) {
    questionFormat = 'Trắc nghiệm';
  } else if (isTrueFalse) {
    questionFormat = 'Đúng/Sai';
  } else if (isShortAnswer) {
    questionFormat = 'Trả lời ngắn';
  } else if (isEssay) {
    questionFormat = 'Tự luận';
  }

  // 3. Detect Score
  let score = 0.25;
  const scoreMatch = text.match(/\((\d+[\,\.]?\d*)\s*(?:điểm|đ|pts?)\)/i);
  if (scoreMatch) {
    score = parseFloat(scoreMatch[1].replace(',', '.'));
  } else {
    if (questionFormat === 'Trắc nghiệm') {
      score = 0.25;
    } else if (questionFormat === 'Đúng/Sai') {
      score = 1.0;
    } else if (questionFormat === 'Trả lời ngắn') {
      score = 0.5;
    } else {
      score = 1.5;
    }
  }

  // 4. Detect Cognitive Level (NB, TH, VD, VDC)
  let level: QuestionMatrixData['level'] = 'NB';
  if (/chứng\s*minh|tối\s*ưu|cực\s*trị|vận\s*dụng\s*cao|tham\s*số\s*m/i.test(text)) {
    level = 'VDC';
  } else if (/tính|xác\s*định|vận\s*dụng|biện\s*pháp|thực\s*tế|thực\s*tiễn|khối\s*lượng\s*riêng/i.test(text)) {
    level = 'VD';
  } else if (/quá\s*trình\s*nào|tại\s*sao|giải\s*thích|để\s*đo|phân\s*loại|so\s*sánh/i.test(text)) {
    level = 'TH';
  } else {
    level = 'NB';
  }

  // 5. Detect Topic and Assessment Objective based on subject keywords
  let topic = 'Kiến thức chung';
  let itemTypeDescription = 'Bài tập lý thuyết';
  let assessmentObjective = 'Kiểm tra kiến thức cơ bản theo yêu cầu cần đạt';

  if (/chiều\s*dài|mét|thước/i.test(text)) {
    topic = 'Đo chiều dài';
    itemTypeDescription = 'Đơn vị và dụng cụ đo';
    assessmentObjective = 'Nhận biết đơn vị đo chiều dài trong hệ đo lường hợp pháp';
  } else if (/khối\s*lượng|cân\s*|500g/i.test(text) && !/khối\s*lượng\s*riêng/i.test(text)) {
    topic = 'Đo khối lượng';
    itemTypeDescription = 'Lựa chọn dụng cụ đo';
    assessmentObjective = 'Lựa chọn cân phù hợp với GHĐ và ĐCNN để đo khối lượng vật';
  } else if (/oxygen|không\s*khí|21%|nitrogen/i.test(text)) {
    topic = 'Oxygen và không khí';
    itemTypeDescription = 'Thành phần không khí';
    assessmentObjective = 'Nhận biết thành phần và tính chất của oxygen trong không khí';
  } else if (/vật\s*thể\s*nhân\s*tạo|vật\s*thể\s*tự\s*nhiên/i.test(text)) {
    topic = 'Chất và vật thể';
    itemTypeDescription = 'Phân loại vật thể';
    assessmentObjective = 'Phân biệt được vật thể tự nhiên và vật thể nhân tạo';
  } else if (/tính\s*chất\s*hoá\s*học|gỉ\s*sét|cháy|nóng\s*chảy/i.test(text)) {
    topic = 'Tính chất của chất';
    itemTypeDescription = 'Hiện tượng hoá học và vật lí';
    assessmentObjective = 'Nhận biết quá trình thể hiện tính chất hoá học của chất';
  } else if (/tế\s*bào|cơ\s*thể\s*sống|đơn\s*vị\s*cơ\s*bản/i.test(text)) {
    topic = 'Tế bào - Đơn vị của sự sống';
    itemTypeDescription = 'Cấu tạo sinh vật';
    assessmentObjective = 'Nhận biết tế bào là đơn vị cơ bản cấu tạo nên mọi cơ thể sống';
  } else if (/khối\s*lượng\s*riêng|trọng\s*lượng|hòn\s*đá/i.test(text)) {
    topic = 'Khối lượng riêng và Trọng lượng';
    itemTypeDescription = 'Tính khối lượng riêng và trọng lượng';
    assessmentObjective = 'Vận dụng công thức D = m/V và P = 10m để giải bài toán thực tế';
  } else if (/ô\s*nhiễm\s*không\s*khí|môi\s*trường/i.test(text)) {
    topic = 'Bảo vệ môi trường không khí';
    itemTypeDescription = 'Bài toán liên hệ thực tiễn';
    assessmentObjective = 'Đề xuất các biện pháp cụ thể giảm thiểu ô nhiễm không khí';
  } else if (/lượng\s*giác|sin|cos|tan/i.test(text)) {
    topic = 'Góc lượng giác';
    itemTypeDescription = 'Bài toán thực tế';
    assessmentObjective = 'Vận dụng góc lượng giác để giải quyết tình huống thực tế';
  } else if (/bất\s*phương\s*trình/i.test(text)) {
    topic = 'Bất phương trình bậc hai';
    itemTypeDescription = 'BPT bậc hai chứa tham số';
    assessmentObjective = 'Xác định tham số để BPT thỏa mãn điều kiện';
  } else if (/cấp\s*số\s*cộng|cấp\s*số\s*nhân/i.test(text)) {
    topic = 'Cấp số cộng';
    itemTypeDescription = 'CSC trong thực tế';
    assessmentObjective = 'Xác định số hạng hoặc tổng của CSC từ dữ kiện thực tế';
  } else if (/giới\s*hạn|lim/i.test(text)) {
    topic = 'Giới hạn';
    itemTypeDescription = 'Giới hạn trong thực tế';
    assessmentObjective = 'Sử dụng giới hạn để giải quyết bài toán thực tế';
  } else if (/đạo\s*hàm/i.test(text)) {
    topic = 'Đạo hàm';
    itemTypeDescription = 'Đạo hàm hàm lượng giác';
    assessmentObjective = 'Tính đạo hàm của hàm số lượng giác';
  }

  return {
    topic,
    itemTypeDescription,
    assessmentObjective,
    level,
    grade,
    questionFormat,
    score: Number(score.toFixed(2)),
  };
}

export interface TopicStatItem {
  topic: string;
  count: number;
  totalScore: number;
  percentage: number;
}

export interface LevelStatItem {
  level: 'NB' | 'TH' | 'VD' | 'VDC';
  label: string;
  count: number;
  totalScore: number;
  percentage: number;
}

export interface GradeStatItem {
  grade: string;
  count: number;
  totalScore: number;
  percentage: number;
}

export interface MatrixStatisticsResult {
  totalQuestions: number;
  totalScore: number;
  byTopic: TopicStatItem[];
  byLevel: LevelStatItem[];
  byGrade: GradeStatItem[];
  hasMultipleGrades: boolean; // True only if >= 2 distinct grades
}

/**
 * Calculates summary tables dynamically from question list matrix data
 */
export function calculateMatrixStatistics(
  questions: QuestionItem[],
  subjectContext?: string
): MatrixStatisticsResult {
  // Only calculate for actual questions (exclude section headers and question clusters)
  const actualQuestions = questions.filter((q) => !q.isSectionHeader && !q.isQuestionCluster);

  // Ensure every question has matrix data
  const normalizedList = actualQuestions.map((q) => {
    const m = q.matrix || deriveQuestionMatrix(q.rawText, q.choices, subjectContext);
    return { ...q, matrix: m };
  });

  const totalQuestions = normalizedList.length;
  const totalScore = normalizedList.reduce(
    (sum, q) => sum + (q.matrix?.score !== undefined ? Number(q.matrix.score) : 0.25),
    0
  );

  // 1. Group by Topic
  const topicMap = new Map<string, { count: number; totalScore: number }>();
  normalizedList.forEach((q) => {
    const topic = (q.matrix?.topic || 'Khác').trim();
    const score = Number(q.matrix?.score || 0);
    const existing = topicMap.get(topic) || { count: 0, totalScore: 0 };
    topicMap.set(topic, {
      count: existing.count + 1,
      totalScore: existing.totalScore + score,
    });
  });

  const byTopic: TopicStatItem[] = Array.from(topicMap.entries()).map(
    ([topic, data]) => {
      const pct = totalScore > 0 ? (data.totalScore / totalScore) * 100 : 0;
      return {
        topic,
        count: data.count,
        totalScore: Number(data.totalScore.toFixed(2)),
        percentage: Number(pct.toFixed(1)),
      };
    }
  );

  // 2. Group by Level (NB, TH, VD, VDC)
  const levelOrder: Array<{ level: 'NB' | 'TH' | 'VD' | 'VDC'; label: string }> = [
    { level: 'NB', label: 'Nhận biết (NB)' },
    { level: 'TH', label: 'Thông hiểu (TH)' },
    { level: 'VD', label: 'Vận dụng (VD)' },
    { level: 'VDC', label: 'Vận dụng cao (VDC)' },
  ];

  const levelMap = new Map<'NB' | 'TH' | 'VD' | 'VDC', { count: number; totalScore: number }>([
    ['NB', { count: 0, totalScore: 0 }],
    ['TH', { count: 0, totalScore: 0 }],
    ['VD', { count: 0, totalScore: 0 }],
    ['VDC', { count: 0, totalScore: 0 }],
  ]);

  normalizedList.forEach((q) => {
    const lvl = (q.matrix?.level || 'NB') as 'NB' | 'TH' | 'VD' | 'VDC';
    const score = Number(q.matrix?.score || 0);
    const existing = levelMap.get(lvl) || { count: 0, totalScore: 0 };
    levelMap.set(lvl, {
      count: existing.count + 1,
      totalScore: existing.totalScore + score,
    });
  });

  const byLevel: LevelStatItem[] = levelOrder.map(({ level, label }) => {
    const data = levelMap.get(level) || { count: 0, totalScore: 0 };
    const pct = totalScore > 0 ? (data.totalScore / totalScore) * 100 : 0;
    return {
      level,
      label,
      count: data.count,
      totalScore: Number(data.totalScore.toFixed(2)),
      percentage: Number(pct.toFixed(1)),
    };
  });

  // 3. Group by Grade
  const gradeMap = new Map<string, { count: number; totalScore: number }>();
  normalizedList.forEach((q) => {
    const g = (q.matrix?.grade || 'Chung').trim();
    const score = Number(q.matrix?.score || 0);
    const existing = gradeMap.get(g) || { count: 0, totalScore: 0 };
    gradeMap.set(g, {
      count: existing.count + 1,
      totalScore: existing.totalScore + score,
    });
  });

  const uniqueGrades = Array.from(gradeMap.keys()).filter(Boolean);
  // Requirement: "Nếu chỉ có một lớp duy nhất thì bỏ BẢNG THỐNG KÊ THEO LỚP"
  const hasMultipleGrades = uniqueGrades.length > 1;

  const byGrade: GradeStatItem[] = Array.from(gradeMap.entries())
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([grade, data]) => {
      const pct = totalScore > 0 ? (data.totalScore / totalScore) * 100 : 0;
      return {
        grade,
        count: data.count,
        totalScore: Number(data.totalScore.toFixed(2)),
        percentage: Number(pct.toFixed(1)),
      };
    });

  return {
    totalQuestions,
    totalScore: Number(totalScore.toFixed(2)),
    byTopic,
    byLevel,
    byGrade,
    hasMultipleGrades,
  };
}

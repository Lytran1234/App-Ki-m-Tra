import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import type { QuestionDifficulty, QuestionOption, QuestionType } from '../shared/types.ts';

export interface ImportedStudentRow {
  username: string;
  fullName: string;
  password: string;
  className: string;
  gradeLevel: string;
  email: string | null;
}

export interface ImportedQuestionRow {
  subject: string;
  gradeLevel: string;
  topic: string;
  difficulty: QuestionDifficulty;
  type: QuestionType;
  content: string;
  options: QuestionOption[];
  correctAnswer: string;
  explanation: string;
  points: number;
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function parseStudentsFromExcel(buffer: Buffer): {
  rows: ImportedStudentRow[];
  errors: string[];
} {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], errors: ['Tệp Excel không có trang tính (sheet) nào.'] };
  }

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
    defval: '',
  });

  const rows: ImportedStudentRow[] = [];
  const errors: string[] = [];

  rawRows.forEach((raw, idx) => {
    const mapped: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      mapped[normalizeHeader(k)] = String(v ?? '').trim();
    }

    const username =
      mapped.tendangnhap || mapped.username || mapped.mahocsinh || mapped.taikhoan || '';
    const fullName =
      mapped.hoten || mapped.fullname || mapped.hovaten || mapped.ten || '';
    const password = mapped.matkhau || mapped.password || 'SmartExam@2026';
    const className = mapped.lop || mapped.classname || mapped.class || '';
    const gradeLevel =
      mapped.khoi || mapped.gradelevel || mapped.grade || className.match(/^(10|11|12)/)?.[1] || '12';
    const email = mapped.email || null;

    if (!username || !fullName) {
      errors.push(`Dòng ${idx + 2}: Thiếu tên đăng nhập hoặc họ tên.`);
      return;
    }

    rows.push({
      username,
      fullName,
      password,
      className,
      gradeLevel: ['10', '11', '12'].includes(gradeLevel) ? gradeLevel : '12',
      email,
    });
  });

  return { rows, errors };
}

export function parseQuestionsFromExcel(buffer: Buffer, fallbackSubject = 'Toán học', fallbackGrade = '12'): {
  rows: ImportedQuestionRow[];
  errors: string[];
} {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], errors: ['Tệp Excel không có dữ liệu.'] };
  }

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
    defval: '',
  });

  const rows: ImportedQuestionRow[] = [];
  const errors: string[] = [];

  rawRows.forEach((raw, idx) => {
    const mapped: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      mapped[normalizeHeader(k)] = String(v ?? '').trim();
    }

    const content = mapped.noidung || mapped.cauhoi || mapped.content || mapped.question || '';
    const subject = mapped.monhoc || mapped.mon || mapped.subject || fallbackSubject;
    const gradeLevel = mapped.khoi || mapped.gradelevel || mapped.grade || fallbackGrade;
    const topic = mapped.chude || mapped.topic || 'Tổng hợp';

    const rawDiff = (mapped.dokho || mapped.difficulty || 'MEDIUM').toUpperCase();
    const difficulty: QuestionDifficulty =
      rawDiff.includes('EASY') || rawDiff.includes('NHANBIET') || rawDiff === 'DE'
        ? 'EASY'
        : rawDiff.includes('EXPERT') || rawDiff.includes('VANDUNGCAO')
        ? 'EXPERT'
        : rawDiff.includes('HARD') || rawDiff.includes('VANDUNG') || rawDiff === 'KHO'
        ? 'HARD'
        : 'MEDIUM';

    const optA = mapped.dapana || mapped.a || mapped.optiona || '';
    const optB = mapped.dapanb || mapped.b || mapped.optionb || '';
    const optC = mapped.dapanc || mapped.c || mapped.optionc || '';
    const optD = mapped.dapand || mapped.d || mapped.optiond || '';

    const options: QuestionOption[] = [];
    if (optA) options.push({ key: 'A', text: optA });
    if (optB) options.push({ key: 'B', text: optB });
    if (optC) options.push({ key: 'C', text: optC });
    if (optD) options.push({ key: 'D', text: optD });

    const correctAnswer = (
      mapped.dapandung ||
      mapped.correctanswer ||
      mapped.answer ||
      'A'
    ).toUpperCase();

    const explanation = mapped.giaithich || mapped.explanation || '';
    const points = Number(mapped.diem || mapped.points || 1) || 1;

    let type: QuestionType = 'MCQ';
    if (options.length === 0) {
      type = 'SHORT_ANSWER';
    } else if (
      options.length === 2 &&
      (correctAnswer === 'TRUE' || correctAnswer === 'FALSE')
    ) {
      type = 'TRUE_FALSE';
    }

    if (!content) {
      errors.push(`Dòng ${idx + 2}: Thiếu nội dung câu hỏi.`);
      return;
    }

    rows.push({
      subject,
      gradeLevel: ['10', '11', '12'].includes(gradeLevel) ? gradeLevel : fallbackGrade,
      topic,
      difficulty,
      type,
      content,
      options,
      correctAnswer,
      explanation,
      points,
    });
  });

  return { rows, errors };
}

export async function parseQuestionsFromWord(
  buffer: Buffer,
  subject = 'Toán học',
  gradeLevel = '12'
): Promise<{ rows: ImportedQuestionRow[]; errors: string[] }> {
  const result = await mammoth.extractRawText({ buffer });
  const text = result.value || '';
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: ImportedQuestionRow[] = [];
  const errors: string[] = [];

  let currentContent = '';
  let currentOptions: QuestionOption[] = [];
  let currentAnswer = '';
  let currentExplanation = '';
  let currentTopic = 'Đề nhập từ Word';

  const flushQuestion = () => {
    if (!currentContent) return;
    if (currentOptions.length >= 2) {
      rows.push({
        subject,
        gradeLevel,
        topic: currentTopic,
        difficulty: 'MEDIUM',
        type: 'MCQ',
        content: currentContent,
        options: currentOptions,
        correctAnswer: currentAnswer || currentOptions[0].key,
        explanation: currentExplanation,
        points: 1,
      });
    } else if (currentAnswer) {
      rows.push({
        subject,
        gradeLevel,
        topic: currentTopic,
        difficulty: 'MEDIUM',
        type: 'SHORT_ANSWER',
        content: currentContent,
        options: [],
        correctAnswer: currentAnswer,
        explanation: currentExplanation,
        points: 1,
      });
    } else {
      errors.push(`Câu hỏi "${currentContent.slice(0, 40)}..." thiếu đáp án.`);
    }
    currentContent = '';
    currentOptions = [];
    currentAnswer = '';
    currentExplanation = '';
  };

  for (const line of lines) {
    // Question start: "Câu 1:", "Câu 1.", "1.", "Question 1:"
    const qMatch = line.match(/^(?:Câu|Question)\s*\d+\s*[:.)]\s*(.+)$/i) || line.match(/^\d+\s*[.)]\s+(.+)$/);
    if (qMatch) {
      flushQuestion();
      currentContent = qMatch[1].trim();
      continue;
    }

    // Answer line: "Đáp án: A" or "Answer: B"
    const ansMatch = line.match(/^(?:Đáp án|Dap an|Answer)\s*[:.]\s*(.+)$/i);
    if (ansMatch) {
      currentAnswer = ansMatch[1].trim().toUpperCase();
      continue;
    }

    // Explanation line: "Giải thích: ..."
    const expMatch = line.match(/^(?:Giải thích|Giai thich|Hướng dẫn|Explanation)\s*[:.]\s*(.+)$/i);
    if (expMatch) {
      currentExplanation = expMatch[1].trim();
      continue;
    }

    // Option lines: "A. ...", "*A. ...", "A) ..."
    const optMatch = line.match(/^(\*?)([A-D])\s*[.)]\s*(.+)$/i);
    if (optMatch && currentContent) {
      const isMarked = optMatch[1] === '*';
      const key = optMatch[2].toUpperCase();
      const optText = optMatch[3].trim();
      currentOptions.push({ key, text: optText });
      if (isMarked && !currentAnswer) {
        currentAnswer = key;
      }
      continue;
    }

    // Continuation of question content
    if (currentContent && currentOptions.length === 0) {
      currentContent += ' ' + line;
    }
  }

  flushQuestion();

  if (rows.length === 0 && errors.length === 0) {
    errors.push('Không nhận diện được định dạng câu hỏi trong tệp Word. Hãy dùng mẫu: "Câu 1: ...", "A. ...", "B. ...", "Đáp án: A".');
  }

  return { rows, errors };
}

export function generateStudentTemplateBuffer(): Buffer {
  const sample = [
    {
      'Tên đăng nhập': 'hs12a1_01',
      'Họ tên': 'Nguyễn Minh Anh',
      'Mật khẩu': 'Student@2026',
      'Lớp': '12A1',
      'Khối': '12',
      'Email': 'minhanh.12a1@school.edu.vn',
    },
    {
      'Tên đăng nhập': 'hs12a1_02',
      'Họ tên': 'Trần Quốc Bảo',
      'Mật khẩu': 'Student@2026',
      'Lớp': '12A1',
      'Khối': '12',
      'Email': 'quocbao.12a1@school.edu.vn',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'HocSinh');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function generateQuestionTemplateBuffer(): Buffer {
  const sample = [
    {
      'Môn học': 'Toán học',
      'Khối': '12',
      'Chủ đề': 'Hàm số',
      'Độ khó': 'EASY',
      'Nội dung': 'Đạo hàm của hàm số y = x³ + 2x là:',
      'Đáp án A': '3x² + 2',
      'Đáp án B': '3x²',
      'Đáp án C': 'x² + 2',
      'Đáp án D': '3x + 2',
      'Đáp án đúng': 'A',
      'Giải thích': 'Áp dụng công thức (xⁿ)\' = n·xⁿ⁻¹',
      'Điểm': 1,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'NganHangCauHoi');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function generateExamResultsExcelBuffer(
  examTitle: string,
  rows: Array<{
    studentUsername: string;
    studentName: string;
    className: string;
    status: string;
    score: number | null;
    maxScore: number | null;
    correctCount: number | null;
    totalQuestions: number;
    tabSwitchCount: number;
    blurCount: number;
    disconnectCount: number;
    startedAt: string;
    submittedAt: string | null;
  }>
): Buffer {
  const formatted = rows.map((r, i) => ({
    STT: i + 1,
    'Tên đăng nhập': r.studentUsername,
    'Họ và tên': r.studentName,
    'Lớp': r.className || '—',
    'Trạng thái':
      r.status === 'SUBMITTED'
        ? 'Đã nộp'
        : r.status === 'AUTO_SUBMITTED'
        ? 'Tự động nộp'
        : r.status === 'LOCKED'
        ? 'Bị khóa phiên'
        : 'Đang làm bài',
    'Điểm': r.score !== null ? r.score : '—',
    'Điểm tối đa': r.maxScore !== null ? r.maxScore : '—',
    'Số câu đúng': r.correctCount !== null ? `${r.correctCount}/${r.totalQuestions}` : '—',
    'Chuyển tab': r.tabSwitchCount,
    'Rời trang': r.blurCount,
    'Mất kết nối': r.disconnectCount,
    'Bắt đầu': r.startedAt ? new Date(r.startedAt).toLocaleString('vi-VN') : '—',
    'Nộp bài': r.submittedAt ? new Date(r.submittedAt).toLocaleString('vi-VN') : '—',
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, examTitle.slice(0, 28) || 'KetQuaThi');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

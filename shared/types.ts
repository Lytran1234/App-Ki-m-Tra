export type UserRole = 'SUPER_ADMIN' | 'TEACHER' | 'STUDENT';
export type UserStatus = 'ACTIVE' | 'LOCKED';

export type ExamType =
  | 'REGULAR'
  | 'QUIZ_15M'
  | 'MIDTERM'
  | 'FINAL'
  | 'MOCK_TEST'
  | 'PRACTICE';

export type QuestionDifficulty = 'EASY' | 'MEDIUM' | 'HARD' | 'EXPERT';
export type QuestionType = 'MCQ' | 'TRUE_FALSE' | 'SHORT_ANSWER';
export type ProctoringPolicy = 'WARN_ONLY' | 'LOCK_ON_LIMIT' | 'AUTO_SUBMIT_ON_LIMIT';
export type ExamStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'LOCKED';

export interface QuestionOption {
  key: string;
  text: string;
}

export interface SafeUser {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  gradeLevel: string | null;
  classId: string | null;
  className?: string | null;
  assignedClassIds: string[];
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface ClassGroup {
  id: string;
  name: string;
  gradeLevel: string;
  homeroomTeacherId: string | null;
  homeroomTeacherName?: string | null;
  academicYear: string;
  studentCount?: number;
  createdAt: string;
}

export interface QuestionItem {
  id: string;
  subject: string;
  gradeLevel: string;
  topic: string;
  difficulty: QuestionDifficulty;
  type: QuestionType;
  content: string;
  options: QuestionOption[];
  correctAnswer?: string;
  explanation?: string;
  points: number;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

export interface ExamQuestionRef {
  questionId: string;
  points: number;
}

export interface ExamRecord {
  id: string;
  title: string;
  subject: string;
  gradeLevel: string;
  examType: ExamType;
  durationMinutes: number;
  startTime: string;
  endTime: string;
  hasAccessCode: boolean;
  accessCode?: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireCamera: boolean;
  proctoringPolicy: ProctoringPolicy;
  maxViolations: number;
  showScoreAfterSubmit: boolean;
  showAnswersAfterSubmit: boolean;
  assignedClassIds: string[];
  questionIds: ExamQuestionRef[];
  status: ExamStatus;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  attemptSummary?: {
    id: string;
    status: AttemptStatus;
    score: number | null;
    maxScore: number | null;
    submittedAt: string | null;
    startedAt: string;
  } | null;
}

export interface ExamAttemptSummary {
  id: string;
  examId: string;
  examTitle?: string;
  subject?: string;
  studentId: string;
  studentName?: string;
  studentUsername?: string;
  className?: string;
  status: AttemptStatus;
  cameraActive: boolean;
  tabSwitchCount: number;
  blurCount: number;
  disconnectCount: number;
  deviceConflictCount: number;
  answeredCount?: number;
  totalQuestions: number;
  score: number | null;
  maxScore: number | null;
  correctCount: number | null;
  startedAt: string;
  lastSavedAt: string;
  submittedAt: string | null;
  lockedReason: string | null;
}

export interface ProctoringEventRecord {
  id: string;
  attemptId: string;
  examId: string;
  examTitle?: string;
  studentId: string;
  studentName?: string;
  className?: string;
  eventType: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  details: string;
  createdAt: string;
}

export interface ActivityLogRecord {
  id: string;
  userId: string | null;
  username: string | null;
  role: string | null;
  action: string;
  target: string | null;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface PasswordResetRequestRecord {
  id: string;
  username: string;
  fullName: string | null;
  reason: string | null;
  status: 'PENDING' | 'RESOLVED' | 'REJECTED';
  createdAt: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

export interface SystemSettings {
  schoolName: string;
  academicYear: string;
  allowStudentPasswordResetRequest: boolean;
  defaultProctoringPolicy: ProctoringPolicy;
  maintenanceMode: boolean;
  supportContact: string;
}

export const SUBJECT_OPTIONS = [
  'Toán học',
  'Ngữ văn',
  'Tiếng Anh',
  'Vật lý',
  'Hóa học',
  'Sinh học',
  'Lịch sử',
  'Địa lý',
  'Giáo dục KT & PL',
  'Tin học',
] as const;

export const GRADE_LEVELS = ['10', '11', '12'] as const;

export const EXAM_TYPE_LABELS: Record<ExamType, string> = {
  REGULAR: 'Kiểm tra thường xuyên',
  QUIZ_15M: 'Kiểm tra 15 phút',
  MIDTERM: 'Kiểm tra giữa kỳ',
  FINAL: 'Kiểm tra cuối kỳ',
  MOCK_TEST: 'Thi thử THPT',
  PRACTICE: 'Luyện tập',
};

export const DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  EASY: 'Nhận biết',
  MEDIUM: 'Thông hiểu',
  HARD: 'Vận dụng',
  EXPERT: 'Vận dụng cao',
};

export const PROCTORING_POLICY_LABELS: Record<ProctoringPolicy, string> = {
  WARN_ONLY: 'Chỉ cảnh báo giáo viên',
  LOCK_ON_LIMIT: 'Khóa phiên thi khi vượt giới hạn',
  AUTO_SUBMIT_ON_LIMIT: 'Tự động nộp bài khi vượt giới hạn',
};

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { hashPassword } from './security.ts';
import type {
  ActivityLogRecord,
  ClassGroup,
  ExamAttemptSummary,
  ExamRecord,
  PasswordResetRequestRecord,
  ProctoringEventRecord,
  QuestionItem,
  SafeUser,
  SystemSettings,
  UserRole,
  UserStatus,
} from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'smart_exam_pro.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      grade_level TEXT NOT NULL,
      homeroom_teacher_id TEXT,
      academic_year TEXT NOT NULL DEFAULT '2025-2026',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN', 'TEACHER', 'STUDENT')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'LOCKED')),
      grade_level TEXT,
      class_id TEXT,
      assigned_class_ids TEXT NOT NULL DEFAULT '[]',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      active_session_id TEXT,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'MEDIUM',
      type TEXT NOT NULL DEFAULT 'MCQ',
      content TEXT NOT NULL,
      options TEXT NOT NULL DEFAULT '[]',
      correct_answer TEXT NOT NULL,
      explanation TEXT DEFAULT '',
      points REAL NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exams (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      exam_type TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      access_code TEXT,
      shuffle_questions INTEGER NOT NULL DEFAULT 1,
      shuffle_options INTEGER NOT NULL DEFAULT 1,
      require_camera INTEGER NOT NULL DEFAULT 0,
      proctoring_policy TEXT NOT NULL DEFAULT 'WARN_ONLY',
      max_violations INTEGER NOT NULL DEFAULT 3,
      show_score_after_submit INTEGER NOT NULL DEFAULT 1,
      show_answers_after_submit INTEGER NOT NULL DEFAULT 0,
      assigned_class_ids TEXT NOT NULL DEFAULT '[]',
      question_ids TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'PUBLISHED',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_attempts (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      session_token TEXT NOT NULL,
      question_order TEXT NOT NULL DEFAULT '[]',
      option_orders TEXT NOT NULL DEFAULT '{}',
      answers TEXT NOT NULL DEFAULT '{}',
      flagged_questions TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
      camera_active INTEGER NOT NULL DEFAULT 0,
      tab_switch_count INTEGER NOT NULL DEFAULT 0,
      blur_count INTEGER NOT NULL DEFAULT 0,
      disconnect_count INTEGER NOT NULL DEFAULT 0,
      device_conflict_count INTEGER NOT NULL DEFAULT 0,
      score REAL,
      max_score REAL,
      correct_count INTEGER,
      total_questions INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      last_saved_at TEXT NOT NULL,
      submitted_at TEXT,
      locked_reason TEXT,
      UNIQUE(exam_id, student_id),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS proctoring_events (
      id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL,
      exam_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'WARNING',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      username TEXT,
      role TEXT,
      action TEXT NOT NULL,
      target TEXT,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      full_name TEXT,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL,
      resolved_by TEXT,
      resolved_at TEXT
    );
  `);

  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();

  // 1. Seed mandatory first SUPER ADMIN account if not already present (never duplicate)
  const adminCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPER_ADMIN'")
    .get() as { cnt: number };

  let adminId = 'usr_super_admin';
  if (adminCountRow.cnt === 0) {
    const initialSecret = process.env.INITIAL_ADMIN_PASSWORD || 'QTS2@Admin2026!';
    const passwordHash = hashPassword(initialSecret);
    db.prepare(`
      INSERT INTO users (
        id, username, password_hash, full_name, email, role, status,
        grade_level, class_id, assigned_class_ids, must_change_password, created_at
      ) VALUES (?, ?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', NULL, NULL, '[]', 1, ?)
    `).run(adminId, 'admin', passwordHash, 'Quản trị viên hệ thống', 'admin@smartexampro.edu.vn', now);

    logActivity({
      userId: adminId,
      username: 'admin',
      role: 'SUPER_ADMIN',
      action: 'SYSTEM_BOOTSTRAP',
      target: 'users:admin',
      details: 'Khởi tạo tài khoản SUPER ADMIN mặc định lần đầu.',
      ipAddress: '127.0.0.1',
    });
  } else {
    const existingAdmin = db
      .prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1")
      .get() as { id: string } | undefined;
    if (existingAdmin) adminId = existingAdmin.id;
  }

  // 2. Seed initial THPT classes if empty
  const classCountRow = db.prepare('SELECT COUNT(*) as cnt FROM classes').get() as { cnt: number };
  if (classCountRow.cnt === 0) {
    const starterClasses = [
      { id: 'cls_10a1', name: '10A1', grade: '10' },
      { id: 'cls_10a2', name: '10A2', grade: '10' },
      { id: 'cls_11a1', name: '11A1', grade: '11' },
      { id: 'cls_11a2', name: '11A2', grade: '11' },
      { id: 'cls_12a1', name: '12A1', grade: '12' },
      { id: 'cls_12a2', name: '12A2', grade: '12' },
    ];
    const insertClass = db.prepare(
      "INSERT INTO classes (id, name, grade_level, academic_year, created_at) VALUES (?, ?, ?, '2025-2026', ?)"
    );
    for (const c of starterClasses) {
      insertClass.run(c.id, c.name, c.grade, now);
    }
  }

  // 3. Seed starter THPT question bank if empty
  const qCountRow = db.prepare('SELECT COUNT(*) as cnt FROM questions').get() as { cnt: number };
  if (qCountRow.cnt === 0) {
    const starterQuestions = [
      {
        id: 'q_math_12_01',
        subject: 'Toán học',
        grade_level: '12',
        topic: 'Ứng dụng đạo hàm',
        difficulty: 'EASY',
        type: 'MCQ',
        content: 'Cho hàm số y = x³ - 3x + 2. Điểm cực tiểu của đồ thị hàm số là điểm nào sau đây?',
        options: [
          { key: 'A', text: '(1; 0)' },
          { key: 'B', text: '(-1; 4)' },
          { key: 'C', text: '(0; 2)' },
          { key: 'D', text: '(2; 4)' },
        ],
        correct_answer: 'A',
        explanation: "y' = 3x² - 3 = 0 ⇔ x = ±1. Qua x = 1 đạo hàm đổi dấu từ âm sang dương nên (1; 0) là điểm cực tiểu.",
        points: 1,
      },
      {
        id: 'q_math_12_02',
        subject: 'Toán học',
        grade_level: '12',
        topic: 'Tích phân & Nguyên hàm',
        difficulty: 'MEDIUM',
        type: 'MCQ',
        content: 'Giá trị của tích phân ∫₀¹ (2x + eˣ) dx bằng bao nhiêu?',
        options: [
          { key: 'A', text: 'e' },
          { key: 'B', text: 'e + 1' },
          { key: 'C', text: 'e - 1' },
          { key: 'D', text: '2e' },
        ],
        correct_answer: 'A',
        explanation: 'Nguyên hàm là x² + eˣ. Thay cận từ 0 đến 1: (1 + e) - (0 + 1) = e.',
        points: 1,
      },
      {
        id: 'q_math_12_03',
        subject: 'Toán học',
        grade_level: '12',
        topic: 'Hình học không gian Oxyz',
        difficulty: 'MEDIUM',
        type: 'MCQ',
        content: 'Trong không gian Oxyz, mặt cầu (S): (x - 2)² + (y + 1)² + (z - 3)² = 16 có tâm I và bán kính R là:',
        options: [
          { key: 'A', text: 'I(2; -1; 3), R = 4' },
          { key: 'B', text: 'I(-2; 1; -3), R = 4' },
          { key: 'C', text: 'I(2; -1; 3), R = 16' },
          { key: 'D', text: 'I(2; 1; 3), R = 4' },
        ],
        correct_answer: 'A',
        explanation: 'Phương trình (x - a)² + (y - b)² + (z - c)² = R² có tâm I(a; b; c) và bán kính R = √16 = 4.',
        points: 1,
      },
      {
        id: 'q_math_12_04',
        subject: 'Toán học',
        grade_level: '12',
        topic: 'Logarit',
        difficulty: 'EASY',
        type: 'MCQ',
        content: 'Tập nghiệm của phương trình log₂(x - 1) = 3 là:',
        options: [
          { key: 'A', text: 'S = {9}' },
          { key: 'B', text: 'S = {7}' },
          { key: 'C', text: 'S = {10}' },
          { key: 'D', text: 'S = {8}' },
        ],
        correct_answer: 'A',
        explanation: 'Điều kiện x > 1. Phương trình tương đương x - 1 = 2³ = 8 ⇔ x = 9.',
        points: 1,
      },
      {
        id: 'q_phys_12_01',
        subject: 'Vật lý',
        grade_level: '12',
        topic: 'Dao động điều hòa',
        difficulty: 'EASY',
        type: 'MCQ',
        content: 'Một vật dao động điều hòa với phương trình x = 6cos(4πt + π/3) (cm). Tần số dao động của vật là:',
        options: [
          { key: 'A', text: '2 Hz' },
          { key: 'B', text: '4 Hz' },
          { key: 'C', text: '0,5 Hz' },
          { key: 'D', text: '4π Hz' },
        ],
        correct_answer: 'A',
        explanation: 'ω = 4π rad/s ⇒ f = ω / (2π) = 2 Hz.',
        points: 1,
      },
      {
        id: 'q_phys_12_02',
        subject: 'Vật lý',
        grade_level: '12',
        topic: 'Sóng cơ học',
        difficulty: 'MEDIUM',
        type: 'MCQ',
        content: 'Một sóng cơ truyền trong một môi trường với tốc độ 120 m/s và tần số 60 Hz. Bước sóng của sóng này bằng:',
        options: [
          { key: 'A', text: '2 m' },
          { key: 'B', text: '0,5 m' },
          { key: 'C', text: '7200 m' },
          { key: 'D', text: '1,5 m' },
        ],
        correct_answer: 'A',
        explanation: 'λ = v / f = 120 / 60 = 2 m.',
        points: 1,
      },
      {
        id: 'q_chem_12_01',
        subject: 'Hóa học',
        grade_level: '12',
        topic: 'Este - Lipit',
        difficulty: 'EASY',
        type: 'MCQ',
        content: 'Công thức phân tử của etyl axetat là:',
        options: [
          { key: 'A', text: 'CH₃COOC₂H₅' },
          { key: 'B', text: 'HCOOC₂H₅' },
          { key: 'C', text: 'C₂H₅COOCH₃' },
          { key: 'D', text: 'CH₃COOCH₃' },
        ],
        correct_answer: 'A',
        explanation: 'Etyl axetat được tạo từ axit axetic (CH₃COOH) và etanol (C₂H₅OH).',
        points: 1,
      },
      {
        id: 'q_eng_12_01',
        subject: 'Tiếng Anh',
        grade_level: '12',
        topic: 'Ngữ pháp - Thì động từ',
        difficulty: 'EASY',
        type: 'MCQ',
        content: 'By the time the teacher arrived in the exam room, all the students ______ their laptops.',
        options: [
          { key: 'A', text: 'had prepared' },
          { key: 'B', text: 'have prepared' },
          { key: 'C', text: 'were preparing' },
          { key: 'D', text: 'prepare' },
        ],
        correct_answer: 'A',
        explanation: 'Hành động xảy ra trước một thời điểm/hành động trong quá khứ dùng thì Quá khứ hoàn thành (had + V3/ed).',
        points: 1,
      },
      {
        id: 'q_eng_11_01',
        subject: 'Tiếng Anh',
        grade_level: '11',
        topic: 'Conditional Sentences',
        difficulty: 'MEDIUM',
        type: 'MCQ',
        content: 'If she ______ harder for the midterm test, she would achieve a higher score.',
        options: [
          { key: 'A', text: 'studied' },
          { key: 'B', text: 'studies' },
          { key: 'C', text: 'has studied' },
          { key: 'D', text: 'will study' },
        ],
        correct_answer: 'A',
        explanation: 'Câu điều kiện loại 2 diễn tả giả định không có thật ở hiện tại: If + S + V2/ed, S + would + V.',
        points: 1,
      },
      {
        id: 'q_math_10_01',
        subject: 'Toán học',
        grade_level: '10',
        topic: 'Mệnh đề & Tập hợp',
        difficulty: 'EASY',
        type: 'TRUE_FALSE',
        content: 'Số 2 là số nguyên tố chẵn duy nhất trong tập hợp số tự nhiên.',
        options: [
          { key: 'TRUE', text: 'Đúng' },
          { key: 'FALSE', text: 'Sai' },
        ],
        correct_answer: 'TRUE',
        explanation: 'Mọi số chẵn lớn hơn 2 đều chia hết cho 2 nên là hợp số; chỉ có số 2 là số nguyên tố chẵn.',
        points: 1,
      },
      {
        id: 'q_math_11_01',
        subject: 'Toán học',
        grade_level: '11',
        topic: 'Lượng giác',
        difficulty: 'EASY',
        type: 'MCQ',
        content: 'Giá trị của sin(π/6) + cos(π/3) bằng:',
        options: [
          { key: 'A', text: '1' },
          { key: 'B', text: '√3' },
          { key: 'C', text: '0' },
          { key: 'D', text: '1/2' },
        ],
        correct_answer: 'A',
        explanation: 'sin(π/6) = 1/2 và cos(π/3) = 1/2, tổng bằng 1.',
        points: 1,
      },
      {
        id: 'q_info_12_01',
        subject: 'Tin học',
        grade_level: '12',
        topic: 'An toàn thông tin',
        difficulty: 'MEDIUM',
        type: 'MCQ',
        content: 'Thuật toán băm mật khẩu (Password Hashing) kết hợp với Salt nhằm mục đích chính nào sau đây?',
        options: [
          { key: 'A', text: 'Chống tấn công bảng cầu vồng (Rainbow Table) và bảo vệ mật khẩu khi lộ CSDL' },
          { key: 'B', text: 'Giúp giải mã mật khẩu nhanh hơn khi người dùng quên' },
          { key: 'C', text: 'Nén dung lượng lưu trữ cơ sở dữ liệu' },
          { key: 'D', text: 'Tăng tốc độ truyền tải qua HTTP không mã hóa' },
        ],
        correct_answer: 'A',
        explanation: 'Salt ngẫu nhiên làm cho hai mật khẩu giống nhau tạo ra mã băm hoàn toàn khác nhau, vô hiệu hóa Rainbow Table.',
        points: 1,
      },
    ];

    const insertQ = db.prepare(`
      INSERT INTO questions (
        id, subject, grade_level, topic, difficulty, type, content,
        options, correct_answer, explanation, points, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const q of starterQuestions) {
      insertQ.run(
        q.id,
        q.subject,
        q.grade_level,
        q.topic,
        q.difficulty,
        q.type,
        q.content,
        JSON.stringify(q.options),
        q.correct_answer,
        q.explanation,
        q.points,
        adminId,
        now
      );
    }
  }

  // 4. Seed default system settings
  const defaultSettings: SystemSettings = {
    schoolName: 'Trường THPT Smart Exam Pro',
    academicYear: '2025 - 2026',
    allowStudentPasswordResetRequest: true,
    defaultProctoringPolicy: 'WARN_ONLY',
    maintenanceMode: false,
    supportContact: 'hotro@smartexampro.edu.vn',
  };
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [key, val] of Object.entries(defaultSettings)) {
    insertSetting.run(key, JSON.stringify(val), now);
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

export function mapUserRow(row: Record<string, unknown>): SafeUser {
  let assignedClassIds: string[] = [];
  try {
    assignedClassIds = JSON.parse(String(row.assigned_class_ids || '[]'));
  } catch {
    assignedClassIds = [];
  }
  return {
    id: String(row.id),
    username: String(row.username),
    fullName: String(row.full_name),
    email: row.email ? String(row.email) : null,
    role: row.role as UserRole,
    status: row.status as UserStatus,
    gradeLevel: row.grade_level ? String(row.grade_level) : null,
    classId: row.class_id ? String(row.class_id) : null,
    className: row.class_name ? String(row.class_name) : null,
    assignedClassIds,
    mustChangePassword: Boolean(row.must_change_password),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
  };
}

export function lookupUserById(userId: string): { user: SafeUser; activeSessionId: string | null } | null {
  const row = db
    .prepare(`
      SELECT u.*, c.name AS class_name
      FROM users u
      LEFT JOIN classes c ON u.class_id = c.id
      WHERE u.id = ?
    `)
    .get(userId) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    user: mapUserRow(row),
    activeSessionId: row.active_session_id ? String(row.active_session_id) : null,
  };
}

export function mapClassRow(row: Record<string, unknown>): ClassGroup {
  return {
    id: String(row.id),
    name: String(row.name),
    gradeLevel: String(row.grade_level),
    homeroomTeacherId: row.homeroom_teacher_id ? String(row.homeroom_teacher_id) : null,
    homeroomTeacherName: row.homeroom_teacher_name ? String(row.homeroom_teacher_name) : null,
    academicYear: String(row.academic_year),
    studentCount: typeof row.student_count === 'number' ? row.student_count : undefined,
    createdAt: String(row.created_at),
  };
}

export function mapQuestionRow(row: Record<string, unknown>, includeAnswer = true): QuestionItem {
  let options: { key: string; text: string }[] = [];
  try {
    options = JSON.parse(String(row.options || '[]'));
  } catch {
    options = [];
  }
  const base: QuestionItem = {
    id: String(row.id),
    subject: String(row.subject),
    gradeLevel: String(row.grade_level),
    topic: String(row.topic || ''),
    difficulty: row.difficulty as QuestionItem['difficulty'],
    type: row.type as QuestionItem['type'],
    content: String(row.content),
    options,
    points: Number(row.points || 1),
    createdBy: String(row.created_by),
    createdByName: row.created_by_name ? String(row.created_by_name) : undefined,
    createdAt: String(row.created_at),
  };
  if (includeAnswer) {
    base.correctAnswer = String(row.correct_answer);
    base.explanation = row.explanation ? String(row.explanation) : '';
  }
  return base;
}

export function mapExamRow(row: Record<string, unknown>, includeCode = false): ExamRecord {
  let assignedClassIds: string[] = [];
  let questionIds: { questionId: string; points: number }[] = [];
  try {
    assignedClassIds = JSON.parse(String(row.assigned_class_ids || '[]'));
  } catch {
    assignedClassIds = [];
  }
  try {
    questionIds = JSON.parse(String(row.question_ids || '[]'));
  } catch {
    questionIds = [];
  }
  const rec: ExamRecord = {
    id: String(row.id),
    title: String(row.title),
    subject: String(row.subject),
    gradeLevel: String(row.grade_level),
    examType: row.exam_type as ExamRecord['examType'],
    durationMinutes: Number(row.duration_minutes),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    hasAccessCode: Boolean(row.access_code && String(row.access_code).trim().length > 0),
    shuffleQuestions: Boolean(row.shuffle_questions),
    shuffleOptions: Boolean(row.shuffle_options),
    requireCamera: Boolean(row.require_camera),
    proctoringPolicy: row.proctoring_policy as ExamRecord['proctoringPolicy'],
    maxViolations: Number(row.max_violations || 3),
    showScoreAfterSubmit: Boolean(row.show_score_after_submit),
    showAnswersAfterSubmit: Boolean(row.show_answers_after_submit),
    assignedClassIds,
    questionIds,
    status: row.status as ExamRecord['status'],
    createdBy: String(row.created_by),
    createdByName: row.created_by_name ? String(row.created_by_name) : undefined,
    createdAt: String(row.created_at),
  };
  if (includeCode) {
    rec.accessCode = row.access_code ? String(row.access_code) : '';
  }
  return rec;
}

export function mapAttemptRow(row: Record<string, unknown>): ExamAttemptSummary {
  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(String(row.answers || '{}'));
  } catch {
    answers = {};
  }
  const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;

  return {
    id: String(row.id),
    examId: String(row.exam_id),
    examTitle: row.exam_title ? String(row.exam_title) : undefined,
    subject: row.subject ? String(row.subject) : undefined,
    studentId: String(row.student_id),
    studentName: row.student_name ? String(row.student_name) : undefined,
    studentUsername: row.student_username ? String(row.student_username) : undefined,
    className: row.class_name ? String(row.class_name) : undefined,
    status: row.status as ExamAttemptSummary['status'],
    cameraActive: Boolean(row.camera_active),
    tabSwitchCount: Number(row.tab_switch_count || 0),
    blurCount: Number(row.blur_count || 0),
    disconnectCount: Number(row.disconnect_count || 0),
    deviceConflictCount: Number(row.device_conflict_count || 0),
    answeredCount,
    totalQuestions: Number(row.total_questions || 0),
    score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
    maxScore: row.max_score !== null && row.max_score !== undefined ? Number(row.max_score) : null,
    correctCount: row.correct_count !== null && row.correct_count !== undefined ? Number(row.correct_count) : null,
    startedAt: String(row.started_at),
    lastSavedAt: String(row.last_saved_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    lockedReason: row.locked_reason ? String(row.locked_reason) : null,
  };
}

export function mapProctoringEventRow(row: Record<string, unknown>): ProctoringEventRecord {
  return {
    id: String(row.id),
    attemptId: String(row.attempt_id),
    examId: String(row.exam_id),
    examTitle: row.exam_title ? String(row.exam_title) : undefined,
    studentId: String(row.student_id),
    studentName: row.student_name ? String(row.student_name) : undefined,
    className: row.class_name ? String(row.class_name) : undefined,
    eventType: String(row.event_type),
    severity: (row.severity as ProctoringEventRecord['severity']) || 'WARNING',
    details: String(row.details || ''),
    createdAt: String(row.created_at),
  };
}

export function mapActivityLogRow(row: Record<string, unknown>): ActivityLogRecord {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    username: row.username ? String(row.username) : null,
    role: row.role ? String(row.role) : null,
    action: String(row.action),
    target: row.target ? String(row.target) : null,
    details: row.details ? String(row.details) : null,
    ipAddress: row.ip_address ? String(row.ip_address) : null,
    createdAt: String(row.created_at),
  };
}

export function mapResetRequestRow(row: Record<string, unknown>): PasswordResetRequestRecord {
  return {
    id: String(row.id),
    username: String(row.username),
    fullName: row.full_name ? String(row.full_name) : null,
    reason: row.reason ? String(row.reason) : null,
    status: row.status as PasswordResetRequestRecord['status'],
    createdAt: String(row.created_at),
    resolvedBy: row.resolved_by ? String(row.resolved_by) : null,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}

export function logActivity(entry: {
  userId?: string | null;
  username?: string | null;
  role?: string | null;
  action: string;
  target?: string | null;
  details?: string | null;
  ipAddress?: string | null;
}): void {
  try {
    db.prepare(`
      INSERT INTO activity_logs (id, user_id, username, role, action, target, details, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('log'),
      entry.userId ?? null,
      entry.username ?? null,
      entry.role ?? null,
      entry.action,
      entry.target ?? null,
      entry.details ?? null,
      entry.ipAddress ?? null,
      new Date().toISOString()
    );
  } catch (err) {
    console.error('Activity log write error:', err);
  }
}

export function getSystemSettings(): SystemSettings {
  const rows = db.prepare('SELECT key, value FROM system_settings').all() as { key: string; value: string }[];
  const map: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      map[r.key] = JSON.parse(r.value);
    } catch {
      map[r.key] = r.value;
    }
  }
  return {
    schoolName: String(map.schoolName || 'Trường THPT Smart Exam Pro'),
    academicYear: String(map.academicYear || '2025 - 2026'),
    allowStudentPasswordResetRequest: map.allowStudentPasswordResetRequest !== false,
    defaultProctoringPolicy:
      (map.defaultProctoringPolicy as SystemSettings['defaultProctoringPolicy']) || 'WARN_ONLY',
    maintenanceMode: Boolean(map.maintenanceMode),
    supportContact: String(map.supportContact || 'hotro@smartexampro.edu.vn'),
  };
}

export function exportSystemBackup(): Record<string, unknown> {
  return {
    exportedAt: new Date().toISOString(),
    version: '1.0',
    classes: db.prepare('SELECT * FROM classes').all(),
    users: db
      .prepare(
        'SELECT id, username, full_name, email, role, status, grade_level, class_id, assigned_class_ids, must_change_password, last_login_at, created_at FROM users'
      )
      .all(),
    questions: db.prepare('SELECT * FROM questions').all(),
    exams: db.prepare('SELECT * FROM exams').all(),
    exam_attempts: db.prepare('SELECT * FROM exam_attempts').all(),
    proctoring_events: db.prepare('SELECT * FROM proctoring_events').all(),
    system_settings: db.prepare('SELECT * FROM system_settings').all(),
  };
}

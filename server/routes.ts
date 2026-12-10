import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import type { Request, Response } from 'express';
import {
  db,
  exportSystemBackup,
  generateId,
  getSystemSettings,
  logActivity,
  lookupUserById,
  mapActivityLogRow,
  mapAttemptRow,
  mapClassRow,
  mapExamRow,
  mapProctoringEventRow,
  mapQuestionRow,
  mapResetRequestRow,
  mapUserRow,
} from './db.ts';
import {
  checkLoginRateLimit,
  clearFailedLogin,
  createAuthMiddleware,
  hashPassword,
  recordFailedLogin,
  requirePasswordUpdated,
  requireRole,
  signSessionToken,
  validatePasswordStrength,
  verifyPassword,
  type AuthenticatedRequest,
} from './security.ts';
import {
  generateExamResultsExcelBuffer,
  generateQuestionTemplateBuffer,
  generateStudentTemplateBuffer,
  parseQuestionsFromExcel,
  parseQuestionsFromWord,
  parseStudentsFromExcel,
} from './importers.ts';
import { broadcastToMonitors, sendToStudent } from './ws.ts';
import type {
  ExamAttemptSummary,
  ExamQuestionRef,
  QuestionItem,
  SafeUser,
  SystemSettings,
  UserRole,
} from '../shared/types.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function gradeAttempt(attemptId: string, finalStatus: 'SUBMITTED' | 'AUTO_SUBMITTED', reason?: string): ExamAttemptSummary | null {
  const attemptRow = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(attemptId) as
    | Record<string, unknown>
    | undefined;
  if (!attemptRow) return null;

  if (attemptRow.status === 'SUBMITTED' || attemptRow.status === 'AUTO_SUBMITTED') {
    return mapAttemptRow(attemptRow);
  }

  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(attemptRow.exam_id) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) return null;

  let questionRefs: ExamQuestionRef[] = [];
  let answers: Record<string, string> = {};
  try {
    questionRefs = JSON.parse(String(examRow.question_ids || '[]'));
  } catch {
    questionRefs = [];
  }
  try {
    answers = JSON.parse(String(attemptRow.answers || '{}'));
  } catch {
    answers = {};
  }

  const qIds = questionRefs.map((r) => r.questionId);
  let maxScore = 0;
  let earnedScore = 0;
  let correctCount = 0;

  if (qIds.length > 0) {
    const placeholders = qIds.map(() => '?').join(',');
    const questionRows = db
      .prepare(`SELECT id, type, correct_answer, points FROM questions WHERE id IN (${placeholders})`)
      .all(...qIds) as Array<{ id: string; type: string; correct_answer: string; points: number }>;

    const qMap = new Map(questionRows.map((q) => [q.id, q]));

    for (const ref of questionRefs) {
      const q = qMap.get(ref.questionId);
      if (!q) continue;
      const pts = Number(ref.points || q.points || 1);
      maxScore += pts;
      const studentAns = String(answers[q.id] || '').trim().toUpperCase();
      const correctAns = String(q.correct_answer || '').trim().toUpperCase();
      if (studentAns && studentAns === correctAns) {
        earnedScore += pts;
        correctCount += 1;
      }
    }
  }

  // Normalize score to 10-point Vietnamese THPT scale if maxScore > 0
  const scaledScore = maxScore > 0 ? Math.round((earnedScore / maxScore) * 10 * 100) / 100 : 0;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE exam_attempts
    SET status = ?, score = ?, max_score = 10, correct_count = ?, submitted_at = ?, last_saved_at = ?, locked_reason = COALESCE(?, locked_reason)
    WHERE id = ? AND status IN ('IN_PROGRESS', 'LOCKED')
  `).run(finalStatus, scaledScore, correctCount, now, now, reason ?? null, attemptId);

  const updated = db
    .prepare(`
      SELECT a.*, u.full_name AS student_name, u.username AS student_username, c.name AS class_name, e.title AS exam_title, e.subject
      FROM exam_attempts a
      JOIN users u ON a.student_id = u.id
      LEFT JOIN classes c ON u.class_id = c.id
      JOIN exams e ON a.exam_id = e.id
      WHERE a.id = ?
    `)
    .get(attemptId) as Record<string, unknown>;

  const summary = mapAttemptRow(updated);
  broadcastToMonitors('attempt:submitted', summary);
  return summary;
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(lookupUserById);

  // ==================== PUBLIC ENDPOINTS ====================
  router.get('/public/config', (_req: Request, res: Response) => {
    const settings = getSystemSettings();
    res.json({
      schoolName: settings.schoolName,
      academicYear: settings.academicYear,
      allowStudentPasswordResetRequest: settings.allowStudentPasswordResetRequest,
      maintenanceMode: settings.maintenanceMode,
      supportContact: settings.supportContact,
    });
  });

  router.post('/auth/login', (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const ip = req.ip || 'unknown';
    const rateKey = `${ip}:${username.toLowerCase()}`;

    const rate = checkLoginRateLimit(rateKey);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.`,
      });
      return;
    }

    if (!username || !password) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      return;
    }

    const row = db
      .prepare(`
        SELECT u.*, c.name AS class_name
        FROM users u
        LEFT JOIN classes c ON u.class_id = c.id
        WHERE LOWER(u.username) = LOWER(?)
      `)
      .get(username) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(password, String(row.password_hash))) {
      recordFailedLogin(rateKey);
      logActivity({
        username,
        action: 'LOGIN_FAILED',
        target: `users:${username}`,
        details: 'Sai tên đăng nhập hoặc mật khẩu.',
        ipAddress: ip,
      });
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
      return;
    }

    if (row.status !== 'ACTIVE') {
      logActivity({
        userId: String(row.id),
        username: String(row.username),
        role: String(row.role),
        action: 'LOGIN_BLOCKED_LOCKED',
        details: 'Tài khoản đang bị khóa.',
        ipAddress: ip,
      });
      res.status(403).json({
        error: 'Tài khoản của bạn đang bị khóa. Vui lòng liên hệ giáo viên hoặc quản trị viên.',
      });
      return;
    }

    clearFailedLogin(rateKey);
    const sessionId = generateId('sess');
    const now = new Date().toISOString();

    db.prepare('UPDATE users SET active_session_id = ?, last_login_at = ? WHERE id = ?').run(
      sessionId,
      now,
      row.id
    );

    const user = mapUserRow({ ...row, last_login_at: now });

    // Check if student is currently in an active exam from another device/session
    if (user.role === 'STUDENT') {
      const activeAttempts = db
        .prepare("SELECT id, exam_id, session_token FROM exam_attempts WHERE student_id = ? AND status = 'IN_PROGRESS'")
        .all(user.id) as Array<{ id: string; exam_id: string; session_token: string }>;

      for (const att of activeAttempts) {
        if (att.session_token !== sessionId) {
          db.prepare('UPDATE exam_attempts SET device_conflict_count = device_conflict_count + 1, session_token = ? WHERE id = ?').run(
            sessionId,
            att.id
          );
          const evId = generateId('proc');
          const detail = 'Phát hiện đăng nhập tài khoản học sinh từ thiết bị/trình duyệt khác khi đang làm bài.';
          db.prepare(`
            INSERT INTO proctoring_events (id, attempt_id, exam_id, student_id, event_type, severity, details, created_at)
            VALUES (?, ?, ?, ?, 'DEVICE_CONFLICT', 'CRITICAL', ?, ?)
          `).run(evId, att.id, att.exam_id, user.id, detail, now);

          broadcastToMonitors('proctoring:alert', {
            id: evId,
            attemptId: att.id,
            examId: att.exam_id,
            studentId: user.id,
            studentName: user.fullName,
            eventType: 'DEVICE_CONFLICT',
            severity: 'CRITICAL',
            details: detail,
            createdAt: now,
          });
        }
      }
    }

    const token = signSessionToken({
      userId: user.id,
      role: user.role,
      sessionId,
    });

    logActivity({
      userId: user.id,
      username: user.username,
      role: user.role,
      action: 'LOGIN_SUCCESS',
      details: `Đăng nhập thành công (${user.role}).`,
      ipAddress: ip,
    });

    res.json({ token, user });
  });

  router.post('/auth/forgot-password', (req: Request, res: Response) => {
    const settings = getSystemSettings();
    if (!settings.allowStudentPasswordResetRequest) {
      res.status(403).json({ error: 'Chức năng gửi yêu cầu khôi phục mật khẩu hiện đang tạm tắt.' });
      return;
    }

    const username = String(req.body?.username || '').trim();
    const reason = String(req.body?.reason || '').trim().slice(0, 300);

    if (!username) {
      res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập cần khôi phục.' });
      return;
    }

    const user = db
      .prepare('SELECT id, username, full_name, role FROM users WHERE LOWER(username) = LOWER(?)')
      .get(username) as { id: string; username: string; full_name: string; role: string } | undefined;

    if (!user) {
      // Generic positive response to prevent username enumeration, or friendly guidance
      res.json({
        message: 'Nếu tài khoản tồn tại trong hệ thống, yêu cầu đặt lại mật khẩu đã được chuyển đến Quản trị viên.',
      });
      return;
    }

    if (user.role === 'SUPER_ADMIN') {
      res.json({
        message:
          'Tài khoản Quản trị viên tối cao sử dụng quy trình khôi phục bảo mật qua cấu hình máy chủ (INITIAL_ADMIN_PASSWORD / biến môi trường).',
      });
      return;
    }

    db.prepare(`
      INSERT INTO password_reset_requests (id, username, full_name, reason, status, created_at)
      VALUES (?, ?, ?, ?, 'PENDING', ?)
    `).run(generateId('rst'), user.username, user.full_name, reason || 'Quên mật khẩu đăng nhập', new Date().toISOString());

    logActivity({
      userId: user.id,
      username: user.username,
      role: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      details: reason || 'Yêu cầu đặt lại mật khẩu từ trang đăng nhập.',
      ipAddress: req.ip || null,
    });

    res.json({
      message: 'Yêu cầu cấp lại mật khẩu đã được gửi tới Quản trị viên / Giáo viên phụ trách.',
    });
  });

  // ==================== AUTHENTICATED ENDPOINTS ====================
  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  router.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const userId = req.authUser!.id;

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Mật khẩu mới không được trùng với mật khẩu hiện tại.' });
      return;
    }

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
      | { password_hash: string }
      | undefined;

    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Mật khẩu hiện tại không chính xác.' });
      return;
    }

    const newHash = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(newHash, userId);

    logActivity({
      userId,
      username: req.authUser!.username,
      role: req.authUser!.role,
      action: 'PASSWORD_CHANGED',
      details: 'Người dùng đã đổi mật khẩu thành công.',
      ipAddress: req.ip || null,
    });

    const updated = lookupUserById(userId);
    res.json({ user: updated?.user });
  });

  router.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    db.prepare('UPDATE users SET active_session_id = NULL WHERE id = ? AND active_session_id = ?').run(
      req.authUser!.id,
      req.sessionId || ''
    );
    logActivity({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      role: req.authUser!.role,
      action: 'LOGOUT',
      ipAddress: req.ip || null,
    });
    res.json({ ok: true });
  });

  // ==================== ADMIN & TEACHER ROUTES ====================
  const adminRouter = express.Router();
  adminRouter.use(requireAuth, requirePasswordUpdated, requireRole('SUPER_ADMIN', 'TEACHER'));

  adminRouter.get('/overview', (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const isSuperAdmin = user.role === 'SUPER_ADMIN';

    const studentCount = (
      isSuperAdmin
        ? db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'STUDENT'").get()
        : user.assignedClassIds.length > 0
        ? db
            .prepare(
              `SELECT COUNT(*) as cnt FROM users WHERE role = 'STUDENT' AND class_id IN (${user.assignedClassIds
                .map(() => '?')
                .join(',')})`
            )
            .get(...user.assignedClassIds)
        : db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'STUDENT'").get()
    ) as { cnt: number };

    const teacherCount = (db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'TEACHER'").get() as {
      cnt: number;
    }).cnt;
    const questionCount = (db.prepare('SELECT COUNT(*) as cnt FROM questions').get() as { cnt: number }).cnt;
    const examCount = (
      isSuperAdmin
        ? db.prepare('SELECT COUNT(*) as cnt FROM exams').get()
        : db.prepare('SELECT COUNT(*) as cnt FROM exams WHERE created_by = ?').get(user.id)
    ) as { cnt: number };

    const activeAttemptsCount = (
      db.prepare("SELECT COUNT(*) as cnt FROM exam_attempts WHERE status = 'IN_PROGRESS'").get() as {
        cnt: number;
      }
    ).cnt;

    const recentAlerts = db
      .prepare(`
        SELECT p.*, u.full_name AS student_name, c.name AS class_name, e.title AS exam_title
        FROM proctoring_events p
        JOIN users u ON p.student_id = u.id
        LEFT JOIN classes c ON u.class_id = c.id
        JOIN exams e ON p.exam_id = e.id
        ${isSuperAdmin ? '' : 'WHERE e.created_by = ?'}
        ORDER BY p.created_at DESC
        LIMIT 12
      `)
      .all(...(isSuperAdmin ? [] : [user.id])) as Record<string, unknown>[];

    const scoreBuckets = db
      .prepare(`
        SELECT
          SUM(CASE WHEN a.score >= 8 THEN 1 ELSE 0 END) AS gioi,
          SUM(CASE WHEN a.score >= 6.5 AND a.score < 8 THEN 1 ELSE 0 END) AS kha,
          SUM(CASE WHEN a.score >= 5 AND a.score < 6.5 THEN 1 ELSE 0 END) AS trungbinh,
          SUM(CASE WHEN a.score < 5 THEN 1 ELSE 0 END) AS yeu
        FROM exam_attempts a
        JOIN exams e ON a.exam_id = e.id
        WHERE a.score IS NOT NULL ${isSuperAdmin ? '' : 'AND e.created_by = ?'}
      `)
      .get(...(isSuperAdmin ? [] : [user.id])) as Record<string, number | null>;

    const examsBySubject = db
      .prepare(`
        SELECT subject, COUNT(*) as count
        FROM exams
        ${isSuperAdmin ? '' : 'WHERE created_by = ?'}
        GROUP BY subject
        ORDER BY count DESC
      `)
      .all(...(isSuperAdmin ? [] : [user.id])) as Array<{ subject: string; count: number }>;

    const pendingResetCount = (
      db.prepare("SELECT COUNT(*) as cnt FROM password_reset_requests WHERE status = 'PENDING'").get() as {
        cnt: number;
      }
    ).cnt;

    res.json({
      stats: {
        studentCount: studentCount.cnt,
        teacherCount,
        questionCount,
        examCount: examCount.cnt,
        activeAttemptsCount,
        pendingResetCount,
      },
      scoreDistribution: [
        { label: 'Giỏi (8.0 - 10)', count: Number(scoreBuckets?.gioi || 0) },
        { label: 'Khá (6.5 - 7.9)', count: Number(scoreBuckets?.kha || 0) },
        { label: 'Trung bình (5.0 - 6.4)', count: Number(scoreBuckets?.trungbinh || 0) },
        { label: 'Cần cố gắng (< 5.0)', count: Number(scoreBuckets?.yeu || 0) },
      ],
      examsBySubject,
      recentAlerts: recentAlerts.map(mapProctoringEventRow),
    });
  });

  // Classes management
  adminRouter.get('/classes', (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const rows = db
      .prepare(`
        SELECT c.*, u.full_name AS homeroom_teacher_name,
          (SELECT COUNT(*) FROM users s WHERE s.class_id = c.id AND s.role = 'STUDENT') AS student_count
        FROM classes c
        LEFT JOIN users u ON c.homeroom_teacher_id = u.id
        ORDER BY c.grade_level ASC, c.name ASC
      `)
      .all() as Record<string, unknown>[];

    let mapped = rows.map(mapClassRow);
    if (user.role === 'TEACHER' && user.assignedClassIds.length > 0) {
      mapped = mapped.filter((c) => user.assignedClassIds.includes(c.id));
    }
    res.json({ classes: mapped });
  });

  adminRouter.post('/classes', requireRole('SUPER_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const gradeLevel = String(req.body?.gradeLevel || '12').trim();
    const homeroomTeacherId = req.body?.homeroomTeacherId ? String(req.body.homeroomTeacherId) : null;
    const academicYear = String(req.body?.academicYear || '2025-2026').trim();

    if (!name || !['10', '11', '12'].includes(gradeLevel)) {
      res.status(400).json({ error: 'Tên lớp và khối (10, 11, 12) không hợp lệ.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM classes WHERE LOWER(name) = LOWER(?)').get(name);
    if (exists) {
      res.status(409).json({ error: `Lớp ${name} đã tồn tại.` });
      return;
    }

    const id = generateId('cls');
    db.prepare(
      'INSERT INTO classes (id, name, grade_level, homeroom_teacher_id, academic_year, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, name, gradeLevel, homeroomTeacherId, academicYear, new Date().toISOString());

    logActivity({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      role: req.authUser!.role,
      action: 'CLASS_CREATED',
      target: `classes:${name}`,
      ipAddress: req.ip || null,
    });

    const row = db
      .prepare(
        "SELECT c.*, u.full_name AS homeroom_teacher_name, 0 as student_count FROM classes c LEFT JOIN users u ON c.homeroom_teacher_id = u.id WHERE c.id = ?"
      )
      .get(id) as Record<string, unknown>;
    res.status(201).json({ classItem: mapClassRow(row) });
  });

  adminRouter.put('/classes/:id', requireRole('SUPER_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const { id } = req.params;
    const name = String(req.body?.name || '').trim();
    const gradeLevel = String(req.body?.gradeLevel || '').trim();
    const homeroomTeacherId = req.body?.homeroomTeacherId ? String(req.body.homeroomTeacherId) : null;

    if (!name || !['10', '11', '12'].includes(gradeLevel)) {
      res.status(400).json({ error: 'Thông tin lớp học không hợp lệ.' });
      return;
    }

    db.prepare('UPDATE classes SET name = ?, grade_level = ?, homeroom_teacher_id = ? WHERE id = ?').run(
      name,
      gradeLevel,
      homeroomTeacherId,
      id
    );
    const row = db
      .prepare(`
        SELECT c.*, u.full_name AS homeroom_teacher_name,
          (SELECT COUNT(*) FROM users s WHERE s.class_id = c.id AND s.role = 'STUDENT') AS student_count
        FROM classes c LEFT JOIN users u ON c.homeroom_teacher_id = u.id WHERE c.id = ?
      `)
      .get(id) as Record<string, unknown>;
    res.json({ classItem: mapClassRow(row) });
  });

  adminRouter.delete('/classes/:id', requireRole('SUPER_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const { id } = req.params;
    db.prepare('DELETE FROM classes WHERE id = ?').run(id);
    logActivity({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      role: req.authUser!.role,
      action: 'CLASS_DELETED',
      target: `classes:${id}`,
      ipAddress: req.ip || null,
    });
    res.json({ ok: true });
  });

  // Users management (Students + Teachers)
  adminRouter.get('/users', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const roleFilter = req.query.role ? String(req.query.role) : null;

    let rows = db
      .prepare(`
        SELECT u.*, c.name AS class_name
        FROM users u
        LEFT JOIN classes c ON u.class_id = c.id
        ORDER BY u.created_at DESC
      `)
      .all() as Record<string, unknown>[];

    let users = rows.map(mapUserRow);

    if (caller.role === 'TEACHER') {
      // Teachers can only manage students (scoped to assigned classes if configured)
      users = users.filter((u) => {
        if (u.role !== 'STUDENT') return false;
        if (caller.assignedClassIds.length > 0 && u.classId) {
          return caller.assignedClassIds.includes(u.classId);
        }
        return true;
      });
    } else if (roleFilter) {
      users = users.filter((u) => u.role === roleFilter);
    }

    res.json({ users });
  });

  adminRouter.post('/users', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim();
    const email = req.body?.email ? String(req.body.email).trim() : null;
    const requestedRole = String(req.body?.role || 'STUDENT') as UserRole;
    const classId = req.body?.classId ? String(req.body.classId) : null;
    const gradeLevel = req.body?.gradeLevel ? String(req.body.gradeLevel) : null;
    const assignedClassIds = Array.isArray(req.body?.assignedClassIds)
      ? req.body.assignedClassIds.map(String)
      : [];
    const mustChangePassword = req.body?.mustChangePassword !== false ? 1 : 0;

    // Strict RBAC checks on server
    if (requestedRole === 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Không thể tạo thêm tài khoản SUPER ADMIN từ giao diện quản lý.' });
      return;
    }
    if (caller.role === 'TEACHER' && requestedRole !== 'STUDENT') {
      res.status(403).json({ error: 'Giáo viên chỉ được phép tạo tài khoản Học sinh.' });
      return;
    }
    if (
      caller.role === 'TEACHER' &&
      caller.assignedClassIds.length > 0 &&
      classId &&
      !caller.assignedClassIds.includes(classId)
    ) {
      res.status(403).json({ error: 'Bạn chỉ có thể thêm học sinh vào các lớp được phân công.' });
      return;
    }

    if (!username || username.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      res.status(400).json({ error: 'Tên đăng nhập tối thiểu 3 ký tự, chỉ gồm chữ, số, dấu chấm, gạch dưới.' });
      return;
    }
    if (!fullName) {
      res.status(400).json({ error: 'Vui lòng nhập họ và tên.' });
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(username);
    if (exists) {
      res.status(409).json({ error: `Tên đăng nhập "${username}" đã tồn tại.` });
      return;
    }

    const id = generateId('usr');
    const hash = hashPassword(password);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO users (
        id, username, password_hash, full_name, email, role, status,
        grade_level, class_id, assigned_class_ids, must_change_password, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?)
    `).run(
      id,
      username,
      hash,
      fullName,
      email,
      requestedRole,
      gradeLevel,
      requestedRole === 'STUDENT' ? classId : null,
      JSON.stringify(requestedRole === 'TEACHER' ? assignedClassIds : []),
      mustChangePassword,
      now
    );

    logActivity({
      userId: caller.id,
      username: caller.username,
      role: caller.role,
      action: 'USER_CREATED',
      target: `users:${username}`,
      details: `Tạo tài khoản ${requestedRole} (${fullName})`,
      ipAddress: req.ip || null,
    });

    const created = lookupUserById(id);
    res.status(201).json({ user: created?.user });
  });

  adminRouter.put('/users/:id', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const targetId = String(req.params.id);
    const existing = lookupUserById(targetId);

    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }

    const target = existing.user;
    if (caller.role === 'TEACHER' && target.role !== 'STUDENT') {
      res.status(403).json({ error: 'Giáo viên không có quyền chỉnh sửa tài khoản Quản trị hoặc Giáo viên khác.' });
      return;
    }
    if (target.role === 'SUPER_ADMIN' && caller.id !== target.id) {
      res.status(403).json({ error: 'Không thể chỉnh sửa tài khoản SUPER ADMIN khác.' });
      return;
    }

    const fullName = req.body?.fullName ? String(req.body.fullName).trim() : target.fullName;
    const email = req.body?.email !== undefined ? (req.body.email ? String(req.body.email).trim() : null) : target.email;
    const status = req.body?.status === 'LOCKED' || req.body?.status === 'ACTIVE' ? req.body.status : target.status;
    const classId = req.body?.classId !== undefined ? (req.body.classId ? String(req.body.classId) : null) : target.classId;
    const gradeLevel =
      req.body?.gradeLevel !== undefined ? (req.body.gradeLevel ? String(req.body.gradeLevel) : null) : target.gradeLevel;
    const assignedClassIds =
      caller.role === 'SUPER_ADMIN' && Array.isArray(req.body?.assignedClassIds)
        ? req.body.assignedClassIds.map(String)
        : target.assignedClassIds;

    if (target.role === 'SUPER_ADMIN' && status === 'LOCKED') {
      res.status(400).json({ error: 'Không thể tự khóa tài khoản SUPER ADMIN.' });
      return;
    }

    // Never allow role escalation via PUT
    db.prepare(`
      UPDATE users
      SET full_name = ?, email = ?, status = ?, class_id = ?, grade_level = ?, assigned_class_ids = ?
      WHERE id = ?
    `).run(fullName, email, status, classId, gradeLevel, JSON.stringify(assignedClassIds), targetId);

    if (req.body?.newPassword) {
      const pw = String(req.body.newPassword);
      const pwErr = validatePasswordStrength(pw);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }
      const forceChange = req.body?.mustChangePassword === false ? 0 : 1;
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?').run(
        hashPassword(pw),
        forceChange,
        targetId
      );
    }

    logActivity({
      userId: caller.id,
      username: caller.username,
      role: caller.role,
      action: 'USER_UPDATED',
      target: `users:${target.username}`,
      details: `Cập nhật trạng thái=${status}${req.body?.newPassword ? ', đặt lại mật khẩu' : ''}`,
      ipAddress: req.ip || null,
    });

    res.json({ user: lookupUserById(targetId)?.user });
  });

  adminRouter.delete('/users/:id', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const targetId = String(req.params.id);
    const existing = lookupUserById(targetId);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }
    if (existing.user.role === 'SUPER_ADMIN' || existing.user.id === caller.id) {
      res.status(403).json({ error: 'Không thể xóa tài khoản SUPER ADMIN hoặc chính bạn.' });
      return;
    }
    if (caller.role === 'TEACHER' && existing.user.role !== 'STUDENT') {
      res.status(403).json({ error: 'Giáo viên chỉ được xóa tài khoản Học sinh.' });
      return;
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    logActivity({
      userId: caller.id,
      username: caller.username,
      role: caller.role,
      action: 'USER_DELETED',
      target: `users:${existing.user.username}`,
      ipAddress: req.ip || null,
    });
    res.json({ ok: true });
  });

  // Bulk Excel import for Students
  adminRouter.post('/users/import-excel', upload.single('file'), (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    if (!req.file) {
      res.status(400).json({ error: 'Vui lòng chọn tệp Excel (.xlsx, .xls, .csv).' });
      return;
    }

    const { rows, errors } = parseStudentsFromExcel(req.file.buffer);
    const allClasses = db.prepare('SELECT id, name, grade_level FROM classes').all() as Array<{
      id: string;
      name: string;
      grade_level: string;
    }>;
    const classByName = new Map(allClasses.map((c) => [c.name.toLowerCase(), c]));

    let createdCount = 0;
    const skipped: string[] = [...errors];
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      for (const r of rows) {
        const dup = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(r.username);
        if (dup) {
          skipped.push(`Tài khoản "${r.username}" đã tồn tại.`);
          continue;
        }

        let classId: string | null = null;
        if (r.className) {
          const found = classByName.get(r.className.toLowerCase());
          if (found) {
            classId = found.id;
          } else if (caller.role === 'SUPER_ADMIN') {
            const newCid = generateId('cls');
            db.prepare(
              "INSERT INTO classes (id, name, grade_level, academic_year, created_at) VALUES (?, ?, ?, '2025-2026', ?)"
            ).run(newCid, r.className, r.gradeLevel, now);
            classByName.set(r.className.toLowerCase(), {
              id: newCid,
              name: r.className,
              grade_level: r.gradeLevel,
            });
            classId = newCid;
          }
        }

        if (
          caller.role === 'TEACHER' &&
          caller.assignedClassIds.length > 0 &&
          classId &&
          !caller.assignedClassIds.includes(classId)
        ) {
          skipped.push(`"${r.username}": Lớp ${r.className} không nằm trong phân công của bạn.`);
          continue;
        }

        db.prepare(`
          INSERT INTO users (
            id, username, password_hash, full_name, email, role, status,
            grade_level, class_id, assigned_class_ids, must_change_password, created_at
          ) VALUES (?, ?, ?, ?, ?, 'STUDENT', 'ACTIVE', ?, ?, '[]', 1, ?)
        `).run(generateId('usr'), r.username, hashPassword(r.password), r.fullName, r.email, r.gradeLevel, classId, now);
        createdCount += 1;
      }
    });

    tx();

    logActivity({
      userId: caller.id,
      username: caller.username,
      role: caller.role,
      action: 'STUDENTS_BULK_IMPORTED',
      details: `Đã nhập ${createdCount} học sinh từ Excel.`,
      ipAddress: req.ip || null,
    });

    res.json({ createdCount, skipped });
  });

  adminRouter.get('/templates/students-excel', (_req: Request, res: Response) => {
    const buf = generateStudentTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="mau_nhap_hoc_sinh.xlsx"');
    res.send(buf);
  });

  adminRouter.get('/templates/questions-excel', (_req: Request, res: Response) => {
    const buf = generateQuestionTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="mau_ngan_hang_cau_hoi.xlsx"');
    res.send(buf);
  });

  // Question Bank
  adminRouter.get('/questions', (req: AuthenticatedRequest, res: Response) => {
    const subject = req.query.subject ? String(req.query.subject) : null;
    const grade = req.query.gradeLevel ? String(req.query.gradeLevel) : null;

    let sql = `
      SELECT q.*, u.full_name AS created_by_name
      FROM questions q
      LEFT JOIN users u ON q.created_by = u.id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (subject) {
      sql += ' AND q.subject = ?';
      params.push(subject);
    }
    if (grade) {
      sql += ' AND q.grade_level = ?';
      params.push(grade);
    }
    sql += ' ORDER BY q.created_at DESC';

    const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
    res.json({ questions: rows.map((r) => mapQuestionRow(r, true)) });
  });

  adminRouter.post('/questions', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const subject = String(req.body?.subject || '').trim();
    const gradeLevel = String(req.body?.gradeLevel || '12').trim();
    const topic = String(req.body?.topic || 'Tổng hợp').trim();
    const difficulty = String(req.body?.difficulty || 'MEDIUM');
    const type = String(req.body?.type || 'MCQ');
    const content = String(req.body?.content || '').trim();
    const options = Array.isArray(req.body?.options) ? req.body.options : [];
    const correctAnswer = String(req.body?.correctAnswer || '').trim();
    const explanation = String(req.body?.explanation || '').trim();
    const points = Number(req.body?.points || 1) || 1;

    if (!subject || !content || !correctAnswer) {
      res.status(400).json({ error: 'Vui lòng nhập môn học, nội dung câu hỏi và đáp án đúng.' });
      return;
    }

    const id = generateId('q');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO questions (
        id, subject, grade_level, topic, difficulty, type, content,
        options, correct_answer, explanation, points, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      subject,
      gradeLevel,
      topic,
      difficulty,
      type,
      content,
      JSON.stringify(options),
      correctAnswer,
      explanation,
      points,
      caller.id,
      now
    );

    const row = db
      .prepare('SELECT q.*, u.full_name AS created_by_name FROM questions q LEFT JOIN users u ON q.created_by = u.id WHERE q.id = ?')
      .get(id) as Record<string, unknown>;
    res.status(201).json({ question: mapQuestionRow(row, true) });
  });

  adminRouter.put('/questions/:id', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const existing = db.prepare('SELECT created_by FROM questions WHERE id = ?').get(id) as
      | { created_by: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }
    if (caller.role === 'TEACHER' && existing.created_by !== caller.id) {
      res.status(403).json({ error: 'Bạn chỉ có thể chỉnh sửa câu hỏi do mình tạo.' });
      return;
    }

    db.prepare(`
      UPDATE questions
      SET subject = ?, grade_level = ?, topic = ?, difficulty = ?, type = ?,
          content = ?, options = ?, correct_answer = ?, explanation = ?, points = ?
      WHERE id = ?
    `).run(
      String(req.body?.subject || 'Toán học'),
      String(req.body?.gradeLevel || '12'),
      String(req.body?.topic || ''),
      String(req.body?.difficulty || 'MEDIUM'),
      String(req.body?.type || 'MCQ'),
      String(req.body?.content || ''),
      JSON.stringify(Array.isArray(req.body?.options) ? req.body.options : []),
      String(req.body?.correctAnswer || ''),
      String(req.body?.explanation || ''),
      Number(req.body?.points || 1) || 1,
      id
    );

    const row = db
      .prepare('SELECT q.*, u.full_name AS created_by_name FROM questions q LEFT JOIN users u ON q.created_by = u.id WHERE q.id = ?')
      .get(id) as Record<string, unknown>;
    res.json({ question: mapQuestionRow(row, true) });
  });

  adminRouter.delete('/questions/:id', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const existing = db.prepare('SELECT created_by FROM questions WHERE id = ?').get(id) as
      | { created_by: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }
    if (caller.role === 'TEACHER' && existing.created_by !== caller.id) {
      res.status(403).json({ error: 'Bạn chỉ có thể xóa câu hỏi do mình tạo.' });
      return;
    }
    db.prepare('DELETE FROM questions WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  adminRouter.post('/questions/import-excel', upload.single('file'), (req: AuthenticatedRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Vui lòng chọn tệp Excel.' });
      return;
    }
    const fallbackSubject = String(req.body?.subject || 'Toán học');
    const fallbackGrade = String(req.body?.gradeLevel || '12');
    const { rows, errors } = parseQuestionsFromExcel(req.file.buffer, fallbackSubject, fallbackGrade);

    const createdIds: string[] = [];
    const now = new Date().toISOString();
    const insert = db.prepare(`
      INSERT INTO questions (
        id, subject, grade_level, topic, difficulty, type, content,
        options, correct_answer, explanation, points, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const tx = db.transaction(() => {
      for (const q of rows) {
        const id = generateId('q');
        insert.run(
          id,
          q.subject,
          q.gradeLevel,
          q.topic,
          q.difficulty,
          q.type,
          q.content,
          JSON.stringify(q.options),
          q.correctAnswer,
          q.explanation,
          q.points,
          req.authUser!.id,
          now
        );
        createdIds.push(id);
      }
    });
    tx();

    res.json({ createdCount: createdIds.length, createdIds, errors });
  });

  adminRouter.post('/questions/import-word', upload.single('file'), async (req: AuthenticatedRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Vui lòng chọn tệp Word (.docx).' });
      return;
    }
    try {
      const subject = String(req.body?.subject || 'Toán học');
      const gradeLevel = String(req.body?.gradeLevel || '12');
      const { rows, errors } = await parseQuestionsFromWord(req.file.buffer, subject, gradeLevel);

      const createdIds: string[] = [];
      const now = new Date().toISOString();
      const insert = db.prepare(`
        INSERT INTO questions (
          id, subject, grade_level, topic, difficulty, type, content,
          options, correct_answer, explanation, points, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const tx = db.transaction(() => {
        for (const q of rows) {
          const id = generateId('q');
          insert.run(
            id,
            q.subject,
            q.gradeLevel,
            q.topic,
            q.difficulty,
            q.type,
            q.content,
            JSON.stringify(q.options),
            q.correctAnswer,
            q.explanation,
            q.points,
            req.authUser!.id,
            now
          );
          createdIds.push(id);
        }
      });
      tx();

      res.json({ createdCount: createdIds.length, createdIds, errors });
    } catch (err) {
      res.status(400).json({ error: 'Không thể đọc tệp Word. Đảm bảo tệp có định dạng .docx hợp lệ.' });
    }
  });

  // Exams Management
  adminRouter.get('/exams', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const rows = db
      .prepare(`
        SELECT e.*, u.full_name AS created_by_name
        FROM exams e
        LEFT JOIN users u ON e.created_by = u.id
        ${caller.role === 'SUPER_ADMIN' ? '' : 'WHERE e.created_by = ?'}
        ORDER BY e.created_at DESC
      `)
      .all(...(caller.role === 'SUPER_ADMIN' ? [] : [caller.id])) as Record<string, unknown>[];

    res.json({ exams: rows.map((r) => mapExamRow(r, true)) });
  });

  adminRouter.post('/exams', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const title = String(req.body?.title || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const gradeLevel = String(req.body?.gradeLevel || '12').trim();
    const examType = String(req.body?.examType || 'REGULAR');
    const durationMinutes = Math.max(1, Number(req.body?.durationMinutes || 45));
    const startTime = String(req.body?.startTime || new Date().toISOString());
    const endTime = String(req.body?.endTime || new Date(Date.now() + 7 * 86400000).toISOString());
    const accessCode = req.body?.accessCode ? String(req.body.accessCode).trim() : null;
    const shuffleQuestions = req.body?.shuffleQuestions !== false ? 1 : 0;
    const shuffleOptions = req.body?.shuffleOptions !== false ? 1 : 0;
    const requireCamera = req.body?.requireCamera ? 1 : 0;
    const proctoringPolicy = String(req.body?.proctoringPolicy || 'WARN_ONLY');
    const maxViolations = Math.max(1, Number(req.body?.maxViolations || 3));
    const showScoreAfterSubmit = req.body?.showScoreAfterSubmit !== false ? 1 : 0;
    const showAnswersAfterSubmit = req.body?.showAnswersAfterSubmit ? 1 : 0;
    const assignedClassIds = Array.isArray(req.body?.assignedClassIds) ? req.body.assignedClassIds.map(String) : [];
    const questionIds = Array.isArray(req.body?.questionIds) ? req.body.questionIds : [];
    const status = String(req.body?.status || 'PUBLISHED');

    if (!title || !subject || questionIds.length === 0) {
      res.status(400).json({ error: 'Vui lòng nhập tên bài kiểm tra, môn học và chọn ít nhất 1 câu hỏi.' });
      return;
    }

    const id = generateId('exm');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO exams (
        id, title, subject, grade_level, exam_type, duration_minutes,
        start_time, end_time, access_code, shuffle_questions, shuffle_options,
        require_camera, proctoring_policy, max_violations,
        show_score_after_submit, show_answers_after_submit,
        assigned_class_ids, question_ids, status, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      title,
      subject,
      gradeLevel,
      examType,
      durationMinutes,
      startTime,
      endTime,
      accessCode,
      shuffleQuestions,
      shuffleOptions,
      requireCamera,
      proctoringPolicy,
      maxViolations,
      showScoreAfterSubmit,
      showAnswersAfterSubmit,
      JSON.stringify(assignedClassIds),
      JSON.stringify(questionIds),
      status,
      caller.id,
      now
    );

    logActivity({
      userId: caller.id,
      username: caller.username,
      role: caller.role,
      action: 'EXAM_CREATED',
      target: `exams:${id}`,
      details: `Tạo đề "${title}" (${questionIds.length} câu, ${assignedClassIds.length} lớp)`,
      ipAddress: req.ip || null,
    });

    const row = db
      .prepare('SELECT e.*, u.full_name AS created_by_name FROM exams e LEFT JOIN users u ON e.created_by = u.id WHERE e.id = ?')
      .get(id) as Record<string, unknown>;
    res.status(201).json({ exam: mapExamRow(row, true) });
  });

  adminRouter.put('/exams/:id', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const existing = db.prepare('SELECT created_by FROM exams WHERE id = ?').get(id) as
      | { created_by: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy bài kiểm tra.' });
      return;
    }
    if (caller.role === 'TEACHER' && existing.created_by !== caller.id) {
      res.status(403).json({ error: 'Bạn chỉ có thể chỉnh sửa đề thi do mình tạo.' });
      return;
    }

    db.prepare(`
      UPDATE exams SET
        title = ?, subject = ?, grade_level = ?, exam_type = ?, duration_minutes = ?,
        start_time = ?, end_time = ?, access_code = ?, shuffle_questions = ?, shuffle_options = ?,
        require_camera = ?, proctoring_policy = ?, max_violations = ?,
        show_score_after_submit = ?, show_answers_after_submit = ?,
        assigned_class_ids = ?, question_ids = ?, status = ?
      WHERE id = ?
    `).run(
      String(req.body?.title || ''),
      String(req.body?.subject || ''),
      String(req.body?.gradeLevel || '12'),
      String(req.body?.examType || 'REGULAR'),
      Math.max(1, Number(req.body?.durationMinutes || 45)),
      String(req.body?.startTime || new Date().toISOString()),
      String(req.body?.endTime || new Date().toISOString()),
      req.body?.accessCode ? String(req.body.accessCode).trim() : null,
      req.body?.shuffleQuestions !== false ? 1 : 0,
      req.body?.shuffleOptions !== false ? 1 : 0,
      req.body?.requireCamera ? 1 : 0,
      String(req.body?.proctoringPolicy || 'WARN_ONLY'),
      Math.max(1, Number(req.body?.maxViolations || 3)),
      req.body?.showScoreAfterSubmit !== false ? 1 : 0,
      req.body?.showAnswersAfterSubmit ? 1 : 0,
      JSON.stringify(Array.isArray(req.body?.assignedClassIds) ? req.body.assignedClassIds : []),
      JSON.stringify(Array.isArray(req.body?.questionIds) ? req.body.questionIds : []),
      String(req.body?.status || 'PUBLISHED'),
      id
    );

    const row = db
      .prepare('SELECT e.*, u.full_name AS created_by_name FROM exams e LEFT JOIN users u ON e.created_by = u.id WHERE e.id = ?')
      .get(id) as Record<string, unknown>;
    res.json({ exam: mapExamRow(row, true) });
  });

  adminRouter.delete('/exams/:id', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const existing = db.prepare('SELECT created_by FROM exams WHERE id = ?').get(id) as
      | { created_by: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy bài kiểm tra.' });
      return;
    }
    if (caller.role === 'TEACHER' && existing.created_by !== caller.id) {
      res.status(403).json({ error: 'Bạn chỉ có thể xóa đề thi do mình tạo.' });
      return;
    }
    db.prepare('DELETE FROM exams WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  adminRouter.get('/exams/:id/attempts', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const exam = db.prepare('SELECT id, title, created_by FROM exams WHERE id = ?').get(id) as
      | { id: string; title: string; created_by: string }
      | undefined;
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy bài kiểm tra.' });
      return;
    }
    if (caller.role === 'TEACHER' && exam.created_by !== caller.id) {
      res.status(403).json({ error: 'Bạn không có quyền xem kết quả của đề thi này.' });
      return;
    }

    const rows = db
      .prepare(`
        SELECT a.*, u.full_name AS student_name, u.username AS student_username, c.name AS class_name, e.title AS exam_title, e.subject
        FROM exam_attempts a
        JOIN users u ON a.student_id = u.id
        LEFT JOIN classes c ON u.class_id = c.id
        JOIN exams e ON a.exam_id = e.id
        WHERE a.exam_id = ?
        ORDER BY a.submitted_at DESC, a.started_at DESC
      `)
      .all(id) as Record<string, unknown>[];

    res.json({ attempts: rows.map(mapAttemptRow) });
  });

  adminRouter.get('/exams/:id/export-excel', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const exam = db.prepare('SELECT id, title, created_by FROM exams WHERE id = ?').get(id) as
      | { id: string; title: string; created_by: string }
      | undefined;
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy bài kiểm tra.' });
      return;
    }
    if (caller.role === 'TEACHER' && exam.created_by !== caller.id) {
      res.status(403).json({ error: 'Không có quyền xuất kết quả đề thi này.' });
      return;
    }

    const rows = db
      .prepare(`
        SELECT a.*, u.full_name AS student_name, u.username AS student_username, c.name AS class_name, e.title AS exam_title, e.subject
        FROM exam_attempts a
        JOIN users u ON a.student_id = u.id
        LEFT JOIN classes c ON u.class_id = c.id
        JOIN exams e ON a.exam_id = e.id
        WHERE a.exam_id = ?
        ORDER BY c.name ASC, u.full_name ASC
      `)
      .all(id) as Record<string, unknown>[];

    const mapped = rows.map(mapAttemptRow);
    const buf = generateExamResultsExcelBuffer(
      exam.title,
      mapped.map((m) => ({
        studentUsername: m.studentUsername || '',
        studentName: m.studentName || '',
        className: m.className || '',
        status: m.status,
        score: m.score,
        maxScore: m.maxScore,
        correctCount: m.correctCount,
        totalQuestions: m.totalQuestions,
        tabSwitchCount: m.tabSwitchCount,
        blurCount: m.blurCount,
        disconnectCount: m.disconnectCount,
        startedAt: m.startedAt,
        submittedAt: m.submittedAt,
      }))
    );

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="ket_qua_${id}.xlsx"`);
    res.send(buf);
  });

  // Live Proctoring & Monitoring
  adminRouter.get('/monitoring/live', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const isSuper = caller.role === 'SUPER_ADMIN';

    const attempts = db
      .prepare(`
        SELECT a.*, u.full_name AS student_name, u.username AS student_username, c.name AS class_name, e.title AS exam_title, e.subject
        FROM exam_attempts a
        JOIN users u ON a.student_id = u.id
        LEFT JOIN classes c ON u.class_id = c.id
        JOIN exams e ON a.exam_id = e.id
        ${isSuper ? '' : 'WHERE e.created_by = ?'}
        ORDER BY
          CASE WHEN a.status = 'IN_PROGRESS' THEN 0 WHEN a.status = 'LOCKED' THEN 1 ELSE 2 END,
          a.last_saved_at DESC
        LIMIT 80
      `)
      .all(...(isSuper ? [] : [caller.id])) as Record<string, unknown>[];

    const events = db
      .prepare(`
        SELECT p.*, u.full_name AS student_name, c.name AS class_name, e.title AS exam_title
        FROM proctoring_events p
        JOIN users u ON p.student_id = u.id
        LEFT JOIN classes c ON u.class_id = c.id
        JOIN exams e ON p.exam_id = e.id
        ${isSuper ? '' : 'WHERE e.created_by = ?'}
        ORDER BY p.created_at DESC
        LIMIT 60
      `)
      .all(...(isSuper ? [] : [caller.id])) as Record<string, unknown>[];

    res.json({
      attempts: attempts.map(mapAttemptRow),
      events: events.map(mapProctoringEventRow),
    });
  });

  adminRouter.post('/attempts/:attemptId/action', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { attemptId } = req.params;
    const action = String(req.body?.action || '');

    const attempt = db
      .prepare(`
        SELECT a.*, e.created_by AS exam_owner
        FROM exam_attempts a
        JOIN exams e ON a.exam_id = e.id
        WHERE a.id = ?
      `)
      .get(attemptId) as (Record<string, unknown> & { exam_owner: string }) | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Không tìm thấy phiên làm bài.' });
      return;
    }
    if (caller.role === 'TEACHER' && attempt.exam_owner !== caller.id) {
      res.status(403).json({ error: 'Không có quyền can thiệp phiên thi này.' });
      return;
    }

    if (action === 'UNLOCK') {
      db.prepare("UPDATE exam_attempts SET status = 'IN_PROGRESS', locked_reason = NULL WHERE id = ?").run(attemptId);
      sendToStudent(String(attempt.student_id), 'attempt:unlocked', { attemptId });
      logActivity({
        userId: caller.id,
        username: caller.username,
        role: caller.role,
        action: 'ATTEMPT_UNLOCKED',
        target: `attempt:${attemptId}`,
        ipAddress: req.ip || null,
      });
      res.json({ ok: true, status: 'IN_PROGRESS' });
      return;
    }

    if (action === 'LOCK') {
      const reason = String(req.body?.reason || 'Giáo viên đã tạm khóa phiên thi để kiểm tra.');
      db.prepare("UPDATE exam_attempts SET status = 'LOCKED', locked_reason = ? WHERE id = ?").run(reason, attemptId);
      sendToStudent(String(attempt.student_id), 'attempt:locked', { attemptId, reason });
      logActivity({
        userId: caller.id,
        username: caller.username,
        role: caller.role,
        action: 'ATTEMPT_LOCKED_BY_TEACHER',
        target: `attempt:${attemptId}`,
        details: reason,
        ipAddress: req.ip || null,
      });
      res.json({ ok: true, status: 'LOCKED' });
      return;
    }

    if (action === 'FORCE_SUBMIT') {
      const summary = gradeAttempt(String(attemptId), 'AUTO_SUBMITTED', 'Giáo viên thu bài trực tiếp.');
      sendToStudent(String(attempt.student_id), 'attempt:force_submitted', { attemptId, summary });
      logActivity({
        userId: caller.id,
        username: caller.username,
        role: caller.role,
        action: 'ATTEMPT_FORCE_SUBMITTED',
        target: `attempt:${attemptId}`,
        ipAddress: req.ip || null,
      });
      res.json({ ok: true, summary });
      return;
    }

    res.status(400).json({ error: 'Hành động không hợp lệ.' });
  });

  // Password Reset Requests
  adminRouter.get('/reset-requests', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const rows = db
      .prepare(`
        SELECT r.*
        FROM password_reset_requests r
        LEFT JOIN users u ON LOWER(r.username) = LOWER(u.username)
        ${caller.role === 'SUPER_ADMIN' ? '' : "WHERE u.role = 'STUDENT'"}
        ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
        LIMIT 50
      `)
      .all() as Record<string, unknown>[];

    res.json({ requests: rows.map(mapResetRequestRow) });
  });

  adminRouter.post('/reset-requests/:id/resolve', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const { id } = req.params;
    const action = String(req.body?.action || 'APPROVE');
    const newPassword = String(req.body?.newPassword || '');

    const reqRow = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;

    if (!reqRow) {
      res.status(404).json({ error: 'Không tìm thấy yêu cầu.' });
      return;
    }

    const targetUser = db
      .prepare('SELECT id, role FROM users WHERE LOWER(username) = LOWER(?)')
      .get(String(reqRow.username)) as { id: string; role: string } | undefined;

    if (caller.role === 'TEACHER' && targetUser?.role !== 'STUDENT') {
      res.status(403).json({ error: 'Giáo viên chỉ có quyền cấp lại mật khẩu cho Học sinh.' });
      return;
    }

    const now = new Date().toISOString();
    if (action === 'REJECT') {
      db.prepare("UPDATE password_reset_requests SET status = 'REJECTED', resolved_by = ?, resolved_at = ? WHERE id = ?").run(
        caller.username,
        now,
        id
      );
      res.json({ ok: true });
      return;
    }

    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    if (targetUser) {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(
        hashPassword(newPassword),
        targetUser.id
      );
    }

    db.prepare("UPDATE password_reset_requests SET status = 'RESOLVED', resolved_by = ?, resolved_at = ? WHERE id = ?").run(
      caller.username,
      now,
      id
    );

    logActivity({
      userId: caller.id,
      username: caller.username,
      role: caller.role,
      action: 'PASSWORD_RESET_RESOLVED',
      target: `users:${reqRow.username}`,
      ipAddress: req.ip || null,
    });

    res.json({ ok: true });
  });

  adminRouter.get('/activity-logs', (req: AuthenticatedRequest, res: Response) => {
    const caller = req.authUser!;
    const rows = db
      .prepare(`
        SELECT * FROM activity_logs
        ${caller.role === 'SUPER_ADMIN' ? '' : 'WHERE user_id = ?'}
        ORDER BY created_at DESC
        LIMIT 120
      `)
      .all(...(caller.role === 'SUPER_ADMIN' ? [] : [caller.id])) as Record<string, unknown>[];

    res.json({ logs: rows.map(mapActivityLogRow) });
  });

  // ==================== SUPER ADMIN ONLY ROUTES ====================
  const superRouter = express.Router();
  superRouter.use(requireAuth, requirePasswordUpdated, requireRole('SUPER_ADMIN'));

  superRouter.get('/settings', (_req: Request, res: Response) => {
    res.json({ settings: getSystemSettings() });
  });

  superRouter.put('/settings', (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as Partial<SystemSettings>;
    const current = getSystemSettings();
    const next: SystemSettings = {
      schoolName: body.schoolName !== undefined ? String(body.schoolName).trim() : current.schoolName,
      academicYear: body.academicYear !== undefined ? String(body.academicYear).trim() : current.academicYear,
      allowStudentPasswordResetRequest:
        body.allowStudentPasswordResetRequest !== undefined
          ? Boolean(body.allowStudentPasswordResetRequest)
          : current.allowStudentPasswordResetRequest,
      defaultProctoringPolicy: body.defaultProctoringPolicy || current.defaultProctoringPolicy,
      maintenanceMode:
        body.maintenanceMode !== undefined ? Boolean(body.maintenanceMode) : current.maintenanceMode,
      supportContact: body.supportContact !== undefined ? String(body.supportContact).trim() : current.supportContact,
    };

    const now = new Date().toISOString();
    const upsert = db.prepare(
      'INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    for (const [k, v] of Object.entries(next)) {
      upsert.run(k, JSON.stringify(v), now);
    }

    logActivity({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      role: req.authUser!.role,
      action: 'SETTINGS_UPDATED',
      details: 'Cập nhật cấu hình hệ thống.',
      ipAddress: req.ip || null,
    });

    res.json({ settings: next });
  });

  superRouter.get('/backup', (req: AuthenticatedRequest, res: Response) => {
    const backup = exportSystemBackup();
    logActivity({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      role: req.authUser!.role,
      action: 'SYSTEM_BACKUP_EXPORTED',
      ipAddress: req.ip || null,
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="smart_exam_pro_backup_${Date.now()}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  });

  // ==================== STUDENT ROUTES ====================
  const studentRouter = express.Router();
  studentRouter.use(requireAuth, requirePasswordUpdated, requireRole('STUDENT'));

  studentRouter.get('/exams', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const rows = db
      .prepare(`
        SELECT e.*, u.full_name AS created_by_name
        FROM exams e
        LEFT JOIN users u ON e.created_by = u.id
        WHERE e.status IN ('PUBLISHED', 'CLOSED')
        ORDER BY e.start_time DESC
      `)
      .all() as Record<string, unknown>[];

    const attempts = db
      .prepare('SELECT * FROM exam_attempts WHERE student_id = ?')
      .all(student.id) as Record<string, unknown>[];
    const attemptByExam = new Map(attempts.map((a) => [String(a.exam_id), a]));

    const visibleExams = rows
      .map((r) => mapExamRow(r, false))
      .filter((exam) => {
        // Must be assigned to student's class (or grade if no specific classes)
        if (exam.assignedClassIds.length > 0) {
          return student.classId ? exam.assignedClassIds.includes(student.classId) : false;
        }
        return !student.gradeLevel || exam.gradeLevel === student.gradeLevel;
      })
      .map((exam) => {
        const att = attemptByExam.get(exam.id);
        return {
          ...exam,
          attemptSummary: att
            ? {
                id: String(att.id),
                status: att.status as ExamAttemptSummary['status'],
                score:
                  exam.showScoreAfterSubmit && att.score !== null && att.score !== undefined
                    ? Number(att.score)
                    : null,
                maxScore: att.max_score ? Number(att.max_score) : 10,
                submittedAt: att.submitted_at ? String(att.submitted_at) : null,
                startedAt: String(att.started_at),
              }
            : null,
        };
      });

    res.json({ exams: visibleExams });
  });

  studentRouter.post('/exams/:id/start', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const examId = String(req.params.id);
    const accessCode = String(req.body?.accessCode || '').trim();
    const cameraGranted = Boolean(req.body?.cameraGranted);

    const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
      | Record<string, unknown>
      | undefined;
    if (!examRow || examRow.status !== 'PUBLISHED') {
      res.status(404).json({ error: 'Bài kiểm tra không tồn tại hoặc chưa được mở.' });
      return;
    }

    const exam = mapExamRow(examRow, true);
    if (exam.assignedClassIds.length > 0 && (!student.classId || !exam.assignedClassIds.includes(student.classId))) {
      res.status(403).json({ error: 'Bạn không thuộc danh sách lớp được giao bài kiểm tra này.' });
      return;
    }

    const nowMs = Date.now();
    const startMs = new Date(exam.startTime).getTime();
    const endMs = new Date(exam.endTime).getTime();

    if (exam.examType !== 'PRACTICE' && nowMs < startMs) {
      res.status(400).json({ error: 'Chưa đến thời gian mở bài kiểm tra này.' });
      return;
    }
    if (exam.examType !== 'PRACTICE' && nowMs > endMs) {
      res.status(400).json({ error: 'Đã quá thời gian làm bài kiểm tra này.' });
      return;
    }

    // Check existing attempt
    const existingAtt = db
      .prepare('SELECT * FROM exam_attempts WHERE exam_id = ? AND student_id = ?')
      .get(examId, student.id) as Record<string, unknown> | undefined;

    if (existingAtt) {
      if (existingAtt.status === 'SUBMITTED' || existingAtt.status === 'AUTO_SUBMITTED') {
        res.status(409).json({ error: 'Bạn đã hoàn thành và nộp bài kiểm tra này rồi.' });
        return;
      }
      if (existingAtt.status === 'LOCKED') {
        res.status(403).json({
          error: `Phiên thi của bạn đang bị khóa (${existingAtt.locked_reason || 'Vi phạm quy chế'}). Vui lòng liên hệ giáo viên để mở khóa.`,
        });
        return;
      }
    } else {
      // Only check access code on first start
      if (exam.accessCode && exam.accessCode !== accessCode) {
        res.status(403).json({ error: 'Mã dự thi không chính xác.' });
        return;
      }
      if (exam.requireCamera && !cameraGranted) {
        res.status(400).json({ error: 'Kỳ thi yêu cầu cấp quyền camera trước khi bắt đầu.' });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    let attemptId: string;
    let questionOrder: string[] = [];
    let optionOrders: Record<string, string[]> = {};
    let savedAnswers: Record<string, string> = {};
    let flaggedQuestions: string[] = [];
    let startedAt = nowIso;

    if (existingAtt) {
      attemptId = String(existingAtt.id);
      questionOrder = JSON.parse(String(existingAtt.question_order || '[]'));
      optionOrders = JSON.parse(String(existingAtt.option_orders || '{}'));
      savedAnswers = JSON.parse(String(existingAtt.answers || '{}'));
      flaggedQuestions = JSON.parse(String(existingAtt.flagged_questions || '[]'));
      startedAt = String(existingAtt.started_at);

      if (String(existingAtt.session_token) !== (req.sessionId || '')) {
        db.prepare('UPDATE exam_attempts SET device_conflict_count = device_conflict_count + 1, session_token = ? WHERE id = ?').run(
          req.sessionId || '',
          attemptId
        );
      }
    } else {
      attemptId = generateId('att');
      const baseRefs = exam.questionIds;
      const orderedRefs = exam.shuffleQuestions ? shuffleArray(baseRefs) : baseRefs;
      questionOrder = orderedRefs.map((r) => r.questionId);

      // Load questions to compute option shuffle
      const placeholders = questionOrder.map(() => '?').join(',');
      const qRows =
        questionOrder.length > 0
          ? (db
              .prepare(`SELECT id, options, type FROM questions WHERE id IN (${placeholders})`)
              .all(...questionOrder) as Array<{ id: string; options: string; type: string }>)
          : [];

      for (const qr of qRows) {
        const opts = JSON.parse(qr.options || '[]') as Array<{ key: string; text: string }>;
        const keys = opts.map((o) => o.key);
        optionOrders[qr.id] =
          exam.shuffleOptions && qr.type === 'MCQ' ? shuffleArray(keys) : keys;
      }

      db.prepare(`
        INSERT INTO exam_attempts (
          id, exam_id, student_id, session_token, question_order, option_orders,
          answers, flagged_questions, status, camera_active, total_questions,
          started_at, last_saved_at
        ) VALUES (?, ?, ?, ?, ?, ?, '{}', '[]', 'IN_PROGRESS', ?, ?, ?, ?)
      `).run(
        attemptId,
        examId,
        student.id,
        req.sessionId || '',
        JSON.stringify(questionOrder),
        JSON.stringify(optionOrders),
        cameraGranted ? 1 : 0,
        questionOrder.length,
        nowIso,
        nowIso
      );

      if (exam.requireCamera && cameraGranted) {
        db.prepare(`
          INSERT INTO proctoring_events (id, attempt_id, exam_id, student_id, event_type, severity, details, created_at)
          VALUES (?, ?, ?, ?, 'CAMERA_GRANTED', 'INFO', 'Học sinh đã bật camera giám sát hợp lệ.', ?)
        `).run(generateId('proc'), attemptId, examId, student.id, nowIso);
      }

      broadcastToMonitors('attempt:started', {
        attemptId,
        examId,
        examTitle: exam.title,
        studentId: student.id,
        studentName: student.fullName,
        className: student.className,
        cameraActive: cameraGranted,
        startedAt: nowIso,
      });
    }

    // Check remaining seconds
    const elapsedSec = Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000);
    const durationSec = exam.durationMinutes * 60;
    const untilEndSec =
      exam.examType === 'PRACTICE'
        ? durationSec
        : Math.max(0, Math.floor((endMs - Date.now()) / 1000));
    const remainingSeconds = Math.max(0, Math.min(durationSec - elapsedSec, untilEndSec));

    if (remainingSeconds <= 0) {
      const summary = gradeAttempt(attemptId, 'AUTO_SUBMITTED', 'Hết thời gian làm bài.');
      res.status(409).json({
        error: 'Thời gian làm bài đã kết thúc và bài thi đã được tự động nộp.',
        summary,
      });
      return;
    }

    // Fetch sanitized questions (NEVER send correct_answer or explanation!)
    const placeholders = questionOrder.map(() => '?').join(',');
    const rawQuestions =
      questionOrder.length > 0
        ? (db
            .prepare(`SELECT * FROM questions WHERE id IN (${placeholders})`)
            .all(...questionOrder) as Record<string, unknown>[])
        : [];
    const qById = new Map(rawQuestions.map((r) => [String(r.id), mapQuestionRow(r, false)]));

    const sanitizedQuestions: QuestionItem[] = [];
    for (const qId of questionOrder) {
      const q = qById.get(qId);
      if (!q) continue;
      const orderKeys = optionOrders[qId];
      if (orderKeys && orderKeys.length > 0) {
        const optMap = new Map(q.options.map((o) => [o.key, o]));
        q.options = orderKeys.map((k) => optMap.get(k)).filter(Boolean) as QuestionItem['options'];
      }
      sanitizedQuestions.push(q);
    }

    // Never expose accessCode to student
    const safeExam = { ...exam };
    delete safeExam.accessCode;

    res.json({
      attemptId,
      exam: safeExam,
      questions: sanitizedQuestions,
      answers: savedAnswers,
      flaggedQuestions,
      remainingSeconds,
      startedAt,
    });
  });

  studentRouter.put('/attempts/:attemptId/save', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const { attemptId } = req.params;
    const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
    const flaggedQuestions = Array.isArray(req.body?.flaggedQuestions) ? req.body.flaggedQuestions.map(String) : [];

    const attempt = db
      .prepare(`
        SELECT a.*, e.duration_minutes, e.end_time, e.exam_type
        FROM exam_attempts a
        JOIN exams e ON a.exam_id = e.id
        WHERE a.id = ? AND a.student_id = ?
      `)
      .get(attemptId, student.id) as Record<string, unknown> | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Không tìm thấy phiên làm bài.' });
      return;
    }
    if (attempt.status !== 'IN_PROGRESS') {
      res.status(409).json({ error: 'Phiên làm bài đã kết thúc hoặc bị khóa.', status: attempt.status });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE exam_attempts
      SET answers = ?, flagged_questions = ?, last_saved_at = ?
      WHERE id = ? AND student_id = ? AND status = 'IN_PROGRESS'
    `).run(JSON.stringify(answers), JSON.stringify(flaggedQuestions), nowIso, attemptId, student.id);

    // Check server deadline
    const startedMs = new Date(String(attempt.started_at)).getTime();
    const maxEndMs = startedMs + Number(attempt.duration_minutes) * 60 * 1000 + 5000;
    const examEndMs = new Date(String(attempt.end_time)).getTime() + 5000;
    const expired =
      Date.now() > maxEndMs || (attempt.exam_type !== 'PRACTICE' && Date.now() > examEndMs);

    if (expired) {
      const summary = gradeAttempt(String(attemptId), 'AUTO_SUBMITTED', 'Hết giờ làm bài.');
      res.json({ autoSubmitted: true, summary, lastSavedAt: nowIso });
      return;
    }

    const answeredCount = Object.values(answers as Record<string, unknown>).filter(
      (v) => String(v || '').trim().length > 0
    ).length;

    broadcastToMonitors('attempt:progress', {
      attemptId,
      examId: String(attempt.exam_id),
      studentId: student.id,
      answeredCount,
      lastSavedAt: nowIso,
    });

    res.json({ ok: true, lastSavedAt: nowIso });
  });

  studentRouter.post('/attempts/:attemptId/proctor', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const { attemptId } = req.params;
    const eventType = String(req.body?.eventType || '');
    const details = String(req.body?.details || '').slice(0, 300);

    const attempt = db
      .prepare(`
        SELECT a.*, e.proctoring_policy, e.max_violations, e.title AS exam_title
        FROM exam_attempts a
        JOIN exams e ON a.exam_id = e.id
        WHERE a.id = ? AND a.student_id = ?
      `)
      .get(attemptId, student.id) as Record<string, unknown> | undefined;

    if (!attempt || attempt.status !== 'IN_PROGRESS') {
      res.json({ ok: true, status: attempt?.status || 'CLOSED' });
      return;
    }

    const now = new Date().toISOString();
    let severity: 'INFO' | 'WARNING' | 'CRITICAL' = 'WARNING';

    if (eventType === 'CAMERA_GRANTED') {
      severity = 'INFO';
      db.prepare('UPDATE exam_attempts SET camera_active = 1 WHERE id = ?').run(attemptId);
    } else if (eventType === 'CAMERA_LOST' || eventType === 'CAMERA_DENIED') {
      severity = 'CRITICAL';
      db.prepare('UPDATE exam_attempts SET camera_active = 0 WHERE id = ?').run(attemptId);
    } else if (eventType === 'TAB_SWITCH') {
      db.prepare('UPDATE exam_attempts SET tab_switch_count = tab_switch_count + 1 WHERE id = ?').run(attemptId);
    } else if (eventType === 'WINDOW_BLUR' || eventType === 'FULLSCREEN_EXIT') {
      db.prepare('UPDATE exam_attempts SET blur_count = blur_count + 1 WHERE id = ?').run(attemptId);
    } else if (eventType === 'RECONNECTED') {
      severity = 'INFO';
    }

    const evId = generateId('proc');
    db.prepare(`
      INSERT INTO proctoring_events (id, attempt_id, exam_id, student_id, event_type, severity, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(evId, attemptId, attempt.exam_id, student.id, eventType, severity, details, now);

    // Re-read counts
    const updated = db
      .prepare('SELECT tab_switch_count, blur_count FROM exam_attempts WHERE id = ?')
      .get(attemptId) as { tab_switch_count: number; blur_count: number };

    const totalViolations = updated.tab_switch_count + updated.blur_count;
    const maxViolations = Math.max(2, Number(attempt.max_violations || 3)); // Never punish on a single warning
    const policy = String(attempt.proctoring_policy || 'WARN_ONLY');

    let resultingStatus = 'IN_PROGRESS';
    let summary: ExamAttemptSummary | null = null;

    if (
      (eventType === 'TAB_SWITCH' || eventType === 'WINDOW_BLUR' || eventType === 'FULLSCREEN_EXIT') &&
      totalViolations >= maxViolations
    ) {
      if (policy === 'LOCK_ON_LIMIT') {
        resultingStatus = 'LOCKED';
        const reason = `Vượt quá giới hạn rời trang thi (${totalViolations}/${maxViolations} lần).`;
        db.prepare("UPDATE exam_attempts SET status = 'LOCKED', locked_reason = ? WHERE id = ?").run(
          reason,
          attemptId
        );
        db.prepare(`
          INSERT INTO proctoring_events (id, attempt_id, exam_id, student_id, event_type, severity, details, created_at)
          VALUES (?, ?, ?, ?, 'EXAM_LOCKED', 'CRITICAL', ?, ?)
        `).run(generateId('proc'), attemptId, attempt.exam_id, student.id, reason, now);
      } else if (policy === 'AUTO_SUBMIT_ON_LIMIT') {
        resultingStatus = 'AUTO_SUBMITTED';
        summary = gradeAttempt(
          String(attemptId),
          'AUTO_SUBMITTED',
          `Tự động nộp bài theo chính sách giám sát (${totalViolations}/${maxViolations} lần rời trang).`
        );
      }
    }

    broadcastToMonitors('proctoring:alert', {
      id: evId,
      attemptId,
      examId: String(attempt.exam_id),
      examTitle: String(attempt.exam_title),
      studentId: student.id,
      studentName: student.fullName,
      className: student.className,
      eventType,
      severity: totalViolations >= maxViolations ? 'CRITICAL' : severity,
      details,
      totalViolations,
      resultingStatus,
      createdAt: now,
    });

    res.json({
      ok: true,
      totalViolations,
      maxViolations,
      resultingStatus,
      summary,
    });
  });

  studentRouter.post('/attempts/:attemptId/submit', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const { attemptId } = req.params;
    const isTimeout = Boolean(req.body?.isTimeout);

    const attempt = db
      .prepare('SELECT id, student_id, status, exam_id FROM exam_attempts WHERE id = ? AND student_id = ?')
      .get(attemptId, student.id) as { id: string; student_id: string; status: string; exam_id: string } | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Không tìm thấy bài làm.' });
      return;
    }

    if (attempt.status === 'LOCKED') {
      res.status(403).json({ error: 'Phiên thi đang bị khóa. Không thể tự nộp khi chưa được mở khóa.' });
      return;
    }

    // Save latest answers if included
    if (attempt.status === 'IN_PROGRESS' && req.body?.answers && typeof req.body.answers === 'object') {
      db.prepare('UPDATE exam_attempts SET answers = ? WHERE id = ?').run(
        JSON.stringify(req.body.answers),
        attemptId
      );
    }

    const summary = gradeAttempt(
      String(attemptId),
      isTimeout ? 'AUTO_SUBMITTED' : 'SUBMITTED',
      isTimeout ? 'Hết thời gian làm bài.' : undefined
    );

    const exam = db.prepare('SELECT show_score_after_submit, show_answers_after_submit FROM exams WHERE id = ?').get(
      attempt.exam_id
    ) as { show_score_after_submit: number; show_answers_after_submit: number };

    logActivity({
      userId: student.id,
      username: student.username,
      role: student.role,
      action: isTimeout ? 'EXAM_AUTO_SUBMITTED' : 'EXAM_SUBMITTED',
      target: `attempt:${attemptId}`,
      ipAddress: req.ip || null,
    });

    res.json({
      summary: {
        ...summary,
        score: exam?.show_score_after_submit ? summary?.score : null,
        correctCount: exam?.show_score_after_submit ? summary?.correctCount : null,
      },
      showScore: Boolean(exam?.show_score_after_submit),
      showAnswers: Boolean(exam?.show_answers_after_submit),
    });
  });

  studentRouter.get('/attempts/:attemptId/result', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const { attemptId } = req.params;

    const attemptRow = db
      .prepare(`
        SELECT a.*, e.title AS exam_title, e.subject, e.show_score_after_submit, e.show_answers_after_submit, e.question_ids
        FROM exam_attempts a
        JOIN exams e ON a.exam_id = e.id
        WHERE a.id = ? AND a.student_id = ?
      `)
      .get(attemptId, student.id) as Record<string, unknown> | undefined;

    if (!attemptRow) {
      res.status(404).json({ error: 'Không tìm thấy kết quả bài làm.' });
      return;
    }

    if (attemptRow.status === 'IN_PROGRESS') {
      res.status(403).json({ error: 'Bài thi chưa được nộp.' });
      return;
    }

    const showScore = Boolean(attemptRow.show_score_after_submit);
    const showAnswers = Boolean(attemptRow.show_answers_after_submit);
    const summary = mapAttemptRow(attemptRow);
    if (!showScore) {
      summary.score = null;
      summary.correctCount = null;
    }

    let reviewItems: Array<{
      id: string;
      content: string;
      options: QuestionItem['options'];
      studentAnswer: string;
      correctAnswer: string;
      explanation: string;
      isCorrect: boolean;
    }> = [];

    if (showAnswers) {
      const order: string[] = JSON.parse(String(attemptRow.question_order || '[]'));
      const studentAnswers: Record<string, string> = JSON.parse(String(attemptRow.answers || '{}'));
      if (order.length > 0) {
        const placeholders = order.map(() => '?').join(',');
        const qRows = db
          .prepare(`SELECT * FROM questions WHERE id IN (${placeholders})`)
          .all(...order) as Record<string, unknown>[];
        const qMap = new Map(qRows.map((r) => [String(r.id), mapQuestionRow(r, true)]));

        reviewItems = order
          .map((qId) => {
            const q = qMap.get(qId);
            if (!q) return null;
            const sAns = String(studentAnswers[qId] || '');
            const cAns = String(q.correctAnswer || '');
            return {
              id: q.id,
              content: q.content,
              options: q.options,
              studentAnswer: sAns,
              correctAnswer: cAns,
              explanation: q.explanation || '',
              isCorrect: sAns.trim().toUpperCase() === cAns.trim().toUpperCase(),
            };
          })
          .filter(Boolean) as typeof reviewItems;
      }
    }

    res.json({
      summary,
      showScore,
      showAnswers,
      reviewItems,
    });
  });

  studentRouter.get('/history', (req: AuthenticatedRequest, res: Response) => {
    const student = req.authUser!;
    const rows = db
      .prepare(`
        SELECT a.*, e.title AS exam_title, e.subject, e.exam_type, e.show_score_after_submit, e.show_answers_after_submit
        FROM exam_attempts a
        JOIN exams e ON a.exam_id = e.id
        WHERE a.student_id = ?
        ORDER BY a.started_at DESC
      `)
      .all(student.id) as Record<string, unknown>[];

    const history = rows.map((r) => {
      const mapped = mapAttemptRow(r);
      const showScore = Boolean(r.show_score_after_submit);
      return {
        ...mapped,
        examType: String(r.exam_type),
        showScore,
        showAnswers: Boolean(r.show_answers_after_submit),
        score: showScore ? mapped.score : null,
        correctCount: showScore ? mapped.correctCount : null,
      };
    });

    res.json({ history });
  });

  router.use('/admin', adminRouter);
  router.use('/superadmin', superRouter);
  router.use('/student', studentRouter);

  return router;
}

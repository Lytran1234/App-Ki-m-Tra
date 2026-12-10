import { useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  FileCheck2,
  History,
  LogOut,
  Play,
  Camera,
  Lock,
  CheckCircle2,
  Eye,
  X,
  AlertCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../lib/api.ts';
import { BrandLogo } from '../BrandLogo.tsx';
import { ExamWorkspace } from './ExamWorkspace.tsx';
import {
  EXAM_TYPE_LABELS,
  type ExamAttemptSummary,
  type ExamRecord,
  type QuestionOption,
  type SafeUser,
} from '../../../shared/types.ts';

interface HistoryItem extends ExamAttemptSummary {
  examType: string;
  showScore: boolean;
  showAnswers: boolean;
}

interface ReviewPayload {
  summary: ExamAttemptSummary;
  showScore: boolean;
  showAnswers: boolean;
  reviewItems: Array<{
    id: string;
    content: string;
    options: QuestionOption[];
    studentAnswer: string;
    correctAnswer: string;
    explanation: string;
    isCorrect: boolean;
  }>;
}

interface StudentPortalProps {
  user: SafeUser;
  onLogout: () => void;
  externalNotice?: string | null;
}

export function StudentPortal({ user, onLogout, externalNotice }: StudentPortalProps) {
  const [tab, setTab] = useState<'exams' | 'schedule' | 'history'>('exams');
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeExam, setActiveExam] = useState<ExamRecord | null>(null);
  const [reviewData, setReviewData] = useState<ReviewPayload | null>(null);
  const [notice, setNotice] = useState<string | null>(externalNotice || null);

  async function loadData() {
    setLoading(true);
    try {
      const [eRes, hRes] = await Promise.all([
        apiFetch<{ exams: ExamRecord[] }>('/api/student/exams'),
        apiFetch<{ history: HistoryItem[] }>('/api/student/history'),
      ]);
      setExams(eRes.exams);
      setHistory(hRes.history);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (externalNotice) setNotice(externalNotice);
  }, [externalNotice]);

  async function openReview(attemptId: string) {
    try {
      const res = await apiFetch<ReviewPayload>(`/api/student/attempts/${attemptId}/result`);
      setReviewData(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Chưa thể xem chi tiết bài làm.');
    }
  }

  if (activeExam) {
    return (
      <ExamWorkspace
        exam={activeExam}
        onExit={() => {
          setActiveExam(null);
          loadData();
        }}
      />
    );
  }

  const nowMs = Date.now();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-6">
          <BrandLogo compact />

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setTab('exams')}
              className={`whitespace-nowrap pb-1 border-b-2 transition-colors ${
                tab === 'exams'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Bài kiểm tra
            </button>
            <button
              type="button"
              onClick={() => setTab('schedule')}
              className={`whitespace-nowrap pb-1 border-b-2 transition-colors ${
                tab === 'schedule'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Lịch thi
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`whitespace-nowrap pb-1 border-b-2 transition-colors ${
                tab === 'history'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Lịch sử &amp; Điểm
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:block text-right">
              <p className="text-xs font-semibold text-slate-900">{user.fullName}</p>
              <p className="text-xs text-slate-500">
                {user.className ? `Lớp ${user.className}` : 'Học sinh'} · {user.username}
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>

        {/* Mobile Tab Strip */}
        <div className="md:hidden flex items-center gap-1 mt-3 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('exams')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg ${
              tab === 'exams' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Bài thi
          </button>
          <button
            type="button"
            onClick={() => setTab('schedule')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg ${
              tab === 'schedule' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Lịch thi
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg ${
              tab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Lịch sử
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {notice && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{notice}</span>
            </div>
            <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium underline">
              Đóng
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Tab 1: Assigned Exams */}
            {tab === 'exams' && (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900">Bài kiểm tra được giao</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chọn bài kiểm tra đang mở để bắt đầu làm bài trực tuyến
                  </p>
                </div>

                {loading ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[0, 1].map((i) => (
                      <div key={i} className="h-44 rounded-xl bg-white border border-slate-200 animate-pulse" />
                    ))}
                  </div>
                ) : exams.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
                    Hiện chưa có bài kiểm tra nào được giao cho lớp của bạn.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {exams.map((ex) => {
                      const startMs = new Date(ex.startTime).getTime();
                      const endMs = new Date(ex.endTime).getTime();
                      const isUpcoming = ex.examType !== 'PRACTICE' && nowMs < startMs;
                      const isExpired = ex.examType !== 'PRACTICE' && nowMs > endMs;
                      const att = ex.attemptSummary;
                      const isSubmitted = att?.status === 'SUBMITTED' || att?.status === 'AUTO_SUBMITTED';
                      const isLocked = att?.status === 'LOCKED';
                      const inProgress = att?.status === 'IN_PROGRESS';

                      return (
                        <div
                          key={ex.id}
                          className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                        >
                          <div>
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mb-1">
                              <span className="font-semibold text-blue-700">{EXAM_TYPE_LABELS[ex.examType]}</span>
                              <span aria-hidden="true">·</span>
                              <span>{ex.subject}</span>
                              {ex.requireCamera && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                                    <Camera className="w-3 h-3" /> Camera
                                  </span>
                                </>
                              )}
                            </div>
                            <h2 className="font-display text-base font-bold text-slate-900">{ex.title}</h2>
                            <div className="mt-3 space-y-1 text-xs text-slate-600">
                              <div className="flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                <span className="tabular-nums">
                                  {ex.durationMinutes} phút · {ex.questionIds.length} câu hỏi
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                <span className="tabular-nums">
                                  {new Date(ex.startTime).toLocaleString('vi-VN')} –{' '}
                                  {new Date(ex.endTime).toLocaleString('vi-VN')}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                            {isSubmitted ? (
                              <>
                                <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                                  <CheckCircle2 className="w-4 h-4" />
                                  {att?.score !== null ? `Điểm: ${att?.score?.toFixed(2)} / 10` : 'Đã nộp bài'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => att && openReview(att.id)}
                                  className="px-3.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl flex items-center gap-1.5"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Xem kết quả</span>
                                </button>
                              </>
                            ) : isLocked ? (
                              <span className="text-xs font-semibold text-red-700 flex items-center gap-1.5">
                                <Lock className="w-3.5 h-3.5" />
                                <span>Phiên thi bị khóa · Liên hệ giáo viên</span>
                              </span>
                            ) : isUpcoming ? (
                              <span className="text-xs font-medium text-amber-700">Chưa đến giờ mở đề</span>
                            ) : isExpired || ex.status === 'CLOSED' ? (
                              <span className="text-xs font-medium text-slate-500">Đã hết hạn làm bài</span>
                            ) : (
                              <>
                                <span className="text-xs text-slate-500">
                                  {ex.hasAccessCode ? 'Yêu cầu mã dự thi' : 'Sẵn sàng vào thi'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setActiveExam(ex)}
                                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-1.5"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  <span>{inProgress ? 'Tiếp tục làm bài' : 'Bắt đầu làm bài'}</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Schedule */}
            {tab === 'schedule' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <h2 className="font-display text-base font-bold text-slate-900">Lịch kiểm tra sắp tới &amp; hiện hành</h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {exams.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-500">Chưa có lịch thi nào.</div>
                  ) : (
                    exams.map((ex) => (
                      <div key={ex.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                        <div>
                          <div className="font-semibold text-slate-900">{ex.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {ex.subject} · {EXAM_TYPE_LABELS[ex.examType]} · {ex.durationMinutes} phút
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums text-xs text-slate-600">
                          <div>Mở: {new Date(ex.startTime).toLocaleString('vi-VN')}</div>
                          <div>Đóng: {new Date(ex.endTime).toLocaleString('vi-VN')}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: History & Results */}
            {tab === 'history' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
                  <History className="w-4 h-4 text-blue-600" />
                  <h2 className="font-display text-base font-bold text-slate-900">Lịch sử bài kiểm tra đã làm</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Bài kiểm tra</th>
                        <th className="py-3 px-4">Môn học</th>
                        <th className="py-3 px-4">Trạng thái</th>
                        <th className="py-3 px-4 text-right">Điểm</th>
                        <th className="py-3 px-4">Thời gian nộp</th>
                        <th className="py-3 px-4 text-right">Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {history.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-500">
                            Bạn chưa hoàn thành bài kiểm tra nào.
                          </td>
                        </tr>
                      ) : (
                        history.map((h) => (
                          <tr key={h.id}>
                            <td className="py-3 px-4 font-medium text-slate-900">{h.examTitle}</td>
                            <td className="py-3 px-4 text-xs text-slate-600">{h.subject}</td>
                            <td className="py-3 px-4 text-xs font-semibold">
                              <span
                                className={
                                  h.status === 'SUBMITTED' || h.status === 'AUTO_SUBMITTED'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }
                              >
                                {h.status === 'SUBMITTED'
                                  ? 'Đã nộp'
                                  : h.status === 'AUTO_SUBMITTED'
                                  ? 'Tự động nộp'
                                  : h.status === 'LOCKED'
                                  ? 'Bị khóa'
                                  : 'Đang làm'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
                              {h.showScore && h.score !== null ? `${h.score.toFixed(2)}` : 'Ẩn theo quy định'}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                              {h.submittedAt ? new Date(h.submittedAt).toLocaleString('vi-VN') : '—'}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {(h.status === 'SUBMITTED' || h.status === 'AUTO_SUBMITTED') && (
                                <button
                                  type="button"
                                  onClick={() => openReview(h.id)}
                                  className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1"
                                >
                                  <FileCheck2 className="w-3.5 h-3.5" />
                                  <span>Xem</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Result & Answer Review Modal */}
      {reviewData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl p-6 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">{reviewData.summary.examTitle}</h3>
                <p className="text-xs text-slate-500">
                  {reviewData.showScore && reviewData.summary.score !== null
                    ? `Điểm: ${reviewData.summary.score.toFixed(2)} / 10 (${reviewData.summary.correctCount}/${reviewData.summary.totalQuestions} câu đúng)`
                    : 'Điểm số đang được giáo viên giữ kín'}
                </p>
              </div>
              <button type="button" onClick={() => setReviewData(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto mt-4 space-y-4">
              {!reviewData.showAnswers ? (
                <div className="py-10 text-center text-sm text-slate-600">
                  Giáo viên chưa mở quyền xem đáp án chi tiết cho bài kiểm tra này.
                </div>
              ) : (
                reviewData.reviewItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`p-4 rounded-xl border ${
                      item.isCorrect ? 'bg-emerald-50/40 border-emerald-200' : 'bg-red-50/40 border-red-200'
                    }`}
                  >
                    <div className="text-xs font-semibold mb-1.5 flex items-center justify-between">
                      <span>Câu {idx + 1}</span>
                      <span className={item.isCorrect ? 'text-emerald-700' : 'text-red-700'}>
                        {item.isCorrect ? 'Chính xác' : 'Chưa đúng'}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 mb-2">{item.content}</p>
                    <div className="text-xs space-y-1 text-slate-700">
                      <p>
                        Bạn chọn: <strong className="font-mono">{item.studentAnswer || '(Bỏ trống)'}</strong> · Đáp án đúng:{' '}
                        <strong className="font-mono text-emerald-700">{item.correctAnswer}</strong>
                      </p>
                      {item.explanation && <p className="text-slate-600 italic">Giải thích: {item.explanation}</p>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

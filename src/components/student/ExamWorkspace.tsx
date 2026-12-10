import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Clock,
  Flag,
  ChevronLeft,
  ChevronRight,
  Send,
  AlertTriangle,
  CheckCircle2,
  Lock,
  WifiOff,
  Save,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../../lib/api.ts';
import type { ExamAttemptSummary, ExamRecord, QuestionItem } from '../../../shared/types.ts';

interface ExamStartResponse {
  attemptId: string;
  exam: ExamRecord;
  questions: QuestionItem[];
  answers: Record<string, string>;
  flaggedQuestions: string[];
  remainingSeconds: number;
  startedAt: string;
}

interface ExamWorkspaceProps {
  exam: ExamRecord;
  onExit: () => void;
}

export function ExamWorkspace({ exam, onExit }: ExamWorkspaceProps) {
  const [stage, setStage] = useState<'preflight' | 'active' | 'locked' | 'submitted'>('preflight');
  const [accessCode, setAccessCode] = useState('');
  const [cameraGranted, setCameraGranted] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState<string[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(exam.durationMinutes * 60);
  const [lastSavedText, setLastSavedText] = useState<string>('Chưa lưu');
  const [savingNow, setSavingNow] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [proctorWarning, setProctorWarning] = useState<string | null>(null);
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [resultData, setResultData] = useState<{
    summary: ExamAttemptSummary | null;
    showScore: boolean;
    showAnswers: boolean;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const answersRef = useRef(answers);
  const flaggedRef = useRef(flagged);
  const attemptIdRef = useRef(attemptId);
  const stageRef = useRef(stage);
  const lastProctorAtRef = useRef(0);

  answersRef.current = answers;
  flaggedRef.current = flagged;
  attemptIdRef.current = attemptId;
  stageRef.current = stage;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraGranted(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  async function requestCameraPermission() {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      setCameraGranted(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          setCameraGranted(false);
          if (stageRef.current === 'active' && attemptIdRef.current) {
            apiFetch(`/api/student/attempts/${attemptIdRef.current}/proctor`, {
              method: 'POST',
              body: JSON.stringify({ eventType: 'CAMERA_LOST', details: 'Tín hiệu camera bị ngắt trong lúc thi.' }),
            }).catch(() => {});
          }
        };
      });
    } catch {
      setCameraGranted(false);
      setCameraError('Không thể truy cập camera. Vui lòng cấp quyền camera trên trình duyệt để tham gia kỳ thi có giám sát.');
    }
  }

  // Bind camera stream when entering active stage
  useEffect(() => {
    if (stage === 'active' && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [stage]);

  // If neither access code nor camera is required, allow immediate start via button (no surprise start)
  async function handleStartExam() {
    setStartError(null);
    if (exam.requireCamera && !cameraGranted) {
      setStartError('Kỳ thi yêu cầu bật camera giám sát trước khi bắt đầu.');
      return;
    }
    setStarting(true);
    try {
      const res = await apiFetch<ExamStartResponse>(`/api/student/exams/${exam.id}/start`, {
        method: 'POST',
        body: JSON.stringify({
          accessCode: accessCode.trim(),
          cameraGranted,
        }),
      });
      setAttemptId(res.attemptId);
      setQuestions(res.questions);
      setAnswers(res.answers || {});
      setFlagged(res.flaggedQuestions || []);
      setRemainingSec(res.remainingSeconds);
      setStage('active');
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Không thể bắt đầu làm bài.');
    } finally {
      setStarting(false);
    }
  }

  const submitExam = useCallback(
    async (isTimeout: boolean) => {
      if (!attemptIdRef.current || submitting) return;
      setSubmitting(true);
      try {
        const res = await apiFetch<{
          summary: ExamAttemptSummary;
          showScore: boolean;
          showAnswers: boolean;
        }>(`/api/student/attempts/${attemptIdRef.current}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            isTimeout,
            answers: answersRef.current,
          }),
        });
        stopCamera();
        setResultData({
          summary: res.summary,
          showScore: res.showScore,
          showAnswers: res.showAnswers,
        });
        setStage('submitted');
        setConfirmSubmitOpen(false);
      } catch (err) {
        setProctorWarning(err instanceof Error ? err.message : 'Lỗi nộp bài. Vui lòng thử lại.');
      } finally {
        setSubmitting(false);
      }
    },
    [stopCamera, submitting]
  );

  // Countdown timer
  useEffect(() => {
    if (stage !== 'active') return;
    const timer = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          submitExam(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [stage, submitExam]);

  // Save answers function
  const saveProgress = useCallback(async () => {
    if (!attemptIdRef.current || stageRef.current !== 'active') return;
    setSavingNow(true);
    try {
      const res = await apiFetch<{ ok?: boolean; autoSubmitted?: boolean; summary?: ExamAttemptSummary; lastSavedAt: string }>(
        `/api/student/attempts/${attemptIdRef.current}/save`,
        {
          method: 'PUT',
          body: JSON.stringify({
            answers: answersRef.current,
            flaggedQuestions: flaggedRef.current,
          }),
        }
      );
      if (res.autoSubmitted && res.summary) {
        stopCamera();
        setResultData({
          summary: res.summary,
          showScore: exam.showScoreAfterSubmit,
          showAnswers: exam.showAnswersAfterSubmit,
        });
        setStage('submitted');
        return;
      }
      setLastSavedText(`Đã lưu ${new Date(res.lastSavedAt).toLocaleTimeString('vi-VN')}`);
    } catch {
      // ignore transient network errors
    } finally {
      setSavingNow(false);
    }
  }, [exam.showAnswersAfterSubmit, exam.showScoreAfterSubmit, stopCamera]);

  // Debounced auto-save whenever answers/flagged change
  useEffect(() => {
    if (stage !== 'active') return;
    const t = setTimeout(() => {
      saveProgress();
    }, 700);
    return () => clearTimeout(t);
  }, [answers, flagged, stage, saveProgress]);

  // Periodic 15s auto-save
  useEffect(() => {
    if (stage !== 'active') return;
    const interval = setInterval(() => {
      saveProgress();
    }, 15000);
    return () => clearInterval(interval);
  }, [stage, saveProgress]);

  // WebSocket live connection & teacher remote commands
  useEffect(() => {
    if ((stage !== 'active' && stage !== 'locked') || !attemptId) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onopen = () => {
      const token = getAuthToken();
      if (token) {
        ws.send(JSON.stringify({ type: 'auth', token }));
      }
    };

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data) as { type: string; payload?: Record<string, unknown> };
        if (msg.type === 'auth:ok') {
          ws.send(JSON.stringify({ type: 'attempt:bind', attemptId }));
        } else if (msg.type === 'attempt:locked') {
          setLockedReason(String(msg.payload?.reason || 'Giáo viên đã tạm khóa phiên thi của bạn.'));
          setStage('locked');
        } else if (msg.type === 'attempt:unlocked') {
          setLockedReason(null);
          setProctorWarning('Giáo viên đã mở khóa phiên thi. Bạn có thể tiếp tục làm bài.');
          setStage('active');
        } else if (msg.type === 'attempt:force_submitted') {
          stopCamera();
          setResultData({
            summary: (msg.payload?.summary as ExamAttemptSummary) || null,
            showScore: exam.showScoreAfterSubmit,
            showAnswers: exam.showAnswersAfterSubmit,
          });
          setStage('submitted');
        }
      } catch {
        // ignore
      }
    };

    return () => {
      ws.close();
    };
  }, [stage, attemptId, exam.showAnswersAfterSubmit, exam.showScoreAfterSubmit, stopCamera]);

  // Proctoring listeners: Tab switch, window blur, online/offline
  useEffect(() => {
    if (stage !== 'active' || !attemptId) return;

    const reportEvent = async (eventType: string, details: string) => {
      const now = Date.now();
      if ((eventType === 'TAB_SWITCH' || eventType === 'WINDOW_BLUR') && now - lastProctorAtRef.current < 1500) {
        return; // Avoid duplicate visibility + blur burst for single action
      }
      lastProctorAtRef.current = now;

      try {
        const res = await apiFetch<{
          totalViolations: number;
          maxViolations: number;
          resultingStatus: string;
          summary: ExamAttemptSummary | null;
        }>(`/api/student/attempts/${attemptId}/proctor`, {
          method: 'POST',
          body: JSON.stringify({ eventType, details }),
        });

        if (eventType === 'TAB_SWITCH' || eventType === 'WINDOW_BLUR') {
          setProctorWarning(
            `Cảnh báo giám sát (${res.totalViolations}/${res.maxViolations}): Phát hiện bạn rời khỏi trang làm bài.`
          );
        }

        if (res.resultingStatus === 'LOCKED') {
          setLockedReason(`Phiên thi đã bị tạm khóa do rời trang thi ${res.totalViolations}/${res.maxViolations} lần.`);
          setStage('locked');
        } else if (res.resultingStatus === 'AUTO_SUBMITTED') {
          stopCamera();
          setResultData({
            summary: res.summary,
            showScore: exam.showScoreAfterSubmit,
            showAnswers: exam.showAnswersAfterSubmit,
          });
          setStage('submitted');
        }
      } catch {
        // ignore network error during proctor ping
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        reportEvent('TAB_SWITCH', 'Học sinh chuyển sang tab hoặc cửa sổ khác.');
      }
    };

    const onBlur = () => {
      reportEvent('WINDOW_BLUR', 'Con trỏ rời khỏi cửa sổ trình duyệt bài thi.');
    };

    const onOffline = () => {
      setIsOffline(true);
    };

    const onOnline = () => {
      setIsOffline(false);
      reportEvent('RECONNECTED', 'Học sinh đã kết nối mạng trở lại.');
      saveProgress();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [stage, attemptId, exam.showAnswersAfterSubmit, exam.showScoreAfterSubmit, saveProgress, stopCamera]);

  const formatClock = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  };

  // ==================== STAGE 1: PREFLIGHT ====================
  if (stage === 'preflight') {
    return (
      <div className="max-w-2xl mx-auto py-8 px-4">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onExit();
          }}
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại danh sách bài thi</span>
        </button>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-blue-600">{exam.subject} · Khối {exam.gradeLevel}</p>
            <h1 className="font-display text-2xl font-bold text-slate-900 mt-1">{exam.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span className="tabular-nums">Thời gian: {exam.durationMinutes} phút</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{exam.questionIds.length} câu hỏi</span>
              {exam.requireCamera && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-blue-700 font-semibold">Có giám sát Camera</span>
                </>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-slate-900">Quy định phòng thi trực tuyến:</p>
            <p>1. Câu trả lời được tự động lưu liên tục trong suốt quá trình làm bài.</p>
            <p>2. Không chuyển tab hoặc rời khỏi màn hình thi; hệ thống sẽ ghi nhận và thông báo tới giáo viên.</p>
            <p>3. Hệ thống tự động nộp bài ngay khi đồng hồ đếm ngược về 00:00.</p>
            {exam.requireCamera && (
              <p>4. Camera chỉ hoạt động trong thời gian làm bài và tự động tắt ngay khi bạn nộp bài. Không ghi hình bí mật.</p>
            )}
          </div>

          {exam.requireCamera && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Kiểm tra Camera giám sát</span>
                <span className={`text-xs font-semibold flex items-center gap-1.5 ${cameraGranted ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {cameraGranted ? (
                    <>
                      <Camera className="w-4 h-4" />
                      <span>Camera đã sẵn sàng</span>
                    </>
                  ) : (
                    <>
                      <CameraOff className="w-4 h-4" />
                      <span>Chưa cấp quyền camera</span>
                    </>
                  )}
                </span>
              </div>

              <div className="aspect-video max-w-sm bg-slate-900 rounded-xl overflow-hidden border border-slate-200 flex items-center justify-center">
                {cameraGranted ? (
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-4 text-slate-400 text-xs space-y-2">
                    <CameraOff className="w-8 h-8 mx-auto text-slate-500" />
                    <p>Bấm nút bên dưới để cấp quyền camera</p>
                  </div>
                )}
              </div>

              {cameraError && <p className="text-xs text-red-600">{cameraError}</p>}

              {!cameraGranted && (
                <button
                  type="button"
                  onClick={requestCameraPermission}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  <span>Cấp quyền Camera</span>
                </button>
              )}
            </div>
          )}

          {exam.hasAccessCode && (
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                Nhập mã dự thi (do giáo viên cung cấp)
              </label>
              <input
                type="text"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Nhập mã dự thi..."
                className="w-full max-w-xs h-10 px-3.5 rounded-xl border border-slate-300 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          {startError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{startError}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleStartExam}
              disabled={starting || (exam.requireCamera && !cameraGranted)}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-xl transition-colors cursor-pointer"
            >
              {starting ? 'Đang mở đề...' : 'Bắt đầu làm bài'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== STAGE 2: LOCKED ====================
  if (stage === 'locked') {
    return (
      <div className="max-w-lg mx-auto py-16 px-4 text-center">
        <div className="bg-white border border-red-200 rounded-2xl p-8 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900">Phiên thi đang bị tạm khóa</h2>
          <p className="text-sm text-slate-600">
            {lockedReason || 'Hệ thống đã tạm dừng phiên làm bài của bạn để giáo viên kiểm tra.'}
          </p>
          <p className="text-xs text-slate-500">
            Vui lòng giữ nguyên màn hình này và báo với giáo viên coi thi. Khi giáo viên mở khóa, màn hình làm bài sẽ tự động mở lại.
          </p>
        </div>
      </div>
    );
  }

  // ==================== STAGE 3: SUBMITTED ====================
  if (stage === 'submitted') {
    const s = resultData?.summary;
    return (
      <div className="max-w-xl mx-auto py-12 px-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">Đã nộp bài thành công</h2>
            <p className="text-sm text-slate-500 mt-1">{exam.title}</p>
          </div>

          {resultData?.showScore && s && s.score !== null ? (
            <div className="py-5 px-6 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-slate-500">Điểm số</p>
                <p className="font-mono text-3xl font-bold text-blue-700 tabular-nums mt-1">
                  {s.score.toFixed(2)} <span className="text-base text-slate-400">/ 10</span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Số câu đúng</p>
                <p className="font-mono text-3xl font-bold text-slate-900 tabular-nums mt-1">
                  {s.correctCount ?? 0} <span className="text-base text-slate-400">/ {s.totalQuestions}</span>
                </p>
              </div>
            </div>
          ) : (
            <div className="py-4 px-5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-600">
              Bài làm của bạn đã được ghi nhận và lưu an toàn. Giáo viên sẽ công bố điểm theo quy định của kỳ thi.
            </div>
          )}

          <button
            type="button"
            onClick={onExit}
            className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
          >
            Quay về trang chủ học sinh
          </button>
        </div>
      </div>
    );
  }

  // ==================== STAGE 4: ACTIVE EXAM ====================
  const currentQ = questions[currentIdx];
  const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Exam Sticky Bar */}
      <header className="sticky top-0 z-30 bg-slate-900 text-white px-4 sm:px-6 py-3 border-b border-slate-800">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold truncate">{exam.title}</h1>
            <div className="text-xs text-slate-300 flex items-center gap-2">
              <span>{exam.subject}</span>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1">
                <Save className="w-3 h-3" />
                {savingNow ? 'Đang lưu...' : lastSavedText}
              </span>
              {exam.requireCamera && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={cameraGranted ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                    {cameraGranted ? 'Camera đang bật' : 'Camera mất tín hiệu'}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div
              className={`px-3.5 py-1.5 rounded-xl font-mono text-base sm:text-lg font-bold tabular-nums flex items-center gap-2 ${
                remainingSec <= 60
                  ? 'bg-red-600 text-white'
                  : remainingSec <= 300
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{formatClock(remainingSec)}</span>
            </div>

            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              className="px-4 py-2 text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Nộp bài</span>
            </button>
          </div>
        </div>
      </header>

      {/* Banners */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-3 space-y-2">
        {isOffline && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Mất kết nối Internet. Đáp án vẫn được giữ trên trình duyệt và sẽ tự động đồng bộ khi có mạng lại.</span>
          </div>
        )}
        {proctorWarning && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{proctorWarning}</span>
            </div>
            <button type="button" onClick={() => setProctorWarning(null)} className="underline font-medium">
              Đã hiểu
            </button>
          </div>
        )}
      </div>

      {/* Main Question & Palette Grid */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Question Card */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          {currentQ ? (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="text-xs font-semibold text-slate-500">
                  Câu <span className="font-mono text-slate-900 text-sm">{currentIdx + 1}</span> / {questions.length}
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{currentQ.points} điểm</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const isFlagged = flagged.includes(currentQ.id);
                    setFlagged(isFlagged ? flagged.filter((id) => id !== currentQ.id) : [...flagged, currentQ.id]);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                    flagged.includes(currentQ.id)
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{flagged.includes(currentQ.id) ? 'Đã đánh dấu xem lại' : 'Đánh dấu chưa chắc'}</span>
                </button>
              </div>

              <p className="text-base sm:text-lg font-medium text-slate-900 leading-relaxed whitespace-pre-wrap">
                {currentQ.content}
              </p>

              {currentQ.type === 'SHORT_ANSWER' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-2">Nhập câu trả lời của bạn:</label>
                  <input
                    type="text"
                    value={answers[currentQ.id] || ''}
                    onChange={(e) => setAnswers({ ...answers, [currentQ.id]: e.target.value })}
                    placeholder="Nhập đáp án ngắn..."
                    className="w-full max-w-md h-11 px-4 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  {currentQ.options.map((opt, optIdx) => {
                    const displayLabel =
                      currentQ.type === 'MCQ' ? ['A', 'B', 'C', 'D', 'E'][optIdx] || opt.key : opt.key === 'TRUE' ? 'Đúng' : 'Sai';
                    const selected = answers[currentQ.id] === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setAnswers({ ...answers, [currentQ.id]: opt.key })}
                        className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 cursor-pointer ${
                          selected
                            ? 'bg-blue-50 border-blue-600 text-slate-900'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                            selected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {currentQ.type === 'MCQ' ? displayLabel : opt.key === 'TRUE' ? 'Đ' : 'S'}
                        </span>
                        <span className="text-sm sm:text-base pt-0.5 leading-relaxed">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-xl flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Câu trước</span>
                </button>
                <button
                  type="button"
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-xl flex items-center gap-1"
                >
                  <span>Câu tiếp</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : null}
        </section>

        {/* Sidebar Navigator + Camera Box */}
        <aside className="lg:col-span-4 space-y-4">
          {exam.requireCamera && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-700">Camera giám sát</span>
                <span className={cameraGranted ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                  {cameraGranted ? 'Hoạt động' : 'Tắt'}
                </span>
              </div>
              <div className="aspect-video bg-slate-900 rounded-xl overflow-hidden">
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-700">Tiến độ làm bài</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {answeredCount} / {questions.length} ({progressPct}%)
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isDone = Boolean(answers[q.id] && String(answers[q.id]).trim().length > 0);
                const isFlagged = flagged.includes(q.id);
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-10 rounded-xl font-mono text-xs font-bold border transition-colors relative ${
                      isCurrent
                        ? 'border-blue-600 ring-2 ring-blue-600/20 bg-blue-50 text-blue-800'
                        : isDone
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-3 text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-900 inline-block" /> Đã trả lời
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded border border-slate-300 inline-block" /> Chưa trả lời
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> Xem lại
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900">Xác nhận nộp bài?</h3>
            <div className="text-sm text-slate-600 space-y-1">
              <p>
                Số câu đã trả lời: <strong className="font-mono text-slate-900">{answeredCount} / {questions.length}</strong>
              </p>
              {flagged.length > 0 && (
                <p className="text-amber-700">
                  Bạn vẫn còn <strong className="font-mono">{flagged.length}</strong> câu đã đánh dấu xem lại.
                </p>
              )}
              <p className="text-xs text-slate-500 pt-1">Sau khi nộp bài, bạn không thể chỉnh sửa đáp án.</p>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitExam(false)}
                className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
              >
                {submitting ? 'Đang nộp...' : 'Xác nhận nộp bài'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

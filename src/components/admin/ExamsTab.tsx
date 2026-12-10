import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Calendar,
  Clock,
  FileSpreadsheet,
  FileText,
  Trash2,
  Edit3,
  BarChart3,
  CheckCircle2,
  AlertCircle,
  X,
  Shuffle,
  Camera,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api.ts';
import { exportExamResultsToPdf } from '../../lib/pdfExport.ts';
import {
  EXAM_TYPE_LABELS,
  GRADE_LEVELS,
  PROCTORING_POLICY_LABELS,
  SUBJECT_OPTIONS,
  type ClassGroup,
  type ExamAttemptSummary,
  type ExamQuestionRef,
  type ExamRecord,
  type ExamStatus,
  type ExamType,
  type ProctoringPolicy,
  type QuestionItem,
} from '../../../shared/types.ts';

function toLocalDatetimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export function ExamsTab() {
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Builder modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [gradeLevel, setGradeLevel] = useState<string>('12');
  const [examType, setExamType] = useState<ExamType>('REGULAR');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [requireCamera, setRequireCamera] = useState(false);
  const [proctoringPolicy, setProctoringPolicy] = useState<ProctoringPolicy>('WARN_ONLY');
  const [maxViolations, setMaxViolations] = useState(3);
  const [showScoreAfterSubmit, setShowScoreAfterSubmit] = useState(true);
  const [showAnswersAfterSubmit, setShowAnswersAfterSubmit] = useState(false);
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [status, setStatus] = useState<ExamStatus>('PUBLISHED');
  const [qSubjectFilter, setQSubjectFilter] = useState('ALL');

  // Results modal
  const [resultsExam, setResultsExam] = useState<ExamRecord | null>(null);
  const [attempts, setAttempts] = useState<ExamAttemptSummary[]>([]);
  const [loadingResults, setLoadingResults] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [eRes, cRes, qRes] = await Promise.all([
        apiFetch<{ exams: ExamRecord[] }>('/api/admin/exams'),
        apiFetch<{ classes: ClassGroup[] }>('/api/admin/classes'),
        apiFetch<{ questions: QuestionItem[] }>('/api/admin/questions'),
      ]);
      setExams(eRes.exams);
      setClasses(cRes.classes);
      setQuestions(qRes.questions);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tải danh sách bài thi.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openCreate() {
    const now = new Date();
    const nextWeek = new Date(now.getTime() + 7 * 86400000);
    setEditingId(null);
    setTitle('');
    setSubject(SUBJECT_OPTIONS[0]);
    setGradeLevel('12');
    setExamType('REGULAR');
    setDurationMinutes(45);
    setStartTime(toLocalDatetimeInput(now.toISOString()));
    setEndTime(toLocalDatetimeInput(nextWeek.toISOString()));
    setAccessCode('');
    setShuffleQuestions(true);
    setShuffleOptions(true);
    setRequireCamera(false);
    setProctoringPolicy('WARN_ONLY');
    setMaxViolations(3);
    setShowScoreAfterSubmit(true);
    setShowAnswersAfterSubmit(false);
    setAssignedClassIds(classes.map((c) => c.id));
    setSelectedQuestionIds([]);
    setStatus('PUBLISHED');
    setQSubjectFilter('ALL');
    setModalOpen(true);
  }

  function openEdit(ex: ExamRecord) {
    setEditingId(ex.id);
    setTitle(ex.title);
    setSubject(ex.subject);
    setGradeLevel(ex.gradeLevel);
    setExamType(ex.examType);
    setDurationMinutes(ex.durationMinutes);
    setStartTime(toLocalDatetimeInput(ex.startTime));
    setEndTime(toLocalDatetimeInput(ex.endTime));
    setAccessCode(ex.accessCode || '');
    setShuffleQuestions(ex.shuffleQuestions);
    setShuffleOptions(ex.shuffleOptions);
    setRequireCamera(ex.requireCamera);
    setProctoringPolicy(ex.proctoringPolicy);
    setMaxViolations(ex.maxViolations);
    setShowScoreAfterSubmit(ex.showScoreAfterSubmit);
    setShowAnswersAfterSubmit(ex.showAnswersAfterSubmit);
    setAssignedClassIds(ex.assignedClassIds);
    setSelectedQuestionIds(ex.questionIds.map((q) => q.questionId));
    setStatus(ex.status);
    setQSubjectFilter(ex.subject);
    setModalOpen(true);
  }

  async function handleSaveExam(e: FormEvent) {
    e.preventDefault();
    setNotice(null);

    if (selectedQuestionIds.length === 0) {
      setNotice({ type: 'err', text: 'Vui lòng chọn ít nhất 1 câu hỏi cho đề thi.' });
      return;
    }

    const questionRefs: ExamQuestionRef[] = selectedQuestionIds.map((qid) => {
      const q = questions.find((item) => item.id === qid);
      return { questionId: qid, points: q?.points || 1 };
    });

    const payload = {
      title: title.trim(),
      subject,
      gradeLevel,
      examType,
      durationMinutes,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(),
      accessCode: accessCode.trim() || null,
      shuffleQuestions,
      shuffleOptions,
      requireCamera,
      proctoringPolicy,
      maxViolations,
      showScoreAfterSubmit,
      showAnswersAfterSubmit,
      assignedClassIds,
      questionIds: questionRefs,
      status,
    };

    try {
      if (editingId) {
        await apiFetch(`/api/admin/exams/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'ok', text: 'Đã cập nhật đề kiểm tra.' });
      } else {
        await apiFetch('/api/admin/exams', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'ok', text: `Đã tạo và giao bài "${title}" thành công.` });
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể lưu đề thi.' });
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/admin/exams/${id}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: 'Đã xóa bài kiểm tra.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể xóa đề.' });
    }
  }

  async function openResults(ex: ExamRecord) {
    setResultsExam(ex);
    setLoadingResults(true);
    try {
      const res = await apiFetch<{ attempts: ExamAttemptSummary[] }>(`/api/admin/exams/${ex.id}/attempts`);
      setAttempts(res.attempts);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không tải được kết quả.' });
    } finally {
      setLoadingResults(false);
    }
  }

  const bankFiltered = questions.filter((q) => qSubjectFilter === 'ALL' || q.subject === qSubjectFilter);

  return (
    <div className="space-y-5">
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium underline">
            Đóng
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Đề kiểm tra &amp; Lịch thi</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tạo đề trực tiếp, trộn câu hỏi/đáp án, giao bài theo lớp và xuất kết quả Excel/PDF
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Tạo đề kiểm tra</span>
        </button>
      </div>

      {/* Exams Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1].map((i) => (
            <div key={i} className="h-44 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="text-sm text-slate-600">Chưa có bài kiểm tra nào được tạo.</p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
          >
            Tạo đề kiểm tra đầu tiên
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {exams.map((ex) => {
            const classNames = ex.assignedClassIds
              .map((cid) => classes.find((c) => c.id === cid)?.name)
              .filter(Boolean);
            return (
              <div key={ex.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="font-semibold text-blue-700">{EXAM_TYPE_LABELS[ex.examType]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{ex.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span>Khối {ex.gradeLevel}</span>
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900">{ex.title}</h3>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        ex.status === 'PUBLISHED'
                          ? 'text-emerald-700'
                          : ex.status === 'DRAFT'
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {ex.status === 'PUBLISHED' ? 'Đang mở' : ex.status === 'DRAFT' ? 'Bản nháp' : 'Đã đóng'}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span className="tabular-nums">{ex.durationMinutes} phút · {ex.questionIds.length} câu</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span className="tabular-nums truncate">
                        {new Date(ex.startTime).toLocaleDateString('vi-VN')} – {new Date(ex.endTime).toLocaleDateString('vi-VN')}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      Lớp giao: <strong className="text-slate-700">{classNames.length > 0 ? classNames.join(', ') : 'Chưa giao'}</strong>
                    </span>
                    {ex.shuffleQuestions && (
                      <span className="inline-flex items-center gap-1">
                        <Shuffle className="w-3 h-3" /> Trộn đề
                      </span>
                    )}
                    {ex.requireCamera && (
                      <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                        <Camera className="w-3 h-3" /> Camera
                      </span>
                    )}
                    {ex.accessCode && <span className="font-mono text-slate-700">Mã: {ex.accessCode}</span>}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openResults(ex)}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg flex items-center gap-1.5"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Kết quả &amp; Xuất điểm</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(ex)}
                      className="p-1.5 text-slate-500 hover:text-blue-600 rounded-lg hover:bg-blue-50"
                      title="Sửa đề"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ex.id)}
                      className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg hover:bg-red-50"
                      title="Xóa đề"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Exam Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editingId ? 'Chỉnh sửa bài kiểm tra' : 'Tạo bài kiểm tra mới'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExam} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tên bài kiểm tra</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ví dụ: Kiểm tra giữa kỳ I - Toán 12"
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Môn học</label>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {SUBJECT_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khối</label>
                  <select
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {GRADE_LEVELS.map((g) => (
                      <option key={g} value={g}>
                        Khối {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Loại bài kiểm tra</label>
                  <select
                    value={examType}
                    onChange={(e) => setExamType(e.target.value as ExamType)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {Object.entries(EXAM_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Thời gian (phút)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mở đề từ</label>
                  <input
                    type="datetime-local"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Đóng đề lúc</label>
                  <input
                    type="datetime-local"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mã dự thi (để trống nếu không cần)</label>
                  <input
                    type="text"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder="Ví dụ: TOAN12"
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chính sách giám sát rời trang</label>
                  <select
                    value={proctoringPolicy}
                    onChange={(e) => setProctoringPolicy(e.target.value as ProctoringPolicy)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {Object.entries(PROCTORING_POLICY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngưỡng cảnh báo (lần)</label>
                  <input
                    type="number"
                    min="2"
                    max="20"
                    value={maxViolations}
                    onChange={(e) => setMaxViolations(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span>Trộn thứ tự câu hỏi</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleOptions}
                    onChange={(e) => setShuffleOptions(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span>Trộn đáp án A/B/C/D</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireCamera}
                    onChange={(e) => setRequireCamera(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span>Bật giám sát Camera</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showScoreAfterSubmit}
                    onChange={(e) => setShowScoreAfterSubmit(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span>Cho xem điểm sau nộp</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAnswersAfterSubmit}
                    onChange={(e) => setShowAnswersAfterSubmit(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span>Cho xem đáp án chi tiết</span>
                </label>
                <div>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ExamStatus)}
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  >
                    <option value="PUBLISHED">Trạng thái: Công bố ngay</option>
                    <option value="DRAFT">Trạng thái: Lưu nháp</option>
                    <option value="CLOSED">Trạng thái: Đóng đề</option>
                  </select>
                </div>
              </div>

              {/* Assign Classes */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Giao bài cho các lớp</label>
                <div className="flex flex-wrap gap-3 p-3 border border-slate-200 rounded-xl">
                  {classes.map((c) => {
                    const checked = assignedClassIds.includes(c.id);
                    return (
                      <label key={c.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setAssignedClassIds([...assignedClassIds, c.id]);
                            else setAssignedClassIds(assignedClassIds.filter((id) => id !== c.id));
                          }}
                          className="rounded text-blue-600"
                        />
                        <span className="font-medium">{c.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Pick Questions */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Chọn câu hỏi từ ngân hàng ({selectedQuestionIds.length} câu đã chọn)
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={qSubjectFilter}
                      onChange={(e) => setQSubjectFilter(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="ALL">Tất cả môn</option>
                      {SUBJECT_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setSelectedQuestionIds(bankFiltered.map((q) => q.id))}
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      Chọn tất cả đang lọc
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedQuestionIds([])}
                      className="text-xs text-slate-500 hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {bankFiltered.map((q) => {
                    const checked = selectedQuestionIds.includes(q.id);
                    return (
                      <label
                        key={q.id}
                        className={`flex items-start gap-3 p-3 text-xs cursor-pointer hover:bg-slate-50 ${
                          checked ? 'bg-blue-50/50' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedQuestionIds([...selectedQuestionIds, q.id]);
                            else setSelectedQuestionIds(selectedQuestionIds.filter((id) => id !== q.id));
                          }}
                          className="mt-0.5 rounded text-blue-600"
                        />
                        <div className="flex-1">
                          <div className="text-slate-500 mb-0.5">
                            {q.subject} · Khối {q.gradeLevel} · {q.topic}
                          </div>
                          <div className="text-slate-900 font-medium">{q.content}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
                >
                  {editingId ? 'Lưu cập nhật' : 'Tạo và giao bài'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Results & Export Modal */}
      {resultsExam && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-5xl p-6 max-h-[90vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">{resultsExam.title}</h3>
                <p className="text-xs text-slate-500">
                  {resultsExam.subject} · {attempts.length} lượt làm bài
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadProtectedFile(
                      `/api/admin/exams/${resultsExam.id}/export-excel`,
                      `ket_qua_${resultsExam.id}.xlsx`
                    )
                  }
                  className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Xuất Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportExamResultsToPdf(resultsExam.title, resultsExam.subject, attempts)}
                  className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Xuất PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResultsExam(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto mt-4">
              {loadingResults ? (
                <div className="py-12 text-center text-sm text-slate-500">Đang tải bảng điểm...</div>
              ) : attempts.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Chưa có học sinh nào tham gia bài kiểm tra này.
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-3">Học sinh</th>
                      <th className="py-2.5 px-3">Lớp</th>
                      <th className="py-2.5 px-3">Trạng thái</th>
                      <th className="py-2.5 px-3 text-right">Điểm</th>
                      <th className="py-2.5 px-3 text-right">Đúng</th>
                      <th className="py-2.5 px-3 text-right">Chuyển tab / Rời trang</th>
                      <th className="py-2.5 px-3">Thời gian nộp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attempts.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{a.studentName}</div>
                          <div className="text-xs font-mono text-slate-500">{a.studentUsername}</div>
                        </td>
                        <td className="py-2.5 px-3 text-xs">{a.className || '—'}</td>
                        <td className="py-2.5 px-3 text-xs font-semibold">
                          <span
                            className={
                              a.status === 'SUBMITTED'
                                ? 'text-emerald-700'
                                : a.status === 'AUTO_SUBMITTED'
                                ? 'text-blue-700'
                                : a.status === 'LOCKED'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }
                          >
                            {a.status === 'SUBMITTED'
                              ? 'Đã nộp'
                              : a.status === 'AUTO_SUBMITTED'
                              ? 'Tự động nộp'
                              : a.status === 'LOCKED'
                              ? 'Bị khóa'
                              : 'Đang làm bài'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                          {a.score !== null ? a.score.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">
                          {a.correctCount !== null ? `${a.correctCount}/${a.totalQuestions}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">
                          <span className={a.tabSwitchCount + a.blurCount > 0 ? 'text-amber-700 font-semibold' : ''}>
                            {a.tabSwitchCount} / {a.blurCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-slate-500">
                          {a.submittedAt ? new Date(a.submittedAt).toLocaleString('vi-VN') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

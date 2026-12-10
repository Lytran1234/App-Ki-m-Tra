import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Upload,
  Download,
  Search,
  Trash2,
  Edit3,
  FileText,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api.ts';
import {
  DIFFICULTY_LABELS,
  GRADE_LEVELS,
  SUBJECT_OPTIONS,
  type QuestionDifficulty,
  type QuestionItem,
  type QuestionOption,
  type QuestionType,
  type SafeUser,
} from '../../../shared/types.ts';

interface QuestionsTabProps {
  currentUser: SafeUser;
}

export function QuestionsTab({ currentUser }: QuestionsTabProps) {
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Question editor modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subject, setSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [gradeLevel, setGradeLevel] = useState<string>('12');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('MEDIUM');
  const [type, setType] = useState<QuestionType>('MCQ');
  const [content, setContent] = useState('');
  const [options, setOptions] = useState<QuestionOption[]>([
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ]);
  const [correctAnswer, setCorrectAnswer] = useState('A');
  const [explanation, setExplanation] = useState('');
  const [points, setPoints] = useState(1);

  // Import modal (Word / Excel)
  const [importMode, setImportMode] = useState<'word' | 'excel' | null>(null);
  const [importSubject, setImportSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [importGrade, setImportGrade] = useState<string>('12');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);

  async function loadQuestions() {
    setLoading(true);
    try {
      const res = await apiFetch<{ questions: QuestionItem[] }>('/api/admin/questions');
      setQuestions(res.questions);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tải câu hỏi.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadQuestions();
  }, []);

  function openCreate() {
    setEditingId(null);
    setSubject(SUBJECT_OPTIONS[0]);
    setGradeLevel('12');
    setTopic('');
    setDifficulty('MEDIUM');
    setType('MCQ');
    setContent('');
    setOptions([
      { key: 'A', text: '' },
      { key: 'B', text: '' },
      { key: 'C', text: '' },
      { key: 'D', text: '' },
    ]);
    setCorrectAnswer('A');
    setExplanation('');
    setPoints(1);
    setModalOpen(true);
  }

  function openEdit(q: QuestionItem) {
    setEditingId(q.id);
    setSubject(q.subject);
    setGradeLevel(q.gradeLevel);
    setTopic(q.topic);
    setDifficulty(q.difficulty);
    setType(q.type);
    setContent(q.content);
    setOptions(
      q.options.length > 0
        ? q.options
        : [
            { key: 'A', text: '' },
            { key: 'B', text: '' },
            { key: 'C', text: '' },
            { key: 'D', text: '' },
          ]
    );
    setCorrectAnswer(q.correctAnswer || 'A');
    setExplanation(q.explanation || '');
    setPoints(q.points);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const finalOptions =
      type === 'TRUE_FALSE'
        ? [
            { key: 'TRUE', text: 'Đúng' },
            { key: 'FALSE', text: 'Sai' },
          ]
        : type === 'SHORT_ANSWER'
        ? []
        : options.filter((o) => o.text.trim().length > 0);

    try {
      const payload = {
        subject,
        gradeLevel,
        topic: topic.trim() || 'Tổng hợp',
        difficulty,
        type,
        content: content.trim(),
        options: finalOptions,
        correctAnswer: correctAnswer.trim(),
        explanation: explanation.trim(),
        points,
      };
      if (editingId) {
        await apiFetch(`/api/admin/questions/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'ok', text: 'Đã cập nhật câu hỏi.' });
      } else {
        await apiFetch('/api/admin/questions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'ok', text: 'Đã thêm câu hỏi mới vào ngân hàng.' });
      }
      setModalOpen(false);
      await loadQuestions();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi lưu câu hỏi.' });
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/admin/questions/${id}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: 'Đã xóa câu hỏi.' });
      await loadQuestions();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể xóa câu hỏi.' });
    }
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault();
    if (!importFile || !importMode) return;
    setImporting(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      fd.append('subject', importSubject);
      fd.append('gradeLevel', importGrade);
      const endpoint =
        importMode === 'word' ? '/api/admin/questions/import-word' : '/api/admin/questions/import-excel';
      const res = await apiFetch<{ createdCount: number; errors: string[] }>(endpoint, {
        method: 'POST',
        body: fd,
      });
      setNotice({
        type: 'ok',
        text: `Đã nhập thành công ${res.createdCount} câu hỏi vào ngân hàng.${
          res.errors.length > 0 ? ` Lưu ý: ${res.errors[0]}` : ''
        }`,
      });
      setImportMode(null);
      setImportFile(null);
      await loadQuestions();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể nhập tệp.' });
    } finally {
      setImporting(false);
    }
  }

  const filtered = questions.filter((q) => {
    const matchSubj = subjectFilter === 'ALL' || q.subject === subjectFilter;
    const matchGrade = gradeFilter === 'ALL' || q.gradeLevel === gradeFilter;
    const s = search.toLowerCase();
    const matchText = !s || q.content.toLowerCase().includes(s) || q.topic.toLowerCase().includes(s);
    return matchSubj && matchGrade && matchText;
  });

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

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nội dung hoặc chủ đề..."
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-sm"
          >
            <option value="ALL">Tất cả môn học</option>
            {SUBJECT_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-sm"
          >
            <option value="ALL">Tất cả khối</option>
            {GRADE_LEVELS.map((g) => (
              <option key={g} value={g}>
                Khối {g}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportMode('word')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span>Nhập từ Word</span>
          </button>
          <button
            type="button"
            onClick={() => setImportMode('excel')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Nhập từ Excel</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm câu hỏi</span>
          </button>
        </div>
      </div>

      {/* Questions List */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Đang tải ngân hàng câu hỏi...</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Không tìm thấy câu hỏi phù hợp. Hãy thêm mới hoặc nhập từ Word/Excel.
          </div>
        ) : (
          filtered.map((q, index) => {
            const canEdit = currentUser.role === 'SUPER_ADMIN' || q.createdBy === currentUser.id;
            return (
              <div key={q.id} className="p-5 hover:bg-slate-50/60 transition-colors">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">#{index + 1}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-blue-700">{q.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>Khối {q.gradeLevel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{q.topic}</span>
                      <span aria-hidden="true">·</span>
                      <span>{DIFFICULTY_LABELS[q.difficulty]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{q.points} điểm</span>
                    </div>

                    <p className="text-sm font-medium text-slate-900 leading-relaxed">{q.content}</p>

                    {q.options.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {q.options.map((opt) => {
                          const isCorrect =
                            opt.key.toUpperCase() === (q.correctAnswer || '').toUpperCase();
                          return (
                            <div
                              key={opt.key}
                              className={`text-xs px-3 py-1.5 rounded-lg border ${
                                isCorrect
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              <span className="font-mono mr-1.5">{opt.key}.</span>
                              <span>{opt.text}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'SHORT_ANSWER' && (
                      <div className="text-xs text-emerald-700 font-medium">
                        Đáp án đúng: <span className="font-mono">{q.correctAnswer}</span>
                      </div>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(q)}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-blue-50"
                        title="Sửa câu hỏi"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(q.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                        title="Xóa câu hỏi"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create / Edit Question Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editingId ? 'Chỉnh sửa câu hỏi' : 'Thêm câu hỏi mới'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mức độ</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {Object.entries(DIFFICULTY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Loại câu hỏi</label>
                  <select
                    value={type}
                    onChange={(e) => {
                      const next = e.target.value as QuestionType;
                      setType(next);
                      if (next === 'TRUE_FALSE') setCorrectAnswer('TRUE');
                      else if (next === 'MCQ') setCorrectAnswer('A');
                    }}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="MCQ">Trắc nghiệm 4 lựa chọn</option>
                    <option value="TRUE_FALSE">Đúng / Sai</option>
                    <option value="SHORT_ANSWER">Điền đáp án ngắn</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chủ đề / Chuyên đề</label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Ví dụ: Khảo sát hàm số"
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Điểm trọng số</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    value={points}
                    onChange={(e) => setPoints(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung câu hỏi</label>
                <textarea
                  rows={3}
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Nhập đề bài câu hỏi..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              {type === 'MCQ' && (
                <div className="space-y-2.5">
                  <label className="block text-xs font-semibold text-slate-700">Các phương án trả lời</label>
                  {options.map((opt, idx) => (
                    <div key={opt.key} className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="correctOpt"
                        checked={correctAnswer === opt.key}
                        onChange={() => setCorrectAnswer(opt.key)}
                        className="text-blue-600"
                      />
                      <span className="font-mono text-xs font-bold w-5">{opt.key}.</span>
                      <input
                        type="text"
                        required
                        value={opt.text}
                        onChange={(e) => {
                          const next = [...options];
                          next[idx] = { ...opt, text: e.target.value };
                          setOptions(next);
                        }}
                        placeholder={`Nội dung đáp án ${opt.key}`}
                        className="flex-1 h-9 px-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  ))}
                  <p className="text-xs text-slate-500">Chọn nút tròn bên trái phương án đúng.</p>
                </div>
              )}

              {type === 'TRUE_FALSE' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Đáp án đúng</label>
                  <select
                    value={correctAnswer}
                    onChange={(e) => setCorrectAnswer(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="TRUE">Đúng</option>
                    <option value="FALSE">Sai</option>
                  </select>
                </div>
              )}

              {type === 'SHORT_ANSWER' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Đáp án chính xác</label>
                  <input
                    type="text"
                    required
                    value={correctAnswer}
                    onChange={(e) => setCorrectAnswer(e.target.value)}
                    placeholder="Ví dụ: 42 hoặc 3.14"
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lời giải / Giải thích (tùy chọn)</label>
                <textarea
                  rows={2}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Hiển thị khi giáo viên cho phép xem đáp án sau thi..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-xl">
                  Lưu câu hỏi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Word / Excel Modal */}
      {importMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {importMode === 'word' ? 'Nhập đề thi từ tệp Word (.docx)' : 'Nhập câu hỏi từ Excel (.xlsx)'}
              </h3>
              <button type="button" onClick={() => setImportMode(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              {importMode === 'word'
                ? 'Định dạng hỗ trợ: "Câu 1: Nội dung...", các dòng "A. ...", "B. ...", "C. ...", "D. ...", dòng "Đáp án: A" (hoặc đánh dấu *A.) và "Giải thích: ...".'
                : 'Tệp Excel chứa cột: Môn học, Khối, Chủ đề, Độ khó, Nội dung, Đáp án A..D, Đáp án đúng, Điểm.'}
            </p>

            {importMode === 'excel' && (
              <button
                type="button"
                onClick={() =>
                  downloadProtectedFile('/api/admin/templates/questions-excel', 'mau_ngan_hang_cau_hoi.xlsx')
                }
                className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải tệp Excel mẫu</span>
              </button>
            )}

            <form onSubmit={handleImport} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Môn mặc định</label>
                  <select
                    value={importSubject}
                    onChange={(e) => setImportSubject(e.target.value)}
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khối mặc định</label>
                  <select
                    value={importGrade}
                    onChange={(e) => setImportGrade(e.target.value)}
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

              <input
                type="file"
                accept={importMode === 'word' ? '.docx' : '.xlsx,.xls,.csv'}
                required
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportMode(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!importFile || importing}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 disabled:bg-blue-400 rounded-xl flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{importing ? 'Đang xử lý...' : 'Nhập câu hỏi'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

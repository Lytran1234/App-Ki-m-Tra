import { useEffect, useState, type FormEvent } from 'react';
import {
  UserPlus,
  Upload,
  Download,
  Search,
  Lock,
  Unlock,
  Trash2,
  KeyRound,
  Edit3,
  CheckCircle2,
  AlertCircle,
  X,
  Plus,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api.ts';
import {
  GRADE_LEVELS,
  type ClassGroup,
  type PasswordResetRequestRecord,
  type SafeUser,
  type UserRole,
} from '../../../shared/types.ts';

interface UsersAndClassesTabProps {
  currentUser: SafeUser;
}

export function UsersAndClassesTab({ currentUser }: UsersAndClassesTabProps) {
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const [subTab, setSubTab] = useState<'students' | 'teachers' | 'classes' | 'resets'>('students');
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [resetRequests, setResetRequests] = useState<PasswordResetRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create / Edit User modal
  const [userModal, setUserModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    role: UserRole;
    target?: SafeUser;
  }>({ open: false, mode: 'create', role: 'STUDENT' });

  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formGrade, setFormGrade] = useState('12');
  const [formClassId, setFormClassId] = useState('');
  const [formAssignedClasses, setFormAssignedClasses] = useState<string[]>([]);
  const [formMustChange, setFormMustChange] = useState(true);

  // Create Class modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassGrade, setNewClassGrade] = useState('12');
  const [newClassTeacherId, setNewClassTeacherId] = useState('');

  // Excel import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);

  // Reset password modal
  const [resetModal, setResetModal] = useState<{
    open: boolean;
    username: string;
    userId?: string;
    requestId?: string;
  }>({ open: false, username: '' });
  const [tempPassword, setTempPassword] = useState('SmartExam@2026');

  async function loadAll() {
    setLoading(true);
    try {
      const [uRes, cRes, rRes] = await Promise.all([
        apiFetch<{ users: SafeUser[] }>('/api/admin/users'),
        apiFetch<{ classes: ClassGroup[] }>('/api/admin/classes'),
        apiFetch<{ requests: PasswordResetRequestRecord[] }>('/api/admin/reset-requests'),
      ]);
      setUsers(uRes.users);
      setClasses(cRes.classes);
      setResetRequests(rRes.requests);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tải dữ liệu.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openCreateUser(role: UserRole) {
    setFormUsername('');
    setFormPassword('SmartExam@2026');
    setFormFullName('');
    setFormEmail('');
    setFormGrade('12');
    setFormClassId(classes[0]?.id || '');
    setFormAssignedClasses([]);
    setFormMustChange(true);
    setUserModal({ open: true, mode: 'create', role });
  }

  function openEditUser(target: SafeUser) {
    setFormUsername(target.username);
    setFormPassword('');
    setFormFullName(target.fullName);
    setFormEmail(target.email || '');
    setFormGrade(target.gradeLevel || '12');
    setFormClassId(target.classId || '');
    setFormAssignedClasses(target.assignedClassIds || []);
    setFormMustChange(target.mustChangePassword);
    setUserModal({ open: true, mode: 'edit', role: target.role, target });
  }

  async function handleSaveUser(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      if (userModal.mode === 'create') {
        await apiFetch('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            username: formUsername.trim(),
            password: formPassword,
            fullName: formFullName.trim(),
            email: formEmail.trim() || null,
            role: userModal.role,
            gradeLevel: userModal.role === 'STUDENT' ? formGrade : null,
            classId: userModal.role === 'STUDENT' ? formClassId || null : null,
            assignedClassIds: userModal.role === 'TEACHER' ? formAssignedClasses : [],
            mustChangePassword: formMustChange,
          }),
        });
        setNotice({ type: 'ok', text: `Đã tạo tài khoản ${formUsername} thành công.` });
      } else if (userModal.target) {
        await apiFetch(`/api/admin/users/${userModal.target.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: formFullName.trim(),
            email: formEmail.trim() || null,
            gradeLevel: userModal.role === 'STUDENT' ? formGrade : null,
            classId: userModal.role === 'STUDENT' ? formClassId || null : null,
            assignedClassIds: userModal.role === 'TEACHER' ? formAssignedClasses : [],
            newPassword: formPassword.trim() ? formPassword.trim() : undefined,
            mustChangePassword: formMustChange,
          }),
        });
        setNotice({ type: 'ok', text: `Đã cập nhật tài khoản ${userModal.target.username}.` });
      }
      setUserModal({ ...userModal, open: false });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  }

  async function handleToggleLock(u: SafeUser) {
    try {
      const nextStatus = u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice({
        type: 'ok',
        text: `${nextStatus === 'LOCKED' ? 'Đã khóa' : 'Đã mở khóa'} tài khoản ${u.username}.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái.' });
    }
  }

  async function handleDeleteUser(u: SafeUser) {
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: `Đã xóa tài khoản ${u.username}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể xóa tài khoản.' });
    }
  }

  async function handleImportExcel(e: FormEvent) {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await apiFetch<{ createdCount: number; skipped: string[] }>(
        '/api/admin/users/import-excel',
        { method: 'POST', body: fd }
      );
      setNotice({
        type: 'ok',
        text: `Đã nhập thành công ${res.createdCount} học sinh.${
          res.skipped.length > 0 ? ` Bỏ qua ${res.skipped.length} dòng (${res.skipped[0]}).` : ''
        }`,
      });
      setImportModalOpen(false);
      setImportFile(null);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi nhập Excel.' });
    } finally {
      setImporting(false);
    }
  }

  async function handleCreateClass(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/classes', {
        method: 'POST',
        body: JSON.stringify({
          name: newClassName.trim(),
          gradeLevel: newClassGrade,
          homeroomTeacherId: newClassTeacherId || null,
        }),
      });
      setClassModalOpen(false);
      setNewClassName('');
      setNotice({ type: 'ok', text: 'Đã tạo lớp học mới.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể tạo lớp.' });
    }
  }

  async function handleDeleteClass(c: ClassGroup) {
    try {
      await apiFetch(`/api/admin/classes/${c.id}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: `Đã xóa lớp ${c.name}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể xóa lớp.' });
    }
  }

  async function handleConfirmResetPassword(e: FormEvent) {
    e.preventDefault();
    try {
      if (resetModal.requestId) {
        await apiFetch(`/api/admin/reset-requests/${resetModal.requestId}/resolve`, {
          method: 'POST',
          body: JSON.stringify({ action: 'APPROVE', newPassword: tempPassword }),
        });
      } else if (resetModal.userId) {
        await apiFetch(`/api/admin/users/${resetModal.userId}`, {
          method: 'PUT',
          body: JSON.stringify({ newPassword: tempPassword, mustChangePassword: true }),
        });
      }
      setResetModal({ open: false, username: '' });
      setNotice({ type: 'ok', text: `Đã đặt lại mật khẩu cho ${resetModal.username}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu.' });
    }
  }

  const teachers = users.filter((u) => u.role === 'TEACHER');
  const students = users.filter((u) => u.role === 'STUDENT');

  const filteredStudents = students.filter((s) => {
    const q = search.toLowerCase();
    const matchText =
      !q ||
      s.fullName.toLowerCase().includes(q) ||
      s.username.toLowerCase().includes(q) ||
      (s.className || '').toLowerCase().includes(q);
    const matchClass = classFilter === 'ALL' || s.classId === classFilter;
    return matchText && matchClass;
  });

  const filteredTeachers = teachers.filter((t) => {
    const q = search.toLowerCase();
    return !q || t.fullName.toLowerCase().includes(q) || t.username.toLowerCase().includes(q);
  });

  const pendingResetsCount = resetRequests.filter((r) => r.status === 'PENDING').length;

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

      {/* Sub-navigation & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('students')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
              subTab === 'students' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Học sinh ({students.length})
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('teachers')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                subTab === 'teachers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Giáo viên ({teachers.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('classes')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
              subTab === 'classes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lớp học ({classes.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('resets')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
              subTab === 'resets' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Yêu cầu mật khẩu ({pendingResetsCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {subTab === 'students' && (
            <>
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Nhập từ Excel</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateUser('STUDENT')}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Thêm học sinh</span>
              </button>
            </>
          )}
          {subTab === 'teachers' && isSuperAdmin && (
            <button
              type="button"
              onClick={() => openCreateUser('TEACHER')}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Tạo tài khoản giáo viên</span>
            </button>
          )}
          {subTab === 'classes' && isSuperAdmin && (
            <button
              type="button"
              onClick={() => setClassModalOpen(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm lớp học</span>
            </button>
          )}
        </div>
      </div>

      {/* Students & Teachers Table */}
      {(subTab === 'students' || subTab === 'teachers') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo họ tên, tên đăng nhập..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            {subTab === 'students' && (
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="ALL">Tất cả các lớp</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Lớp {c.name} (Khối {c.gradeLevel})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tên đăng nhập</th>
                  <th className="py-3 px-4">Họ và tên</th>
                  <th className="py-3 px-4">{subTab === 'students' ? 'Lớp / Khối' : 'Lớp phụ trách'}</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Đăng nhập gần nhất</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Đang tải danh sách tài khoản...
                    </td>
                  </tr>
                ) : (subTab === 'students' ? filteredStudents : filteredTeachers).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      {subTab === 'students'
                        ? 'Chưa có tài khoản học sinh nào. Hãy bấm "Thêm học sinh" hoặc "Nhập từ Excel".'
                        : 'Chưa có tài khoản giáo viên nào. Bấm "Tạo tài khoản giáo viên" để thêm.'}
                    </td>
                  </tr>
                ) : (
                  (subTab === 'students' ? filteredStudents : filteredTeachers).map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900">{u.username}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{u.fullName}</div>
                        {u.email && <div className="text-xs text-slate-500">{u.email}</div>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {u.role === 'STUDENT' ? (
                          <span>
                            {u.className ? `Lớp ${u.className}` : 'Chưa xếp lớp'}
                            {u.gradeLevel ? ` · Khối ${u.gradeLevel}` : ''}
                          </span>
                        ) : u.assignedClassIds.length > 0 ? (
                          <span>
                            {u.assignedClassIds
                              .map((cid) => classes.find((c) => c.id === cid)?.name || cid)
                              .join(', ')}
                          </span>
                        ) : (
                          <span>Toàn trường</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span
                          className={`font-semibold inline-flex items-center gap-1 ${
                            u.status === 'ACTIVE' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {u.status === 'ACTIVE' ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Hoạt động</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              <span>Đã khóa</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('vi-VN') : 'Chưa đăng nhập'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            title="Chỉnh sửa"
                            className="p-1.5 text-slate-500 hover:text-blue-600 rounded-lg hover:bg-blue-50"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTempPassword('SmartExam@2026');
                              setResetModal({ open: true, username: u.username, userId: u.id });
                            }}
                            title="Đặt lại mật khẩu"
                            className="p-1.5 text-slate-500 hover:text-amber-600 rounded-lg hover:bg-amber-50"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleLock(u)}
                            title={u.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                          >
                            {u.status === 'ACTIVE' ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            title="Xóa tài khoản"
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Classes Tab */}
      {subTab === 'classes' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tên lớp</th>
                  <th className="py-3 px-4">Khối</th>
                  <th className="py-3 px-4">Giáo viên chủ nhiệm</th>
                  <th className="py-3 px-4">Sĩ số</th>
                  <th className="py-3 px-4">Năm học</th>
                  {isSuperAdmin && <th className="py-3 px-4 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {classes.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-slate-900">{c.name}</td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums">Khối {c.gradeLevel}</td>
                    <td className="py-3 px-4 text-slate-600">{c.homeroomTeacherName || 'Chưa phân công'}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">{c.studentCount ?? 0} học sinh</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">{c.academicYear}</td>
                    {isSuperAdmin && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteClass(c)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                          title="Xóa lớp"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Password Reset Requests Tab */}
      {subTab === 'resets' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tài khoản</th>
                  <th className="py-3 px-4">Họ tên</th>
                  <th className="py-3 px-4">Ghi chú</th>
                  <th className="py-3 px-4">Thời gian gửi</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {resetRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Không có yêu cầu khôi phục mật khẩu nào.
                    </td>
                  </tr>
                ) : (
                  resetRequests.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-mono text-xs font-semibold">{r.username}</td>
                      <td className="py-3 px-4">{r.fullName || '—'}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{r.reason || '—'}</td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500">
                        {new Date(r.createdAt).toLocaleString('vi-VN')}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            r.status === 'PENDING'
                              ? 'text-amber-600'
                              : r.status === 'RESOLVED'
                              ? 'text-emerald-600'
                              : 'text-slate-500'
                          }
                        >
                          {r.status === 'PENDING'
                            ? 'Chờ xử lý'
                            : r.status === 'RESOLVED'
                            ? `Đã cấp lại (${r.resolvedBy})`
                            : 'Đã từ chối'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {r.status === 'PENDING' && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setTempPassword('SmartExam@2026');
                                setResetModal({ open: true, username: r.username, requestId: r.id });
                              }}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                            >
                              Cấp mật khẩu mới
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/reset-requests/${r.id}/resolve`, {
                                  method: 'POST',
                                  body: JSON.stringify({ action: 'REJECT' }),
                                });
                                await loadAll();
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50"
                            >
                              Từ chối
                            </button>
                          </div>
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

      {/* Create/Edit User Modal */}
      {userModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {userModal.mode === 'create'
                  ? userModal.role === 'TEACHER'
                    ? 'Tạo tài khoản Giáo viên'
                    : 'Tạo tài khoản Học sinh'
                  : `Chỉnh sửa tài khoản ${userModal.target?.username}`}
              </h3>
              <button
                type="button"
                onClick={() => setUserModal({ ...userModal, open: false })}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4">
              {userModal.mode === 'create' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tên đăng nhập</label>
                  <input
                    type="text"
                    required
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    placeholder={userModal.role === 'TEACHER' ? 'gv_nguyenvana' : 'hs12a1_01'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên</label>
                <input
                  type="text"
                  required
                  value={formFullName}
                  onChange={(e) => setFormFullName(e.target.value)}
                  placeholder="Nguyễn Văn An"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {userModal.mode === 'create' ? 'Mật khẩu khởi tạo' : 'Mật khẩu mới (để trống nếu giữ nguyên)'}
                </label>
                <input
                  type="text"
                  required={userModal.mode === 'create'}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder="Tối thiểu 8 ký tự gồm chữ và số"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email (tùy chọn)</label>
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="email@school.edu.vn"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {userModal.role === 'STUDENT' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Khối lớp</label>
                    <select
                      value={formGrade}
                      onChange={(e) => setFormGrade(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {GRADE_LEVELS.map((g) => (
                        <option key={g} value={g}>
                          Khối {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Lớp</label>
                    <select
                      value={formClassId}
                      onChange={(e) => setFormClassId(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      <option value="">-- Chưa phân lớp --</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          Lớp {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {userModal.role === 'TEACHER' && isSuperAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phân công lớp phụ trách (để trống nếu phụ trách toàn trường)
                  </label>
                  <div className="grid grid-cols-3 gap-2 max-h-36 overflow-y-auto p-2.5 border border-slate-200 rounded-xl">
                    {classes.map((c) => {
                      const checked = formAssignedClasses.includes(c.id);
                      return (
                        <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setFormAssignedClasses([...formAssignedClasses, c.id]);
                              } else {
                                setFormAssignedClasses(formAssignedClasses.filter((id) => id !== c.id));
                              }
                            }}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span>{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formMustChange}
                  onChange={(e) => setFormMustChange(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Yêu cầu đổi mật khẩu ở lần đăng nhập tiếp theo</span>
              </label>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModal({ ...userModal, open: false })}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
                >
                  {userModal.mode === 'create' ? 'Tạo tài khoản' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Excel Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">Nhập danh sách học sinh từ Excel</h3>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-4">
              Tệp Excel (.xlsx, .xls, .csv) cần có các cột: <strong>Tên đăng nhập</strong>, <strong>Họ tên</strong>, <strong>Mật khẩu</strong>, <strong>Lớp</strong>, <strong>Khối</strong>.
            </p>
            <button
              type="button"
              onClick={() => downloadProtectedFile('/api/admin/templates/students-excel', 'mau_nhap_hoc_sinh.xlsx')}
              className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Tải tệp Excel mẫu</span>
            </button>

            <form onSubmit={handleImportExcel} className="space-y-4">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                required
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!importFile || importing}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-xl"
                >
                  {importing ? 'Đang nhập...' : 'Bắt đầu nhập'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Class Modal */}
      {classModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-slate-900">Thêm lớp học mới</h3>
              <button type="button" onClick={() => setClassModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateClass} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tên lớp</label>
                <input
                  type="text"
                  required
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="Ví dụ: 12A3"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Khối</label>
                <select
                  value={newClassGrade}
                  onChange={(e) => setNewClassGrade(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      Khối {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Giáo viên chủ nhiệm</label>
                <select
                  value={newClassTeacherId}
                  onChange={(e) => setNewClassTeacherId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">-- Chọn giáo viên --</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} ({t.username})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-xl">
                  Tạo lớp
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-6">
            <h3 className="font-display text-base font-bold text-slate-900 mb-2">
              Đặt lại mật khẩu: {resetModal.username}
            </h3>
            <p className="text-xs text-slate-600 mb-4">
              Người dùng sẽ được yêu cầu đổi mật khẩu mới ngay khi đăng nhập lại.
            </p>
            <form onSubmit={handleConfirmResetPassword} className="space-y-4">
              <input
                type="text"
                required
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetModal({ open: false, username: '' })}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-300 rounded-xl"
                >
                  Hủy
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-xl">
                  Xác nhận
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

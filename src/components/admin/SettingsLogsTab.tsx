import { useEffect, useState, type FormEvent } from 'react';
import { Download, Save, CheckCircle2, AlertCircle, Shield, History } from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api.ts';
import {
  PROCTORING_POLICY_LABELS,
  type ActivityLogRecord,
  type ProctoringPolicy,
  type SafeUser,
  type SystemSettings,
} from '../../../shared/types.ts';

interface SettingsLogsTabProps {
  currentUser: SafeUser;
}

export function SettingsLogsTab({ currentUser }: SettingsLogsTabProps) {
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    apiFetch<{ logs: ActivityLogRecord[] }>('/api/admin/activity-logs')
      .then((res) => setLogs(res.logs))
      .catch(() => {});

    if (isSuperAdmin) {
      apiFetch<{ settings: SystemSettings }>('/api/superadmin/settings')
        .then((res) => setSettings(res.settings))
        .catch(() => {});
    }
  }, [isSuperAdmin]);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ settings: SystemSettings }>('/api/superadmin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      setNotice({ type: 'ok', text: 'Đã lưu cấu hình hệ thống.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi lưu cấu hình.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {isSuperAdmin && settings && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-blue-600" />
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">Cấu hình hệ thống &amp; Sao lưu dữ liệu</h2>
                <p className="text-xs text-slate-500">Quyền quản trị tối cao (SUPER ADMIN)</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadProtectedFile('/api/superadmin/backup', 'smart_exam_pro_backup.json')}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Sao lưu dữ liệu (JSON)</span>
            </button>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tên đơn vị / Trường THPT</label>
                <input
                  type="text"
                  value={settings.schoolName}
                  onChange={(e) => setSettings({ ...settings, schoolName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Năm học hiện tại</label>
                <input
                  type="text"
                  value={settings.academicYear}
                  onChange={(e) => setSettings({ ...settings, academicYear: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email / Liên hệ hỗ trợ kỹ thuật</label>
                <input
                  type="text"
                  value={settings.supportContact}
                  onChange={(e) => setSettings({ ...settings, supportContact: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Chính sách giám sát mặc định</label>
                <select
                  value={settings.defaultProctoringPolicy}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultProctoringPolicy: e.target.value as ProctoringPolicy })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {Object.entries(PROCTORING_POLICY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-2 text-xs text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowStudentPasswordResetRequest}
                  onChange={(e) =>
                    setSettings({ ...settings, allowStudentPasswordResetRequest: e.target.checked })
                  }
                  className="rounded text-blue-600"
                />
                <span>Cho phép gửi yêu cầu quên mật khẩu từ trang đăng nhập</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.maintenanceMode}
                  onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
                  className="rounded text-blue-600"
                />
                <span>Bật thông báo bảo trì hệ thống</span>
              </label>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Activity Audit Logs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-600" />
          <h2 className="font-display text-base font-bold text-slate-900">Lịch sử hoạt động &amp; Bảo mật</h2>
        </div>
        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Tài khoản</th>
                <th className="py-2.5 px-4">Hành động</th>
                <th className="py-2.5 px-4">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {new Date(l.createdAt).toLocaleString('vi-VN')}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-900">
                    {l.username || '—'} {l.role ? `(${l.role})` : ''}
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-slate-800">{l.action}</td>
                  <td className="py-2.5 px-4 text-slate-600">{l.details || l.target || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

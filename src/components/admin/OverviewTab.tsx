import { useEffect, useState } from 'react';
import {
  Users,
  BookOpenCheck,
  FileSpreadsheet,
  Activity,
  AlertTriangle,
  ArrowRight,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { ProctoringEventRecord, SafeUser } from '../../../shared/types.ts';

interface OverviewResponse {
  stats: {
    studentCount: number;
    teacherCount: number;
    questionCount: number;
    examCount: number;
    activeAttemptsCount: number;
    pendingResetCount: number;
  };
  scoreDistribution: Array<{ label: string; count: number }>;
  examsBySubject: Array<{ subject: string; count: number }>;
  recentAlerts: ProctoringEventRecord[];
}

interface OverviewTabProps {
  user: SafeUser;
  onNavigateTab: (tab: 'users' | 'questions' | 'exams' | 'monitoring') => void;
}

export function OverviewTab({ user, onNavigateTab }: OverviewTabProps) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<OverviewResponse>('/api/admin/overview')
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
          <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
        </div>
      </div>
    );
  }

  const maxScoreCount = Math.max(1, ...data.scoreDistribution.map((d) => d.count));
  const maxSubjCount = Math.max(1, ...data.examsBySubject.map((s) => s.count));

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Tài khoản học sinh</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {data.stats.studentCount}
            </span>
            {user.role === 'SUPER_ADMIN' && (
              <span className="text-xs text-slate-500 tabular-nums">
                {data.stats.teacherCount} giáo viên
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Ngân hàng câu hỏi</span>
            <BookOpenCheck className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {data.stats.questionCount}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('questions')}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              Quản lý câu hỏi
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Đề thi đã tạo</span>
            <FileSpreadsheet className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {data.stats.examCount}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('exams')}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              Tạo đề thi
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Đang làm bài trực tiếp</span>
            <Activity className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {data.stats.activeAttemptsCount}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('monitoring')}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              Mở phòng giám sát
            </button>
          </div>
        </div>
      </div>

      {/* Pending Password Reset Alert Banner */}
      {data.stats.pendingResetCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Có <strong className="tabular-nums">{data.stats.pendingResetCount}</strong> yêu cầu khôi phục mật khẩu đang chờ xử lý.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('users')}
            className="text-xs font-semibold text-amber-900 hover:underline flex items-center gap-1"
          >
            <span>Xử lý ngay</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Score Distribution Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Phổ điểm kiểm tra</h2>
              <p className="text-xs text-slate-500 mt-0.5">Thống kê trên các bài thi đã chấm điểm tự động</p>
            </div>
          </div>
          <div className="space-y-4">
            {data.scoreDistribution.map((bucket, idx) => {
              const pct = Math.round((bucket.count / maxScoreCount) * 100);
              const barColor =
                idx === 0
                  ? 'bg-emerald-600'
                  : idx === 1
                  ? 'bg-blue-600'
                  : idx === 2
                  ? 'bg-amber-500'
                  : 'bg-red-500';
              return (
                <div key={bucket.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{bucket.label}</span>
                    <span className="font-mono tabular-nums text-slate-600">{bucket.count} lượt</span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${bucket.count === 0 ? 0 : Math.max(6, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Exams by Subject Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Đề thi theo môn học</h2>
              <p className="text-xs text-slate-500 mt-0.5">Phân bổ đề kiểm tra hiện có trong hệ thống</p>
            </div>
          </div>
          {data.examsBySubject.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Chưa có đề kiểm tra nào. Hãy tạo đề kiểm tra đầu tiên trong mục Quản lý Đề thi.
            </div>
          ) : (
            <div className="space-y-3.5">
              {data.examsBySubject.map((item) => {
                const pct = Math.round((item.count / maxSubjCount) * 100);
                return (
                  <div key={item.subject} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{item.subject}</span>
                      <span className="font-mono tabular-nums text-slate-600">{item.count} đề</span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-slate-800 rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Proctoring Events */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-slate-700" />
            <h2 className="font-display text-base font-bold text-slate-900">Nhật ký giám sát gần đây</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('monitoring')}
            className="text-xs font-medium text-blue-600 hover:underline"
          >
            Xem phòng giám sát
          </button>
        </div>

        {data.recentAlerts.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            Chưa ghi nhận sự kiện giám sát nào. Khi học sinh tham gia thi, các sự kiện chuyển tab, mất kết nối hoặc camera sẽ hiển thị tại đây.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recentAlerts.slice(0, 6).map((ev) => (
              <div key={ev.id} className="px-6 py-3.5 flex items-start justify-between gap-4 text-sm">
                <div>
                  <div className="font-medium text-slate-900">
                    {ev.studentName}
                    {ev.className && <span className="text-slate-500 font-normal"> · Lớp {ev.className}</span>}
                    <span className="text-slate-400 font-normal"> · {ev.examTitle}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">{ev.details || ev.eventType}</p>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-xs font-semibold ${
                      ev.severity === 'CRITICAL'
                        ? 'text-red-600'
                        : ev.severity === 'WARNING'
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {ev.eventType}
                  </div>
                  <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5 flex items-center justify-end gap-1">
                    <Clock className="w-3 h-3" />
                    <span>{new Date(ev.createdAt).toLocaleTimeString('vi-VN')}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

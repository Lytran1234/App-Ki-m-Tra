import { useEffect, useState } from 'react';
import {
  Radio,
  Camera,
  CameraOff,
  Lock,
  Unlock,
  Send,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../../lib/api.ts';
import type { ExamAttemptSummary, ProctoringEventRecord } from '../../../shared/types.ts';

export function MonitoringTab() {
  const [attempts, setAttempts] = useState<ExamAttemptSummary[]>([]);
  const [events, setEvents] = useState<ProctoringEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);

  async function loadLive() {
    try {
      const res = await apiFetch<{ attempts: ExamAttemptSummary[]; events: ProctoringEventRecord[] }>(
        '/api/admin/monitoring/live'
      );
      setAttempts(res.attempts);
      setEvents(res.events);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLive();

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
          setWsConnected(true);
          return;
        }
        if (
          msg.type === 'attempt:started' ||
          msg.type === 'attempt:progress' ||
          msg.type === 'attempt:submitted' ||
          msg.type === 'proctoring:alert' ||
          msg.type === 'student:online'
        ) {
          loadLive();
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => setWsConnected(false);

    return () => {
      ws.close();
    };
  }, []);

  async function handleAttemptAction(attemptId: string, action: 'LOCK' | 'UNLOCK' | 'FORCE_SUBMIT') {
    await apiFetch(`/api/admin/attempts/${attemptId}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    await loadLive();
  }

  return (
    <div className="space-y-6">
      {/* Header Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-4">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${wsConnected ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">Phòng giám sát thi trực tuyến</h2>
            <p className="text-xs text-slate-500 flex items-center gap-2">
              <span className={wsConnected ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                {wsConnected ? 'Đang kết nối thời gian thực (WebSocket)' : 'Đang đồng bộ dữ liệu'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {attempts.filter((a) => a.status === 'IN_PROGRESS').length} thí sinh đang làm bài
              </span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadLive}
          className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Active & Recent Sessions */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="font-display text-sm font-bold text-slate-900">Danh sách thí sinh theo dõi</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Học sinh / Lớp</th>
                <th className="py-3 px-4">Bài kiểm tra</th>
                <th className="py-3 px-4">Camera</th>
                <th className="py-3 px-4">Tiến độ</th>
                <th className="py-3 px-4">Cảnh báo (Tab / Rời / Mất mạng / Thiết bị)</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Điều khiển</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Đang tải phiên thi...
                  </td>
                </tr>
              ) : attempts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Hiện chưa có phiên làm bài nào.
                  </td>
                </tr>
              ) : (
                attempts.map((a) => {
                  const totalWarnings =
                    a.tabSwitchCount + a.blurCount + a.disconnectCount + a.deviceConflictCount;
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{a.studentName}</div>
                        <div className="text-xs text-slate-500">
                          {a.className || '—'} · <span className="font-mono">{a.studentUsername}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800">{a.examTitle}</div>
                        <div className="text-xs text-slate-500">{a.subject}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {a.cameraActive ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <Camera className="w-3.5 h-3.5" /> Đang bật
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <CameraOff className="w-3.5 h-3.5" /> Tắt
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs">
                        {a.answeredCount ?? 0} / {a.totalQuestions} câu
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs">
                        <span className={totalWarnings > 0 ? 'text-amber-700 font-semibold' : 'text-slate-600'}>
                          {a.tabSwitchCount} / {a.blurCount} / {a.disconnectCount} / {a.deviceConflictCount}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            a.status === 'IN_PROGRESS'
                              ? 'text-blue-700'
                              : a.status === 'LOCKED'
                              ? 'text-red-700'
                              : 'text-emerald-700'
                          }
                        >
                          {a.status === 'IN_PROGRESS'
                            ? 'Đang làm bài'
                            : a.status === 'LOCKED'
                            ? 'Đang bị khóa'
                            : a.score !== null
                            ? `Đã nộp (${a.score.toFixed(2)} đ)`
                            : 'Đã nộp'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {a.status === 'IN_PROGRESS' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAttemptAction(a.id, 'LOCK')}
                                title="Khóa phiên thi"
                                className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg"
                              >
                                <Lock className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAttemptAction(a.id, 'FORCE_SUBMIT')}
                                title="Thu bài ngay"
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                              >
                                <Send className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {a.status === 'LOCKED' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAttemptAction(a.id, 'UNLOCK')}
                                title="Mở khóa cho học sinh thi tiếp"
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>Mở khóa</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAttemptAction(a.id, 'FORCE_SUBMIT')}
                                title="Chấm và thu bài"
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                              >
                                <Send className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Real-time Event Timeline */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h3 className="font-display text-sm font-bold text-slate-900">Nhật ký sự kiện giám sát theo thời gian</h3>
        </div>
        <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
          {events.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">Chưa có sự kiện giám sát nào.</div>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{ev.studentName}</span>
                  {ev.className && <span className="text-slate-500"> · {ev.className}</span>}
                  <span className="text-slate-400"> · {ev.examTitle}</span>
                  <p className="text-slate-600 mt-0.5">{ev.details || ev.eventType}</p>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`font-mono font-semibold ${
                      ev.severity === 'CRITICAL'
                        ? 'text-red-600'
                        : ev.severity === 'WARNING'
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {ev.eventType}
                  </span>
                  <div className="text-slate-400 font-mono tabular-nums mt-0.5">
                    {new Date(ev.createdAt).toLocaleString('vi-VN')}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, User, AlertCircle, CheckCircle2, ArrowRight, KeyRound, X } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import type { SafeUser } from '../../shared/types.ts';

interface PublicConfig {
  schoolName: string;
  academicYear: string;
  allowStudentPasswordResetRequest: boolean;
  maintenanceMode: boolean;
  supportContact: string;
}

interface LoginPageProps {
  onLoginSuccess: (user: SafeUser) => void;
  externalNotice?: string | null;
}

export function LoginPage({ onLoginSuccess, externalNotice }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(externalNotice || null);
  const [imgFailed, setImgFailed] = useState(false);
  const [config, setConfig] = useState<PublicConfig>({
    schoolName: 'Trường THPT Smart Exam Pro',
    academicYear: '2025 - 2026',
    allowStudentPasswordResetRequest: true,
    maintenanceMode: false,
    supportContact: 'hotro@smartexampro.edu.vn',
  });

  // Forgot password modal state
  const [showForgot, setShowForgot] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotReason, setForgotReason] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotResult, setForgotResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    apiFetch<PublicConfig>('/api/public/config')
      .then((c) => setConfig(c))
      .catch(() => {
        // Use fallback defaults
      });
  }, []);

  useEffect(() => {
    if (externalNotice) setError(externalNotice);
  }, [externalNotice]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SafeUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setAuthToken(res.token);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    setForgotResult(null);
    if (!forgotUsername.trim()) {
      setForgotResult({ type: 'err', text: 'Vui lòng nhập tên đăng nhập của bạn.' });
      return;
    }
    setForgotLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          username: forgotUsername.trim(),
          reason: forgotReason.trim(),
        }),
      });
      setForgotResult({ type: 'ok', text: res.message });
      setForgotUsername('');
      setForgotReason('');
    } catch (err) {
      setForgotResult({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể gửi yêu cầu khôi phục.',
      });
    } finally {
      setForgotLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      {/* Clean single-row top bar */}
      <header className="w-full bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <BrandLogo />
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500">
            <span>{config.schoolName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Năm học {config.academicYear}</span>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 lg:px-8">
        <div className="w-full max-w-6xl bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Left Visual Column */}
          <div className="lg:col-span-7 bg-slate-900 text-white flex flex-col justify-between relative overflow-hidden">
            <div className="p-8 lg:p-10 z-10 relative">
              <p className="text-xs font-medium tracking-wide text-blue-300 mb-3">
                Nền tảng Kiểm tra &amp; Đánh giá Trực tuyến THPT
              </p>
              <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight max-w-xl [text-wrap:balance]">
                Hệ thống kiểm tra trực tuyến chuẩn mực, bảo mật và giám sát thời gian thực
              </h1>
              <p className="mt-4 text-sm sm:text-base text-slate-300 max-w-lg leading-relaxed">
                Một cổng đăng nhập duy nhất cho Quản trị viên, Giáo viên và Học sinh. Tự động phân quyền theo vai trò, lưu bài liên tục và chấm điểm tức thì.
              </p>
            </div>

            <div className="relative h-64 sm:h-72 lg:h-80 w-full mt-auto overflow-hidden border-t border-slate-800">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/smart_exam_academic_hero_1796892754077.jpg"
                  alt="Trung tâm khảo thí trực tuyến THPT SMART EXAM PRO"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center">
                  <div className="text-center px-6">
                    <p className="font-display text-lg font-semibold text-white">SMART EXAM PRO</p>
                    <p className="text-xs text-slate-300 mt-1">Không gian Khảo thí Số THPT</p>
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent pointer-events-none" />
              <div className="absolute bottom-4 left-6 right-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-200">
                <span>Kiểm tra 15 phút &amp; Định kỳ</span>
                <span aria-hidden="true">·</span>
                <span>Giám sát trực tuyến</span>
                <span aria-hidden="true">·</span>
                <span>Xuất kết quả Excel &amp; PDF</span>
              </div>
            </div>
          </div>

          {/* Right Unified Login Form */}
          <div className="lg:col-span-5 p-8 sm:p-10 lg:p-12 flex flex-col justify-center bg-white">
            <div className="mb-7">
              <h2 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                Đăng nhập hệ thống
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Sử dụng tài khoản nhà trường cấp để truy cập đúng không gian làm việc của bạn.
              </p>
            </div>

            {config.maintenanceMode && (
              <div className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
                <span>Hệ thống đang trong chế độ bảo trì. Chỉ quản trị viên mới có thể truy cập.</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Tên đăng nhập
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Nhập tên đăng nhập"
                    className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                    Mật khẩu
                  </label>
                  {config.allowStudentPasswordResetRequest && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgot(true);
                        setForgotResult(null);
                      }}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                    >
                      Quên mật khẩu?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 mt-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <span>{loading ? 'Đang xác thực...' : 'Đăng nhập'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            <div className="mt-8 pt-6 border-t border-slate-100 text-xs text-slate-500 space-y-1.5">
              <p>Hệ thống tự động điều hướng theo vai trò tài khoản:</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 font-medium">
                <span>Quản trị viên</span>
                <span aria-hidden="true">·</span>
                <span>Giáo viên</span>
                <span aria-hidden="true">·</span>
                <span>Học sinh THPT</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="py-4 px-6 text-center text-xs text-slate-500">
        <span>SMART EXAM PRO</span>
        <span className="mx-2" aria-hidden="true">·</span>
        <span>Hỗ trợ kỹ thuật: {config.supportContact}</span>
      </footer>

      {/* Forgot Password Modal */}
      {showForgot && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900">Khôi phục mật khẩu</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForgot(false)}
                aria-label="Đóng"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 mb-4">
              Gửi yêu cầu đặt lại mật khẩu đến Quản trị viên hoặc Giáo viên chủ nhiệm phụ trách tài khoản của bạn.
            </p>

            {forgotResult && (
              <div
                className={`mb-4 p-3 rounded-xl text-sm flex items-start gap-2 border ${
                  forgotResult.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {forgotResult.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                )}
                <span>{forgotResult.text}</span>
              </div>
            )}

            <form onSubmit={handleForgotSubmit} className="space-y-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Tên đăng nhập</label>
                <input
                  type="text"
                  value={forgotUsername}
                  onChange={(e) => setForgotUsername(e.target.value)}
                  placeholder="Ví dụ: hs12a1_01"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Lý do / Ghi chú (Lớp, họ tên)
                </label>
                <textarea
                  rows={2}
                  value={forgotReason}
                  onChange={(e) => setForgotReason(e.target.value)}
                  placeholder="Ví dụ: Em quên mật khẩu, lớp 12A1"
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForgot(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-xl border border-slate-200"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-xl"
                >
                  {forgotLoading ? 'Đang gửi...' : 'Gửi yêu cầu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  BookOpen,
  FileCheck2,
  MonitorCheck,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { BrandLogo } from '../BrandLogo.tsx';
import { OverviewTab } from './OverviewTab.tsx';
import { UsersAndClassesTab } from './UsersAndClassesTab.tsx';
import { QuestionsTab } from './QuestionsTab.tsx';
import { ExamsTab } from './ExamsTab.tsx';
import { MonitoringTab } from './MonitoringTab.tsx';
import { SettingsLogsTab } from './SettingsLogsTab.tsx';
import type { SafeUser } from '../../../shared/types.ts';

type AdminTab = 'overview' | 'users' | 'questions' | 'exams' | 'monitoring' | 'settings';

interface AdminDashboardProps {
  user: SafeUser;
  onLogout: () => void;
}

export function AdminDashboard({ user, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'users', label: 'Tài khoản & Lớp', icon: Users },
    { id: 'questions', label: 'Ngân hàng câu hỏi', icon: BookOpen },
    { id: 'exams', label: 'Đề thi & Lịch thi', icon: FileCheck2 },
    { id: 'monitoring', label: 'Giám sát trực tuyến', icon: MonitorCheck },
    { id: 'settings', label: user.role === 'SUPER_ADMIN' ? 'Cấu hình & Nhật ký' : 'Nhật ký hoạt động', icon: Settings },
  ];

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label || 'Tổng quan';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 border-r border-slate-800">
        <div className="px-5 py-4 border-b border-slate-800">
          <BrandLogo light compact />
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="mb-3">
            <p className="text-sm font-semibold text-white truncate">{user.fullName}</p>
            <p className="text-xs text-slate-400">
              {user.role === 'SUPER_ADMIN' ? 'Quản trị viên tối cao' : 'Giáo viên'} · {user.username}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-slate-900 text-slate-200 flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <BrandLogo light compact />
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                      active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-slate-800 rounded-xl"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-400 hidden sm:inline">
                {user.role === 'SUPER_ADMIN' ? 'Quản trị hệ thống' : 'Không gian Giáo viên'}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-bold text-slate-900">{activeLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="hidden sm:inline font-medium text-slate-900">{user.fullName}</span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">|</span>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-3 py-1.5 border border-slate-200 rounded-lg font-medium text-slate-700"
            >
              Đăng xuất
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'overview' && (
                <OverviewTab user={user} onNavigateTab={(tab) => setActiveTab(tab)} />
              )}
              {activeTab === 'users' && <UsersAndClassesTab currentUser={user} />}
              {activeTab === 'questions' && <QuestionsTab currentUser={user} />}
              {activeTab === 'exams' && <ExamsTab />}
              {activeTab === 'monitoring' && <MonitoringTab />}
              {activeTab === 'settings' && <SettingsLogsTab currentUser={user} />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

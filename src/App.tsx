import { useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './lib/api.ts';
import { LoginPage } from './components/LoginPage.tsx';
import { ForcePasswordChange } from './components/ForcePasswordChange.tsx';
import { AdminDashboard } from './components/admin/AdminDashboard.tsx';
import { StudentPortal } from './components/student/StudentPortal.tsx';
import type { SafeUser } from '../shared/types.ts';

function normalizePath(pathname: string): '/' | '/admin' | '/student' {
  if (pathname.startsWith('/admin')) return '/admin';
  if (pathname.startsWith('/student')) return '/student';
  return '/';
}

export default function App() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [route, setRoute] = useState<'/' | '/admin' | '/student'>(() =>
    normalizePath(window.location.pathname)
  );
  const [notice, setNotice] = useState<string | null>(null);

  const navigate = (nextRoute: '/' | '/admin' | '/student', replace = false) => {
    if (window.location.pathname !== nextRoute) {
      if (replace) {
        window.history.replaceState({}, '', nextRoute);
      } else {
        window.history.pushState({}, '', nextRoute);
      }
    }
    setRoute(nextRoute);
  };

  useEffect(() => {
    const onPopState = () => {
      setRoute(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Enforce strict role-based URL routing guards
  useEffect(() => {
    if (!user) {
      if (route !== '/') {
        setNotice('Vui lòng đăng nhập để truy cập hệ thống.');
        navigate('/', true);
      }
      return;
    }

    if (user.mustChangePassword) {
      return;
    }

    if (user.role === 'SUPER_ADMIN' || user.role === 'TEACHER') {
      if (route !== '/admin') {
        navigate('/admin', true);
      }
    } else if (user.role === 'STUDENT') {
      if (route === '/admin') {
        setNotice('Bạn không có quyền truy cập khu vực Quản trị (/admin). Hệ thống đã chuyển về trang Học sinh.');
        navigate('/student', true);
      } else if (route !== '/student') {
        navigate('/student', true);
      }
    }
  }, [user, route]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setNotice(null);
    navigate('/', true);
  }

  function handleLoginSuccess(loggedInUser: SafeUser) {
    setUser(loggedInUser);
    setNotice(null);
    if (!loggedInUser.mustChangePassword) {
      if (loggedInUser.role === 'STUDENT') {
        navigate('/student', true);
      } else {
        navigate('/admin', true);
      }
    }
  }

  if (!user) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} externalNotice={notice} />;
  }

  if (user.mustChangePassword) {
    return (
      <ForcePasswordChange
        user={user}
        onUpdated={(updatedUser) => {
          setUser(updatedUser);
          if (updatedUser.role === 'STUDENT') {
            navigate('/student', true);
          } else {
            navigate('/admin', true);
          }
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (user.role === 'SUPER_ADMIN' || user.role === 'TEACHER') {
    return <AdminDashboard user={user} onLogout={handleLogout} />;
  }

  return <StudentPortal user={user} onLogout={handleLogout} externalNotice={notice} />;
}

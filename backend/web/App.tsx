import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Code2, Film, Home, LogOut, Users } from 'lucide-react';
import { AdminAccountsView } from './components/AdminAccountsView.tsx';
import { AfreeLogo } from './components/AfreeLogo.tsx';
import { AuthViews } from './components/AuthViews.tsx';
import { BlueprintExportView } from './components/BlueprintExportView.tsx';
import { MediaFeedView } from './components/MediaFeedView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { SessionAutomationView } from './components/SessionAutomationView.tsx';
import { apiRequest, setMemorySession, setSessionListener } from './lib/api.ts';
import type {
  AppRoute,
  AuthSession,
  AutomationConfig,
  MediaItem,
  NotificationItem,
} from './types.ts';

const DEFAULT_CONFIG: AutomationConfig = {
  packageName: 'com.around.afree',
  likesLimit: 5000,
  shortsBeforeRefresh: 20,
  skipToVideosIfFirstLiked: true,
  alreadyLikedVideosBeforeReopen: 100,
  heartX: 676,
  heartY: 984,
  accessibilityEnabled: false,
};

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'pending'>('login');
  const [activeRoute, setActiveRoute] = useState<AppRoute>('session');

  const [config, setConfig] = useState<AutomationConfig>(DEFAULT_CONFIG);
  const [sessionLikes, setSessionLikes] = useState(0);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  useEffect(() => {
    const t = setTimeout(() => setShowSplash(false), 850);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    setSessionListener((next) => {
      setSession(next);
      if (!next) {
        setAuthMode('login');
        return;
      }
      if (next.user.status !== 'approved') {
        setAuthMode('pending');
        setActiveRoute('pending');
        return;
      }
      setActiveRoute(next.redirectTo === 'admin' ? 'admin' : 'session');
    });
  }, []);

  const loadWorkspaceData = useCallback(async (currentSession: AuthSession) => {
    if (currentSession.user.status !== 'approved') return;
    try {
      const [cfgRes, mediaRes, notifRes] = await Promise.all([
        apiRequest<{ config: AutomationConfig; sessionLikes: number }>('/api/config'),
        apiRequest<{ items: MediaItem[] }>('/api/media'),
        apiRequest<{ items: NotificationItem[] }>('/api/notifications'),
      ]);
      setConfig(cfgRes.config);
      setSessionLikes(cfgRes.sessionLikes);
      setMedia(mediaRes.items);
      setNotifications(notifRes.items);
    } catch {
      // Handled gracefully by auth listener if token expired
    }
  }, []);

  useEffect(() => {
    if (session && session.user.status === 'approved') {
      void loadWorkspaceData(session);
    }
  }, [session, loadWorkspaceData]);

  // Protect Admin route even if user attempts manual hash navigation
  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace('#/', '');
      if (hash === 'admin') {
        if (!session || session.user.role !== 'ADMIN' || session.user.status !== 'approved') {
          window.location.hash = '#/session';
          setActiveRoute('session');
        } else {
          setActiveRoute('admin');
        }
      }
    };
    window.addEventListener('hashchange', syncHash);
    syncHash();
    return () => window.removeEventListener('hashchange', syncHash);
  }, [session]);

  const refreshApprovalStatus = useCallback(async () => {
    if (!session) return;
    try {
      const me = await apiRequest<{ user: AuthSession['user']; redirectTo: AppRoute }>(
        '/api/auth/me'
      );
      if (me.user.status !== session.user.status || me.user.role !== session.user.role) {
        setMemorySession({
          ...session,
          user: me.user,
          redirectTo: me.redirectTo,
        });
      }
    } catch {
      setMemorySession(null);
    }
  }, [session]);

  async function handleLogout() {
    if (session?.refreshToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      }).catch(() => {});
    }
    setMemorySession(null);
  }

  function navigateTo(next: AppRoute) {
    if (next === 'admin' && session?.user.role !== 'ADMIN') {
      setActiveRoute('session');
      return;
    }
    setActiveRoute(next);
    window.location.hash = `#/${next}`;
  }

  if (showSplash) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center px-4">
        <AnimatePresence>
          <motion.div
            initial={{ scale: 0.72, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 1.06, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            className="flex flex-col items-center gap-4"
          >
            <AfreeLogo size={96} active />
            <p className="text-xl font-bold text-[#17253D] tracking-tight">MISAINA Auto Like</p>
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  if (!session) {
    return (
      <AuthViews
        mode={authMode === 'register' ? 'register' : 'login'}
        pendingUser={null}
        onChangeMode={(m) => setAuthMode(m)}
        onRefreshStatus={refreshApprovalStatus}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (session.user.status !== 'approved') {
    return (
      <AuthViews
        mode="pending"
        pendingUser={session.user}
        onChangeMode={(m) => setAuthMode(m)}
        onRefreshStatus={refreshApprovalStatus}
        onLogout={() => void handleLogout()}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.read).length;
  const navItems: { id: AppRoute; label: string; icon: typeof Home }[] = [
    { id: 'session', label: 'Session', icon: Home },
    { id: 'media', label: 'Médias', icon: Film },
    {
      id: 'notifications',
      label: unreadCount > 0 ? `Alertes (${unreadCount})` : 'Notifications',
      icon: Bell,
    },
    ...(session.user.role === 'ADMIN'
      ? [{ id: 'admin' as AppRoute, label: 'Comptes', icon: Users }]
      : []),
    { id: 'blueprint', label: 'APK & Code', icon: Code2 },
  ];

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#17253D] pb-20 lg:pb-10">
      {/* Top Bar Contract: Brand wordmark — Nav links — 1 primary action */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigateTo('session')}
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-[#17253D] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AfreeLogo size={32} />
            <span>MISAINA Auto Like</span>
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeRoute === item.id
                    ? 'text-[#F25C2A] font-semibold'
                    : 'hover:text-[#17253D]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#17253D] hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Se déconnecter</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeRoute === 'session' && (
          <SessionAutomationView
            config={config}
            sessionLikes={sessionLikes}
            userRole={session.user.role}
            onConfigSaved={setConfig}
            onSessionLikesChange={setSessionLikes}
            onNavigate={navigateTo}
            onLogout={() => void handleLogout()}
          />
        )}

        {activeRoute === 'media' && (
          <MediaFeedView
            media={media}
            onMediaUpdated={(updated) =>
              setMedia((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
            }
          />
        )}

        {activeRoute === 'notifications' && (
          <NotificationsView
            notifications={notifications}
            onAllRead={() =>
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
            }
          />
        )}

        {activeRoute === 'admin' && session.user.role === 'ADMIN' && (
          <AdminAccountsView
            currentUser={session.user}
            onMediaChanged={async () => {
              const mediaRes = await apiRequest<{ items: MediaItem[] }>('/api/media');
              setMedia(mediaRes.items);
            }}
          />
        )}

        {activeRoute === 'blueprint' && <BlueprintExportView />}
      </main>

      {/* Mobile Bottom Tab Navigation (<= 15% viewport height) */}
      <nav
        aria-label="Navigation mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid"
        style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] cursor-pointer ${
                active ? 'text-[#F25C2A]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight truncate max-w-[72px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

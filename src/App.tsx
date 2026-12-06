import React, { useEffect, useRef, useState, useCallback } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  Bell,
  Bot,
  Compass,
  Gift,
  Home,
  MessageCircle,
  Moon,
  PlusSquare,
  Settings,
  ShieldAlert,
  Sun,
  User,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  apiFetch,
  formatRelativeTime,
  NotificationItem,
  setAuthTokenGetter,
  UserProfile,
  UserStats,
} from './lib/api';
import { t } from './lib/i18n';
import { NLogo, SafeImage } from './components/NLogo';
import { AuthOnboarding } from './components/AuthOnboarding';
import { SocialFeedView } from './components/SocialFeedView';
import { CreateStudioView } from './components/CreateStudioView';
import { MessagesView } from './components/MessagesView';
import { ProfileView } from './components/ProfileView';
import { ActiveCallSession, CallOverlay } from './components/CallOverlay';
import {
  AiAssistantView,
  InviteFriendsView,
} from './components/InviteAndAssistantPanel';
import {
  AdminDashboardView,
  SettingsPrivacyView,
} from './components/SettingsAndAdminView';

type MainSection =
  | 'home'
  | 'explore'
  | 'create'
  | 'messages'
  | 'profile'
  | 'assistant'
  | 'invite'
  | 'settings'
  | 'admin';

const EMPTY_STATS: UserStats = {
  followersCount: 0,
  followingCount: 0,
  postsCount: 0,
  unreadNotifications: 0,
  referralsCount: 0,
};

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [booting, setBooting] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<UserStats>(EMPTY_STATS);
  const [section, setSection] = useState<MainSection>('home');
  const [viewedUsername, setViewedUsername] = useState<string>('');
  const [createPreset, setCreatePreset] = useState<'post' | 'reel' | 'story'>('post');
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);

  // Notifications drawer
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Real-time WebSocket + WebRTC call state
  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());
  const [wsEvents, setWsEvents] = useState<{
    version: number;
    lastEvent: Record<string, unknown> | null;
  }>({ version: 0, lastEvent: null });
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);

  const memoryTokenRef = useRef<string | null>(null);
  const isFirebaseSessionRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const urlParams = new URLSearchParams(window.location.search);
  const initialRefCode = urlParams.get('ref') || '';
  const initialProfileParam = urlParams.get('u') || '';

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  // Sync Tailwind v4 .dark root class
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const getActiveToken = useCallback(async (): Promise<string | null> => {
    if (isFirebaseSessionRef.current && auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
    return memoryTokenRef.current;
  }, []);

  useEffect(() => {
    setAuthTokenGetter(getActiveToken);
    return () => setAuthTokenGetter(null);
  }, [getActiveToken]);

  const refreshProfileAndStats = useCallback(async () => {
    try {
      const res = await apiFetch<{
        user: UserProfile;
        stats: UserStats;
        onlineUids: string[];
      }>('/api/auth/me');
      setCurrentUser(res.user);
      setStats(res.stats || EMPTY_STATS);
      setOnlineUids(new Set(res.onlineUids || []));
      if (initialProfileParam && !viewedUsername) {
        setViewedUsername(initialProfileParam);
        setSection('profile');
      } else if (!viewedUsername) {
        setViewedUsername(res.user.username);
      }
    } catch {
      setCurrentUser(null);
    }
  }, [initialProfileParam, viewedUsername]);

  // Listen for Firebase Auth state (Google Sign-In)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        isFirebaseSessionRef.current = true;
        memoryTokenRef.current = await fbUser.getIdToken();
        await refreshProfileAndStats();
      } else if (!memoryTokenRef.current) {
        setCurrentUser(null);
      }
      setBooting(false);
    });
    return () => unsub();
  }, [refreshProfileAndStats]);

  // WebSocket lifecycle for live chat, presence, notifications & WebRTC signaling
  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    if (!currentUser) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let closed = false;

    const connect = async () => {
      const token = await getActiveToken();
      if (!token || closed) return;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as Record<string, unknown>;
          const type = String(data.type || '');

          if (type === 'auth:ok' && Array.isArray(data.onlineUids)) {
            setOnlineUids(new Set(data.onlineUids as string[]));
          } else if (type === 'presence:update') {
            const uid = String(data.uid || '');
            const online = Boolean(data.online);
            setOnlineUids((prev) => {
              const next = new Set(prev);
              if (online) next.add(uid);
              else next.delete(uid);
              return next;
            });
          } else if (type === 'notification:new' && data.notification) {
            const notif = data.notification as NotificationItem;
            setNotifs((prev) => [notif, ...prev]);
            setStats((prev) => ({
              ...prev,
              unreadNotifications: prev.unreadNotifications + 1,
            }));
            showToast(`${notif.title}${notif.body ? ` — ${notif.body}` : ''}`);
            if (
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              new Notification(notif.title, { body: notif.body });
            }
          } else if (type === 'call:offer' && data.offer) {
            setActiveCall({
              direction: 'incoming',
              targetUid: String(data.fromUid || ''),
              targetName: String(data.callerName || 'Incoming Caller'),
              targetAvatar: String(data.callerAvatar || ''),
              conversationId: data.conversationId ? Number(data.conversationId) : undefined,
              callType: (data.callType as 'voice' | 'video' | 'group_video') || 'video',
              incomingOffer: data.offer as RTCSessionDescriptionInit,
            });
          }

          setWsEvents((prev) => ({ version: prev.version + 1, lastEvent: data }));
        } catch {
          // Ignore malformed ws message
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimerRef.current = window.setTimeout(connect, 3500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [currentUser?.uid, getActiveToken, showToast]);

  const handleAuthenticated = async (
    token: string,
    user: UserProfile,
    isFirebase = false
  ) => {
    isFirebaseSessionRef.current = isFirebase;
    memoryTokenRef.current = token;
    setCurrentUser(user);
    setViewedUsername(user.username);
    setSection('home');
    await refreshProfileAndStats();
  };

  const handleSignOut = async () => {
    memoryTokenRef.current = null;
    isFirebaseSessionRef.current = false;
    await signOut(auth).catch(() => {});
    wsRef.current?.close();
    setCurrentUser(null);
    setStats(EMPTY_STATS);
    setSection('home');
  };

  const openProfile = (username: string) => {
    setViewedUsername(username);
    setSection('profile');
  };

  const handleStartChatWith = async (targetUid: string) => {
    try {
      const res = await apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ isGroup: false, memberUids: [targetUid] }),
      });
      setActiveConversationId(res.conversationId);
      setSection('messages');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Could not open chat.');
    }
  };

  const openNotifications = async () => {
    setShowNotifs(true);
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>(
        '/api/notifications'
      );
      setNotifs(res.notifications || []);
      if (stats.unreadNotifications > 0) {
        await apiFetch('/api/notifications/read', { method: 'POST' });
        setStats((prev) => ({ ...prev, unreadNotifications: 0 }));
      }
    } catch {
      setNotifs([]);
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-white dark:bg-[#090B10] flex flex-col items-center justify-center gap-4">
        <NLogo size={48} />
        <div className="text-xs font-medium text-slate-500 tracking-wide">
          Connect · Create · Share
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthOnboarding
        initialReferralCode={initialRefCode}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const lang = currentUser.language || 'en';

  const primaryTabs: Array<{
    id: MainSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'home', label: t(lang, 'home'), icon: Home },
    { id: 'explore', label: t(lang, 'explore'), icon: Compass },
    { id: 'create', label: t(lang, 'create'), icon: PlusSquare },
    { id: 'messages', label: t(lang, 'messages'), icon: MessageCircle },
    { id: 'profile', label: t(lang, 'profile'), icon: User },
  ];

  const utilityItems: Array<{
    id: MainSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'assistant', label: t(lang, 'assistant'), icon: Bot },
    { id: 'invite', label: t(lang, 'invite'), icon: Gift },
    { id: 'settings', label: t(lang, 'settings'), icon: Settings },
    ...(currentUser.role === 'admin'
      ? [{ id: 'admin' as MainSection, label: t(lang, 'admin'), icon: ShieldAlert }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50/50 dark:bg-[#090B10] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-white/8 bg-white dark:bg-[#0C0F17] p-5 justify-between z-30">
        <div className="space-y-8">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="flex items-center gap-3 px-2 text-left"
          >
            <NLogo size={36} showWordmark />
          </button>

          <nav aria-label="Main navigation" className="space-y-1">
            {primaryTabs.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile') setViewedUsername(currentUser.username);
                    setSection(item.id);
                  }}
                  className={`w-full h-11 px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="pt-4 border-t border-slate-200 dark:border-white/8 space-y-1">
            <button
              type="button"
              onClick={openNotifications}
              className="w-full h-10 px-3.5 rounded-xl flex items-center justify-between text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-3">
                <Bell className="w-4 h-4 shrink-0" />
                <span>{t(lang, 'notifications')}</span>
              </span>
              {stats.unreadNotifications > 0 && (
                <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {stats.unreadNotifications}
                </span>
              )}
            </button>

            {utilityItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full h-10 px-3.5 rounded-xl flex items-center gap-3 text-sm transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 dark:bg-white/10 text-white font-medium'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Account & Theme Footer */}
        <div className="pt-4 border-t border-slate-200 dark:border-white/8 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => openProfile(currentUser.username)}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-80"
          >
            <SafeImage
              src={currentUser.avatarUrl}
              alt={currentUser.displayName}
              className="w-9 h-9 rounded-xl object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                {currentUser.displayName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                @{currentUser.username}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 shrink-0"
            aria-label="Toggle theme"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Header (52px) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-white/90 dark:bg-[#090B10]/90 backdrop-blur-md border-b border-slate-200 dark:border-white/8 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setSection('home')}
          className="inline-flex items-center gap-2 shrink-0"
        >
          <NLogo size={28} showWordmark />
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setSection('assistant')}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300"
            aria-label="N Studio Assistant"
          >
            <Bot className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSection('invite')}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300"
            aria-label="Invite Friends"
          >
            <Gift className="w-4 h-4" />
          </button>
          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => setSection('admin')}
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300"
              aria-label="Admin Console"
            >
              <ShieldAlert className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={openNotifications}
            className="relative min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {stats.unreadNotifications > 0 && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-blue-600" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 lg:pl-64 min-w-0">
        <div className="p-4 sm:p-6 lg:p-8">
          {section === 'home' && (
            <SocialFeedView
              mode="home"
              currentUser={currentUser}
              onOpenProfile={openProfile}
              onStartChatWith={handleStartChatWith}
              onOpenCreate={(preset) => {
                setCreatePreset(preset);
                setSection('create');
              }}
              onToast={showToast}
            />
          )}

          {section === 'explore' && (
            <SocialFeedView
              mode="explore"
              currentUser={currentUser}
              onOpenProfile={openProfile}
              onStartChatWith={handleStartChatWith}
              onOpenCreate={(preset) => {
                setCreatePreset(preset);
                setSection('create');
              }}
              onToast={showToast}
            />
          )}

          {section === 'create' && (
            <CreateStudioView
              initialKind={createPreset}
              onPublished={(kind) => {
                refreshProfileAndStats();
                setSection(kind === 'reel' ? 'explore' : 'home');
              }}
              onToast={showToast}
            />
          )}

          {section === 'messages' && (
            <MessagesView
              currentUser={currentUser}
              initialConversationId={activeConversationId}
              onlineUids={onlineUids}
              wsEvents={wsEvents}
              sendWs={sendWs}
              onStartCall={(opts) =>
                setActiveCall({
                  direction: 'outgoing',
                  ...opts,
                })
              }
              onToast={showToast}
            />
          )}

          {section === 'profile' && (
            <ProfileView
              username={viewedUsername || currentUser.username}
              currentUser={currentUser}
              onUserUpdated={(u) => setCurrentUser(u)}
              onOpenProfile={openProfile}
              onStartChatWith={handleStartChatWith}
              onOpenSettings={() => setSection('settings')}
              onToast={showToast}
            />
          )}

          {section === 'assistant' && <AiAssistantView onToast={showToast} />}

          {section === 'invite' && (
            <InviteFriendsView
              currentUser={currentUser}
              stats={stats}
              onOpenProfile={openProfile}
              onToast={showToast}
            />
          )}

          {section === 'settings' && (
            <SettingsPrivacyView
              currentUser={currentUser}
              darkMode={darkMode}
              onToggleTheme={() => setDarkMode((d) => !d)}
              onUserUpdated={(u) => setCurrentUser(u)}
              onSignOut={handleSignOut}
              onToast={showToast}
            />
          )}

          {section === 'admin' && currentUser.role === 'admin' && (
            <AdminDashboardView onToast={showToast} />
          )}
        </div>
      </main>

      {/* Mobile 5-Tab Thumb-Zone Bottom Navigation Bar (64px) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-[#0C0F17]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 grid grid-cols-5 items-center"
      >
        {primaryTabs.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'profile') setViewedUsername(currentUser.username);
                setSection(item.id);
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight truncate max-w-[64px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Notifications Drawer */}
      {showNotifs && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex justify-end"
          onClick={() => setShowNotifs(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-white dark:bg-[#11151E] border-l border-slate-200 dark:border-white/10 flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <h2 className="font-display font-semibold text-base">Notifications</h2>
              <button
                type="button"
                onClick={() => setShowNotifs(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/6">
              {notifs.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  You are all caught up.
                </div>
              ) : (
                notifs.map((n) => (
                  <div key={n.id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-950 dark:text-white">
                        {n.title}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {formatRelativeTime(n.createdAt)}
                      </span>
                    </div>
                    {n.body && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">{n.body}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active WebRTC Voice / Video Call Overlay */}
      {activeCall && (
        <CallOverlay
          call={activeCall}
          currentUser={currentUser}
          wsEvents={wsEvents}
          sendWs={sendWs}
          onClose={() => setActiveCall(null)}
          onToast={showToast}
        />
      )}

      {/* Subtle Toast Banner */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 max-w-sm px-4 py-3 rounded-xl bg-slate-950 dark:bg-white text-white dark:text-slate-950 text-xs font-medium shadow-xl border border-white/10"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

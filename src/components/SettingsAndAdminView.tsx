import React, { useEffect, useState, useCallback } from 'react';
import {
  Bell,
  Eye,
  EyeOff,
  Globe,
  LogOut,
  Moon,
  Shield,
  Sun,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { apiFetch, formatRelativeTime, UserProfile } from '../lib/api';
import { LANGUAGES } from '../lib/i18n';

export function SettingsPrivacyView({
  currentUser,
  darkMode,
  onToggleTheme,
  onUserUpdated,
  onSignOut,
  onToast,
}: {
  currentUser: UserProfile;
  darkMode: boolean;
  onToggleTheme: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onSignOut: () => void;
  onToast: (msg: string) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const patchSetting = async (payload: Partial<UserProfile>) => {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onUserUpdated(res.user);
      onToast('Preferences saved.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not update setting.');
    }
  };

  const requestPushPermission = async () => {
    if (!('Notification' in window)) {
      onToast('Browser push notifications are unavailable here.');
      return;
    }
    const perm = await Notification.requestPermission();
    onToast(
      perm === 'granted'
        ? 'Push notifications enabled.'
        : 'Notification permission not granted.'
    );
  };

  const handleDeleteAccount = async () => {
    try {
      await apiFetch('/api/users/me', { method: 'DELETE' });
      onToast('Account permanently deleted.');
      onSignOut();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Account deletion failed.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-24 lg:pb-12">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
          Privacy, Security & Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Control account visibility, two-factor authentication, notifications, and language.
        </p>
      </div>

      {/* Appearance & Language */}
      <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] divide-y divide-slate-100 dark:divide-white/8">
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {darkMode ? <Moon className="w-5 h-5 text-blue-500" /> : <Sun className="w-5 h-5 text-amber-500" />}
            <div>
              <div className="text-sm font-medium">Appearance</div>
              <div className="text-xs text-slate-500">
                Switch between Obsidian Dark and Crisp Light mode
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="h-9 px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap"
          >
            {darkMode ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Globe className="w-5 h-5 text-slate-400" />
            <div>
              <div className="text-sm font-medium">Language</div>
              <div className="text-xs text-slate-500">Interface & AI Assistant language</div>
            </div>
          </div>
          <select
            value={currentUser.language}
            onChange={(e) => patchSetting({ language: e.target.value })}
            className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Privacy & Security Controls */}
      <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] divide-y divide-slate-100 dark:divide-white/8">
        <div className="p-5 flex items-center gap-2.5">
          <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-sm font-semibold">Privacy & Account Protection</h2>
        </div>

        <label className="p-5 flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-sm font-medium">Private Account</div>
            <div className="text-xs text-slate-500">
              Only approved followers can see your posts and stories
            </div>
          </div>
          <input
            type="checkbox"
            checked={currentUser.isPrivate}
            onChange={(e) => patchSetting({ isPrivate: e.target.checked })}
            className="w-4 h-4 accent-blue-600"
          />
        </label>

        <label className="p-5 flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-sm font-medium">Two-Factor Authentication (2FA)</div>
            <div className="text-xs text-slate-500">
              Require a 6-digit verification code on password sign-in
            </div>
          </div>
          <input
            type="checkbox"
            checked={currentUser.twoFactorEnabled}
            onChange={(e) => patchSetting({ twoFactorEnabled: e.target.checked })}
            className="w-4 h-4 accent-blue-600"
          />
        </label>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium">Last Seen & Online Status</div>
            <div className="text-xs text-slate-500">Control who sees your live presence</div>
          </div>
          <select
            value={currentUser.lastSeenPrivacy}
            onChange={(e) => patchSetting({ lastSeenPrivacy: e.target.value })}
            className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs"
          >
            <option value="everyone">Everyone</option>
            <option value="followers">Followers Only</option>
            <option value="nobody">Nobody</option>
          </select>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium">Story Privacy</div>
            <div className="text-xs text-slate-500">Who can watch your 24-hour stories</div>
          </div>
          <select
            value={currentUser.storyPrivacy}
            onChange={(e) => patchSetting({ storyPrivacy: e.target.value })}
            className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs"
          >
            <option value="everyone">Everyone</option>
            <option value="followers">Followers</option>
            <option value="close">Close Circle</option>
          </select>
        </div>
      </section>

      {/* Notification Preferences */}
      <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] divide-y divide-slate-100 dark:divide-white/8">
        <div className="p-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-sm font-semibold">Notification Settings</h2>
          </div>
          <button
            type="button"
            onClick={requestPushPermission}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            Enable Browser Push
          </button>
        </div>

        {(
          [
            ['notifyMessages', 'Direct & Group Messages'],
            ['notifyLikes', 'Likes & Comments'],
            ['notifyFollowers', 'New Followers'],
            ['notifyCalls', 'Incoming & Missed Calls'],
          ] as const
        ).map(([key, label]) => (
          <label
            key={key}
            className="px-5 py-4 flex items-center justify-between gap-4 cursor-pointer"
          >
            <span className="text-sm">{label}</span>
            <input
              type="checkbox"
              checked={Boolean(currentUser[key])}
              onChange={(e) => patchSetting({ [key]: e.target.checked })}
              className="w-4 h-4 accent-blue-600"
            />
          </label>
        ))}
      </section>

      {/* Session & Account Deletion */}
      <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-5 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onSignOut}
          className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium inline-flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-white/5"
        >
          <LogOut className="w-4 h-4" />
          Sign Out Securely
        </button>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="h-10 px-4 rounded-xl text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            Delete Account
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-red-500">Permanent action:</span>
            <button
              type="button"
              onClick={handleDeleteAccount}
              className="h-9 px-3.5 rounded-lg bg-red-600 text-white text-xs font-medium"
            >
              Confirm Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

interface AdminOverviewData {
  metrics: {
    totalUsers: number;
    activeOnline: number;
    totalPosts: number;
    totalMessages: number;
    openReports: number;
    totalCalls: number;
  };
  users: Array<UserProfile & { online: boolean }>;
  posts: Array<{
    id: number;
    postType: string;
    caption: string;
    likesCount: number;
    commentsCount: number;
    isHidden: boolean;
    createdAt: string;
    authorUsername: string;
    authorDisplayName: string;
  }>;
  reports: Array<{
    id: number;
    reporterUid: string;
    targetType: string;
    targetId: string;
    reason: string;
    status: string;
    createdAt: string;
  }>;
}

export function AdminDashboardView({ onToast }: { onToast: (msg: string) => void }) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [tab, setTab] = useState<'users' | 'content' | 'reports'>('users');
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminOverviewData>('/api/admin/overview');
      setData(res);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Admin access denied.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const toggleSuspend = async (uid: string, current: boolean) => {
    await apiFetch(`/api/admin/users/${uid}`, {
      method: 'PATCH',
      body: JSON.stringify({ isSuspended: !current }),
    });
    onToast(current ? 'User reinstated.' : 'User suspended.');
    loadOverview();
  };

  const togglePostVisibility = async (postId: number, isHidden: boolean) => {
    await apiFetch(`/api/admin/posts/${postId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isHidden: !isHidden }),
    });
    onToast(isHidden ? 'Post restored.' : 'Post hidden by moderation.');
    loadOverview();
  };

  const resolveReport = async (reportId: number, status: 'resolved' | 'dismissed') => {
    await apiFetch(`/api/admin/reports/${reportId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    onToast(`Report marked ${status}.`);
    loadOverview();
  };

  if (loading || !data) {
    return (
      <div className="max-w-6xl mx-auto p-10 text-center text-sm text-slate-500">
        Loading platform analytics...
      </div>
    );
  }

  const kpis = [
    { label: 'Registered Users', value: data.metrics.totalUsers },
    { label: 'Active Online', value: data.metrics.activeOnline },
    { label: 'Published Posts', value: data.metrics.totalPosts },
    { label: 'Messages Sent', value: data.metrics.totalMessages },
    { label: 'Calls Logged', value: data.metrics.totalCalls },
    { label: 'Open Reports', value: data.metrics.openReports },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-24 lg:pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Admin Operations Console
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Live PostgreSQL analytics, user moderation, content governance, and safety reports.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 self-start">
          {(
            [
              ['users', 'Users'],
              ['content', 'Content'],
              ['reports', `Reports (${data.metrics.openReports})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                tab === id
                  ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-4"
          >
            <div className="text-xs text-slate-500 truncate">{k.label}</div>
            <div className="font-mono text-2xl font-bold tabular-nums mt-1 text-slate-950 dark:text-white">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* High-Density Data Tables */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] overflow-x-auto">
        {tab === 'users' && (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Points</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/6">
              {data.users.map((u) => (
                <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-950 dark:text-white">
                      {u.displayName}
                    </div>
                    <div className="text-xs text-slate-500">
                      @{u.username} · {u.email || u.phone || 'No contact'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs capitalize">{u.role}</td>
                  <td className="py-3 px-4 text-xs">
                    {u.isSuspended ? (
                      <span className="text-red-600 dark:text-red-400 font-medium">Suspended</span>
                    ) : u.online ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        Online
                      </span>
                    ) : (
                      <span className="text-slate-500">Active</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                    {u.rewardPoints}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSuspend(u.uid, Boolean(u.isSuspended))}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      {u.isSuspended ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                          Restore
                        </>
                      ) : (
                        <>
                          <UserX className="w-3.5 h-3.5 text-red-500" />
                          Suspend
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'content' && (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Author</th>
                <th className="py-3 px-4 font-medium">Type & Caption</th>
                <th className="py-3 px-4 font-medium text-right">Engagement</th>
                <th className="py-3 px-4 font-medium text-right">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/6">
              {data.posts.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                  <td className="py-3 px-4 text-xs">
                    <div className="font-medium text-slate-950 dark:text-white">
                      {p.authorDisplayName}
                    </div>
                    <div className="text-slate-500">@{p.authorUsername}</div>
                  </td>
                  <td className="py-3 px-4 max-w-md">
                    <div className="text-xs text-slate-500 capitalize">
                      {p.postType} · {formatRelativeTime(p.createdAt)}
                      {p.isHidden ? ' · Hidden' : ''}
                    </div>
                    <div className="text-sm truncate">{p.caption || '(Media only)'}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                    {p.likesCount} likes · {p.commentsCount} replies
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => togglePostVisibility(p.id, p.isHidden)}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      {p.isHidden ? (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Restore
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-amber-500" />
                          Hide
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'reports' && (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Target</th>
                <th className="py-3 px-4 font-medium">Reason</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/6">
              {data.reports.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm text-slate-500">
                    No safety reports in queue.
                  </td>
                </tr>
              ) : (
                data.reports.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 text-xs font-mono">
                      {r.targetType} #{r.targetId}
                    </td>
                    <td className="py-3 px-4 text-sm">{r.reason}</td>
                    <td className="py-3 px-4 text-xs capitalize">{r.status}</td>
                    <td className="py-3 px-4 text-right space-x-2">
                      {r.status === 'open' && (
                        <>
                          <button
                            type="button"
                            onClick={() => resolveReport(r.id, 'resolved')}
                            className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() => resolveReport(r.id, 'dismissed')}
                            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs"
                          >
                            Dismiss
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Ban,
  Bookmark,
  Camera,
  Check,
  Copy,
  Edit3,
  Film,
  Flag,
  Grid,
  Lock,
  MessageSquare,
  QrCode,
  Share2,
  X,
} from 'lucide-react';
import { apiFetch, PostItem, uploadFiles, UserProfile } from '../lib/api';
import { SafeImage } from './NLogo';

interface FullProfileData {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  isPrivate: boolean;
  referralCode?: string;
  rewardPoints?: number;
  online: boolean;
  followStatus: string;
  isBlocked: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  followers: Array<{
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  }>;
  following: Array<{
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  }>;
}

interface ProfileViewProps {
  username: string;
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onOpenProfile: (username: string) => void;
  onStartChatWith: (uid: string) => void;
  onOpenSettings: () => void;
  onToast: (msg: string) => void;
}

export function ProfileView({
  username,
  currentUser,
  onUserUpdated,
  onOpenProfile,
  onStartChatWith,
  onOpenSettings,
  onToast,
}: ProfileViewProps) {
  const [profile, setProfile] = useState<FullProfileData | null>(null);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [savedPosts, setSavedPosts] = useState<PostItem[]>([]);
  const [tab, setTab] = useState<'posts' | 'saved'>('posts');
  const [loading, setLoading] = useState(true);

  const [showQrModal, setShowQrModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [listModal, setListModal] = useState<'followers' | 'following' | null>(null);
  const [editing, setEditing] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const isOwn = profile?.uid === currentUser.uid || username === currentUser.username;

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ profile: FullProfileData; posts: PostItem[] }>(
        `/api/users/${encodeURIComponent(username)}`
      );
      setProfile(res.profile);
      setPosts(res.posts || []);
      setEditDisplayName(res.profile.displayName);
      setEditUsername(res.profile.username);
      setEditBio(res.profile.bio);

      if (res.profile.uid === currentUser.uid) {
        const savedRes = await apiFetch<{ posts: PostItem[] }>('/api/posts?mode=saved');
        setSavedPosts(savedRes.posts || []);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not load profile.');
    } finally {
      setLoading(false);
    }
  }, [username, currentUser.uid, onToast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const [uploaded] = await uploadFiles([file]);
      const res = await apiFetch<{ user: UserProfile }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: uploaded.url }),
      });
      onUserUpdated(res.user);
      loadProfile();
      onToast('Profile picture updated.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Avatar upload failed.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: editDisplayName.trim(),
          username: editUsername.trim(),
          bio: editBio.trim(),
        }),
      });
      onUserUpdated(res.user);
      setEditing(false);
      onOpenProfile(res.user.username);
      loadProfile();
      onToast('Profile updated.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleFollowToggle = async () => {
    if (!profile) return;
    try {
      const res = await apiFetch<{ status: string }>(`/api/users/${profile.uid}/follow`, {
        method: 'POST',
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              followStatus: res.status,
              followersCount:
                res.status === 'accepted'
                  ? prev.followersCount + 1
                  : prev.followStatus === 'accepted'
                    ? Math.max(0, prev.followersCount - 1)
                    : prev.followersCount,
            }
          : prev
      );
      loadProfile();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleBlockToggle = async () => {
    if (!profile) return;
    try {
      const res = await apiFetch<{ blocked: boolean }>(`/api/users/${profile.uid}/block`, {
        method: 'POST',
      });
      setProfile((prev) => (prev ? { ...prev, isBlocked: res.blocked } : prev));
      onToast(res.blocked ? 'User blocked.' : 'User unblocked.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Block failed.');
    }
  };

  const handleReportUser = async () => {
    if (!profile) return;
    await apiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'user',
        targetId: profile.uid,
        reason: 'Reported from user profile',
      }),
    });
    onToast('Account reported for moderation review.');
  };

  const profileShareUrl = profile
    ? `${window.location.origin}/?u=${encodeURIComponent(profile.username)}`
    : window.location.origin;

  const copyShareUrl = async () => {
    await navigator.clipboard?.writeText(profileShareUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    onToast('Profile link copied.');
  };

  if (loading || !profile) {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center text-sm text-slate-500">
        Loading profile...
      </div>
    );
  }

  const galleryItems = tab === 'saved' ? savedPosts : posts;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-24 lg:pb-12">
      {/* Profile Header Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="flex items-start gap-5">
            <div className="relative shrink-0">
              <SafeImage
                src={profile.avatarUrl}
                alt={profile.displayName}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border border-slate-200 dark:border-white/10"
              />
              {isOwn && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="absolute -bottom-2 -right-2 w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shadow-md"
                    title="Upload profile photo"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                  {profile.displayName}
                </h1>
                {profile.isPrivate && (
                  <Lock className="w-4 h-4 text-slate-400" aria-label="Private account" />
                )}
              </div>
              <div className="text-sm text-slate-500 dark:text-slate-400">
                @{profile.username}
                {profile.online ? ' · Online' : ''}
              </div>
              {profile.bio && (
                <p className="text-sm text-slate-700 dark:text-slate-300 max-w-lg leading-relaxed pt-1">
                  {profile.bio}
                </p>
              )}
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {isOwn ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Profile
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  QR Card
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap"
                >
                  Privacy
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleFollowToggle}
                  className={`h-10 px-4 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                    profile.followStatus === 'accepted'
                      ? 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  {profile.followStatus === 'accepted'
                    ? 'Following'
                    : profile.followStatus === 'pending'
                      ? 'Requested'
                      : 'Follow'}
                </button>
                <button
                  type="button"
                  onClick={() => onStartChatWith(profile.uid)}
                  className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Message
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="h-10 w-10 rounded-xl border border-slate-200 dark:border-white/10 inline-flex items-center justify-center hover:bg-slate-50 dark:hover:bg-white/5"
                  title="Share QR profile"
                >
                  <Share2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleBlockToggle}
                  className="h-10 w-10 rounded-xl border border-slate-200 dark:border-white/10 inline-flex items-center justify-center text-slate-500 hover:text-red-500"
                  title={profile.isBlocked ? 'Unblock user' : 'Block user'}
                >
                  <Ban className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleReportUser}
                  className="h-10 w-10 rounded-xl border border-slate-200 dark:border-white/10 inline-flex items-center justify-center text-slate-500 hover:text-amber-500"
                  title="Report user"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Stats Row (Tabular Numerals) */}
        <div className="grid grid-cols-3 gap-4 pt-5 border-t border-slate-200 dark:border-white/10">
          <div>
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-950 dark:text-white">
              {profile.postsCount}
            </div>
            <div className="text-xs text-slate-500">Posts</div>
          </div>
          <button
            type="button"
            onClick={() => setListModal('followers')}
            className="text-left hover:opacity-80 transition-opacity"
          >
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-950 dark:text-white">
              {profile.followersCount}
            </div>
            <div className="text-xs text-slate-500">Followers</div>
          </button>
          <button
            type="button"
            onClick={() => setListModal('following')}
            className="text-left hover:opacity-80 transition-opacity"
          >
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-950 dark:text-white">
              {profile.followingCount}
            </div>
            <div className="text-xs text-slate-500">Following</div>
          </button>
        </div>
      </div>

      {/* Gallery Filter Tabs */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setTab('posts')}
            className={`pb-3 text-sm font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
              tab === 'posts'
                ? 'border-blue-600 text-slate-950 dark:text-white'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Grid className="w-4 h-4" />
            Gallery
          </button>
          {isOwn && (
            <button
              type="button"
              onClick={() => setTab('saved')}
              className={`pb-3 text-sm font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
                tab === 'saved'
                  ? 'border-blue-600 text-slate-950 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Bookmark className="w-4 h-4" />
              Saved
            </button>
          )}
        </div>
      </div>

      {/* Photo & Video Gallery Grid */}
      {profile.isPrivate && !isOwn && profile.followStatus !== 'accepted' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-12 text-center space-y-2">
          <Lock className="w-6 h-6 text-slate-400 mx-auto" />
          <h3 className="font-display font-semibold text-base">This account is private</h3>
          <p className="text-sm text-slate-500">
            Follow @{profile.username} to view their photos, videos, and reels.
          </p>
        </div>
      ) : galleryItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-12 text-center text-sm text-slate-500">
          {tab === 'saved' ? 'No saved posts yet.' : 'No posts published yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {galleryItems.map((post) => {
            const thumb = post.mediaUrls[0];
            const isVideo = post.mediaTypes[0] === 'video';
            return (
              <div
                key={post.id}
                className="group relative aspect-square rounded-2xl overflow-hidden bg-slate-100 dark:bg-[#11151E] border border-slate-200 dark:border-white/8"
              >
                {thumb ? (
                  isVideo ? (
                    <video src={thumb} className="w-full h-full object-cover" />
                  ) : (
                    <SafeImage
                      src={thumb}
                      alt={post.caption || 'Gallery item'}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  )
                ) : (
                  <div className="p-4 h-full flex items-center justify-center text-sm text-slate-600 dark:text-slate-300 text-center">
                    {post.caption}
                  </div>
                )}
                {post.postType === 'reel' && (
                  <div className="absolute top-2.5 right-2.5 w-7 h-7 rounded-lg bg-black/60 text-white flex items-center justify-center">
                    <Film className="w-3.5 h-3.5" />
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/30 to-transparent text-white text-xs font-mono flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
                  <span>{post.likesCount} likes</span>
                  <span>{post.commentsCount} comments</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Profile Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditing(false)}
        >
          <form
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base">Edit Profile</h3>
              <button type="button" onClick={() => setEditing(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Display Name
              </label>
              <input
                type="text"
                required
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Username
              </label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Bio</label>
              <textarea
                rows={3}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingEdit}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"
            >
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {/* QR Code Profile Sharing Modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 p-6 text-center space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base">N Profile QR</h3>
              <button type="button" onClick={() => setShowQrModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="inline-block p-4 rounded-2xl bg-white border border-slate-200">
              <QRCodeSVG value={profileShareUrl} size={184} />
            </div>
            <div>
              <div className="font-display font-semibold text-base">
                {profile.displayName}
              </div>
              <div className="text-xs text-slate-500 font-mono">@{profile.username}</div>
            </div>
            <button
              type="button"
              onClick={copyShareUrl}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? 'Link Copied' : 'Copy Profile Link'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Followers / Following List Modal */}
      {listModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setListModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base capitalize">{listModal}</h3>
              <button type="button" onClick={() => setListModal(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-white/6">
              {(listModal === 'followers' ? profile.followers : profile.following).length ===
              0 ? (
                <p className="text-sm text-slate-500 text-center py-6">List is empty.</p>
              ) : (
                (listModal === 'followers' ? profile.followers : profile.following).map(
                  (person) => (
                    <button
                      key={person.uid}
                      type="button"
                      onClick={() => {
                        setListModal(null);
                        onOpenProfile(person.username);
                      }}
                      className="w-full py-3 flex items-center gap-3 text-left hover:opacity-80"
                    >
                      <SafeImage
                        src={person.avatarUrl}
                        alt={person.displayName}
                        className="w-10 h-10 rounded-xl object-cover"
                      />
                      <div>
                        <div className="text-sm font-medium">{person.displayName}</div>
                        <div className="text-xs text-slate-500">@{person.username}</div>
                      </div>
                    </button>
                  )
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  email?: string | null;
  phone?: string | null;
  avatarUrl: string;
  bio: string;
  role: 'user' | 'admin' | string;
  isPrivate: boolean;
  isSuspended?: boolean;
  twoFactorEnabled: boolean;
  lastSeenPrivacy: 'everyone' | 'followers' | 'nobody' | string;
  storyPrivacy: 'everyone' | 'followers' | 'close' | string;
  language: string;
  referralCode: string;
  rewardPoints: number;
  notifyMessages: boolean;
  notifyLikes: boolean;
  notifyFollowers: boolean;
  notifyCalls: boolean;
  lastSeenAt?: string | null;
  createdAt?: string;
}

export interface UserStats {
  followersCount: number;
  followingCount: number;
  postsCount: number;
  unreadNotifications: number;
  referralsCount: number;
}

export interface PostItem {
  id: number;
  postType: 'post' | 'reel' | string;
  caption: string;
  mediaUrls: string[];
  mediaTypes: string[];
  hashtags: string[];
  locationName: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  createdAt: string;
  likedByMe: boolean;
  savedByMe: boolean;
  followingAuthor: boolean;
  author: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    isPrivate?: boolean;
  };
}

export interface StoryItem {
  id: number;
  mediaUrl: string;
  mediaType: string;
  caption: string;
  expiresAt: string;
  createdAt: string;
  author: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  };
}

export interface ConversationItem {
  id: number;
  isGroup: boolean;
  isPublic: boolean;
  isMember: boolean;
  title: string;
  description: string;
  avatarUrl: string;
  theme: string;
  disappearingSeconds: number;
  members: Array<{
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    role: string;
    online: boolean;
    lastSeenAt: string | null;
  }>;
  peer: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    online: boolean;
    lastSeenAt: string | null;
  } | null;
  lastMessage: {
    id: number;
    content: string;
    messageType: string;
    senderUid: string;
    createdAt: string;
  } | null;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderUid: string;
  content: string;
  messageType: string;
  mediaUrl: string;
  fileName: string;
  replyToId: number | null;
  forwardedFrom: string;
  isPinned: boolean;
  isEdited: boolean;
  isDeleted: boolean;
  isEncrypted: boolean;
  reactions: Record<string, string[]>;
  readBy: string[];
  deliveredTo: string[];
  expiresAt: string | null;
  createdAt: string;
  sender: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  };
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  body: string;
  referenceId: string;
  isRead: boolean;
  createdAt: string;
}

let memoryTokenGetter: (() => Promise<string | null>) | null = null;

export function setAuthTokenGetter(getter: (() => Promise<string | null>) | null) {
  memoryTokenGetter = getter;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (memoryTokenGetter) {
    const token = await memoryTokenGetter();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  return data as T;
}

export async function uploadFiles(files: File[]): Promise<
  Array<{
    url: string;
    mimeType: string;
    mediaType: string;
    fileName: string;
    size: number;
  }>
> {
  const form = new FormData();
  for (const file of files) {
    form.append('files', file);
  }
  const data = await apiFetch<{
    files: Array<{
      url: string;
      mimeType: string;
      mediaType: string;
      fileName: string;
      size: number;
    }>;
  }>('/api/upload', {
    method: 'POST',
    body: form,
  });
  return data.files;
}

export function formatRelativeTime(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(iso).toLocaleDateString();
}

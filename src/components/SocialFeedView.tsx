import React, { useEffect, useState, useCallback } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Film,
  Flag,
  Heart,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  Send,
  Share2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatRelativeTime,
  PostItem,
  StoryItem,
  UserProfile,
} from '../lib/api';
import { SafeImage } from './NLogo';

interface CommentItem {
  id: number;
  postId: number;
  content: string;
  createdAt: string;
  author: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  };
}

interface DiscoverUser {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  isPrivate: boolean;
  online: boolean;
  followStatus: string;
}

interface SocialFeedViewProps {
  mode: 'home' | 'explore';
  currentUser: UserProfile;
  onOpenProfile: (username: string) => void;
  onStartChatWith: (uid: string) => void;
  onOpenCreate: (preset: 'post' | 'reel' | 'story') => void;
  onToast: (msg: string) => void;
}

export function SocialFeedView({
  mode,
  currentUser,
  onOpenProfile,
  onStartChatWith,
  onOpenCreate,
  onToast,
}: SocialFeedViewProps) {
  const [exploreSubTab, setExploreSubTab] = useState<'trending' | 'reels' | 'people'>('trending');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [trendingTags, setTrendingTags] = useState<Array<{ tag: string; count: number }>>([]);
  const [people, setPeople] = useState<DiscoverUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeHashtag, setActiveHashtag] = useState('');

  // Media carousel indices per post
  const [slideIdx, setSlideIdx] = useState<Record<number, number>>({});

  // Story viewer modal
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);

  // Comments drawer
  const [commentsPost, setCommentsPost] = useState<PostItem | null>(null);
  const [commentsList, setCommentsList] = useState<CommentItem[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentsLoading, setCommentsLoading] = useState(false);

  // Report modal
  const [reportPost, setReportPost] = useState<PostItem | null>(null);
  const [reportReason, setReportReason] = useState('');

  const loadContent = useCallback(async () => {
    setLoading(true);
    try {
      const apiMode =
        mode === 'home'
          ? 'feed'
          : exploreSubTab === 'reels'
            ? 'reels'
            : 'explore';
      const params = new URLSearchParams({ mode: apiMode, limit: '30' });
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (activeHashtag) params.set('hashtag', activeHashtag);

      const [postsRes, storiesRes, usersRes] = await Promise.all([
        apiFetch<{
          posts: PostItem[];
          trendingHashtags: Array<{ tag: string; count: number }>;
        }>(`/api/posts?${params.toString()}`),
        mode === 'home'
          ? apiFetch<{ stories: StoryItem[] }>('/api/stories')
          : Promise.resolve({ stories: [] }),
        apiFetch<{ users: DiscoverUser[] }>(
          `/api/users${searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : ''}`
        ),
      ]);

      setPosts(postsRes.posts || []);
      setTrendingTags(postsRes.trendingHashtags || []);
      if (mode === 'home') setStories(storiesRes.stories || []);
      setPeople((usersRes.users || []).filter((u) => u.uid !== currentUser.uid));
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load feed.');
    } finally {
      setLoading(false);
    }
  }, [mode, exploreSubTab, searchQuery, activeHashtag, currentUser.uid, onToast]);

  useEffect(() => {
    loadContent();
  }, [loadContent]);

  const handleLike = async (post: PostItem) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              likedByMe: !p.likedByMe,
              likesCount: p.likedByMe ? Math.max(0, p.likesCount - 1) : p.likesCount + 1,
            }
          : p
      )
    );
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/api/posts/${post.id}/like`,
        { method: 'POST' }
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, likedByMe: res.liked, likesCount: res.likesCount } : p
        )
      );
    } catch {
      loadContent();
    }
  };

  const handleSave = async (post: PostItem) => {
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, savedByMe: !p.savedByMe } : p))
    );
    try {
      const res = await apiFetch<{ saved: boolean }>(`/api/posts/${post.id}/save`, {
        method: 'POST',
      });
      onToast(res.saved ? 'Saved to your collection.' : 'Removed from saved posts.');
    } catch {
      loadContent();
    }
  };

  const handleShare = async (post: PostItem) => {
    try {
      const res = await apiFetch<{ sharesCount: number }>(`/api/posts/${post.id}/share`, {
        method: 'POST',
      });
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, sharesCount: res.sharesCount } : p))
      );
      const url = `${window.location.origin}/?post=${post.id}`;
      await navigator.clipboard?.writeText(url).catch(() => {});
      onToast('Post link copied to clipboard.');
    } catch {
      onToast('Could not copy post link.');
    }
  };

  const handleFollowToggle = async (uid: string) => {
    try {
      const res = await apiFetch<{ status: string }>(`/api/users/${uid}/follow`, {
        method: 'POST',
      });
      setPeople((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, followStatus: res.status } : u))
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.author.uid === uid ? { ...p, followingAuthor: res.status === 'accepted' } : p
        )
      );
      onToast(
        res.status === 'accepted'
          ? 'Following user.'
          : res.status === 'pending'
            ? 'Follow request sent.'
            : 'Unfollowed user.'
      );
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Follow action failed.');
    }
  };

  const openComments = async (post: PostItem) => {
    setCommentsPost(post);
    setCommentsLoading(true);
    try {
      const res = await apiFetch<{ comments: CommentItem[] }>(
        `/api/posts/${post.id}/comments`
      );
      setCommentsList(res.comments || []);
    } catch {
      setCommentsList([]);
    } finally {
      setCommentsLoading(false);
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsPost || !commentDraft.trim()) return;
    try {
      const res = await apiFetch<{ comment: CommentItem }>(
        `/api/posts/${commentsPost.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ content: commentDraft.trim() }),
        }
      );
      setCommentsList((prev) => [res.comment, ...prev]);
      setCommentDraft('');
      setPosts((prev) =>
        prev.map((p) =>
          p.id === commentsPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        )
      );
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  const handleDeletePost = async (postId: number) => {
    try {
      await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      onToast('Post deleted.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportPost || !reportReason.trim()) return;
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'post',
          targetId: String(reportPost.id),
          reason: reportReason.trim(),
        }),
      });
      setReportPost(null);
      setReportReason('');
      onToast('Report submitted to moderation team.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Report failed.');
    }
  };

  const renderCaption = (text: string) => {
    const parts = text.split(/(#[a-zA-Z0-9_]+|@[a-zA-Z0-9_.]+)/g);
    return parts.map((part, i) => {
      if (part.startsWith('#')) {
        const tag = part.slice(1).toLowerCase();
        return (
          <button
            key={i}
            type="button"
            onClick={() => setActiveHashtag(tag)}
            className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
          >
            {part}
          </button>
        );
      }
      if (part.startsWith('@')) {
        const handle = part.slice(1).toLowerCase();
        return (
          <button
            key={i}
            type="button"
            onClick={() => onOpenProfile(handle)}
            className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 xl:grid-cols-12 gap-8 pb-24 lg:pb-12">
      {/* Main Feed / Explore Column */}
      <div className="xl:col-span-8 space-y-6">
        {/* Explore Header & Controls */}
        {mode === 'explore' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Explore
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Trending posts, vertical reels, and creators across N.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 self-start">
                <button
                  type="button"
                  onClick={() => setExploreSubTab('trending')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    exploreSubTab === 'trending'
                      ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Trending
                </button>
                <button
                  type="button"
                  onClick={() => setExploreSubTab('reels')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                    exploreSubTab === 'reels'
                      ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Reels
                </button>
                <button
                  type="button"
                  onClick={() => setExploreSubTab('people')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                    exploreSubTab === 'people'
                      ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  People
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search posts, reels, creators, or #hashtags..."
                className="w-full h-11 pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>
        )}

        {/* Home 24-Hour Stories Strip */}
        {mode === 'home' && (
          <section aria-label="24-hour stories" className="space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="font-display text-lg font-semibold text-slate-950 dark:text-white">
                Stories
              </h1>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Active for 24 hours
              </span>
            </div>
            <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => onOpenCreate('story')}
                className="flex flex-col items-center gap-1.5 shrink-0 group"
              >
                <div className="w-16 h-16 rounded-2xl border border-dashed border-slate-300 dark:border-white/20 bg-slate-50 dark:bg-[#11151E] flex items-center justify-center group-hover:border-blue-600 transition-colors">
                  <Plus className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300 max-w-[68px] truncate">
                  Add Story
                </span>
              </button>

              {stories.map((story) => (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => setActiveStory(story)}
                  className="flex flex-col items-center gap-1.5 shrink-0 group"
                >
                  <div className="p-[2px] rounded-2xl bg-gradient-to-tr from-blue-600 via-sky-400 to-indigo-500">
                    <SafeImage
                      src={story.author.avatarUrl || story.mediaUrl}
                      alt={story.author.displayName}
                      className="w-15 h-15 rounded-[14px] object-cover border-2 border-white dark:border-[#090B10]"
                    />
                  </div>
                  <span className="text-xs text-slate-700 dark:text-slate-300 max-w-[68px] truncate">
                    {story.author.username}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Active Hashtag Filter Notice */}
        {activeHashtag && (
          <div className="flex items-center justify-between py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm">
            <span>
              Filtering by <strong className="text-blue-600 dark:text-blue-400">#{activeHashtag}</strong>
            </span>
            <button
              type="button"
              onClick={() => setActiveHashtag('')}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline"
            >
              Clear filter
            </button>
          </div>
        )}

        {/* People Discovery Grid */}
        {mode === 'explore' && exploreSubTab === 'people' ? (
          <div className="divide-y divide-slate-200 dark:divide-white/8 border border-slate-200 dark:border-white/10 rounded-2xl bg-white dark:bg-[#11151E] overflow-hidden">
            {people.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No creators matched your search.
              </div>
            ) : (
              people.map((person) => (
                <div
                  key={person.uid}
                  className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(person.username)}
                    className="flex items-center gap-3.5 text-left min-w-0"
                  >
                    <SafeImage
                      src={person.avatarUrl}
                      alt={person.displayName}
                      className="w-12 h-12 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-950 dark:text-white truncate">
                        {person.displayName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{person.username}
                        {person.isPrivate ? ' · Private' : ''}
                      </div>
                      {person.bio && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {person.bio}
                        </p>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartChatWith(person.uid)}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 whitespace-nowrap"
                    >
                      Message
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFollowToggle(person.uid)}
                      className={`h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        person.followStatus === 'accepted'
                          ? 'bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200'
                          : person.followStatus === 'pending'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {person.followStatus === 'accepted'
                        ? 'Following'
                        : person.followStatus === 'pending'
                          ? 'Requested'
                          : 'Follow'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : loading ? (
          <div className="space-y-6">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="rounded-2xl border border-slate-200 dark:border-white/8 bg-white dark:bg-[#11151E] p-5 space-y-4 animate-pulse"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-white/10" />
                    <div className="h-3 w-20 rounded bg-slate-200 dark:bg-white/10" />
                  </div>
                </div>
                <div className="aspect-[4/3] rounded-xl bg-slate-200 dark:bg-white/10" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-12 text-center space-y-3">
            <h3 className="font-display text-lg font-semibold text-slate-950 dark:text-white">
              Nothing here yet
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Share your first photo, video, or reel with the N community to bring your feed to life.
            </p>
            <button
              type="button"
              onClick={() => onOpenCreate(exploreSubTab === 'reels' ? 'reel' : 'post')}
              className="mt-2 h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"
            >
              Create {exploreSubTab === 'reels' ? 'Reel' : 'Post'}
            </button>
          </div>
        ) : (
          <div
            className={
              mode === 'explore' && exploreSubTab === 'reels'
                ? 'grid grid-cols-1 sm:grid-cols-2 gap-6'
                : 'space-y-6'
            }
          >
            {posts.map((post) => {
              const idx = slideIdx[post.id] || 0;
              const currentUrl = post.mediaUrls[idx];
              const currentType = post.mediaTypes[idx] || 'image';
              const isReel = post.postType === 'reel';

              return (
                <article
                  key={post.id}
                  className="rounded-2xl border border-slate-200 dark:border-white/8 bg-white dark:bg-[#11151E] overflow-hidden"
                >
                  {/* Author Header */}
                  <div className="px-5 py-4 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(post.author.username)}
                      className="flex items-center gap-3 min-w-0 text-left"
                    >
                      <SafeImage
                        src={post.author.avatarUrl}
                        alt={post.author.displayName}
                        className="w-10 h-10 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-slate-950 dark:text-white truncate">
                          {post.author.displayName}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                          <span>@{post.author.username}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{formatRelativeTime(post.createdAt)}</span>
                          {post.locationName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-0.5 truncate">
                                <MapPin className="w-3 h-3 shrink-0" />
                                {post.locationName}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {post.author.uid !== currentUser.uid && !post.followingAuthor && (
                        <button
                          type="button"
                          onClick={() => handleFollowToggle(post.author.uid)}
                          className="h-8 px-3 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-600/10 transition-colors whitespace-nowrap"
                        >
                          Follow
                        </button>
                      )}
                      {post.author.uid === currentUser.uid ? (
                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          aria-label="Delete post"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setReportPost(post)}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors"
                          aria-label="Report post"
                        >
                          <Flag className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Media Viewport */}
                  {post.mediaUrls.length > 0 && (
                    <div
                      className={`relative bg-slate-950 overflow-hidden ${
                        isReel ? 'aspect-[9/14] max-h-[600px]' : 'aspect-[4/3] max-h-[540px]'
                      }`}
                    >
                      {currentType === 'video' ? (
                        <video
                          src={currentUrl}
                          controls
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <SafeImage
                          src={currentUrl}
                          alt={post.caption || `Post by ${post.author.displayName}`}
                          className="w-full h-full object-cover"
                        />
                      )}

                      {post.mediaUrls.length > 1 && (
                        <>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setSlideIdx((prev) => ({ ...prev, [post.id]: idx - 1 }))
                              }
                              className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
                              aria-label="Previous media"
                            >
                              <ChevronLeft className="w-5 h-5" />
                            </button>
                          )}
                          {idx < post.mediaUrls.length - 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setSlideIdx((prev) => ({ ...prev, [post.id]: idx + 1 }))
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
                              aria-label="Next media"
                            >
                              <ChevronRight className="w-5 h-5" />
                            </button>
                          )}
                          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-sm">
                            {post.mediaUrls.map((_, dotIdx) => (
                              <span
                                key={dotIdx}
                                className={`h-1.5 rounded-full transition-all ${
                                  dotIdx === idx ? 'w-4 bg-white' : 'w-1.5 bg-white/45'
                                }`}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Actions & Caption */}
                  <div className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-5">
                        <button
                          type="button"
                          onClick={() => handleLike(post)}
                          className={`inline-flex items-center gap-1.5 text-sm font-medium transition-colors ${
                            post.likedByMe
                              ? 'text-rose-500'
                              : 'text-slate-700 dark:text-slate-300 hover:text-rose-500'
                          }`}
                        >
                          <Heart
                            className="w-5 h-5"
                            fill={post.likedByMe ? 'currentColor' : 'none'}
                          />
                          <span className="font-mono tabular-nums text-xs">
                            {post.likesCount}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openComments(post)}
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          <MessageCircle className="w-5 h-5" />
                          <span className="font-mono tabular-nums text-xs">
                            {post.commentsCount}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleShare(post)}
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          <Share2 className="w-5 h-5" />
                          <span className="font-mono tabular-nums text-xs">
                            {post.sharesCount}
                          </span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSave(post)}
                        className={`transition-colors ${
                          post.savedByMe
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                        }`}
                        aria-label="Save post"
                      >
                        <Bookmark
                          className="w-5 h-5"
                          fill={post.savedByMe ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>

                    {post.caption && (
                      <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                        {renderCaption(post.caption)}
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Contextual Sidebar: Trending Hashtags & Suggested Creators */}
      <aside className="hidden xl:block xl:col-span-4 space-y-6">
        <div className="sticky top-6 space-y-6">
          {/* Trending Topics */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/8 bg-white dark:bg-[#11151E] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-white">
                Trending Topics
              </h2>
              {activeHashtag && (
                <button
                  type="button"
                  onClick={() => setActiveHashtag('')}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {trendingTags.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  Add #hashtags to your posts to surface trending topics.
                </p>
              ) : (
                trendingTags.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => setActiveHashtag(item.tag)}
                    className="w-full py-2.5 flex items-center justify-between text-left hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                  >
                    <span className="text-sm font-medium">#{item.tag}</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {item.count} {item.count === 1 ? 'post' : 'posts'}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Suggested Creators */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/8 bg-white dark:bg-[#11151E] p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-white">
              Suggested Creators
            </h2>
            <div className="space-y-3.5">
              {people.slice(0, 5).map((person) => (
                <div key={person.uid} className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(person.username)}
                    className="flex items-center gap-3 min-w-0 text-left"
                  >
                    <SafeImage
                      src={person.avatarUrl}
                      alt={person.displayName}
                      className="w-10 h-10 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-950 dark:text-white truncate">
                        {person.displayName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        @{person.username}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFollowToggle(person.uid)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium shrink-0 transition-colors ${
                      person.followStatus === 'accepted'
                        ? 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    {person.followStatus === 'accepted' ? (
                      'Following'
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <UserPlus className="w-3 h-3" />
                        Follow
                      </span>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Story Fullscreen Viewer Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveStory(null)}
        >
          <div
            className="relative w-full max-w-md aspect-[9/16] max-h-[88vh] rounded-3xl overflow-hidden bg-slate-950 border border-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            {activeStory.mediaType === 'video' ? (
              <video
                src={activeStory.mediaUrl}
                autoPlay
                controls
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <SafeImage
                src={activeStory.mediaUrl}
                alt={activeStory.caption || 'Story'}
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-x-0 top-0 p-4 bg-gradient-to-b from-black/75 to-transparent flex items-center justify-between text-white">
              <button
                type="button"
                onClick={() => {
                  setActiveStory(null);
                  onOpenProfile(activeStory.author.username);
                }}
                className="flex items-center gap-2.5 text-left"
              >
                <SafeImage
                  src={activeStory.author.avatarUrl}
                  alt={activeStory.author.displayName}
                  className="w-9 h-9 rounded-xl object-cover"
                />
                <div>
                  <div className="text-sm font-semibold">{activeStory.author.displayName}</div>
                  <div className="text-xs text-white/75 font-mono">
                    {formatRelativeTime(activeStory.createdAt)}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setActiveStory(null)}
                className="w-9 h-9 rounded-full bg-black/40 flex items-center justify-center hover:bg-black/70"
                aria-label="Close story"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {activeStory.caption && (
              <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/85 via-black/40 to-transparent text-white text-sm">
                {activeStory.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Comments Drawer Modal */}
      {commentsPost && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCommentsPost(null)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-slate-950 dark:text-white">
                Comments
              </h3>
              <button
                type="button"
                onClick={() => setCommentsPost(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {commentsLoading ? (
                <p className="text-sm text-slate-500">Loading comments...</p>
              ) : commentsList.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  No comments yet. Start the conversation below.
                </p>
              ) : (
                commentsList.map((c) => (
                  <div key={c.id} className="flex gap-3">
                    <SafeImage
                      src={c.author.avatarUrl}
                      alt={c.author.displayName}
                      className="w-8 h-8 rounded-lg object-cover shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {c.author.displayName}
                        </span>
                        <span className="text-slate-500 font-mono">
                          {formatRelativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">
                        {c.content}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={submitComment}
              className="p-4 border-t border-slate-200 dark:border-white/10 flex items-center gap-2.5"
            >
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-white/5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={!commentDraft.trim()}
                className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Report Content Modal */}
      {reportPost && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReportPost(null)}
        >
          <form
            onSubmit={submitReport}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base">Report content</h3>
              <button
                type="button"
                onClick={() => setReportPost(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain why this post violates community guidelines..."
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportPost(null)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/10 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

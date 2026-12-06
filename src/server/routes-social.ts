import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { and, desc, eq, gt, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  posts,
  postLikes,
  postSaves,
  comments,
  stories,
  follows,
  blocks,
  notifications,
} from '../db/schema.ts';
import {
  type AuthRequest,
  optionalAuth,
  requireAuth,
  sanitizeUser,
} from '../middleware/auth.ts';
import { emitToUser, isUserOnline } from './realtime.ts';
import { ensureInitialCommunitiesAndShowcase } from '../db/seed.ts';

const router = Router();

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext || '.bin'}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

router.post('/upload', requireAuth, upload.array('files', 8), (req, res) => {
  const uploaded = ((req.files as Express.Multer.File[]) || []).map((f) => ({
    url: `/uploads/${f.filename}`,
    mimeType: f.mimetype,
    mediaType: f.mimetype.startsWith('image/')
      ? 'image'
      : f.mimetype.startsWith('video/')
        ? 'video'
        : f.mimetype.startsWith('audio/')
          ? 'audio'
          : 'file',
    fileName: f.originalname,
    size: f.size,
  }));
  res.json({ files: uploaded });
});

router.get('/posts', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureInitialCommunitiesAndShowcase();
    const viewer = req.authUser;
    const mode = String(req.query.mode || 'feed');
    const search = String(req.query.q || '').trim().toLowerCase();
    const hashtag = String(req.query.hashtag || '').trim().replace(/^#/, '').toLowerCase();
    const authorUidFilter = String(req.query.uid || '').trim();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 24));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    let blockedUids: string[] = [];
    let followingUids: string[] = [];
    let likedPostIds = new Set<number>();
    let savedPostIds = new Set<number>();

    if (viewer) {
      const [blockRows, followRows, likeRows, saveRows] = await Promise.all([
        db
          .select()
          .from(blocks)
          .where(or(eq(blocks.blockerUid, viewer.uid), eq(blocks.blockedUid, viewer.uid))),
        db
          .select()
          .from(follows)
          .where(and(eq(follows.followerUid, viewer.uid), eq(follows.status, 'accepted'))),
        db.select().from(postLikes).where(eq(postLikes.userUid, viewer.uid)),
        db.select().from(postSaves).where(eq(postSaves.userUid, viewer.uid)),
      ]);

      blockedUids = blockRows.map((b) =>
        b.blockerUid === viewer.uid ? b.blockedUid : b.blockerUid
      );
      followingUids = followRows.map((f) => f.followingUid);
      likedPostIds = new Set(likeRows.map((l) => l.postId));
      savedPostIds = new Set(saveRows.map((s) => s.postId));
    }

    const rows = await db
      .select({
        post: posts,
        author: users,
      })
      .from(posts)
      .innerJoin(users, eq(posts.authorUid, users.uid))
      .where(and(eq(posts.isHidden, false), eq(users.isSuspended, false)))
      .orderBy(desc(posts.createdAt))
      .limit(120);

    const blockedSet = new Set(blockedUids);
    const followingSet = new Set(followingUids);

    const filtered = rows.filter(({ post, author }) => {
      if (blockedSet.has(author.uid)) return false;
      if (author.isPrivate && viewer?.uid !== author.uid && !followingSet.has(author.uid)) {
        return false;
      }
      if (mode === 'reels' && post.postType !== 'reel') return false;
      if (mode === 'saved' && !savedPostIds.has(post.id)) return false;
      if (mode === 'user' && authorUidFilter && post.authorUid !== authorUidFilter) return false;
      if (hashtag) {
        const tags = parseJsonArray<string>(post.hashtags).map((t) => t.toLowerCase());
        if (!tags.includes(hashtag)) return false;
      }
      if (search) {
        const hay = `${post.caption} ${post.locationName} ${author.username} ${author.displayName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    if (mode === 'explore') {
      filtered.sort(
        (a, b) =>
          b.post.likesCount * 2 +
          b.post.commentsCount * 3 +
          b.post.sharesCount -
          (a.post.likesCount * 2 + a.post.commentsCount * 3 + a.post.sharesCount)
      );
    }

    const tagCounts = new Map<string, number>();
    for (const { post } of rows) {
      for (const t of parseJsonArray<string>(post.hashtags)) {
        const clean = t.toLowerCase();
        tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
      }
    }
    const trendingHashtags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag, count]) => ({ tag, count }));

    const page = filtered.slice(offset, offset + limit).map(({ post, author }) => ({
      id: post.id,
      postType: post.postType,
      caption: post.caption,
      mediaUrls: parseJsonArray<string>(post.mediaUrls),
      mediaTypes: parseJsonArray<string>(post.mediaTypes),
      hashtags: parseJsonArray<string>(post.hashtags),
      locationName: post.locationName,
      likesCount: post.likesCount,
      commentsCount: post.commentsCount,
      sharesCount: post.sharesCount,
      createdAt: post.createdAt,
      likedByMe: likedPostIds.has(post.id),
      savedByMe: savedPostIds.has(post.id),
      followingAuthor: followingSet.has(author.uid),
      author: {
        uid: author.uid,
        username: author.username,
        displayName: author.displayName,
        avatarUrl: author.avatarUrl,
        isPrivate: author.isPrivate,
      },
    }));

    res.json({
      posts: page,
      total: filtered.length,
      trendingHashtags,
    });
  } catch (error) {
    console.error('GET /api/posts error:', error);
    res.status(500).json({ error: 'Failed to load posts.' });
  }
});

router.post('/posts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const caption = String(req.body.caption || '').trim().slice(0, 2000);
    const postType = req.body.postType === 'reel' ? 'reel' : 'post';
    const isSafeMediaUrl = (u: unknown): u is string =>
      typeof u === 'string' &&
      (u.startsWith('/uploads/') ||
        u.startsWith('/src/assets/') ||
        u.startsWith('https://'));
    const mediaUrls = Array.isArray(req.body.mediaUrls)
      ? req.body.mediaUrls.filter(isSafeMediaUrl).slice(0, 8)
      : [];
    const mediaTypes = Array.isArray(req.body.mediaTypes)
      ? req.body.mediaTypes.filter((t: unknown) => typeof t === 'string').slice(0, 8)
      : mediaUrls.map(() => 'image');
    const locationName = String(req.body.locationName || '').trim().slice(0, 120);

    if (!caption && mediaUrls.length === 0) {
      return res.status(400).json({ error: 'Add a caption or at least one photo/video.' });
    }

    const hashtags = Array.from(
      new Set(
        (caption.match(/#([a-zA-Z0-9_]+)/g) || []).map((t) => t.slice(1).toLowerCase())
      )
    ).slice(0, 12);

    const [created] = await db
      .insert(posts)
      .values({
        authorUid: me.uid,
        postType,
        caption,
        mediaUrls: JSON.stringify(mediaUrls),
        mediaTypes: JSON.stringify(mediaTypes),
        hashtags: JSON.stringify(hashtags),
        locationName,
      })
      .returning();

    const mentions = Array.from(
      new Set(
        (caption.match(/@([a-zA-Z0-9_.]+)/g) || []).map((m) => m.slice(1).toLowerCase())
      )
    ).slice(0, 5);

    if (mentions.length > 0) {
      const mentionedUsers = await db
        .select()
        .from(users)
        .where(inArray(users.username, mentions));
      for (const target of mentionedUsers) {
        if (target.uid === me.uid) continue;
        const [notif] = await db
          .insert(notifications)
          .values({
            recipientUid: target.uid,
            actorUid: me.uid,
            type: 'comment',
            title: `${me.displayName} mentioned you`,
            body: caption.slice(0, 120),
            referenceId: String(created.id),
          })
          .returning();
        if (notif) emitToUser(target.uid, { type: 'notification:new', notification: notif });
      }
    }

    res.status(201).json({
      post: {
        ...created,
        mediaUrls,
        mediaTypes,
        hashtags,
        likedByMe: false,
        savedByMe: false,
        followingAuthor: false,
        author: {
          uid: me.uid,
          username: me.username,
          displayName: me.displayName,
          avatarUrl: me.avatarUrl,
          isPrivate: me.isPrivate,
        },
      },
    });
  } catch (error) {
    console.error('POST /api/posts error:', error);
    res.status(500).json({ error: 'Could not publish post.' });
  }
});

router.delete('/posts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const postId = Number(req.params.id);
    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Post not found.' });
    if (existing.authorUid !== req.authUser!.uid && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized to delete this post.' });
    }
    await db.delete(posts).where(eq(posts.id, postId));
    res.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/posts/:id error:', error);
    res.status(500).json({ error: 'Failed to delete post.' });
  }
});

router.post('/posts/:id/like', requireAuth, async (req: AuthRequest, res) => {
  try {
    const postId = Number(req.params.id);
    const me = req.authUser!;
    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ error: 'Post not found.' });

    const [existing] = await db
      .select()
      .from(postLikes)
      .where(and(eq(postLikes.postId, postId), eq(postLikes.userUid, me.uid)))
      .limit(1);

    let liked = false;
    if (existing) {
      await db.delete(postLikes).where(eq(postLikes.id, existing.id));
      await db
        .update(posts)
        .set({ likesCount: sql`GREATEST(${posts.likesCount} - 1, 0)` })
        .where(eq(posts.id, postId));
    } else {
      liked = true;
      await db.insert(postLikes).values({ postId, userUid: me.uid });
      await db
        .update(posts)
        .set({ likesCount: sql`${posts.likesCount} + 1` })
        .where(eq(posts.id, postId));

      if (post.authorUid !== me.uid) {
        const [notif] = await db
          .insert(notifications)
          .values({
            recipientUid: post.authorUid,
            actorUid: me.uid,
            type: 'like',
            title: `${me.displayName} liked your ${post.postType}`,
            body: post.caption.slice(0, 90),
            referenceId: String(postId),
          })
          .returning();
        if (notif) emitToUser(post.authorUid, { type: 'notification:new', notification: notif });
      }
    }

    const [updated] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    res.json({ liked, likesCount: updated?.likesCount ?? post.likesCount });
  } catch (error) {
    console.error('POST /api/posts/:id/like error:', error);
    res.status(500).json({ error: 'Failed to update like.' });
  }
});

router.post('/posts/:id/save', requireAuth, async (req: AuthRequest, res) => {
  try {
    const postId = Number(req.params.id);
    const me = req.authUser!;
    const [existing] = await db
      .select()
      .from(postSaves)
      .where(and(eq(postSaves.postId, postId), eq(postSaves.userUid, me.uid)))
      .limit(1);

    if (existing) {
      await db.delete(postSaves).where(eq(postSaves.id, existing.id));
      return res.json({ saved: false });
    }
    await db.insert(postSaves).values({ postId, userUid: me.uid });
    res.json({ saved: true });
  } catch (error) {
    console.error('POST /api/posts/:id/save error:', error);
    res.status(500).json({ error: 'Failed to save post.' });
  }
});

router.post('/posts/:id/share', requireAuth, async (req: AuthRequest, res) => {
  try {
    const postId = Number(req.params.id);
    const [updated] = await db
      .update(posts)
      .set({ sharesCount: sql`${posts.sharesCount} + 1` })
      .where(eq(posts.id, postId))
      .returning();
    res.json({ sharesCount: updated?.sharesCount ?? 0 });
  } catch (error) {
    console.error('POST /api/posts/:id/share error:', error);
    res.status(500).json({ error: 'Failed to share post.' });
  }
});

router.get('/posts/:id/comments', optionalAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const rows = await db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.authorUid, users.uid))
      .where(eq(comments.postId, postId))
      .orderBy(desc(comments.createdAt))
      .limit(60);

    res.json({
      comments: rows.map(({ comment, author }) => ({
        id: comment.id,
        postId: comment.postId,
        content: comment.content,
        createdAt: comment.createdAt,
        author: {
          uid: author.uid,
          username: author.username,
          displayName: author.displayName,
          avatarUrl: author.avatarUrl,
        },
      })),
    });
  } catch (error) {
    console.error('GET /api/posts/:id/comments error:', error);
    res.status(500).json({ error: 'Failed to load comments.' });
  }
});

router.post('/posts/:id/comments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const postId = Number(req.params.id);
    const me = req.authUser!;
    const content = String(req.body.content || '').trim().slice(0, 800);
    if (!content) return res.status(400).json({ error: 'Comment cannot be empty.' });

    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ error: 'Post not found.' });

    const [created] = await db
      .insert(comments)
      .values({ postId, authorUid: me.uid, content })
      .returning();

    await db
      .update(posts)
      .set({ commentsCount: sql`${posts.commentsCount} + 1` })
      .where(eq(posts.id, postId));

    if (post.authorUid !== me.uid) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUid: post.authorUid,
          actorUid: me.uid,
          type: 'comment',
          title: `${me.displayName} commented on your post`,
          body: content.slice(0, 100),
          referenceId: String(postId),
        })
        .returning();
      if (notif) emitToUser(post.authorUid, { type: 'notification:new', notification: notif });
    }

    res.status(201).json({
      comment: {
        id: created.id,
        postId: created.postId,
        content: created.content,
        createdAt: created.createdAt,
        author: {
          uid: me.uid,
          username: me.username,
          displayName: me.displayName,
          avatarUrl: me.avatarUrl,
        },
      },
    });
  } catch (error) {
    console.error('POST /api/posts/:id/comments error:', error);
    res.status(500).json({ error: 'Could not add comment.' });
  }
});

router.get('/stories', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureInitialCommunitiesAndShowcase();
    const viewer = req.authUser;
    const rows = await db
      .select({ story: stories, author: users })
      .from(stories)
      .innerJoin(users, eq(stories.authorUid, users.uid))
      .where(and(gt(stories.expiresAt, new Date()), eq(users.isSuspended, false)))
      .orderBy(desc(stories.createdAt))
      .limit(40);

    let followingSet = new Set<string>();
    if (viewer) {
      const f = await db
        .select()
        .from(follows)
        .where(and(eq(follows.followerUid, viewer.uid), eq(follows.status, 'accepted')));
      followingSet = new Set(f.map((x) => x.followingUid));
    }

    const visible = rows.filter(({ author }) => {
      if (author.storyPrivacy === 'everyone') return true;
      if (viewer?.uid === author.uid) return true;
      return followingSet.has(author.uid);
    });

    res.json({
      stories: visible.map(({ story, author }) => ({
        id: story.id,
        mediaUrl: story.mediaUrl,
        mediaType: story.mediaType,
        caption: story.caption,
        expiresAt: story.expiresAt,
        createdAt: story.createdAt,
        author: {
          uid: author.uid,
          username: author.username,
          displayName: author.displayName,
          avatarUrl: author.avatarUrl,
        },
      })),
    });
  } catch (error) {
    console.error('GET /api/stories error:', error);
    res.status(500).json({ error: 'Failed to load stories.' });
  }
});

router.post('/stories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const mediaUrl = String(req.body.mediaUrl || '').trim();
    const mediaType = req.body.mediaType === 'video' ? 'video' : 'image';
    const caption = String(req.body.caption || '').trim().slice(0, 200);
    if (!mediaUrl) return res.status(400).json({ error: 'Story media is required.' });

    const [created] = await db
      .insert(stories)
      .values({
        authorUid: me.uid,
        mediaUrl,
        mediaType,
        caption,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .returning();

    res.status(201).json({
      story: {
        ...created,
        author: {
          uid: me.uid,
          username: me.username,
          displayName: me.displayName,
          avatarUrl: me.avatarUrl,
        },
      },
    });
  } catch (error) {
    console.error('POST /api/stories error:', error);
    res.status(500).json({ error: 'Could not publish story.' });
  }
});

router.get('/users', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureInitialCommunitiesAndShowcase();
    const q = String(req.query.q || '').trim();
    const viewer = req.authUser;

    const list = q
      ? await db
          .select()
          .from(users)
          .where(
            and(
              eq(users.isSuspended, false),
              or(ilike(users.username, `%${q}%`), ilike(users.displayName, `%${q}%`))
            )
          )
          .orderBy(desc(users.createdAt))
          .limit(30)
      : await db
          .select()
          .from(users)
          .where(eq(users.isSuspended, false))
          .orderBy(desc(users.createdAt))
          .limit(30);

    let followingMap = new Map<string, string>();
    let blockedSet = new Set<string>();
    if (viewer) {
      const [fRows, bRows] = await Promise.all([
        db.select().from(follows).where(eq(follows.followerUid, viewer.uid)),
        db.select().from(blocks).where(eq(blocks.blockerUid, viewer.uid)),
      ]);
      followingMap = new Map(fRows.map((f) => [f.followingUid, f.status]));
      blockedSet = new Set(bRows.map((b) => b.blockedUid));
    }

    res.json({
      users: list.map((u) => {
        const safe = sanitizeUser(u);
        return {
          uid: safe.uid,
          username: safe.username,
          displayName: safe.displayName,
          avatarUrl: safe.avatarUrl,
          bio: safe.bio,
          isPrivate: safe.isPrivate,
          role: safe.role,
          online: safe.lastSeenPrivacy === 'nobody' ? false : isUserOnline(safe.uid),
          lastSeenAt: safe.lastSeenPrivacy === 'nobody' ? null : safe.lastSeenAt,
          followStatus: followingMap.get(safe.uid) || 'none',
          isBlocked: blockedSet.has(safe.uid),
        };
      }),
    });
  } catch (error) {
    console.error('GET /api/users error:', error);
    res.status(500).json({ error: 'Failed to search users.' });
  }
});

router.get('/users/:username', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const targetUsername = String(req.params.username || '').trim().toLowerCase();
    const viewer = req.authUser;
    const [target] = await db
      .select()
      .from(users)
      .where(or(eq(users.username, targetUsername), eq(users.uid, req.params.username)))
      .limit(1);

    if (!target || target.isSuspended) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const [followersRows, followingRows, postsRows] = await Promise.all([
      db
        .select({ user: users })
        .from(follows)
        .innerJoin(users, eq(follows.followerUid, users.uid))
        .where(and(eq(follows.followingUid, target.uid), eq(follows.status, 'accepted'))),
      db
        .select({ user: users })
        .from(follows)
        .innerJoin(users, eq(follows.followingUid, users.uid))
        .where(and(eq(follows.followerUid, target.uid), eq(follows.status, 'accepted'))),
      db
        .select()
        .from(posts)
        .where(and(eq(posts.authorUid, target.uid), eq(posts.isHidden, false)))
        .orderBy(desc(posts.createdAt))
        .limit(40),
    ]);

    let followStatus = 'none';
    let isBlocked = false;
    if (viewer && viewer.uid !== target.uid) {
      const [fRow] = await db
        .select()
        .from(follows)
        .where(and(eq(follows.followerUid, viewer.uid), eq(follows.followingUid, target.uid)))
        .limit(1);
      followStatus = fRow?.status || 'none';
      const [bRow] = await db
        .select()
        .from(blocks)
        .where(and(eq(blocks.blockerUid, viewer.uid), eq(blocks.blockedUid, target.uid)))
        .limit(1);
      isBlocked = Boolean(bRow);
    }

    const canViewPosts =
      !target.isPrivate || viewer?.uid === target.uid || followStatus === 'accepted';

    res.json({
      profile: {
        uid: target.uid,
        username: target.username,
        displayName: target.displayName,
        avatarUrl: target.avatarUrl,
        bio: target.bio,
        isPrivate: target.isPrivate,
        referralCode: viewer?.uid === target.uid ? target.referralCode : undefined,
        rewardPoints: viewer?.uid === target.uid ? target.rewardPoints : undefined,
        online: target.lastSeenPrivacy === 'nobody' ? false : isUserOnline(target.uid),
        lastSeenAt: target.lastSeenPrivacy === 'nobody' ? null : target.lastSeenAt,
        followStatus,
        isBlocked,
        followersCount: followersRows.length,
        followingCount: followingRows.length,
        postsCount: postsRows.length,
        followers: followersRows.map(({ user }) => ({
          uid: user.uid,
          username: user.username,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
        })),
        following: followingRows.map(({ user }) => ({
          uid: user.uid,
          username: user.username,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
        })),
      },
      posts: canViewPosts
        ? postsRows.map((p) => ({
            ...p,
            mediaUrls: parseJsonArray<string>(p.mediaUrls),
            mediaTypes: parseJsonArray<string>(p.mediaTypes),
            hashtags: parseJsonArray<string>(p.hashtags),
          }))
        : [],
    });
  } catch (error) {
    console.error('GET /api/users/:username error:', error);
    res.status(500).json({ error: 'Could not load user profile.' });
  }
});

router.post('/users/:uid/follow', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetUid = req.params.uid;
    if (me.uid === targetUid) {
      return res.status(400).json({ error: 'Cannot follow yourself.' });
    }
    const [target] = await db.select().from(users).where(eq(users.uid, targetUid)).limit(1);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const [existing] = await db
      .select()
      .from(follows)
      .where(and(eq(follows.followerUid, me.uid), eq(follows.followingUid, targetUid)))
      .limit(1);

    if (existing) {
      await db.delete(follows).where(eq(follows.id, existing.id));
      return res.json({ status: 'none' });
    }

    const status = target.isPrivate ? 'pending' : 'accepted';
    await db.insert(follows).values({
      followerUid: me.uid,
      followingUid: targetUid,
      status,
    });

    const [notif] = await db
      .insert(notifications)
      .values({
        recipientUid: targetUid,
        actorUid: me.uid,
        type: 'follow',
        title:
          status === 'pending'
            ? `${me.displayName} requested to follow you`
            : `${me.displayName} started following you`,
        body: `@${me.username}`,
        referenceId: me.username,
      })
      .returning();
    if (notif) emitToUser(targetUid, { type: 'notification:new', notification: notif });

    res.json({ status });
  } catch (error) {
    console.error('POST /api/users/:uid/follow error:', error);
    res.status(500).json({ error: 'Could not update follow status.' });
  }
});

router.post('/users/:uid/block', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const targetUid = req.params.uid;
    const [existing] = await db
      .select()
      .from(blocks)
      .where(and(eq(blocks.blockerUid, me.uid), eq(blocks.blockedUid, targetUid)))
      .limit(1);

    if (existing) {
      await db.delete(blocks).where(eq(blocks.id, existing.id));
      return res.json({ blocked: false });
    }

    await db.insert(blocks).values({ blockerUid: me.uid, blockedUid: targetUid });
    await db
      .delete(follows)
      .where(
        or(
          and(eq(follows.followerUid, me.uid), eq(follows.followingUid, targetUid)),
          and(eq(follows.followerUid, targetUid), eq(follows.followingUid, me.uid))
        )
      );
    res.json({ blocked: true });
  } catch (error) {
    console.error('POST /api/users/:uid/block error:', error);
    res.status(500).json({ error: 'Could not update block status.' });
  }
});

router.post('/users/contacts/match', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawContacts = Array.isArray(req.body.contacts) ? req.body.contacts : [];
    const cleaned: string[] = rawContacts
      .map((c: unknown) => String(c || '').trim().toLowerCase())
      .filter((c: string) => Boolean(c))
      .slice(0, 100);

    if (cleaned.length === 0) {
      return res.json({ matches: [] });
    }

    const phones: string[] = cleaned
      .map((c: string) => c.replace(/[^\d+]/g, ''))
      .filter((p: string) => p.length >= 6);
    const allUsers = await db
      .select()
      .from(users)
      .where(eq(users.isSuspended, false))
      .limit(200);

    const matches = allUsers
      .filter(
        (u) =>
          u.uid !== req.authUser!.uid &&
          ((u.email && cleaned.includes(u.email.toLowerCase())) ||
            (u.phone && phones.some((p: string) => u.phone!.endsWith(p.slice(-8)))))
      )
      .map((u) => ({
        uid: u.uid,
        username: u.username,
        displayName: u.displayName,
        avatarUrl: u.avatarUrl,
        bio: u.bio,
      }));

    res.json({ matches });
  } catch (error) {
    console.error('POST /api/users/contacts/match error:', error);
    res.status(500).json({ error: 'Failed to match contacts.' });
  }
});

export default router;

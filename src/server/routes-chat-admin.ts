import { Router } from 'express';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  posts,
  conversations,
  conversationMembers,
  messages,
  notifications,
  callLogs,
  reports,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireAdmin,
  sanitizeUser,
} from '../middleware/auth.ts';
import { emitToUsers, emitToUser, isUserOnline } from './realtime.ts';
import { runAssistantChat, analyzeAndEditPhoto } from '../lib/gemini.ts';
import { ensureInitialCommunitiesAndShowcase } from '../db/seed.ts';

const router = Router();

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

router.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureInitialCommunitiesAndShowcase();
    const me = req.authUser!;
    const includePublic = req.query.communities === 'true';

    const myMemberships = await db
      .select()
      .from(conversationMembers)
      .where(eq(conversationMembers.userUid, me.uid));
    const myConvIds = myMemberships.map((m) => m.conversationId);

    const convRows = includePublic
      ? await db
          .select()
          .from(conversations)
          .where(eq(conversations.isPublic, true))
          .orderBy(desc(conversations.updatedAt))
          .limit(30)
      : myConvIds.length > 0
        ? await db
            .select()
            .from(conversations)
            .where(inArray(conversations.id, myConvIds))
            .orderBy(desc(conversations.updatedAt))
            .limit(50)
        : [];

    if (convRows.length === 0) {
      return res.json({ conversations: [] });
    }

    const ids = convRows.map((c) => c.id);
    const [allMembers, recentMessages] = await Promise.all([
      db
        .select({ member: conversationMembers, user: users })
        .from(conversationMembers)
        .innerJoin(users, eq(conversationMembers.userUid, users.uid))
        .where(inArray(conversationMembers.conversationId, ids)),
      db
        .select()
        .from(messages)
        .where(inArray(messages.conversationId, ids))
        .orderBy(desc(messages.createdAt))
        .limit(200),
    ]);

    const myConvSet = new Set(myConvIds);

    const enriched = convRows.map((c) => {
      const members = allMembers
        .filter((m) => m.member.conversationId === c.id)
        .map(({ user, member }) => ({
          uid: user.uid,
          username: user.username,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          role: member.role,
          online: user.lastSeenPrivacy === 'nobody' ? false : isUserOnline(user.uid),
          lastSeenAt: user.lastSeenPrivacy === 'nobody' ? null : user.lastSeenAt,
        }));

      const lastMsg = recentMessages.find((m) => m.conversationId === c.id);
      const other = !c.isGroup ? members.find((m) => m.uid !== me.uid) : null;

      return {
        id: c.id,
        isGroup: c.isGroup,
        isPublic: c.isPublic,
        isMember: myConvSet.has(c.id),
        title: c.isGroup ? c.title : other?.displayName || 'Direct Chat',
        description: c.description,
        avatarUrl: c.isGroup ? c.avatarUrl : other?.avatarUrl || '',
        theme: c.theme,
        disappearingSeconds: c.disappearingSeconds,
        members,
        peer: other,
        lastMessage: lastMsg
          ? {
              id: lastMsg.id,
              content: lastMsg.isDeleted ? 'Message deleted' : lastMsg.content,
              messageType: lastMsg.messageType,
              senderUid: lastMsg.senderUid,
              createdAt: lastMsg.createdAt,
            }
          : null,
        updatedAt: c.updatedAt,
      };
    });

    res.json({ conversations: enriched });
  } catch (error) {
    console.error('GET /api/conversations error:', error);
    res.status(500).json({ error: 'Failed to load conversations.' });
  }
});

router.post('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const isGroup = Boolean(req.body.isGroup);
    const isPublic = Boolean(req.body.isPublic);
    const title = String(req.body.title || '').trim().slice(0, 80);
    const description = String(req.body.description || '').trim().slice(0, 240);
    const memberUids: string[] = Array.isArray(req.body.memberUids)
      ? Array.from(
          new Set(req.body.memberUids.filter((u: unknown) => typeof u === 'string'))
        )
      : [];

    if (!isGroup && memberUids.length === 1) {
      const peerUid = memberUids[0];
      if (peerUid === me.uid) {
        return res.status(400).json({ error: 'Cannot start a direct chat with yourself.' });
      }

      const myMemberships = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.userUid, me.uid));
      const peerMemberships = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.userUid, peerUid));

      const sharedIds = myMemberships
        .map((m) => m.conversationId)
        .filter((id) => peerMemberships.some((p) => p.conversationId === id));

      if (sharedIds.length > 0) {
        const [existingDm] = await db
          .select()
          .from(conversations)
          .where(and(inArray(conversations.id, sharedIds), eq(conversations.isGroup, false)))
          .limit(1);
        if (existingDm) {
          return res.json({ conversationId: existingDm.id, existing: true });
        }
      }
    }

    if (isGroup && !title) {
      return res.status(400).json({ error: 'Group or community title is required.' });
    }

    const [created] = await db
      .insert(conversations)
      .values({
        isGroup,
        isPublic,
        title,
        description,
        createdByUid: me.uid,
      })
      .returning();

    const finalMembers = Array.from(new Set([me.uid, ...memberUids]));
    await db.insert(conversationMembers).values(
      finalMembers.map((uid) => ({
        conversationId: created.id,
        userUid: uid,
        role: uid === me.uid ? 'admin' : 'member',
      }))
    );

    emitToUsers(finalMembers, { type: 'conversation:created', conversationId: created.id });
    res.status(201).json({ conversationId: created.id });
  } catch (error) {
    console.error('POST /api/conversations error:', error);
    res.status(500).json({ error: 'Failed to create conversation.' });
  }
});

router.post('/conversations/:id/join', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const me = req.authUser!;
    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, convId))
      .limit(1);
    if (!conv || !conv.isPublic) {
      return res.status(404).json({ error: 'Public community not found.' });
    }

    const [already] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userUid, me.uid)
        )
      )
      .limit(1);

    if (!already) {
      await db.insert(conversationMembers).values({
        conversationId: convId,
        userUid: me.uid,
        role: 'member',
      });
    }
    res.json({ ok: true, conversationId: convId });
  } catch (error) {
    console.error('POST /api/conversations/:id/join error:', error);
    res.status(500).json({ error: 'Failed to join community.' });
  }
});

router.patch('/conversations/:id/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const me = req.authUser!;
    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userUid, me.uid)
        )
      )
      .limit(1);
    if (!membership) return res.status(403).json({ error: 'Not a member of this chat.' });

    const updates: Partial<typeof conversations.$inferInsert> = {};
    if (
      typeof req.body.theme === 'string' &&
      ['obsidian', 'cobalt', 'emerald', 'amber', 'rose'].includes(req.body.theme)
    ) {
      updates.theme = req.body.theme;
    }
    if (typeof req.body.disappearingSeconds === 'number') {
      updates.disappearingSeconds = Math.max(0, Math.min(604800, req.body.disappearingSeconds));
    }

    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(eq(conversations.id, convId))
      .returning();

    res.json({ conversation: updated });
  } catch (error) {
    console.error('PATCH /api/conversations/:id/settings error:', error);
    res.status(500).json({ error: 'Could not update chat settings.' });
  }
});

router.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const me = req.authUser!;
    const search = String(req.query.q || '').trim().toLowerCase();

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userUid, me.uid)
        )
      )
      .limit(1);
    if (!membership) return res.status(403).json({ error: 'Not a member of this chat.' });

    const rows = await db
      .select({ message: messages, sender: users })
      .from(messages)
      .innerJoin(users, eq(messages.senderUid, users.uid))
      .where(eq(messages.conversationId, convId))
      .orderBy(messages.createdAt)
      .limit(150);

    const now = Date.now();
    const visible = rows
      .filter(({ message }) => {
        if (message.expiresAt && new Date(message.expiresAt).getTime() <= now) return false;
        if (search && !message.content.toLowerCase().includes(search)) return false;
        return true;
      })
      .map(({ message, sender }) => ({
        id: message.id,
        conversationId: message.conversationId,
        senderUid: message.senderUid,
        content: message.isDeleted ? 'This message was deleted' : message.content,
        messageType: message.messageType,
        mediaUrl: message.isDeleted ? '' : message.mediaUrl,
        fileName: message.fileName,
        replyToId: message.replyToId,
        forwardedFrom: message.forwardedFrom,
        isPinned: message.isPinned,
        isEdited: message.isEdited,
        isDeleted: message.isDeleted,
        isEncrypted: message.isEncrypted,
        reactions: safeParseJson<Record<string, string[]>>(message.reactions, {}),
        readBy: safeParseJson<string[]>(message.readBy, []),
        deliveredTo: safeParseJson<string[]>(message.deliveredTo, []),
        expiresAt: message.expiresAt,
        createdAt: message.createdAt,
        sender: {
          uid: sender.uid,
          username: sender.username,
          displayName: sender.displayName,
          avatarUrl: sender.avatarUrl,
        },
      }));

    res.json({ messages: visible });
  } catch (error) {
    console.error('GET /api/conversations/:id/messages error:', error);
    res.status(500).json({ error: 'Failed to load messages.' });
  }
});

router.post('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const me = req.authUser!;

    const members = await db
      .select()
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, convId));
    if (!members.some((m) => m.userUid === me.uid)) {
      return res.status(403).json({ error: 'Not a member of this chat.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, convId))
      .limit(1);

    const content = String(req.body.content || '').trim().slice(0, 4000);
    const messageType = String(req.body.messageType || 'text');
    const rawMediaUrl = String(req.body.mediaUrl || '').trim().slice(0, 500);
    const mediaUrl =
      rawMediaUrl.startsWith('/uploads/') ||
      rawMediaUrl.startsWith('/src/assets/') ||
      rawMediaUrl.startsWith('https://')
        ? rawMediaUrl
        : '';
    const fileName = String(req.body.fileName || '').trim().slice(0, 180);
    const replyToId = req.body.replyToId ? Number(req.body.replyToId) : null;
    const forwardedFrom = String(req.body.forwardedFrom || '').trim().slice(0, 80);
    const isEncrypted = Boolean(req.body.isEncrypted);

    if (!content && !mediaUrl) {
      return res.status(400).json({ error: 'Message content or attachment is required.' });
    }

    const expiresAt =
      conv && conv.disappearingSeconds > 0
        ? new Date(Date.now() + conv.disappearingSeconds * 1000)
        : null;

    const onlineRecipients = members
      .map((m) => m.userUid)
      .filter((u) => u !== me.uid && isUserOnline(u));

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        senderUid: me.uid,
        content,
        messageType,
        mediaUrl,
        fileName,
        replyToId,
        forwardedFrom,
        isEncrypted,
        readBy: JSON.stringify([me.uid]),
        deliveredTo: JSON.stringify([me.uid, ...onlineRecipients]),
        expiresAt,
      })
      .returning();

    await db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, convId));

    const formatted = {
      ...created,
      reactions: {},
      readBy: [me.uid],
      deliveredTo: [me.uid, ...onlineRecipients],
      sender: {
        uid: me.uid,
        username: me.username,
        displayName: me.displayName,
        avatarUrl: me.avatarUrl,
      },
    };

    const recipientUids = members.map((m) => m.userUid);
    emitToUsers(recipientUids, { type: 'message:new', message: formatted });

    for (const uid of recipientUids) {
      if (uid === me.uid) continue;
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUid: uid,
          actorUid: me.uid,
          type: 'message',
          title: conv?.isGroup ? `${me.displayName} in ${conv.title}` : me.displayName,
          body: content ? content.slice(0, 90) : `Sent a ${messageType}`,
          referenceId: String(convId),
        })
        .returning();
      if (notif) emitToUser(uid, { type: 'notification:new', notification: notif });
    }

    res.status(201).json({ message: formatted });
  } catch (error) {
    console.error('POST /api/conversations/:id/messages error:', error);
    res.status(500).json({ error: 'Could not send message.' });
  }
});

router.patch('/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const msgId = Number(req.params.id);
    const me = req.authUser!;
    const [existing] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, msgId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Message not found.' });

    const members = await db
      .select()
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, existing.conversationId));
    if (!members.some((m) => m.userUid === me.uid)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const updates: Partial<typeof messages.$inferInsert> = {};

    if (typeof req.body.content === 'string') {
      if (existing.senderUid !== me.uid) {
        return res.status(403).json({ error: 'Only sender can edit message.' });
      }
      updates.content = req.body.content.trim().slice(0, 4000);
      updates.isEdited = true;
    }

    if (typeof req.body.isPinned === 'boolean') {
      updates.isPinned = req.body.isPinned;
    }

    if (typeof req.body.reactionEmoji === 'string' && req.body.reactionEmoji.trim()) {
      const emoji = req.body.reactionEmoji.trim().slice(0, 8);
      const reactions = safeParseJson<Record<string, string[]>>(existing.reactions, {});
      const list = new Set(reactions[emoji] || []);
      if (list.has(me.uid)) {
        list.delete(me.uid);
      } else {
        list.add(me.uid);
      }
      if (list.size === 0) {
        delete reactions[emoji];
      } else {
        reactions[emoji] = Array.from(list);
      }
      updates.reactions = JSON.stringify(reactions);
    }

    if (req.body.markRead === true) {
      const readBy = new Set(safeParseJson<string[]>(existing.readBy, []));
      readBy.add(me.uid);
      updates.readBy = JSON.stringify(Array.from(readBy));
    }

    const [updated] = await db
      .update(messages)
      .set(updates)
      .where(eq(messages.id, msgId))
      .returning();

    const payload = {
      ...updated,
      reactions: safeParseJson<Record<string, string[]>>(updated.reactions, {}),
      readBy: safeParseJson<string[]>(updated.readBy, []),
      deliveredTo: safeParseJson<string[]>(updated.deliveredTo, []),
    };

    emitToUsers(
      members.map((m) => m.userUid),
      { type: 'message:updated', message: payload }
    );
    res.json({ message: payload });
  } catch (error) {
    console.error('PATCH /api/messages/:id error:', error);
    res.status(500).json({ error: 'Could not update message.' });
  }
});

router.delete('/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const msgId = Number(req.params.id);
    const me = req.authUser!;
    const [existing] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, msgId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Message not found.' });
    if (existing.senderUid !== me.uid && me.role !== 'admin') {
      return res.status(403).json({ error: 'Only sender can delete this message.' });
    }

    const [updated] = await db
      .update(messages)
      .set({ isDeleted: true, content: '', mediaUrl: '' })
      .where(eq(messages.id, msgId))
      .returning();

    const members = await db
      .select()
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, existing.conversationId));

    emitToUsers(
      members.map((m) => m.userUid),
      { type: 'message:deleted', messageId: updated.id, conversationId: updated.conversationId }
    );
    res.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/messages/:id error:', error);
    res.status(500).json({ error: 'Could not delete message.' });
  }
});

router.get('/calls', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const rows = await db
      .select()
      .from(callLogs)
      .where(or(eq(callLogs.callerUid, me.uid), eq(callLogs.calleeUid, me.uid)))
      .orderBy(desc(callLogs.createdAt))
      .limit(40);

    const uids = Array.from(
      new Set(rows.flatMap((r) => [r.callerUid, r.calleeUid].filter(Boolean) as string[]))
    );
    const people =
      uids.length > 0 ? await db.select().from(users).where(inArray(users.uid, uids)) : [];
    const userMap = new Map(people.map((p) => [p.uid, sanitizeUser(p)]));

    res.json({
      calls: rows.map((r) => ({
        ...r,
        caller: userMap.get(r.callerUid) || null,
        callee: r.calleeUid ? userMap.get(r.calleeUid) || null : null,
      })),
    });
  } catch (error) {
    console.error('GET /api/calls error:', error);
    res.status(500).json({ error: 'Failed to load call history.' });
  }
});

router.post('/calls', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const calleeUid = req.body.calleeUid ? String(req.body.calleeUid) : null;
    const conversationId = req.body.conversationId ? Number(req.body.conversationId) : null;
    const callType = String(req.body.callType || 'voice');
    const status = String(req.body.status || 'completed');
    const durationSeconds = Math.max(0, Number(req.body.durationSeconds) || 0);

    const [created] = await db
      .insert(callLogs)
      .values({
        callerUid: me.uid,
        calleeUid,
        conversationId,
        callType,
        status,
        durationSeconds,
      })
      .returning();

    if (calleeUid && status === 'missed') {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUid: calleeUid,
          actorUid: me.uid,
          type: 'call',
          title: `Missed ${callType} call`,
          body: `${me.displayName} tried to call you.`,
          referenceId: String(created.id),
        })
        .returning();
      if (notif) emitToUser(calleeUid, { type: 'notification:new', notification: notif });
    }

    res.status(201).json({ call: created });
  } catch (error) {
    console.error('POST /api/calls error:', error);
    res.status(500).json({ error: 'Could not log call.' });
  }
});

router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUid, req.authUser!.uid))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (error) {
    console.error('GET /api/notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

router.post('/notifications/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.recipientUid, req.authUser!.uid));
    res.json({ ok: true });
  } catch (error) {
    console.error('POST /api/notifications/read error:', error);
    res.status(500).json({ error: 'Could not mark notifications as read.' });
  }
});

router.post('/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const targetType = String(req.body.targetType || 'post');
    const targetId = String(req.body.targetId || '').trim();
    const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (!targetId || !reason) {
      return res.status(400).json({ error: 'Target and reason are required.' });
    }
    const [created] = await db
      .insert(reports)
      .values({
        reporterUid: req.authUser!.uid,
        targetType,
        targetId,
        reason,
      })
      .returning();
    res.status(201).json({ report: created });
  } catch (error) {
    console.error('POST /api/reports error:', error);
    res.status(500).json({ error: 'Failed to submit report.' });
  }
});

router.post('/ai/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const message = String(req.body.message || '').trim().slice(0, 2000);
    const history = Array.isArray(req.body.history) ? req.body.history : [];
    if (!message) return res.status(400).json({ error: 'Message is required.' });

    const reply = await runAssistantChat(message, history, req.authUser!.language || 'en');
    res.json({ reply });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'AI assistant request failed.';
    console.error('POST /api/ai/chat error:', error);
    res.status(502).json({ error: msg });
  }
});

router.post('/ai/photo-edit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const imageBase64 = String(req.body.imageBase64 || '');
    const mimeType = String(req.body.mimeType || 'image/jpeg');
    const instruction = String(req.body.instruction || '').trim().slice(0, 400);
    if (!imageBase64) return res.status(400).json({ error: 'Image data is required.' });

    const plan = await analyzeAndEditPhoto(imageBase64, mimeType, instruction);
    res.json({ plan });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'AI photo edit failed.';
    console.error('POST /api/ai/photo-edit error:', error);
    res.status(502).json({ error: msg });
  }
});

router.get('/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [
      usersCount,
      postsCount,
      messagesCount,
      openReportsCount,
      callsCount,
      allUsers,
      recentPosts,
      allReports,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db.select({ count: sql<number>`count(*)::int` }).from(posts),
      db.select({ count: sql<number>`count(*)::int` }).from(messages),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(reports)
        .where(eq(reports.status, 'open')),
      db.select({ count: sql<number>`count(*)::int` }).from(callLogs),
      db.select().from(users).orderBy(desc(users.createdAt)).limit(60),
      db
        .select({ post: posts, author: users })
        .from(posts)
        .innerJoin(users, eq(posts.authorUid, users.uid))
        .orderBy(desc(posts.createdAt))
        .limit(40),
      db.select().from(reports).orderBy(desc(reports.createdAt)).limit(50),
    ]);

    res.json({
      metrics: {
        totalUsers: usersCount[0]?.count ?? 0,
        activeOnline: allUsers.filter((u) => isUserOnline(u.uid)).length,
        totalPosts: postsCount[0]?.count ?? 0,
        totalMessages: messagesCount[0]?.count ?? 0,
        openReports: openReportsCount[0]?.count ?? 0,
        totalCalls: callsCount[0]?.count ?? 0,
      },
      users: allUsers.map((u) => ({
        ...sanitizeUser(u),
        online: isUserOnline(u.uid),
      })),
      posts: recentPosts.map(({ post, author }) => ({
        id: post.id,
        postType: post.postType,
        caption: post.caption,
        likesCount: post.likesCount,
        commentsCount: post.commentsCount,
        isHidden: post.isHidden,
        createdAt: post.createdAt,
        authorUsername: author.username,
        authorDisplayName: author.displayName,
      })),
      reports: allReports,
    });
  } catch (error) {
    console.error('GET /api/admin/overview error:', error);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

router.patch('/admin/users/:uid', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const targetUid = req.params.uid;
    if (targetUid === req.authUser!.uid && req.body.isSuspended === true) {
      return res.status(400).json({ error: 'Cannot suspend your own admin account.' });
    }
    const updates: Partial<typeof users.$inferInsert> = {};
    if (typeof req.body.isSuspended === 'boolean') updates.isSuspended = req.body.isSuspended;
    if (req.body.role === 'admin' || req.body.role === 'user') updates.role = req.body.role;

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.uid, targetUid))
      .returning();
    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('PATCH /api/admin/users/:uid error:', error);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

router.patch('/admin/posts/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const isHidden = Boolean(req.body.isHidden);
    const [updated] = await db
      .update(posts)
      .set({ isHidden })
      .where(eq(posts.id, postId))
      .returning();
    res.json({ post: updated });
  } catch (error) {
    console.error('PATCH /api/admin/posts/:id error:', error);
    res.status(500).json({ error: 'Failed to moderate post.' });
  }
});

router.patch('/admin/reports/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const reportId = Number(req.params.id);
    const status =
      req.body.status === 'resolved' || req.body.status === 'dismissed'
        ? req.body.status
        : 'resolved';
    const [updated] = await db
      .update(reports)
      .set({ status, resolvedByUid: req.authUser!.uid })
      .where(eq(reports.id, reportId))
      .returning();
    res.json({ report: updated });
  } catch (error) {
    console.error('PATCH /api/admin/reports/:id error:', error);
    res.status(500).json({ error: 'Failed to update report.' });
  }
});

export default router;

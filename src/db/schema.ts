import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  email: text('email').unique(),
  phone: text('phone').unique(),
  passwordHash: text('password_hash'),
  avatarUrl: text('avatar_url').notNull().default(''),
  bio: text('bio').notNull().default(''),
  role: text('role').notNull().default('user'),
  isPrivate: boolean('is_private').notNull().default(false),
  isSuspended: boolean('is_suspended').notNull().default(false),
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  lastSeenPrivacy: text('last_seen_privacy').notNull().default('everyone'),
  storyPrivacy: text('story_privacy').notNull().default('everyone'),
  language: text('language').notNull().default('en'),
  referralCode: text('referral_code').notNull().unique(),
  referredByUid: text('referred_by_uid'),
  rewardPoints: integer('reward_points').notNull().default(0),
  notifyMessages: boolean('notify_messages').notNull().default(true),
  notifyLikes: boolean('notify_likes').notNull().default(true),
  notifyFollowers: boolean('notify_followers').notNull().default(true),
  notifyCalls: boolean('notify_calls').notNull().default(true),
  publicKey: text('public_key').notNull().default(''),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const otpCodes = pgTable('otp_codes', {
  id: serial('id').primaryKey(),
  target: text('target').notNull(),
  purpose: text('purpose').notNull(),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  used: boolean('used').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const follows = pgTable('follows', {
  id: serial('id').primaryKey(),
  followerUid: text('follower_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  followingUid: text('following_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('accepted'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const blocks = pgTable('blocks', {
  id: serial('id').primaryKey(),
  blockerUid: text('blocker_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  blockedUid: text('blocked_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const posts = pgTable('posts', {
  id: serial('id').primaryKey(),
  authorUid: text('author_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  postType: text('post_type').notNull().default('post'),
  caption: text('caption').notNull().default(''),
  mediaUrls: text('media_urls').notNull().default('[]'),
  mediaTypes: text('media_types').notNull().default('[]'),
  hashtags: text('hashtags').notNull().default('[]'),
  locationName: text('location_name').notNull().default(''),
  likesCount: integer('likes_count').notNull().default(0),
  commentsCount: integer('comments_count').notNull().default(0),
  sharesCount: integer('shares_count').notNull().default(0),
  isHidden: boolean('is_hidden').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const postLikes = pgTable('post_likes', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const postSaves = pgTable('post_saves', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const comments = pgTable('comments', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  authorUid: text('author_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const stories = pgTable('stories', {
  id: serial('id').primaryKey(),
  authorUid: text('author_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  mediaUrl: text('media_url').notNull(),
  mediaType: text('media_type').notNull().default('image'),
  caption: text('caption').notNull().default(''),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  isGroup: boolean('is_group').notNull().default(false),
  isPublic: boolean('is_public').notNull().default(false),
  title: text('title').notNull().default(''),
  description: text('description').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  theme: text('theme').notNull().default('obsidian'),
  disappearingSeconds: integer('disappearing_seconds').notNull().default(0),
  createdByUid: text('created_by_uid').references(() => users.uid, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversationMembers = pgTable('conversation_members', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull().default('member'),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull(),
  senderUid: text('sender_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull().default(''),
  messageType: text('message_type').notNull().default('text'),
  mediaUrl: text('media_url').notNull().default(''),
  fileName: text('file_name').notNull().default(''),
  replyToId: integer('reply_to_id'),
  forwardedFrom: text('forwarded_from').notNull().default(''),
  isPinned: boolean('is_pinned').notNull().default(false),
  isEdited: boolean('is_edited').notNull().default(false),
  isDeleted: boolean('is_deleted').notNull().default(false),
  isEncrypted: boolean('is_encrypted').notNull().default(false),
  reactions: text('reactions').notNull().default('{}'),
  readBy: text('read_by').notNull().default('[]'),
  deliveredTo: text('delivered_to').notNull().default('[]'),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  recipientUid: text('recipient_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  actorUid: text('actor_uid').references(() => users.uid, {
    onDelete: 'set null',
  }),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  referenceId: text('reference_id').notNull().default(''),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const callLogs = pgTable('call_logs', {
  id: serial('id').primaryKey(),
  callerUid: text('caller_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  calleeUid: text('callee_uid').references(() => users.uid, {
    onDelete: 'set null',
  }),
  conversationId: integer('conversation_id').references(() => conversations.id, {
    onDelete: 'set null',
  }),
  callType: text('call_type').notNull(),
  status: text('status').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  reporterUid: text('reporter_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('open'),
  resolvedByUid: text('resolved_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  posts: many(posts),
  comments: many(comments),
  stories: many(stories),
  messages: many(messages),
  notifications: many(notifications),
}));

export const postsRelations = relations(posts, ({ one, many }) => ({
  author: one(users, {
    fields: [posts.authorUid],
    references: [users.uid],
  }),
  comments: many(comments),
  likes: many(postLikes),
  saves: many(postSaves),
}));

export const commentsRelations = relations(comments, ({ one }) => ({
  post: one(posts, {
    fields: [comments.postId],
    references: [posts.id],
  }),
  author: one(users, {
    fields: [comments.authorUid],
    references: [users.uid],
  }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  sender: one(users, {
    fields: [messages.senderUid],
    references: [users.uid],
  }),
}));

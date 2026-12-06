import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { and, desc, eq, gt, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  otpCodes,
  follows,
  posts,
  notifications,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  sanitizeUser,
} from '../middleware/auth.ts';
import { signSessionToken, generateReferralCode } from '../lib/auth-token.ts';
import { emitToUser, getOnlineUids } from './realtime.ts';

const router = Router();

const OWNER_ADMIN_EMAILS = new Set(['hnara7414@gmail.com']);

function normalizePhone(input: string): string {
  return input.replace(/[^\d+]/g, '').trim();
}

function normalizeUsername(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 24);
}

async function sendRealSmsIfConfigured(phone: string, code: string): Promise<boolean> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !authToken || !from) return false;

  const body = new URLSearchParams({
    To: phone,
    From: from,
    Body: `Your N verification code is ${code}. It expires in 5 minutes.`,
  });

  const resp = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    }
  );
  return resp.ok;
}

async function applyReferralReward(newUserUid: string, referralCode?: string) {
  if (!referralCode || !referralCode.trim()) return;
  const code = referralCode.trim().toUpperCase();
  const [referrer] = await db
    .select()
    .from(users)
    .where(eq(users.referralCode, code))
    .limit(1);
  if (!referrer || referrer.uid === newUserUid) return;

  await db
    .update(users)
    .set({ referredByUid: referrer.uid, rewardPoints: sql`${users.rewardPoints} + 50` })
    .where(eq(users.uid, newUserUid));

  await db
    .update(users)
    .set({ rewardPoints: sql`${users.rewardPoints} + 100` })
    .where(eq(users.uid, referrer.uid));

  const [notif] = await db
    .insert(notifications)
    .values({
      recipientUid: referrer.uid,
      actorUid: newUserUid,
      type: 'referral',
      title: 'Referral reward unlocked',
      body: 'Someone joined N with your invite link. You earned +100 N Points.',
      referenceId: newUserUid,
    })
    .returning();

  if (notif) {
    emitToUser(referrer.uid, { type: 'notification:new', notification: notif });
  }
}

router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const [followersRes, followingRes, postsRes, unreadRes, referralsRes] =
      await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(follows)
          .where(and(eq(follows.followingUid, me.uid), eq(follows.status, 'accepted'))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(follows)
          .where(and(eq(follows.followerUid, me.uid), eq(follows.status, 'accepted'))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(and(eq(posts.authorUid, me.uid), eq(posts.isHidden, false))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(notifications)
          .where(and(eq(notifications.recipientUid, me.uid), eq(notifications.isRead, false))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.referredByUid, me.uid)),
      ]);

    res.json({
      user: me,
      stats: {
        followersCount: followersRes[0]?.count ?? 0,
        followingCount: followingRes[0]?.count ?? 0,
        postsCount: postsRes[0]?.count ?? 0,
        unreadNotifications: unreadRes[0]?.count ?? 0,
        referralsCount: referralsRes[0]?.count ?? 0,
      },
      onlineUids: getOnlineUids(),
    });
  } catch (error) {
    console.error('GET /api/auth/me error:', error);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

router.post('/auth/register', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const displayName = String(req.body.displayName || '').trim();
    const rawUsername = String(req.body.username || '').trim();
    const referralCode = String(req.body.referralCode || '').trim();

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const username = normalizeUsername(rawUsername || email.split('@')[0]);
    if (username.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }

    const existing = await db
      .select()
      .from(users)
      .where(or(eq(users.email, email), eq(users.username, username)))
      .limit(1);
    if (existing[0]) {
      return res.status(409).json({
        error:
          existing[0].email === email
            ? 'An account with this email already exists.'
            : 'That username is already taken.',
      });
    }

    const adminCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'admin'));
    const shouldBeAdmin =
      OWNER_ADMIN_EMAILS.has(email) || (adminCountRes[0]?.count ?? 0) === 0;

    const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const passwordHash = await bcrypt.hash(password, 10);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        username,
        displayName: displayName || username,
        email,
        passwordHash,
        role: shouldBeAdmin ? 'admin' : 'user',
        referralCode: generateReferralCode(username),
      })
      .returning();

    await applyReferralReward(uid, referralCode);

    const [fresh] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    const token = signSessionToken(uid);

    res.status(201).json({
      token,
      user: sanitizeUser(fresh || created),
    });
  } catch (error) {
    console.error('POST /api/auth/register error:', error);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

router.post('/auth/login', async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const otpCode = String(req.body.otpCode || '').trim();

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email/username and password are required.' });
    }

    const [user] = await db
      .select()
      .from(users)
      .where(or(eq(users.email, identifier), eq(users.username, identifier)))
      .limit(1);

    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    if (user.isSuspended) {
      return res.status(403).json({ error: 'This account has been suspended.' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    if (user.twoFactorEnabled) {
      const target = user.phone || user.email || user.uid;
      if (!otpCode) {
        const code = String(crypto.randomInt(100000, 999999));
        const codeHash = await bcrypt.hash(code, 8);
        await db.insert(otpCodes).values({
          target,
          purpose: '2fa',
          codeHash,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        });
        const smsSent = user.phone ? await sendRealSmsIfConfigured(user.phone, code) : false;
        return res.status(200).json({
          requiresTwoFactor: true,
          delivery: smsSent ? 'sms' : 'preview',
          previewCode: smsSent ? undefined : code,
          message: smsSent
            ? 'Two-factor code sent via SMS.'
            : 'Two-factor verification required.',
        });
      }

      const [latestOtp] = await db
        .select()
        .from(otpCodes)
        .where(
          and(
            eq(otpCodes.target, target),
            eq(otpCodes.purpose, '2fa'),
            eq(otpCodes.used, false),
            gt(otpCodes.expiresAt, new Date())
          )
        )
        .orderBy(desc(otpCodes.createdAt))
        .limit(1);

      if (!latestOtp || latestOtp.attempts >= 5) {
        return res.status(401).json({ error: '2FA code expired or too many attempts.' });
      }
      const okOtp = await bcrypt.compare(otpCode, latestOtp.codeHash);
      if (!okOtp) {
        await db
          .update(otpCodes)
          .set({ attempts: latestOtp.attempts + 1 })
          .where(eq(otpCodes.id, latestOtp.id));
        return res.status(401).json({ error: 'Incorrect 2FA code.' });
      }
      await db.update(otpCodes).set({ used: true }).where(eq(otpCodes.id, latestOtp.id));
    }

    await db
      .update(users)
      .set({ lastSeenAt: new Date() })
      .where(eq(users.uid, user.uid));

    const token = signSessionToken(user.uid);
    res.json({ token, user: sanitizeUser(user) });
  } catch (error) {
    console.error('POST /api/auth/login error:', error);
    res.status(500).json({ error: 'Login failed.' });
  }
});

router.post('/auth/otp/send', async (req, res) => {
  try {
    const purpose = String(req.body.purpose || 'phone_auth');
    const rawTarget = String(req.body.phone || req.body.email || req.body.target || '').trim();
    if (!rawTarget) {
      return res.status(400).json({ error: 'Phone number or email is required.' });
    }

    const target =
      purpose === 'phone_auth' ? normalizePhone(rawTarget) : rawTarget.toLowerCase();
    if (purpose === 'phone_auth' && target.length < 8) {
      return res.status(400).json({ error: 'Enter a valid phone number with country code.' });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = await bcrypt.hash(code, 8);

    await db.insert(otpCodes).values({
      target,
      purpose,
      codeHash,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    const smsSent =
      purpose === 'phone_auth' ? await sendRealSmsIfConfigured(target, code) : false;

    res.json({
      sent: true,
      target,
      delivery: smsSent ? 'sms' : 'preview',
      previewCode: smsSent ? undefined : code,
      expiresInSeconds: 300,
    });
  } catch (error) {
    console.error('POST /api/auth/otp/send error:', error);
    res.status(500).json({ error: 'Could not dispatch OTP code.' });
  }
});

router.post('/auth/otp/verify', async (req, res) => {
  try {
    const phone = normalizePhone(String(req.body.phone || ''));
    const code = String(req.body.code || '').trim();
    const displayName = String(req.body.displayName || '').trim();
    const rawUsername = String(req.body.username || '').trim();
    const referralCode = String(req.body.referralCode || '').trim();

    if (!phone || !code) {
      return res.status(400).json({ error: 'Phone number and 6-digit OTP code are required.' });
    }

    const [latestOtp] = await db
      .select()
      .from(otpCodes)
      .where(
        and(
          eq(otpCodes.target, phone),
          eq(otpCodes.purpose, 'phone_auth'),
          eq(otpCodes.used, false),
          gt(otpCodes.expiresAt, new Date())
        )
      )
      .orderBy(desc(otpCodes.createdAt))
      .limit(1);

    if (!latestOtp || latestOtp.attempts >= 5) {
      return res.status(401).json({ error: 'OTP expired or locked. Request a new code.' });
    }

    const valid = await bcrypt.compare(code, latestOtp.codeHash);
    if (!valid) {
      await db
        .update(otpCodes)
        .set({ attempts: latestOtp.attempts + 1 })
        .where(eq(otpCodes.id, latestOtp.id));
      return res.status(401).json({ error: 'Invalid verification code.' });
    }

    await db.update(otpCodes).set({ used: true }).where(eq(otpCodes.id, latestOtp.id));

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.phone, phone))
      .limit(1);

    if (existing) {
      if (existing.isSuspended) {
        return res.status(403).json({ error: 'This account is suspended.' });
      }
      await db
        .update(users)
        .set({ lastSeenAt: new Date() })
        .where(eq(users.uid, existing.uid));
      const token = signSessionToken(existing.uid);
      return res.json({ token, user: sanitizeUser(existing), isNewUser: false });
    }

    const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const baseHandle =
      normalizeUsername(rawUsername) || `member_${phone.slice(-4)}_${crypto.randomInt(10, 99)}`;
    const [taken] = await db
      .select()
      .from(users)
      .where(eq(users.username, baseHandle))
      .limit(1);
    const finalUsername = taken ? `${baseHandle}${crypto.randomInt(10, 99)}` : baseHandle;

    const adminCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'admin'));
    const shouldBeAdmin = (adminCountRes[0]?.count ?? 0) === 0;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        username: finalUsername,
        displayName: displayName || finalUsername,
        phone,
        role: shouldBeAdmin ? 'admin' : 'user',
        referralCode: generateReferralCode(finalUsername),
      })
      .returning();

    await applyReferralReward(uid, referralCode);
    const [fresh] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);

    const token = signSessionToken(uid);
    res.status(201).json({ token, user: sanitizeUser(fresh || created), isNewUser: true });
  } catch (error) {
    console.error('POST /api/auth/otp/verify error:', error);
    res.status(500).json({ error: 'Phone verification failed.' });
  }
});

router.post('/auth/forgot-password', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!email || !code || newPassword.length < 6) {
      return res.status(400).json({
        error: 'Email, recovery code, and new password (6+ chars) are required.',
      });
    }

    const [latestOtp] = await db
      .select()
      .from(otpCodes)
      .where(
        and(
          eq(otpCodes.target, email),
          eq(otpCodes.purpose, 'password_reset'),
          eq(otpCodes.used, false),
          gt(otpCodes.expiresAt, new Date())
        )
      )
      .orderBy(desc(otpCodes.createdAt))
      .limit(1);

    if (!latestOtp || latestOtp.attempts >= 5) {
      return res.status(401).json({ error: 'Recovery code expired or invalid.' });
    }

    const ok = await bcrypt.compare(code, latestOtp.codeHash);
    if (!ok) {
      await db
        .update(otpCodes)
        .set({ attempts: latestOtp.attempts + 1 })
        .where(eq(otpCodes.id, latestOtp.id));
      return res.status(401).json({ error: 'Incorrect recovery code.' });
    }

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      return res.status(404).json({ error: 'No account found for that email.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await db
      .update(users)
      .set({ passwordHash })
      .where(eq(users.uid, user.uid));
    await db.update(otpCodes).set({ used: true }).where(eq(otpCodes.id, latestOtp.id));

    res.json({ ok: true, message: 'Password updated. You can sign in now.' });
  } catch (error) {
    console.error('POST /api/auth/forgot-password error:', error);
    res.status(500).json({ error: 'Password reset failed.' });
  }
});

router.patch('/users/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const updates: Partial<typeof users.$inferInsert> = {};

    if (typeof req.body.displayName === 'string' && req.body.displayName.trim()) {
      updates.displayName = req.body.displayName.trim().slice(0, 60);
    }
    if (typeof req.body.username === 'string' && req.body.username.trim()) {
      const candidate = normalizeUsername(req.body.username);
      if (candidate.length < 3) {
        return res.status(400).json({ error: 'Username must be at least 3 characters.' });
      }
      if (candidate !== me.username) {
        const [exists] = await db
          .select()
          .from(users)
          .where(eq(users.username, candidate))
          .limit(1);
        if (exists) {
          return res.status(409).json({ error: 'Username already taken.' });
        }
        updates.username = candidate;
      }
    }
    if (typeof req.body.bio === 'string') {
      updates.bio = req.body.bio.trim().slice(0, 280);
    }
    if (typeof req.body.avatarUrl === 'string') {
      updates.avatarUrl = req.body.avatarUrl.trim().slice(0, 500);
    }
    if (typeof req.body.phone === 'string' && req.body.phone.trim()) {
      updates.phone = normalizePhone(req.body.phone);
    }
    if (typeof req.body.isPrivate === 'boolean') updates.isPrivate = req.body.isPrivate;
    if (typeof req.body.twoFactorEnabled === 'boolean')
      updates.twoFactorEnabled = req.body.twoFactorEnabled;
    if (
      typeof req.body.lastSeenPrivacy === 'string' &&
      ['everyone', 'followers', 'nobody'].includes(req.body.lastSeenPrivacy)
    ) {
      updates.lastSeenPrivacy = req.body.lastSeenPrivacy;
    }
    if (
      typeof req.body.storyPrivacy === 'string' &&
      ['everyone', 'followers', 'close'].includes(req.body.storyPrivacy)
    ) {
      updates.storyPrivacy = req.body.storyPrivacy;
    }
    if (typeof req.body.language === 'string') {
      updates.language = req.body.language.slice(0, 10);
    }
    if (typeof req.body.notifyMessages === 'boolean')
      updates.notifyMessages = req.body.notifyMessages;
    if (typeof req.body.notifyLikes === 'boolean') updates.notifyLikes = req.body.notifyLikes;
    if (typeof req.body.notifyFollowers === 'boolean')
      updates.notifyFollowers = req.body.notifyFollowers;
    if (typeof req.body.notifyCalls === 'boolean') updates.notifyCalls = req.body.notifyCalls;
    if (typeof req.body.publicKey === 'string') updates.publicKey = req.body.publicKey.slice(0, 2000);

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.uid, me.uid))
      .returning();

    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('PATCH /api/users/me error:', error);
    res.status(500).json({ error: 'Could not update profile.' });
  }
});

router.delete('/users/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db.delete(users).where(eq(users.uid, req.authUser!.uid));
    res.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/users/me error:', error);
    res.status(500).json({ error: 'Failed to delete account.' });
  }
});

export default router;

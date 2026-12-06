import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken, generateReferralCode } from '../lib/auth-token.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

const OWNER_ADMIN_EMAILS = new Set(['hnara7414@gmail.com']);

export type SafeUser = Omit<typeof users.$inferSelect, 'passwordHash'>;

export interface AuthRequest extends Request {
  authUser?: SafeUser;
}

export function sanitizeUser(user: typeof users.$inferSelect): SafeUser {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

export async function ensureFirebaseUser(decoded: {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}): Promise<SafeUser> {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.uid, decoded.uid))
    .limit(1);

  if (existing[0]) {
    await db
      .update(users)
      .set({ lastSeenAt: new Date() })
      .where(eq(users.uid, decoded.uid));
    return sanitizeUser(existing[0]);
  }

  const emailLower = decoded.email?.toLowerCase() || null;
  const adminCountRes = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.role, 'admin'));
  const shouldBeAdmin =
    (emailLower && OWNER_ADMIN_EMAILS.has(emailLower)) ||
    (adminCountRes[0]?.count ?? 0) === 0;

  const baseHandle = (
    decoded.email?.split('@')[0] ||
    decoded.name ||
    'creator'
  )
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 14) || 'member';
  const suffix = decoded.uid.slice(-4).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  const username = `${baseHandle}_${suffix}`;

  const [created] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      username,
      displayName: decoded.name || baseHandle,
      email: emailLower,
      avatarUrl: decoded.picture || '',
      role: shouldBeAdmin ? 'admin' : 'user',
      referralCode: generateReferralCode(baseHandle),
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        lastSeenAt: new Date(),
      },
    })
    .returning();

  return sanitizeUser(created);
}

export async function resolveBearerUser(token: string): Promise<SafeUser | null> {
  if (!token) return null;

  if (token.startsWith('n_tok_')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.uid, payload.uid))
      .limit(1);
    if (!rows[0]) return null;
    return sanitizeUser(rows[0]);
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return await ensureFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name,
      picture: decoded.picture,
    });
  } catch {
    return null;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
  }

  const token = authHeader.slice(7).trim();
  try {
    const user = await resolveBearerUser(token);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
    }
    if (user.isSuspended) {
      return res.status(403).json({ error: 'Account is suspended by platform moderation.' });
    }
    req.authUser = user;
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    return res.status(401).json({ error: 'Unauthorized: Verification failed' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const user = await resolveBearerUser(authHeader.slice(7).trim());
      if (user && !user.isSuspended) {
        req.authUser = user;
      }
    } catch {
      // Ignore invalid optional token
    }
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.authUser || req.authUser.role !== 'admin') {
    return res.status(403).json({ error: 'Admin privileges required.' });
  }
  next();
};

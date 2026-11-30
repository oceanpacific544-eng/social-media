import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionJwt, signSessionJwt, hashTokenNonce } from '../lib/jwt.ts';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthenticatedContext {
  user: typeof users.$inferSelect;
  sessionId: string;
}

export interface AuthRequest extends Request {
  auth?: AuthenticatedContext;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '0.0.0.0';
}

export async function createDeviceSessionFromFirebaseToken(params: {
  idToken: string;
  deviceName?: string;
  platform?: string;
  ipAddress: string;
  userAgent: string;
}) {
  const decodedFirebase = await adminAuth.verifyIdToken(params.idToken);
  const email = decodedFirebase.email || `${decodedFirebase.uid}@telecloud.local`;

  const user = await getOrCreateUser({
    uid: decodedFirebase.uid,
    email,
    displayName: typeof decodedFirebase.name === 'string' ? decodedFirebase.name : undefined,
    avatarUrl: typeof decodedFirebase.picture === 'string' ? decodedFirebase.picture : undefined,
  });

  const cleanDeviceName = (params.deviceName || 'Web Browser').slice(0, 80);
  const cleanPlatform = ['web', 'desktop', 'mobile'].includes(params.platform || '')
    ? (params.platform as string)
    : 'web';

  const nonce = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const [session] = await db
    .insert(userSessions)
    .values({
      userId: user.id,
      deviceName: cleanDeviceName,
      platform: cleanPlatform,
      ipAddress: params.ipAddress,
      location: 'Cloud Edge',
      userAgent: params.userAgent.slice(0, 240),
      tokenHash: hashTokenNonce(nonce),
      expiresAt,
      lastActiveAt: new Date(),
    })
    .returning();

  const token = signSessionJwt({
    sub: user.id,
    uid: user.uid,
    sid: session.id,
  });

  return {
    token,
    user,
    session: {
      ...session,
      isCurrent: true,
    },
  };
}

export async function validateSessionToken(token: string): Promise<AuthenticatedContext | null> {
  try {
    const payload = verifySessionJwt(token);
    const now = new Date();
    const rows = await db
      .select({
        user: users,
        session: userSessions,
      })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(
        and(
          eq(userSessions.id, payload.sid),
          eq(userSessions.userId, payload.sub),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now)
        )
      )
      .limit(1);

    if (rows.length === 0) {
      return null;
    }

    return {
      user: rows[0].user,
      sessionId: rows[0].session.id,
    };
  } catch {
    return null;
  }
}

export const requireSession = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing session token.' });
  }

  const ctx = await validateSessionToken(token);
  if (!ctx) {
    return res.status(401).json({ error: 'Session is invalid, expired, or has been terminated.' });
  }

  req.auth = ctx;

  // Non-blocking activity timestamp refresh
  db.update(userSessions)
    .set({ lastActiveAt: new Date() })
    .where(eq(userSessions.id, ctx.sessionId))
    .catch((err: unknown) => console.error('Session heartbeat update error:', err));

  next();
};

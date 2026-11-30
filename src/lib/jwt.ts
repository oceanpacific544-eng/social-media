import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET
    : FALLBACK_SECRET;
}

export interface SessionJwtPayload {
  sub: number;
  uid: string;
  sid: string;
  iat?: number;
  exp?: number;
}

export function signSessionJwt(payload: Omit<SessionJwtPayload, 'iat' | 'exp'>): string {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '30d',
  });
}

export function verifySessionJwt(token: string): SessionJwtPayload {
  const decoded = jwt.verify(token, getJwtSecret(), {
    algorithms: ['HS256'],
  });
  if (typeof decoded === 'string' || !decoded || typeof decoded.sub !== 'number' || typeof decoded.sid !== 'string') {
    throw new Error('Invalid session token payload');
  }
  return decoded as unknown as SessionJwtPayload;
}

export function hashTokenNonce(nonce: string): string {
  return crypto.createHash('sha256').update(nonce).digest('hex');
}

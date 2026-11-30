import crypto from 'node:crypto';

const FALLBACK_MEDIA_SECRET = crypto.randomBytes(32).toString('hex');

function getMediaSecret(): string {
  return process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? `media:${process.env.JWT_SECRET}`
    : FALLBACK_MEDIA_SECRET;
}

export function signMediaAccessUrl(fileId: string, userId: number, ttlSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${fileId}:${userId}:${exp}`;
  const sig = crypto
    .createHmac('sha256', getMediaSecret())
    .update(payload)
    .digest('hex');
  return `/api/media/${encodeURIComponent(fileId)}?uid=${userId}&exp=${exp}&sig=${sig}`;
}

export function verifyMediaAccessSignature(
  fileId: string,
  userId: number,
  exp: number,
  sig: string
): boolean {
  if (!Number.isInteger(userId) || userId <= 0) return false;
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${fileId}:${userId}:${exp}`;
  const expected = crypto
    .createHmac('sha256', getMediaSecret())
    .update(payload)
    .digest('hex');
  try {
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

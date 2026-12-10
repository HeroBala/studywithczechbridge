import crypto from 'crypto';
import type { AuthenticatedStaff } from './verifyFirebase.js';

const TOKEN_PREFIX = 'scb_adm.';
const SESSION_TTL_SEC = 60 * 60 * 12; // 12 hours

// In-memory fallback secret if ADMIN_SESSION_SECRET env var is not configured
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32);

const revokedTokenJtis = new Map<string, number>();
const loginFailureBuckets = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;

export function isPublicAdminClaimDisabled(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.DISABLE_PUBLIC_ADMIN_CLAIM === 'true';
}

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const norm = String(key || 'unknown').toLowerCase().trim();
  const now = Date.now();
  const recent = (loginFailureBuckets.get(norm) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length > 0) {
    loginFailureBuckets.set(norm, recent);
  } else {
    loginFailureBuckets.delete(norm);
  }
  if (recent.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const oldest = recent[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLogin(key: string): void {
  const norm = String(key || 'unknown').toLowerCase().trim();
  const now = Date.now();
  const recent = (loginFailureBuckets.get(norm) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  loginFailureBuckets.set(norm, recent);
}

export function clearLoginRateLimit(key: string): void {
  const norm = String(key || 'unknown').toLowerCase().trim();
  loginFailureBuckets.delete(norm);
}

function getSessionSecret(): Buffer {
  const raw = (process.env.ADMIN_SESSION_SECRET || '').trim();
  if (raw) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return FALLBACK_SESSION_SECRET;
}

export function getConfiguredAdminEmail(): string {
  const raw = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  return raw || 'hero@studywithczechbridge.com';
}

export function hasEnvAdminPassword(): boolean {
  return Boolean((process.env.ADMIN_PASSWORD || '').trim());
}

export function verifyEnvAdminCredentials(email: string, password: string): boolean {
  const configuredPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!configuredPass) return false;

  const expectedEmail = getConfiguredAdminEmail();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail !== expectedEmail) return false;

  const expectedHash = crypto.createHash('sha256').update(configuredPass).digest();
  const candidateHash = crypto.createHash('sha256').update(String(password || '')).digest();
  return crypto.timingSafeEqual(expectedHash, candidateHash);
}

export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyAdminPasswordHash(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const candidateBuf = crypto.scryptSync(String(password || ''), salt, expectedBuf.length);
    if (candidateBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(candidateBuf, expectedBuf);
  } catch {
    return false;
  }
}

export interface AdminTokenPayload {
  jti: string;
  sub: string;
  email: string;
  role: string;
  iat: number;
  exp: number;
}

export function issueAdminSessionToken(email: string, role = 'super_admin'): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: AdminTokenPayload = {
    jti: crypto.randomUUID(),
    sub: `adm_${crypto.createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 16)}`,
    email: email.toLowerCase().trim(),
    role: role || 'super_admin',
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };
  const bodyB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sigB64 = crypto.createHmac('sha256', getSessionSecret()).update(bodyB64).digest('base64url');
  return `${TOKEN_PREFIX}${bodyB64}.${sigB64}`;
}

export function revokeAdminToken(token: string): boolean {
  try {
    if (!isAdminSessionTokenFormat(token)) return false;
    const rest = token.slice(TOKEN_PREFIX.length);
    const dotIdx = rest.indexOf('.');
    if (dotIdx <= 0) return false;
    const bodyB64 = rest.slice(0, dotIdx);
    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf-8')) as Partial<AdminTokenPayload>;
    if (!payload.jti) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [k, exp] of revokedTokenJtis.entries()) {
      if (exp < nowSec) revokedTokenJtis.delete(k);
    }
    revokedTokenJtis.set(payload.jti, Number(payload.exp || nowSec + SESSION_TTL_SEC));
    return true;
  } catch {
    return false;
  }
}

export function isAdminSessionTokenFormat(token: string): boolean {
  return String(token || '').startsWith(TOKEN_PREFIX);
}

export function verifyAdminSessionToken(token: string): AuthenticatedStaff {
  if (!isAdminSessionTokenFormat(token)) {
    throw new Error('Invalid admin session token format');
  }
  const rest = token.slice(TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0) {
    throw new Error('Malformed admin session token');
  }
  const bodyB64 = rest.slice(0, dotIdx);
  const sigB64 = rest.slice(dotIdx + 1);

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(bodyB64).digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    throw new Error('Invalid admin session token encoding');
  }

  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    throw new Error('Invalid admin session signature');
  }

  let payload: AdminTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf-8')) as AdminTokenPayload;
  } catch {
    throw new Error('Corrupted admin session payload');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSec) {
    throw new Error('Admin session expired. Please sign in again.');
  }
  if (payload.jti && revokedTokenJtis.has(payload.jti)) {
    throw new Error('Admin session has been signed out. Please sign in again.');
  }
  if (!payload.email || !payload.role) {
    throw new Error('Incomplete admin session claims');
  }

  return {
    uid: payload.sub || `adm_${payload.email}`,
    email: payload.email,
    role: payload.role,
    emailVerified: true,
  };
}

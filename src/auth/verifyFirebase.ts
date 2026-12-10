import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

export interface AuthenticatedStaff {
  uid: string;
  email: string;
  role: string;
  emailVerified: boolean;
}

export type VerifyTokenFn = (bearerToken: string) => Promise<AuthenticatedStaff>;

const FIREBASE_PROJECT_ID = 'studywithczechbridge';
const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const STAFF_ROLES = new Set([
  'super_admin',
  'admin',
  'counselor',
  'councilor',
  'agent',
  'admission_officer',
  'officer',
  'finance_manager',
  'finance',
  'content_manager',
  'support_staff',
  'staff',
]);

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  super_admin: ['*'],
  admin: ['*'],
  finance_manager: ['overview', 'orders', 'payments', 'transactions', 'refunds', 'reports', 'customers', 'products_read', 'notifications', 'activity', 'audit'],
  finance: ['overview', 'orders', 'payments', 'transactions', 'refunds', 'reports', 'customers', 'products_read', 'notifications', 'activity', 'audit'],
  counselor: ['overview', 'orders', 'customers', 'applications', 'tasks', 'inquiries', 'onboarding', 'documents', 'notifications', 'activity'],
  councilor: ['overview', 'orders', 'customers', 'applications', 'tasks', 'inquiries', 'onboarding', 'documents', 'notifications', 'activity'],
  agent: ['overview', 'orders', 'customers', 'applications', 'tasks', 'inquiries', 'onboarding', 'documents', 'notifications', 'activity'],
  admission_officer: ['overview', 'orders', 'customers', 'applications', 'tasks', 'inquiries', 'onboarding', 'documents', 'notifications', 'activity'],
  officer: ['overview', 'orders', 'customers', 'applications', 'tasks', 'inquiries', 'onboarding', 'documents', 'notifications', 'activity'],
  content_manager: ['overview', 'products', 'categories', 'countries', 'studio', 'website', 'media', 'seo', 'legal', 'notifications', 'activity'],
  support_staff: ['overview', 'orders_read', 'customers', 'inquiries', 'tasks', 'notifications', 'activity'],
  staff: ['overview', 'orders_read', 'customers', 'inquiries', 'tasks', 'notifications', 'activity'],
};

export function hasRoleAccess(role: string, section: string): boolean {
  const norm = String(role || '').toLowerCase().trim();
  const perms = ROLE_PERMISSIONS[norm];
  if (!perms) return false;
  if (perms.includes('*')) return true;
  return perms.includes(section);
}

let cachedCerts: Record<string, string> = {};
let certsExpireAt = 0;

function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpireAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public keys (HTTP ${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) : 3600;

  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpireAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

async function lookupFirestoreUserRole(uid: string, idToken: string): Promise<string> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(
    uid
  )}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!res.ok) {
    throw new Error(`Unable to verify account role from Firestore (HTTP ${res.status})`);
  }

  const doc = (await res.json()) as {
    fields?: {
      role?: { stringValue?: string };
    };
  };

  return String(doc.fields?.role?.stringValue || 'student').toLowerCase().trim();
}

export async function verifyFirebaseStaffToken(idToken: string): Promise<AuthenticatedStaff> {
  if (!idToken || idToken.split('.').length !== 3) {
    throw new Error('Malformed authentication token');
  }

  const parts = idToken.split('.');
  const headerJson = JSON.parse(base64UrlDecode(parts[0]).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payloadJson = JSON.parse(base64UrlDecode(parts[1]).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    user_id?: string;
    email?: string;
    email_verified?: boolean;
    exp?: number;
    iat?: number;
  };

  if (headerJson.alg !== 'RS256' || !headerJson.kid) {
    throw new Error('Unsupported token signature algorithm');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payloadJson.exp || payloadJson.exp < nowSec) {
    throw new Error('Authentication token expired');
  }
  if (payloadJson.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (payloadJson.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid token issuer');
  }

  const uid = payloadJson.sub || payloadJson.user_id || '';
  if (!uid) {
    throw new Error('Token missing subject identifier');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[headerJson.kid];
  if (!certPem) {
    throw new Error('Signing certificate not found for token');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, base64UrlDecode(parts[2]));
  if (!signatureValid) {
    throw new Error('Invalid Firebase token signature');
  }

  const role = await lookupFirestoreUserRole(uid, idToken);
  return {
    uid,
    email: String(payloadJson.email || ''),
    role,
    emailVerified: Boolean(payloadJson.email_verified),
  };
}

export function isStaffRoleName(role: string): boolean {
  return STAFF_ROLES.has(String(role || '').toLowerCase().trim());
}

export function createRequireStaffMiddleware(verifier: VerifyTokenFn = verifyFirebaseStaffToken) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const authHeader = String(req.headers.authorization || '');
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ ok: false, message: 'Authentication required. Please log in as staff or administrator.' });
      return;
    }

    try {
      const user = await verifier(match[1].trim());
      if (!isStaffRoleName(user.role)) {
        res.status(403).json({ ok: false, message: 'Administrator or staff permissions required.' });
        return;
      }
      (req as Request & { staffUser?: AuthenticatedStaff }).staffUser = user;
      next();
    } catch (err) {
      res.status(401).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Invalid authentication session.',
      });
    }
  };
}

export function createRequireRolesMiddleware(allowedRoles: string[]) {
  const normalized = new Set(allowedRoles.map((r) => String(r || '').toLowerCase().trim()));
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as Request & { staffUser?: AuthenticatedStaff }).staffUser;
    if (!user) {
      res.status(401).json({ ok: false, message: 'Authentication required.' });
      return;
    }
    const role = String(user.role || '').toLowerCase().trim();
    if (role === 'super_admin' || role === 'admin' || normalized.has(role)) {
      next();
      return;
    }
    res.status(403).json({
      ok: false,
      message: `Insufficient permissions. Required role: ${allowedRoles.join(', ')}.`,
    });
  };
}

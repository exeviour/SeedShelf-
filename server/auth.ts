import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { SECURE_COOKIES, SESSION_TTL, TRUST_PROXY } from './config.ts';
import { getDb, isUserAdmin, type DbUser } from './db.ts';

export function hashPassword(pw: string, salt?: Buffer): string {
  const usedSalt = salt || crypto.randomBytes(16);
  const derived = crypto.scryptSync(pw, usedSalt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${usedSalt.toString('hex')}$${derived.toString('hex')}`;
}

export function checkPassword(pw: string, stored: string): boolean {
  try {
    const parts = stored.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const derived = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export const DUMMY_HASH = hashPassword('seedshelf-constant-time-dummy');

export function hashSessionToken(tok: string): string {
  return crypto.createHash('sha256').update(tok).digest('hex');
}

export function startSession(userId: number): string {
  const tok = crypto.randomBytes(32).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(now);
  db.prepare('INSERT INTO sessions(token_hash, user_id, expires) VALUES(?, ?, ?)').run(
    hashSessionToken(tok),
    userId,
    now + SESSION_TTL
  );
  return tok;
}

export function revokeSession(tok: string): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(tok));
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function getClientIp(req: Request): string {
  if (TRUST_PROXY) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',').pop()?.trim() || req.socket.remoteAddress || 'unknown';
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

export function setSessionCookie(req: Request, res: Response, token: string, maxAgeSec: number): void {
  const isHttps =
    SECURE_COOKIES ||
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `sid=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export interface AuthedRequest extends Request {
  authUser?: DbUser | null;
  authToken?: string | null;
  authViaCookie?: boolean;
}

export function resolveSessionUser(req: AuthedRequest): void {
  if (req.authUser !== undefined) return;
  req.authUser = null;
  req.authToken = null;
  req.authViaCookie = false;

  let token: string | null = null;
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim() || null;
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.sid) {
      token = cookies.sid;
      req.authViaCookie = true;
    }
  }

  if (!token) return;
  const now = Math.floor(Date.now() / 1000);
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires > ?`
    )
    .get(hashSessionToken(token), now) as DbUser | undefined;

  if (row) {
    req.authUser = row;
    req.authToken = token;
  }
}

export function csrfCheck(req: AuthedRequest, res: Response, next: NextFunction): void {
  resolveSessionUser(req);
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  // If authenticated via cookie without Bearer token, verify same-origin or custom header
  if (req.authViaCookie) {
    const hasCustomHeader = Boolean(req.headers['x-requested-with']);
    const origin = req.headers.origin;
    const expectedHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    let originOk = false;
    if (typeof origin === 'string' && expectedHost) {
      try {
        originOk = new URL(origin).host === expectedHost;
      } catch {
        originOk = false;
      }
    }
    if (!hasCustomHeader && !originOk) {
      res.status(403).json({ error: 'Cross-origin request blocked' });
      return;
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  resolveSessionUser(req);
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  resolveSessionUser(req);
  if (!req.authUser || !isUserAdmin(req.authUser)) {
    res.status(403).json({ error: 'Moderator access required' });
    return;
  }
  next();
}

export function serializeUser(user: DbUser) {
  return {
    id: user.id,
    username: user.username,
    isAdmin: isUserAdmin(user),
    created: user.created,
  };
}

import crypto from 'node:crypto';
import { ensureSchema, getSql } from './db.js';

export const SESSION_COOKIE_PROD = '__Host-rac_session';
export const SESSION_COOKIE_DEV = 'rac_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const CSRF_HEADER_NAME = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'RAC-Studio';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const;

export interface AuthenticatedSession {
  tokenHash: string;
  memberName: string;
  createdAt: string;
  expiresAt: string;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  reason?: string;
}

export function isCloudConfigured(): boolean {
  return Boolean(
    (process.env.DATABASE_URL || process.env.POSTGRES_URL) &&
      process.env.CLUB_PASSCODE &&
      process.env.SESSION_SECRET
  );
}

function getSecrets(): { passcode: string; sessionSecret: string } {
  const passcode = process.env.CLUB_PASSCODE || '';
  const sessionSecret = process.env.SESSION_SECRET || '';
  if (!passcode || !sessionSecret) {
    throw new Error('Server authentication secrets are not configured.');
  }
  return { passcode, sessionSecret };
}

/**
 * Deterministic version fingerprint of the active Club Access Code.
 * Rotating CLUB_PASSCODE in Vercel immediately invalidates all old sessions.
 */
export function getPasscodeVersion(passcode?: string, secret?: string): string {
  const cfg = passcode !== undefined && secret !== undefined
    ? { passcode, sessionSecret: secret }
    : getSecrets();
  return crypto
    .createHmac('sha256', cfg.sessionSecret)
    .update(`passcode-version:v1:${cfg.passcode}`)
    .digest('hex')
    .slice(0, 24);
}

/**
 * Memory-hard (scrypt) + constant-time (timingSafeEqual) passcode verification.
 * Eliminates timing & length side-channels and slows brute-force attempts.
 */
export function verifyPasscodeConstantTime(
  candidate: string,
  expectedPasscode: string,
  secretSaltSource: string
): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 128) {
    // Still burn scrypt work on invalid lengths to avoid timing distinctions
    const dummySalt = crypto.createHash('sha256').update(`salt:${secretSaltSource}`).digest().subarray(0, 16);
    crypto.scryptSync('invalid-dummy-input', dummySalt, 64, SCRYPT_PARAMS);
    return false;
  }

  const salt = crypto.createHash('sha256').update(`scrypt-salt:v1:${secretSaltSource}`).digest().subarray(0, 16);
  const derivedCandidate = crypto.scryptSync(candidate.trim(), salt, 64, SCRYPT_PARAMS);
  const derivedExpected = crypto.scryptSync(expectedPasscode.trim(), salt, 64, SCRYPT_PARAMS);

  return crypto.timingSafeEqual(derivedCandidate, derivedExpected);
}

export function verifyClubPasscode(candidate: string): boolean {
  const { passcode, sessionSecret } = getSecrets();
  return verifyPasscodeConstantTime(candidate, passcode, sessionSecret);
}

/**
 * Privacy-preserving client IP hash using Vercel's trusted edge forwarding header
 * (cannot be spoofed by untrusted X-Forwarded-For values on Vercel).
 */
export function hashClientIp(request: Request): string {
  const { sessionSecret } = getSecrets();
  const vercelIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  const realIp = request.headers.get('x-real-ip')?.trim();
  const forwardedIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const rawIp = vercelIp || realIp || forwardedIp || 'unknown';
  return crypto.createHmac('sha256', sessionSecret).update(`ip:v1:${rawIp}`).digest('hex');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function sanitizeMemberName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\x00-\x1F\x7F<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 60) return null;
  return cleaned;
}

export function isValidResourceId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(id);
}

export function securityHeaders(extra?: Record<string, string>): Headers {
  const h = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...(extra ?? {}),
  });
  return h;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: securityHeaders(extraHeaders),
  });
}

function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return process.env.NODE_ENV === 'production';
  }
}

export function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookieHeader(request: Request, rawToken: string, maxAge = SESSION_TTL_SECONDS): string {
  const isHttps = isHttpsRequest(request);
  const name = isHttps ? SESSION_COOKIE_PROD : SESSION_COOKIE_DEV;
  const attrs = [
    `${name}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

export function buildClearSessionCookieHeader(request: Request): string {
  return buildSessionCookieHeader(request, '', 0);
}

/**
 * Strict Origin + custom-header CSRF defense for all mutating endpoints.
 */
export function verifyCsrfAndOrigin(request: Request): { ok: true } | { ok: false; error: string } {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  // 1. Custom header requirement (forces CORS preflight; blocks classic HTML form CSRF)
  const xrw = request.headers.get(CSRF_HEADER_NAME);
  if (xrw !== CSRF_HEADER_VALUE) {
    return { ok: false, error: 'Missing or invalid request security header.' };
  }

  // 2. Strict same-origin verification
  const expectedHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    (() => {
      try {
        return new URL(request.url).host;
      } catch {
        return '';
      }
    })()
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== expectedHost) {
        return { ok: false, error: 'Cross-origin request blocked.' };
      }
    } catch {
      return { ok: false, error: 'Invalid Origin header.' };
    }
  } else if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      if (refHost !== expectedHost) {
        return { ok: false, error: 'Cross-origin referer blocked.' };
      }
    } catch {
      return { ok: false, error: 'Invalid Referer header.' };
    }
  } else {
    return { ok: false, error: 'Missing Origin header.' };
  }

  return { ok: true };
}

/**
 * Safe JSON body reader enforcing Content-Type and maximum payload bytes (prevents payload DoS).
 */
export async function parseJsonBody<T = Record<string, unknown>>(
  request: Request,
  maxBytes = 2 * 1024 * 1024
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json.' };
  }

  const clHeader = request.headers.get('content-length');
  if (clHeader && Number(clHeader) > maxBytes) {
    return { ok: false, status: 413, error: 'Request payload too large.' };
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
    return { ok: false, status: 413, error: 'Request payload too large.' };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, status: 400, error: 'Invalid JSON object.' };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: 'Malformed JSON body.' };
  }
}

/**
 * Persistent Neon Postgres sliding-window rate limiter + escalating lockout + distributed burst guard.
 */
export async function checkAuthRateLimit(ipHash: string): Promise<RateLimitResult> {
  await ensureSchema();
  const sql = getSql();

  const rows = await sql`
    SELECT
      COUNT(*) FILTER (WHERE ip_hash = ${ipHash} AND success = FALSE AND created_at > NOW() - INTERVAL '15 minutes')::int AS ip_15m,
      COUNT(*) FILTER (WHERE ip_hash = ${ipHash} AND success = FALSE AND created_at > NOW() - INTERVAL '60 minutes')::int AS ip_60m,
      COUNT(*) FILTER (WHERE success = FALSE AND created_at > NOW() - INTERVAL '10 minutes')::int AS global_10m,
      EXTRACT(EPOCH FROM (MIN(created_at) FILTER (WHERE ip_hash = ${ipHash} AND success = FALSE AND created_at > NOW() - INTERVAL '15 minutes') + INTERVAL '15 minutes' - NOW()))::int AS retry_15m,
      EXTRACT(EPOCH FROM (MIN(created_at) FILTER (WHERE ip_hash = ${ipHash} AND success = FALSE AND created_at > NOW() - INTERVAL '60 minutes') + INTERVAL '60 minutes' - NOW()))::int AS retry_60m
    FROM auth_attempts
    WHERE created_at > NOW() - INTERVAL '60 minutes'
  `;

  const row = rows[0] as {
    ip_15m: number;
    ip_60m: number;
    global_10m: number;
    retry_15m: number | null;
    retry_60m: number | null;
  };

  if (row.ip_60m >= 10) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(60, row.retry_60m ?? 3600),
      reason: 'Too many failed sign-in attempts. Locked for up to 1 hour.',
    };
  }

  if (row.ip_15m >= 5) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(30, row.retry_15m ?? 900),
      reason: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
    };
  }

  if (row.global_10m >= 40) {
    return {
      allowed: false,
      retryAfterSeconds: 300,
      reason: 'Sign-in is temporarily throttled due to unusual activity. Please try again shortly.',
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordAuthAttempt(ipHash: string, success: boolean): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    INSERT INTO auth_attempts (ip_hash, success)
    VALUES (${ipHash}, ${success})
  `;
  // Opportunistic cleanup of old attempts & expired sessions
  if (Math.random() < 0.2) {
    await sql`DELETE FROM auth_attempts WHERE created_at < NOW() - INTERVAL '24 hours'`;
    await sql`DELETE FROM club_sessions WHERE expires_at < NOW() OR revoked_at < NOW() - INTERVAL '7 days'`;
  }
}

export async function createClubSession(
  memberName: string,
  ipHash: string
): Promise<{ rawToken: string; session: AuthenticatedSession }> {
  await ensureSchema();
  const sql = getSql();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const passcodeVersion = getPasscodeVersion();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

  await sql`
    INSERT INTO club_sessions (token_hash, member_name, passcode_version, ip_hash, expires_at)
    VALUES (${tokenHash}, ${memberName}, ${passcodeVersion}, ${ipHash}, ${expires.toISOString()})
  `;

  return {
    rawToken,
    session: {
      tokenHash,
      memberName,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    },
  };
}

export async function getAuthenticatedSession(request: Request): Promise<AuthenticatedSession | null> {
  if (!isCloudConfigured()) return null;
  const cookieHeader = request.headers.get('cookie');
  const rawToken =
    parseCookie(cookieHeader, SESSION_COOKIE_PROD) ||
    parseCookie(cookieHeader, SESSION_COOKIE_DEV);
  if (!rawToken || rawToken.length < 32 || rawToken.length > 128) return null;

  await ensureSchema();
  const sql = getSql();
  const tokenHash = hashSessionToken(rawToken);
  const expectedVersion = getPasscodeVersion();

  const rows = await sql`
    SELECT token_hash, member_name, passcode_version, created_at, expires_at, last_seen_at
    FROM club_sessions
    WHERE token_hash = ${tokenHash}
      AND revoked_at IS NULL
      AND expires_at > NOW()
    LIMIT 1
  `;

  if (rows.length === 0) return null;
  const row = rows[0] as {
    token_hash: string;
    member_name: string;
    passcode_version: string;
    created_at: string;
    expires_at: string;
    last_seen_at: string;
  };

  // Invalidate immediately if CLUB_PASSCODE was rotated
  const verA = Buffer.from(row.passcode_version);
  const verB = Buffer.from(expectedVersion);
  if (verA.length !== verB.length || !crypto.timingSafeEqual(verA, verB)) {
    return null;
  }

  // Throttled touch of last_seen_at (every 5 minutes)
  const lastSeenMs = new Date(row.last_seen_at).getTime();
  if (Date.now() - lastSeenMs > 5 * 60 * 1000) {
    await sql`UPDATE club_sessions SET last_seen_at = NOW() WHERE token_hash = ${tokenHash}`;
  }

  return {
    tokenHash: row.token_hash,
    memberName: row.member_name,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
  };
}

export async function revokeCurrentSession(request: Request): Promise<void> {
  const cookieHeader = request.headers.get('cookie');
  const rawToken =
    parseCookie(cookieHeader, SESSION_COOKIE_PROD) ||
    parseCookie(cookieHeader, SESSION_COOKIE_DEV);
  if (!rawToken) return;
  await ensureSchema();
  const sql = getSql();
  const tokenHash = hashSessionToken(rawToken);
  await sql`UPDATE club_sessions SET revoked_at = NOW() WHERE token_hash = ${tokenHash}`;
}

export async function revokeAllClubSessions(): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`UPDATE club_sessions SET revoked_at = NOW() WHERE revoked_at IS NULL`;
}

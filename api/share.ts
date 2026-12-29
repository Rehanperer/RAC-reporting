import crypto from 'node:crypto';
import type { ReportData, ShareLinkMeta } from '../shared/types.js';
import {
  isValidShareToken,
  projectReportForPublicPreview,
} from '../shared/shareSecurity.js';
import { ensureSchema, getSql } from './_lib/db.js';
import {
  getAuthenticatedSession,
  hashClientIp,
  isCloudConfigured,
  isValidResourceId,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from './_lib/security.js';

const SHARE_HEADERS: Record<string, string> = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};

const MAX_FAILED_SHARE_ATTEMPTS_15M = 15;
const ALLOWED_EXPIRY_DAYS = new Set([7, 30, 90, 365, 0]); // 0 = never expires

function getShareEncryptionKey(): Buffer {
  const secret = process.env.SESSION_SECRET || '';
  if (!secret) throw new Error('SESSION_SECRET is not configured.');
  return crypto.createHmac('sha256', secret).update('rac-share-token-aes-key:v1').digest();
}

export function hashShareToken(rawToken: string): string {
  const secret = process.env.SESSION_SECRET || 'local-fallback';
  return crypto.createHmac('sha256', secret).update(`share-token:v1:${rawToken}`).digest('hex');
}

export function encryptShareToken(rawToken: string): string {
  const key = getShareEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(rawToken, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

export function decryptShareToken(ciphertextB64: string): string | null {
  try {
    const buf = Buffer.from(ciphertextB64, 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getShareEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

async function checkShareRateLimit(ipHash: string): Promise<{ allowed: boolean; retryAfter: number }> {
  const sql = getSql();
  const rows = await sql`
    SELECT COUNT(*)::int AS cnt, MIN(created_at) AS oldest
    FROM share_access_attempts
    WHERE ip_hash = ${ipHash}
      AND success = FALSE
      AND created_at > NOW() - INTERVAL '15 minutes'
  `;
  const cnt = Number((rows[0] as Record<string, unknown> | undefined)?.cnt ?? 0);
  if (cnt >= MAX_FAILED_SHARE_ATTEMPTS_15M) {
    return { allowed: false, retryAfter: 300 };
  }
  return { allowed: true, retryAfter: 0 };
}

async function recordShareAttempt(ipHash: string, success: boolean): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO share_access_attempts (ip_hash, success, created_at)
    VALUES (${ipHash}, ${success}, NOW())
  `;
  if (Math.random() < 0.05) {
    await sql`
      DELETE FROM share_access_attempts
      WHERE created_at < NOW() - INTERVAL '24 hours'
    `;
  }
}

function hydrateShareMeta(row: Record<string, unknown>, includeToken: boolean): ShareLinkMeta {
  const token =
    includeToken && typeof row.token_ciphertext === 'string'
      ? decryptShareToken(row.token_ciphertext) ?? undefined
      : undefined;
  return {
    reportId: String(row.report_id),
    ...(token ? { token } : {}),
    hideFinance: Boolean(row.hide_finance),
    viewCount: Number(row.view_count ?? 0),
    createdBy: String(row.created_by ?? ''),
    createdAt: new Date(String(row.created_at)).toISOString(),
    expiresAt: row.expires_at ? new Date(String(row.expires_at)).toISOString() : null,
    lastAccessedAt: row.last_accessed_at ? new Date(String(row.last_accessed_at)).toISOString() : null,
  };
}

/**
 * GET /api/share
 *  1) ?token=<rawToken> (Public, rate-limited per IP):
 *     - If caller is logged in -> returns { mode: 'editor', authenticated: true, reportId }
 *     - If caller is a guest -> returns { mode: 'preview', authenticated: false, preview }
 *     - Invalid / expired / revoked -> generic 404 (prevents token state enumeration)
 *  2) ?reportId=<id> (Authenticated only):
 *     - Returns current active share link metadata + decrypted token for that report
 */
export async function GET(request: Request): Promise<Response> {
  try {
    if (!isCloudConfigured()) {
      return jsonResponse({ error: 'Shared cloud workspace is not configured.' }, 503, SHARE_HEADERS);
    }

    await ensureSchema();
    const sql = getSql();
    const url = new URL(request.url);
    const rawToken = url.searchParams.get('token');
    const reportIdParam = url.searchParams.get('reportId');

    // Mode 1: Resolve a public/member share token
    if (rawToken !== null) {
      const ipHash = hashClientIp(request);
      const rl = await checkShareRateLimit(ipHash);
      if (!rl.allowed) {
        return jsonResponse(
          { error: 'Too many requests. Please try again later.' },
          429,
          { ...SHARE_HEADERS, 'Retry-After': String(rl.retryAfter) }
        );
      }

      if (!isValidShareToken(rawToken)) {
        await recordShareAttempt(ipHash, false);
        return jsonResponse(
          { error: 'This share link is invalid, expired, or has been revoked.' },
          404,
          SHARE_HEADERS
        );
      }

      const tokenHash = hashShareToken(rawToken);
      const rows = await sql`
        SELECT
          s.id AS share_id,
          s.report_id,
          s.hide_finance,
          s.view_count,
          s.created_by,
          s.created_at,
          s.expires_at,
          s.last_accessed_at,
          r.data AS report_data,
          r.updated_at AS report_updated_at
        FROM report_share_links s
        INNER JOIN reports r ON r.id = s.report_id
        WHERE s.token_hash = ${tokenHash}
          AND s.revoked_at IS NULL
          AND (s.expires_at IS NULL OR s.expires_at > NOW())
        LIMIT 1
      `;

      if (rows.length === 0) {
        await recordShareAttempt(ipHash, false);
        return jsonResponse(
          { error: 'This share link is invalid, expired, or has been revoked.' },
          404,
          SHARE_HEADERS
        );
      }

      const row = rows[0] as Record<string, unknown>;
      const session = await getAuthenticatedSession(request);

      if (session) {
        // Logged-in club member: grant seamless redirect straight into the full editor!
        return jsonResponse(
          {
            authenticated: true,
            mode: 'editor',
            reportId: String(row.report_id),
            memberName: session.memberName,
            shareMeta: {
              hideFinance: Boolean(row.hide_finance),
              expiresAt: row.expires_at ? new Date(String(row.expires_at)).toISOString() : null,
            },
          },
          200,
          SHARE_HEADERS
        );
      }

      // Unauthenticated guest: increment view counter & return strictly projected read-only details
      await sql`
        UPDATE report_share_links
        SET view_count = view_count + 1, last_accessed_at = NOW()
        WHERE id = ${String(row.share_id)}
      `;

      const reportData: ReportData = {
        ...(row.report_data as ReportData),
        updatedAt: new Date(String(row.report_updated_at)).toISOString(),
      };
      const preview = projectReportForPublicPreview(reportData, Boolean(row.hide_finance));

      return jsonResponse(
        {
          authenticated: false,
          mode: 'preview',
          preview,
          shareMeta: {
            hideFinance: Boolean(row.hide_finance),
            expiresAt: row.expires_at ? new Date(String(row.expires_at)).toISOString() : null,
          },
        },
        200,
        SHARE_HEADERS
      );
    }

    // Mode 2: Authenticated lookup of active share link for a specific report
    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ error: 'Authentication required.' }, 401, SHARE_HEADERS);
    }

    if (!reportIdParam || !isValidResourceId(reportIdParam)) {
      return jsonResponse({ error: 'Invalid reportId.' }, 400, SHARE_HEADERS);
    }

    const rows = await sql`
      SELECT id, report_id, token_ciphertext, hide_finance, view_count, created_by, created_at, expires_at, last_accessed_at
      FROM report_share_links
      WHERE report_id = ${reportIdParam}
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      LIMIT 1
    `;

    if (rows.length === 0) {
      return jsonResponse({ share: null }, 200, SHARE_HEADERS);
    }

    return jsonResponse(
      { share: hydrateShareMeta(rows[0] as Record<string, unknown>, true) },
      200,
      SHARE_HEADERS
    );
  } catch (err) {
    console.error('[GET /api/share] error:', (err as Error).message);
    return jsonResponse({ error: 'Failed to load share link.' }, 500, SHARE_HEADERS);
  }
}

/**
 * POST /api/share (Authenticated + CSRF)
 * Creates, updates settings on, or rotates the active share link for a report.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403, SHARE_HEADERS);

    if (!isCloudConfigured()) {
      return jsonResponse({ error: 'Shared cloud workspace is not configured.' }, 503, SHARE_HEADERS);
    }
    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ error: 'Authentication required.' }, 401, SHARE_HEADERS);
    }

    const parsed = await parseJsonBody<{
      reportId?: string;
      hideFinance?: boolean;
      expiresInDays?: number;
      rotate?: boolean;
    }>(request, 16_384);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, SHARE_HEADERS);

    const reportId = parsed.data.reportId || '';
    if (!isValidResourceId(reportId)) {
      return jsonResponse({ error: 'Invalid reportId.' }, 400, SHARE_HEADERS);
    }

    const hideFinance = Boolean(parsed.data.hideFinance);
    const rawDays = typeof parsed.data.expiresInDays === 'number' ? parsed.data.expiresInDays : 30;
    const expiresInDays = ALLOWED_EXPIRY_DAYS.has(rawDays) ? rawDays : 30;
    const rotate = Boolean(parsed.data.rotate);

    await ensureSchema();
    const sql = getSql();

    // Ensure report actually exists in cloud before minting a link
    const repRows = await sql`
      SELECT id, title, project_name FROM reports WHERE id = ${reportId} LIMIT 1
    `;
    if (repRows.length === 0) {
      return jsonResponse(
        { error: 'Please wait a moment for the report to finish saving to the cloud before sharing.' },
        404,
        SHARE_HEADERS
      );
    }
    const repRec = repRows[0] as Record<string, unknown>;
    const reportTitle = String(repRec.project_name || repRec.title || 'Untitled Report').slice(0, 120);

    const expiresAtIso =
      expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString() : null;

    // If not rotating and an active link already exists, update its settings in place (keeps URL stable!)
    if (!rotate) {
      const existing = await sql`
        SELECT id, report_id, token_ciphertext, hide_finance, view_count, created_by, created_at, expires_at, last_accessed_at
        FROM report_share_links
        WHERE report_id = ${reportId}
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > NOW())
        ORDER BY created_at DESC
        LIMIT 1
      `;
      if (existing.length > 0) {
        const cur = existing[0] as Record<string, unknown>;
        const updated = await sql`
          UPDATE report_share_links
          SET hide_finance = ${hideFinance}, expires_at = ${expiresAtIso}
          WHERE id = ${String(cur.id)}
          RETURNING id, report_id, token_ciphertext, hide_finance, view_count, created_by, created_at, expires_at, last_accessed_at
        `;
        return jsonResponse(
          { share: hydrateShareMeta(updated[0] as Record<string, unknown>, true) },
          200,
          SHARE_HEADERS
        );
      }
    }

    // Revoke any prior active links for this report before minting a brand-new 256-bit token
    await sql`
      UPDATE report_share_links
      SET revoked_at = NOW()
      WHERE report_id = ${reportId} AND revoked_at IS NULL
    `;

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashShareToken(rawToken);
    const tokenCiphertext = encryptShareToken(rawToken);
    const shareId = `shr_${crypto.randomBytes(8).toString('hex')}`;

    const inserted = await sql`
      INSERT INTO report_share_links (
        id, report_id, token_hash, token_ciphertext, created_by, hide_finance, expires_at, created_at
      )
      VALUES (
        ${shareId}, ${reportId}, ${tokenHash}, ${tokenCiphertext}, ${session.memberName}, ${hideFinance}, ${expiresAtIso}, NOW()
      )
      RETURNING id, report_id, token_ciphertext, hide_finance, view_count, created_by, created_at, expires_at, last_accessed_at
    `;

    await sql`
      INSERT INTO workspace_activity (report_id, report_title, actor_name, action, summary)
      VALUES (
        ${reportId},
        ${reportTitle},
        ${session.memberName},
        ${rotate ? 'share_link_rotated' : 'share_link_created'},
        ${`${rotate ? 'Rotated' : 'Created'} share link (${hideFinance ? 'finance hidden' : 'full details'}, ${expiresInDays > 0 ? `${expiresInDays}d expiry` : 'no expiry'})`}
      )
    `;

    return jsonResponse(
      { share: hydrateShareMeta(inserted[0] as Record<string, unknown>, true) },
      201,
      SHARE_HEADERS
    );
  } catch (err) {
    console.error('[POST /api/share] error:', (err as Error).message);
    return jsonResponse({ error: 'Failed to create share link.' }, 500, SHARE_HEADERS);
  }
}

/**
 * DELETE /api/share?reportId=<id> (Authenticated + CSRF)
 * Immediately revokes all active share links for the report.
 */
export async function DELETE(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403, SHARE_HEADERS);

    if (!isCloudConfigured()) {
      return jsonResponse({ error: 'Shared cloud workspace is not configured.' }, 503, SHARE_HEADERS);
    }
    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ error: 'Authentication required.' }, 401, SHARE_HEADERS);
    }

    const url = new URL(request.url);
    const reportId = url.searchParams.get('reportId') || '';
    if (!isValidResourceId(reportId)) {
      return jsonResponse({ error: 'Invalid reportId.' }, 400, SHARE_HEADERS);
    }

    await ensureSchema();
    const sql = getSql();

    await sql`
      UPDATE report_share_links
      SET revoked_at = NOW()
      WHERE report_id = ${reportId} AND revoked_at IS NULL
    `;

    const repRows = await sql`
      SELECT title, project_name FROM reports WHERE id = ${reportId} LIMIT 1
    `;
    const repRec = repRows[0] as Record<string, unknown> | undefined;
    const reportTitle = String(repRec?.project_name || repRec?.title || 'Untitled Report').slice(0, 120);

    await sql`
      INSERT INTO workspace_activity (report_id, report_title, actor_name, action, summary)
      VALUES (
        ${reportId},
        ${reportTitle},
        ${session.memberName},
        'share_link_revoked',
        'Revoked public share link'
      )
    `;

    return jsonResponse({ ok: true }, 200, SHARE_HEADERS);
  } catch (err) {
    console.error('[DELETE /api/share] error:', (err as Error).message);
    return jsonResponse({ error: 'Failed to revoke share link.' }, 500, SHARE_HEADERS);
  }
}

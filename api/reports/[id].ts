import { del } from '@vercel/blob';
import { ensureSchema, getSql } from '../_lib/db.js';
import {
  getAuthenticatedSession,
  isValidResourceId,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';
import type { ReportData } from '../../shared/types.js';

function extractReportId(request: Request): string {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get('id');
  if (fromQuery) return fromQuery;
  const parts = url.pathname.split('/').filter(Boolean);
  return decodeURIComponent(parts[parts.length - 1] || '');
}

function hydrateReportRow(row: {
  id: string;
  data: ReportData;
  version: number;
  updated_by: string;
  created_at: string;
  updated_at: string;
}): ReportData {
  return {
    ...row.data,
    id: row.id,
    version: row.version,
    updatedBy: row.updated_by || undefined,
    createdAt: row.data.createdAt || new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function collectBlobUrls(report: ReportData): string[] {
  const urls = new Set<string>();
  const addIfBlob = (u?: string | null) => {
    if (typeof u === 'string' && u.includes('.blob.vercel-storage.com/')) {
      urls.add(u);
    }
  };
  for (const p of report.photos ?? []) addIfBlob(p.dataUrl);
  addIfBlob(report.design?.coverLogo?.replacementDataUrl);
  addIfBlob(report.design?.headerLogo?.replacementDataUrl);
  addIfBlob(report.design?.headerStars?.replacementDataUrl);
  for (const im of report.design?.addedImages ?? []) addIfBlob(im.dataUrl);
  return Array.from(urls);
}

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const id = extractReportId(request);
    if (!isValidResourceId(id)) return jsonResponse({ error: 'Invalid report ID.' }, 400);

    await ensureSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id, data, version, updated_by, created_at, updated_at
      FROM reports
      WHERE id = ${id}
      LIMIT 1
    `;
    if (rows.length === 0) return jsonResponse({ error: 'Report not found.' }, 404);

    return jsonResponse({ report: hydrateReportRow(rows[0] as never) });
  } catch (err) {
    console.error('[reports/[id] GET] error:', err);
    return jsonResponse({ error: 'Failed to load report.' }, 500);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const id = extractReportId(request);
    if (!isValidResourceId(id)) return jsonResponse({ error: 'Invalid report ID.' }, 400);

    const bodyRes = await parseJsonBody<{
      report?: ReportData;
      expectedVersion?: number;
      force?: boolean;
    }>(request, 2.5 * 1024 * 1024);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    const report = bodyRes.data.report;
    if (!report || typeof report !== 'object') {
      return jsonResponse({ error: 'Report payload is required.' }, 400);
    }

    await ensureSchema();
    const sql = getSql();
    const existing = await sql`
      SELECT id, data, version, updated_by, created_at, updated_at
      FROM reports
      WHERE id = ${id}
      LIMIT 1
    `;

    const nowIso = new Date().toISOString();
    const title = String(report.title || report.projectName || 'Untitled Report').slice(0, 200);
    const projectName = String(report.projectName || '').slice(0, 200);

    if (existing.length === 0) {
      const toStore: ReportData = {
        ...report,
        id,
        version: 1,
        updatedBy: session.memberName,
        createdAt: report.createdAt || nowIso,
        updatedAt: nowIso,
      };
      const inserted = await sql`
        INSERT INTO reports (id, title, project_name, data, version, updated_by, created_at, updated_at)
        VALUES (${id}, ${title}, ${projectName}, ${JSON.stringify(toStore)}::jsonb, 1, ${session.memberName}, ${toStore.createdAt}, ${nowIso})
        RETURNING id, data, version, updated_by, created_at, updated_at
      `;
      return jsonResponse({ report: hydrateReportRow(inserted[0] as never) }, 201);
    }

    const cur = existing[0] as {
      id: string;
      data: ReportData;
      version: number;
      updated_by: string;
      created_at: string;
      updated_at: string;
    };

    const expectedVersion = bodyRes.data.expectedVersion;
    const force = Boolean(bodyRes.data.force);
    if (!force && typeof expectedVersion === 'number' && cur.version !== expectedVersion) {
      return jsonResponse(
        {
          error: `This report was updated by ${cur.updated_by || 'another club member'}.`,
          conflict: true,
          latestReport: hydrateReportRow(cur),
        },
        409
      );
    }

    const nextVersion = cur.version + 1;
    const toStore: ReportData = {
      ...report,
      id,
      version: nextVersion,
      updatedBy: session.memberName,
      updatedAt: nowIso,
    };

    const updated = await sql`
      UPDATE reports
      SET title = ${title},
          project_name = ${projectName},
          data = ${JSON.stringify(toStore)}::jsonb,
          version = ${nextVersion},
          updated_by = ${session.memberName},
          updated_at = ${nowIso}
      WHERE id = ${id}
      RETURNING id, data, version, updated_by, created_at, updated_at
    `;

    return jsonResponse({ report: hydrateReportRow(updated[0] as never) });
  } catch (err) {
    console.error('[reports/[id] PUT] error:', err);
    return jsonResponse({ error: 'Failed to update report.' }, 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const id = extractReportId(request);
    if (!isValidResourceId(id)) return jsonResponse({ error: 'Invalid report ID.' }, 400);

    await ensureSchema();
    const sql = getSql();
    const deleted = await sql`
      DELETE FROM reports
      WHERE id = ${id}
      RETURNING data
    `;

    // Best-effort cleanup of blobs that belonged solely to this report (if no other report references them)
    if (deleted.length > 0 && process.env.BLOB_READ_WRITE_TOKEN) {
      const candidateUrls = collectBlobUrls((deleted[0] as { data: ReportData }).data);
      if (candidateUrls.length > 0) {
        try {
          const remaining = await sql`SELECT data FROM reports LIMIT 200`;
          const referencedElsewhere = new Set<string>();
          for (const r of remaining as Array<{ data: ReportData }>) {
            for (const u of collectBlobUrls(r.data)) referencedElsewhere.add(u);
          }
          const toDelete = candidateUrls.filter((u) => !referencedElsewhere.has(u));
          if (toDelete.length > 0) {
            await del(toDelete);
          }
        } catch (blobErr) {
          console.warn('[reports/[id] DELETE] blob cleanup skipped:', blobErr);
        }
      }
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error('[reports/[id] DELETE] error:', err);
    return jsonResponse({ error: 'Failed to delete report.' }, 500);
  }
}

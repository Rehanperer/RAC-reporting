import { ensureSchema, getSql } from '../_lib/db.js';
import {
  getAuthenticatedSession,
  isValidResourceId,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';
import type { ReportData } from '../../shared/types.js';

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

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ error: 'Unauthorized.' }, 401);
    }

    await ensureSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id, data, version, updated_by, created_at, updated_at
      FROM reports
      ORDER BY updated_at DESC
      LIMIT 200
    `;

    const reports = (rows as Array<{
      id: string;
      data: ReportData;
      version: number;
      updated_by: string;
      created_at: string;
      updated_at: string;
    }>).map(hydrateReportRow);

    return jsonResponse({ reports });
  } catch (err) {
    console.error('[reports GET] error:', err);
    return jsonResponse({ error: 'Failed to load club reports.' }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const bodyRes = await parseJsonBody<{
      report?: ReportData;
      expectedVersion?: number;
      force?: boolean;
    }>(request, 2.5 * 1024 * 1024);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    const report = bodyRes.data.report;
    if (!report || !isValidResourceId(report.id)) {
      return jsonResponse({ error: 'Valid report object with id is required.' }, 400);
    }

    await ensureSchema();
    const sql = getSql();
    const nowIso = new Date().toISOString();
    const title = String(report.title || report.projectName || 'Untitled Report').slice(0, 200);
    const projectName = String(report.projectName || '').slice(0, 200);

    const existing = await sql`
      SELECT id, data, version, updated_by, created_at, updated_at
      FROM reports
      WHERE id = ${report.id}
      LIMIT 1
    `;

    if (existing.length === 0) {
      const toStore: ReportData = {
        ...report,
        version: 1,
        updatedBy: session.memberName,
        createdAt: report.createdAt || nowIso,
        updatedAt: nowIso,
      };
      const inserted = await sql`
        INSERT INTO reports (id, title, project_name, data, version, updated_by, created_at, updated_at)
        VALUES (${report.id}, ${title}, ${projectName}, ${JSON.stringify(toStore)}::jsonb, 1, ${session.memberName}, ${toStore.createdAt}, ${nowIso})
        RETURNING id, data, version, updated_by, created_at, updated_at
      `;
      return jsonResponse(
        { report: hydrateReportRow(inserted[0] as never) },
        201
      );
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
      WHERE id = ${report.id}
      RETURNING id, data, version, updated_by, created_at, updated_at
    `;

    return jsonResponse({ report: hydrateReportRow(updated[0] as never) });
  } catch (err) {
    console.error('[reports POST] error:', err);
    return jsonResponse({ error: 'Failed to save report.' }, 500);
  }
}

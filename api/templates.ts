import { ensureSchema, getSql } from './_lib/db.js';
import {
  getAuthenticatedSession,
  isValidResourceId,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from './_lib/security.js';
import type { SavedTemplatePreset } from '../shared/types.js';

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    await ensureSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id, name, design, created_by, created_at
      FROM design_templates
      ORDER BY created_at DESC
      LIMIT 100
    `;

    const templates: SavedTemplatePreset[] = (rows as Array<{
      id: string;
      name: string;
      design: SavedTemplatePreset['design'];
      created_by: string;
      created_at: string;
    }>).map((r) => ({
      id: r.id,
      name: r.name,
      design: r.design,
      createdBy: r.created_by || undefined,
      createdAt: new Date(r.created_at).toISOString(),
    }));

    return jsonResponse({ templates });
  } catch (err) {
    console.error('[templates GET] error:', err);
    return jsonResponse({ error: 'Failed to load templates.' }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const bodyRes = await parseJsonBody<{ template?: SavedTemplatePreset }>(request, 1024 * 1024);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    const tpl = bodyRes.data.template;
    if (!tpl || !isValidResourceId(tpl.id) || typeof tpl.name !== 'string' || !tpl.name.trim()) {
      return jsonResponse({ error: 'Invalid template payload.' }, 400);
    }

    const name = tpl.name.trim().slice(0, 120);
    const createdAt = tpl.createdAt || new Date().toISOString();

    await ensureSchema();
    const sql = getSql();
    await sql`
      INSERT INTO design_templates (id, name, design, created_by, created_at)
      VALUES (${tpl.id}, ${name}, ${JSON.stringify(tpl.design)}::jsonb, ${session.memberName}, ${createdAt})
      ON CONFLICT (id)
      DO UPDATE SET
        name = EXCLUDED.name,
        design = EXCLUDED.design,
        created_by = EXCLUDED.created_by
    `;

    return jsonResponse(
      { template: { ...tpl, name, createdBy: session.memberName, createdAt } },
      201
    );
  } catch (err) {
    console.error('[templates POST] error:', err);
    return jsonResponse({ error: 'Failed to save template.' }, 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const id = new URL(request.url).searchParams.get('id');
    if (!isValidResourceId(id)) return jsonResponse({ error: 'Invalid template ID.' }, 400);

    await ensureSchema();
    const sql = getSql();
    await sql`DELETE FROM design_templates WHERE id = ${id}`;

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error('[templates DELETE] error:', err);
    return jsonResponse({ error: 'Failed to delete template.' }, 500);
  }
}

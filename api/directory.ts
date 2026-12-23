import { ensureSchema, getSql } from './_lib/db.js';
import {
  getAuthenticatedSession,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from './_lib/security.js';
import { createDefaultClubDirectory, type ClubDirectory } from '../shared/types.js';

const DIR_ROW_ID = 'shared_club_directory';

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    await ensureSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT data, updated_by, updated_at
      FROM club_directory
      WHERE id = ${DIR_ROW_ID}
      LIMIT 1
    `;

    if (rows.length === 0) {
      const def = createDefaultClubDirectory();
      return jsonResponse({ directory: def });
    }

    const row = rows[0] as { data: ClubDirectory; updated_by: string; updated_at: string };
    return jsonResponse({
      directory: {
        ...createDefaultClubDirectory(),
        ...row.data,
      },
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    });
  } catch (err) {
    console.error('[directory GET] error:', err);
    return jsonResponse({ error: 'Failed to load Club Directory.' }, 500);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const bodyRes = await parseJsonBody<{ directory?: ClubDirectory }>(request, 512 * 1024);
    if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status);

    const dir = bodyRes.data.directory;
    if (!dir || !Array.isArray(dir.members) || !Array.isArray(dir.rotaractClubs) || !Array.isArray(dir.partners)) {
      return jsonResponse({ error: 'Invalid Club Directory payload.' }, 400);
    }

    const sanitized: ClubDirectory = {
      members: dir.members.slice(0, 500),
      rotaractClubs: dir.rotaractClubs.slice(0, 300),
      partners: dir.partners.slice(0, 500),
      ignoredKeys: (dir.ignoredKeys ?? []).slice(0, 500),
    };

    await ensureSchema();
    const sql = getSql();
    const nowIso = new Date().toISOString();

    await sql`
      INSERT INTO club_directory (id, data, updated_by, updated_at)
      VALUES (${DIR_ROW_ID}, ${JSON.stringify(sanitized)}::jsonb, ${session.memberName}, ${nowIso})
      ON CONFLICT (id)
      DO UPDATE SET
        data = EXCLUDED.data,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at
    `;

    return jsonResponse({ directory: sanitized, updatedBy: session.memberName, updatedAt: nowIso });
  } catch (err) {
    console.error('[directory PUT] error:', err);
    return jsonResponse({ error: 'Failed to save Club Directory.' }, 500);
  }
}

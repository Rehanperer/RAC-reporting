import type {
  ActivityLogEntry,
  CollaboratorPresence,
  LocalCursorPayload,
  LockableSectionKey,
  ReportCommentReply,
  ReportCommentThread,
  ReportData,
  ReportSnapshotMeta,
  ReportSnapshotTrigger,
} from '../../shared/types.js';
import { ensureSchema, getSql } from '../_lib/db.js';
import {
  getAuthenticatedSession,
  isCloudConfigured,
  isValidResourceId,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';

const MAX_SNAPSHOTS_PER_REPORT = 25;

function cleanShortText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanCommentBody(val: unknown, maxLen = 1500): string {
  return String(val ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanMentions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = cleanShortText(item, 60);
    if (cleaned && !out.includes(cleaned)) out.push(cleaned);
    if (out.length >= 12) break;
  }
  return out;
}

function hydrateCommentRow(rec: Record<string, unknown>): ReportCommentThread {
  return {
    id: String(rec.id),
    reportId: String(rec.report_id),
    sectionKey: String(rec.section_key || 'cover') as LockableSectionKey,
    fieldLabel: String(rec.field_label ?? ''),
    authorName: String(rec.author_name ?? ''),
    body: String(rec.body ?? ''),
    mentions: Array.isArray(rec.mentions) ? rec.mentions.map(String) : [],
    resolved: Boolean(rec.resolved),
    resolvedBy: rec.resolved_by ? String(rec.resolved_by) : null,
    resolvedAt: rec.resolved_at ? new Date(String(rec.resolved_at)).toISOString() : null,
    replies: Array.isArray(rec.replies) ? (rec.replies as ReportCommentReply[]) : [],
    createdAt: new Date(String(rec.created_at)).toISOString(),
    updatedAt: new Date(String(rec.updated_at)).toISOString(),
  };
}

/**
 * GET /api/workspace/collab
 *  - ?resource=snapshots&reportId=<id> -> lists snapshot metadata (no heavy JSONB payload)
 *  - ?resource=snapshots&reportId=<id>&snapshotId=<sid> -> returns full snapshot with data for diff/restore
 *  - ?resource=activity[&reportId=<id>][&limit=60] -> lists workspace or per-report activity timeline
 */
export async function GET(request: Request): Promise<Response> {
  try {
    if (!isCloudConfigured()) {
      return jsonResponse({ error: 'Shared cloud workspace is not configured.' }, 503);
    }
    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ error: 'Authentication required.' }, 401);
    }

    await ensureSchema();
    const sql = getSql();
    const url = new URL(request.url);
    const resource = url.searchParams.get('resource') || 'activity';

    if (resource === 'snapshots') {
      const reportId = url.searchParams.get('reportId') || '';
      if (!isValidResourceId(reportId)) {
        return jsonResponse({ error: 'Invalid reportId.' }, 400);
      }

      const snapshotId = url.searchParams.get('snapshotId') || '';
      if (snapshotId) {
        if (!isValidResourceId(snapshotId)) {
          return jsonResponse({ error: 'Invalid snapshotId.' }, 400);
        }
        const rows = await sql`
          SELECT id, report_id, version, label, trigger_type, created_by, data, created_at
          FROM report_snapshots
          WHERE id = ${snapshotId} AND report_id = ${reportId}
          LIMIT 1
        `;
        if (rows.length === 0) {
          return jsonResponse({ error: 'Snapshot not found.' }, 404);
        }
        const r = rows[0] as Record<string, unknown>;
        return jsonResponse({
          snapshot: {
            id: String(r.id),
            reportId: String(r.report_id),
            version: Number(r.version ?? 1),
            label: String(r.label ?? ''),
            triggerType: String(r.trigger_type ?? 'manual') as ReportSnapshotTrigger,
            createdBy: String(r.created_by ?? ''),
            createdAt: new Date(String(r.created_at)).toISOString(),
            data: r.data as ReportData,
          },
        });
      }

      const rows = await sql`
        SELECT id, report_id, version, label, trigger_type, created_by, created_at
        FROM report_snapshots
        WHERE report_id = ${reportId}
        ORDER BY created_at DESC
        LIMIT ${MAX_SNAPSHOTS_PER_REPORT}
      `;

      const snapshots: ReportSnapshotMeta[] = rows.map((r) => {
        const rec = r as Record<string, unknown>;
        return {
          id: String(rec.id),
          reportId: String(rec.report_id),
          version: Number(rec.version ?? 1),
          label: String(rec.label ?? ''),
          triggerType: String(rec.trigger_type ?? 'manual') as ReportSnapshotTrigger,
          createdBy: String(rec.created_by ?? ''),
          createdAt: new Date(String(rec.created_at)).toISOString(),
        };
      });

      return jsonResponse({ snapshots });
    }

    if (resource === 'activity') {
      const reportId = url.searchParams.get('reportId') || '';
      const rawLimit = Number(url.searchParams.get('limit') || '60');
      const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? rawLimit : 60));

      const rows =
        reportId && isValidResourceId(reportId)
          ? await sql`
              SELECT id, report_id, report_title, actor_name, action, summary, created_at
              FROM workspace_activity
              WHERE report_id = ${reportId}
              ORDER BY created_at DESC
              LIMIT ${limit}
            `
          : await sql`
              SELECT id, report_id, report_title, actor_name, action, summary, created_at
              FROM workspace_activity
              ORDER BY created_at DESC
              LIMIT ${limit}
            `;

      const activity: ActivityLogEntry[] = rows.map((r) => {
        const rec = r as Record<string, unknown>;
        return {
          id: String(rec.id),
          reportId: rec.report_id ? String(rec.report_id) : null,
          reportTitle: String(rec.report_title ?? ''),
          actorName: String(rec.actor_name ?? ''),
          action: String(rec.action ?? 'report_saved') as ActivityLogEntry['action'],
          summary: String(rec.summary ?? ''),
          createdAt: new Date(String(rec.created_at)).toISOString(),
        };
      });

      return jsonResponse({ activity });
    }

    if (resource === 'comments') {
      const reportId = url.searchParams.get('reportId') || '';
      if (!isValidResourceId(reportId)) {
        return jsonResponse({ error: 'Invalid reportId.' }, 400);
      }
      const rows = await sql`
        SELECT
          id, report_id, section_key, field_label, author_name, body,
          mentions, resolved, resolved_by, resolved_at, replies, created_at, updated_at
        FROM report_comments
        WHERE report_id = ${reportId}
        ORDER BY resolved ASC, created_at DESC
        LIMIT 200
      `;
      return jsonResponse({
        comments: rows.map((r) => hydrateCommentRow(r as Record<string, unknown>)),
      });
    }

    return jsonResponse({ error: 'Unknown resource.' }, 400);
  } catch (err) {
    console.error('[GET /api/workspace/collab] error:', (err as Error).message);
    return jsonResponse({ error: 'Failed to load workspace collaboration data.' }, 500);
  }
}

/**
 * POST /api/workspace/collab
 * Multiplexed authenticated endpoint for:
 *  - op: 'heartbeat' (presence upsert + returns active collaborators + latest report version)
 *  - op: 'leave' (removes session presence cleanly on unload)
 *  - op: 'create_snapshot' (persists report checkpoint + prunes beyond 25 + logs activity)
 *  - op: 'delete_snapshot' (deletes a checkpoint)
 *  - op: 'log_activity' (appends audit trail entry)
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    if (!isCloudConfigured()) {
      return jsonResponse({ error: 'Shared cloud workspace is not configured.' }, 503);
    }
    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ error: 'Authentication required.' }, 401);
    }

    const parsed = await parseJsonBody<{
      op?: string;
      reportId?: string;
      reportTitle?: string;
      activeSection?: string;
      tabId?: string;
      cursor?: LocalCursorPayload | null;
      snapshotId?: string;
      label?: string;
      triggerType?: ReportSnapshotTrigger;
      data?: ReportData;
      action?: ActivityLogEntry['action'];
      summary?: string;
      commentId?: string;
      sectionKey?: LockableSectionKey;
      fieldLabel?: string;
      body?: string;
      mentions?: string[];
      resolved?: boolean;
    }>(request, 2_500_000);

    if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);

    await ensureSchema();
    const sql = getSql();
    const body = parsed.data;
    const op = body.op;

    // Bind per-tab ID to the authenticated server session hash so multiple tabs work cleanly without spoofing
    const cleanTabId = cleanShortText(body.tabId || '', 32).replace(/[^a-zA-Z0-9_-]/g, '');
    const presenceKey = cleanTabId ? `${session.tokenHash}:${cleanTabId}` : session.tokenHash;

    if (op === 'heartbeat') {
      const reportId = body.reportId || '';
      if (!isValidResourceId(reportId)) {
        return jsonResponse({ error: 'Invalid reportId.' }, 400);
      }
      const activeSection = cleanShortText(body.activeSection || 'cover', 32);

      // Parse & safely clamp optional normalized live cursor (0..1 within content canvas)
      const rawCursor = body.cursor;
      const hasValidCursor =
        rawCursor !== null &&
        rawCursor !== undefined &&
        typeof rawCursor.x === 'number' &&
        typeof rawCursor.y === 'number' &&
        Number.isFinite(rawCursor.x) &&
        Number.isFinite(rawCursor.y) &&
        (rawCursor.scope === 'editor' || rawCursor.scope === 'design');

      const cursorX = hasValidCursor ? Math.max(0, Math.min(1, Math.round(rawCursor.x * 10000) / 10000)) : null;
      const cursorY = hasValidCursor ? Math.max(0, Math.min(1, Math.round(rawCursor.y * 10000) / 10000)) : null;
      const cursorScope = hasValidCursor ? rawCursor.scope : null;
      const rawAnchor = hasValidCursor && typeof rawCursor.anchor === 'string'
        ? rawCursor.anchor.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 48)
        : '';
      const cursorAnchor = rawAnchor || null;
      const cursorClickTs =
        hasValidCursor && typeof rawCursor.clickTs === 'number' && Number.isFinite(rawCursor.clickTs)
          ? Math.floor(rawCursor.clickTs)
          : null;
      const cursorMoved = hasValidCursor && Boolean(rawCursor.moved);
      const cursorCleared = rawCursor === null;

      // Single atomic CTE roundtrip: cleans cross-report/stale rows, upserts presence + anchored cursor,
      // and returns all active collaborators in parallel with report version metadata (~3x lower latency).
      const [presenceRows, reportRows] = await Promise.all([
        sql`
          WITH cleaned AS (
            DELETE FROM report_presence
            WHERE (session_hash = ${presenceKey} AND report_id <> ${reportId})
               OR (session_hash <> ${presenceKey} AND updated_at < NOW() - INTERVAL '3 minutes')
          ),
          upserted AS (
            INSERT INTO report_presence (
              report_id,
              session_hash,
              member_name,
              active_section,
              cursor_x,
              cursor_y,
              cursor_scope,
              cursor_anchor,
              cursor_click_ts,
              cursor_moved_at,
              updated_at
            )
            VALUES (
              ${reportId},
              ${presenceKey},
              ${session.memberName},
              ${activeSection},
              ${cursorX},
              ${cursorY},
              ${cursorScope},
              ${cursorAnchor},
              ${cursorClickTs},
              ${hasValidCursor ? new Date().toISOString() : null},
              NOW()
            )
            ON CONFLICT (report_id, session_hash)
            DO UPDATE SET
              member_name = EXCLUDED.member_name,
              active_section = EXCLUDED.active_section,
              cursor_x = CASE
                WHEN ${cursorCleared} THEN NULL
                WHEN ${hasValidCursor} THEN EXCLUDED.cursor_x
                WHEN report_presence.active_section <> EXCLUDED.active_section THEN NULL
                ELSE report_presence.cursor_x
              END,
              cursor_y = CASE
                WHEN ${cursorCleared} THEN NULL
                WHEN ${hasValidCursor} THEN EXCLUDED.cursor_y
                WHEN report_presence.active_section <> EXCLUDED.active_section THEN NULL
                ELSE report_presence.cursor_y
              END,
              cursor_scope = CASE
                WHEN ${cursorCleared} THEN NULL
                WHEN ${hasValidCursor} THEN EXCLUDED.cursor_scope
                WHEN report_presence.active_section <> EXCLUDED.active_section THEN NULL
                ELSE report_presence.cursor_scope
              END,
              cursor_anchor = CASE
                WHEN ${cursorCleared} THEN NULL
                WHEN ${hasValidCursor} THEN EXCLUDED.cursor_anchor
                WHEN report_presence.active_section <> EXCLUDED.active_section THEN NULL
                ELSE report_presence.cursor_anchor
              END,
              cursor_click_ts = CASE
                WHEN ${cursorCleared} THEN NULL
                WHEN ${cursorClickTs !== null} THEN EXCLUDED.cursor_click_ts
                ELSE report_presence.cursor_click_ts
              END,
              cursor_moved_at = CASE
                WHEN ${cursorCleared} THEN NULL
                WHEN ${cursorMoved} THEN NOW()
                WHEN ${hasValidCursor} AND report_presence.cursor_moved_at IS NULL THEN NOW()
                ELSE report_presence.cursor_moved_at
              END,
              updated_at = NOW()
            RETURNING
              session_hash,
              member_name,
              active_section,
              cursor_x,
              cursor_y,
              cursor_scope,
              cursor_anchor,
              cursor_click_ts,
              cursor_moved_at,
              updated_at
          )
          SELECT
            session_hash,
            member_name,
            active_section,
            cursor_x,
            cursor_y,
            cursor_scope,
            cursor_anchor,
            cursor_click_ts,
            cursor_moved_at,
            updated_at
          FROM report_presence
          WHERE report_id = ${reportId}
            AND session_hash <> ${presenceKey}
            AND updated_at > NOW() - INTERVAL '45 seconds'
          UNION ALL
          SELECT
            session_hash,
            member_name,
            active_section,
            cursor_x,
            cursor_y,
            cursor_scope,
            cursor_anchor,
            cursor_click_ts,
            cursor_moved_at,
            updated_at
          FROM upserted
          ORDER BY updated_at DESC
        `,
        sql`
          SELECT version, updated_by, updated_at
          FROM reports
          WHERE id = ${reportId}
          LIMIT 1
        `,
      ]);

      const collaborators: CollaboratorPresence[] = presenceRows.map((r) => {
        const rec = r as Record<string, unknown>;
        const hash = String(rec.session_hash);
        const colonIdx = hash.indexOf(':');
        const safeSessionId =
          colonIdx > 0
            ? `${hash.slice(0, 8)}_${hash.slice(colonIdx + 1).slice(-10)}`
            : hash.slice(0, 12);
        const cx = rec.cursor_x !== null && rec.cursor_x !== undefined ? Number(rec.cursor_x) : null;
        const cy = rec.cursor_y !== null && rec.cursor_y !== undefined ? Number(rec.cursor_y) : null;
        const cScope =
          rec.cursor_scope === 'editor' || rec.cursor_scope === 'design' ? rec.cursor_scope : null;
        const cAnchor =
          typeof rec.cursor_anchor === 'string' && rec.cursor_anchor.length > 0
            ? rec.cursor_anchor
            : null;
        const cClick =
          rec.cursor_click_ts !== null && rec.cursor_click_ts !== undefined
            ? Number(rec.cursor_click_ts)
            : null;
        return {
          sessionId: safeSessionId,
          memberName: String(rec.member_name),
          activeSection: String(rec.active_section),
          updatedAt: new Date(String(rec.updated_at)).toISOString(),
          isSelf: hash === presenceKey,
          cursorX: cx !== null && Number.isFinite(cx) ? cx : null,
          cursorY: cy !== null && Number.isFinite(cy) ? cy : null,
          cursorScope: cScope,
          cursorAnchor: cAnchor,
          cursorClickTs: cClick !== null && Number.isFinite(cClick) ? cClick : null,
          cursorMovedAt: rec.cursor_moved_at ? new Date(String(rec.cursor_moved_at)).toISOString() : null,
        };
      });

      const repMeta = reportRows[0] as Record<string, unknown> | undefined;
      return jsonResponse({
        collaborators,
        latestVersion: repMeta ? Number(repMeta.version ?? 1) : null,
        latestUpdatedBy: repMeta ? String(repMeta.updated_by ?? '') : null,
        latestUpdatedAt: repMeta?.updated_at ? new Date(String(repMeta.updated_at)).toISOString() : null,
      });
    }

    if (op === 'leave') {
      await sql`
        DELETE FROM report_presence
        WHERE session_hash = ${presenceKey}
      `;
      return jsonResponse({ ok: true });
    }

    if (op === 'create_snapshot') {
      const reportId = body.reportId || body.data?.id || '';
      if (!isValidResourceId(reportId) || !body.data || typeof body.data !== 'object') {
        return jsonResponse({ error: 'Invalid snapshot payload.' }, 400);
      }

      const snapId =
        body.snapshotId && isValidResourceId(body.snapshotId)
          ? body.snapshotId
          : `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const label = cleanShortText(body.label || 'Manual Checkpoint', 100);
      const triggerType: ReportSnapshotTrigger = body.triggerType || 'manual';
      const version = Number(body.data.version ?? 1) || 1;
      const reportTitle = cleanShortText(body.data.projectName || body.data.title || 'Untitled Report', 120);

      const inserted = await sql`
        INSERT INTO report_snapshots (id, report_id, version, label, trigger_type, created_by, data, created_at)
        VALUES (${snapId}, ${reportId}, ${version}, ${label}, ${triggerType}, ${session.memberName}, ${JSON.stringify(body.data)}::jsonb, NOW())
        RETURNING id, report_id, version, label, trigger_type, created_by, created_at
      `;

      // Prune oldest snapshots beyond cap so Neon storage stays crisp
      await sql`
        DELETE FROM report_snapshots
        WHERE report_id = ${reportId}
          AND id NOT IN (
            SELECT id FROM report_snapshots
            WHERE report_id = ${reportId}
            ORDER BY created_at DESC
            LIMIT ${MAX_SNAPSHOTS_PER_REPORT}
          )
      `;

      if (triggerType === 'manual' || triggerType === 'before_restore') {
        await sql`
          INSERT INTO workspace_activity (report_id, report_title, actor_name, action, summary)
          VALUES (
            ${reportId},
            ${reportTitle},
            ${session.memberName},
            'snapshot_created',
            ${`Saved snapshot "${label}" (v${version})`}
          )
        `;
      }

      const rec = inserted[0] as Record<string, unknown>;
      return jsonResponse(
        {
          snapshot: {
            id: String(rec.id),
            reportId: String(rec.report_id),
            version: Number(rec.version ?? 1),
            label: String(rec.label ?? ''),
            triggerType: String(rec.trigger_type ?? 'manual') as ReportSnapshotTrigger,
            createdBy: String(rec.created_by ?? ''),
            createdAt: new Date(String(rec.created_at)).toISOString(),
          } satisfies ReportSnapshotMeta,
        },
        201
      );
    }

    if (op === 'delete_snapshot') {
      const reportId = body.reportId || '';
      const snapshotId = body.snapshotId || '';
      if (!isValidResourceId(reportId) || !isValidResourceId(snapshotId)) {
        return jsonResponse({ error: 'Invalid ID.' }, 400);
      }
      await sql`
        DELETE FROM report_snapshots
        WHERE id = ${snapshotId} AND report_id = ${reportId}
      `;
      return jsonResponse({ ok: true });
    }

    if (op === 'log_activity') {
      const reportId = body.reportId && isValidResourceId(body.reportId) ? body.reportId : null;
      const reportTitle = cleanShortText(body.reportTitle || '', 120);
      const action = cleanShortText(body.action || 'report_saved', 40);
      const summary = cleanShortText(body.summary || '', 260);

      await sql`
        INSERT INTO workspace_activity (report_id, report_title, actor_name, action, summary)
        VALUES (${reportId}, ${reportTitle}, ${session.memberName}, ${action}, ${summary})
      `;

      // Opportunistic cap at latest 500 activity entries
      if (Math.random() < 0.1) {
        await sql`
          DELETE FROM workspace_activity
          WHERE id NOT IN (
            SELECT id FROM workspace_activity
            ORDER BY created_at DESC
            LIMIT 500
          )
        `;
      }
      return jsonResponse({ ok: true }, 201);
    }

    if (op === 'create_comment') {
      const reportId = body.reportId || '';
      if (!isValidResourceId(reportId)) {
        return jsonResponse({ error: 'Invalid reportId.' }, 400);
      }
      const commentBody = cleanCommentBody(body.body, 1500);
      if (!commentBody) {
        return jsonResponse({ error: 'Comment text is required.' }, 400);
      }
      const commentId =
        body.commentId && isValidResourceId(body.commentId)
          ? body.commentId
          : `cmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const sectionKey = cleanShortText(body.sectionKey || 'cover', 32);
      const fieldLabel = cleanShortText(body.fieldLabel || '', 80);
      const mentions = cleanMentions(body.mentions);
      const reportTitle = cleanShortText(body.reportTitle || '', 120);

      const inserted = await sql`
        INSERT INTO report_comments (
          id, report_id, section_key, field_label, author_name, body, mentions,
          resolved, replies, created_at, updated_at
        )
        VALUES (
          ${commentId}, ${reportId}, ${sectionKey}, ${fieldLabel}, ${session.memberName},
          ${commentBody}, ${JSON.stringify(mentions)}::jsonb, FALSE, '[]'::jsonb, NOW(), NOW()
        )
        RETURNING
          id, report_id, section_key, field_label, author_name, body,
          mentions, resolved, resolved_by, resolved_at, replies, created_at, updated_at
      `;

      await sql`
        INSERT INTO workspace_activity (report_id, report_title, actor_name, action, summary)
        VALUES (
          ${reportId},
          ${reportTitle},
          ${session.memberName},
          'comment_added',
          ${`Commented on ${fieldLabel || sectionKey}: "${commentBody.slice(0, 90)}"`}
        )
      `;

      return jsonResponse(
        { comment: hydrateCommentRow(inserted[0] as Record<string, unknown>) },
        201
      );
    }

    if (op === 'reply_comment') {
      const reportId = body.reportId || '';
      const commentId = body.commentId || '';
      if (!isValidResourceId(reportId) || !isValidResourceId(commentId)) {
        return jsonResponse({ error: 'Invalid comment ID.' }, 400);
      }
      const replyBody = cleanCommentBody(body.body, 1500);
      if (!replyBody) {
        return jsonResponse({ error: 'Reply text is required.' }, 400);
      }
      const reply: ReportCommentReply = {
        id: `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        authorName: session.memberName,
        body: replyBody,
        mentions: cleanMentions(body.mentions),
        createdAt: new Date().toISOString(),
      };
      const updated = await sql`
        UPDATE report_comments
        SET
          replies = COALESCE(replies, '[]'::jsonb) || ${JSON.stringify([reply])}::jsonb,
          updated_at = NOW()
        WHERE id = ${commentId} AND report_id = ${reportId}
        RETURNING
          id, report_id, section_key, field_label, author_name, body,
          mentions, resolved, resolved_by, resolved_at, replies, created_at, updated_at
      `;
      if (updated.length === 0) {
        return jsonResponse({ error: 'Comment thread not found.' }, 404);
      }
      return jsonResponse({ comment: hydrateCommentRow(updated[0] as Record<string, unknown>) });
    }

    if (op === 'resolve_comment') {
      const reportId = body.reportId || '';
      const commentId = body.commentId || '';
      if (!isValidResourceId(reportId) || !isValidResourceId(commentId)) {
        return jsonResponse({ error: 'Invalid comment ID.' }, 400);
      }
      const resolved = Boolean(body.resolved);
      const reportTitle = cleanShortText(body.reportTitle || '', 120);
      const updated = await sql`
        UPDATE report_comments
        SET
          resolved = ${resolved},
          resolved_by = ${resolved ? session.memberName : null},
          resolved_at = ${resolved ? new Date().toISOString() : null},
          updated_at = NOW()
        WHERE id = ${commentId} AND report_id = ${reportId}
        RETURNING
          id, report_id, section_key, field_label, author_name, body,
          mentions, resolved, resolved_by, resolved_at, replies, created_at, updated_at
      `;
      if (updated.length === 0) {
        return jsonResponse({ error: 'Comment thread not found.' }, 404);
      }
      if (resolved) {
        await sql`
          INSERT INTO workspace_activity (report_id, report_title, actor_name, action, summary)
          VALUES (
            ${reportId},
            ${reportTitle},
            ${session.memberName},
            'comment_resolved',
            'Resolved a review comment thread'
          )
        `;
      }
      return jsonResponse({ comment: hydrateCommentRow(updated[0] as Record<string, unknown>) });
    }

    if (op === 'delete_comment') {
      const reportId = body.reportId || '';
      const commentId = body.commentId || '';
      if (!isValidResourceId(reportId) || !isValidResourceId(commentId)) {
        return jsonResponse({ error: 'Invalid comment ID.' }, 400);
      }
      await sql`
        DELETE FROM report_comments
        WHERE id = ${commentId} AND report_id = ${reportId}
      `;
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Unknown collaboration operation.' }, 400);
  } catch (err) {
    console.error('[POST /api/workspace/collab] error:', (err as Error).message);
    return jsonResponse({ error: 'Workspace collaboration request failed.' }, 500);
  }
}

import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

let _sql: NeonQueryFunction<false, false> | null = null;
let _schemaReady: Promise<void> | null = null;

/**
 * Lazy Neon Postgres client initializer (build-time safe when DATABASE_URL is absent).
 */
export function getSql(): NeonQueryFunction<false, false> {
  if (!_sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not configured.');
    }
    _sql = neon(url);
  }
  return _sql;
}

/**
 * Idempotently creates the Shared Club Workspace tables on first cold start.
 */
export function ensureSchema(): Promise<void> {
  if (!_schemaReady) {
    _schemaReady = (async () => {
      const sql = getSql();

      await sql`
        CREATE TABLE IF NOT EXISTS club_sessions (
          token_hash TEXT PRIMARY KEY,
          member_name TEXT NOT NULL,
          passcode_version TEXT NOT NULL,
          ip_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL,
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          revoked_at TIMESTAMPTZ
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS auth_attempts (
          id BIGSERIAL PRIMARY KEY,
          ip_hash TEXT NOT NULL,
          success BOOLEAN NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_auth_attempts_ip_time
        ON auth_attempts (ip_hash, created_at DESC)
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_auth_attempts_time
        ON auth_attempts (created_at DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS reports (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL DEFAULT '',
          project_name TEXT NOT NULL DEFAULT '',
          data JSONB NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          updated_by TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS club_directory (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_by TEXT NOT NULL DEFAULT '',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS design_templates (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          design JSONB NOT NULL,
          created_by TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS report_presence (
          report_id TEXT NOT NULL,
          session_hash TEXT NOT NULL,
          member_name TEXT NOT NULL,
          active_section TEXT NOT NULL DEFAULT 'cover',
          cursor_x DOUBLE PRECISION,
          cursor_y DOUBLE PRECISION,
          cursor_scope TEXT,
          cursor_anchor TEXT,
          cursor_click_ts BIGINT,
          cursor_moved_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (report_id, session_hash)
        )
      `;

      // Idempotent live-cursor column upgrades for existing Neon databases
      await sql`ALTER TABLE report_presence ADD COLUMN IF NOT EXISTS cursor_x DOUBLE PRECISION`;
      await sql`ALTER TABLE report_presence ADD COLUMN IF NOT EXISTS cursor_y DOUBLE PRECISION`;
      await sql`ALTER TABLE report_presence ADD COLUMN IF NOT EXISTS cursor_scope TEXT`;
      await sql`ALTER TABLE report_presence ADD COLUMN IF NOT EXISTS cursor_anchor TEXT`;
      await sql`ALTER TABLE report_presence ADD COLUMN IF NOT EXISTS cursor_click_ts BIGINT`;
      await sql`ALTER TABLE report_presence ADD COLUMN IF NOT EXISTS cursor_moved_at TIMESTAMPTZ`;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_report_presence_updated
        ON report_presence (updated_at DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS report_snapshots (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          label TEXT NOT NULL DEFAULT '',
          trigger_type TEXT NOT NULL DEFAULT 'manual',
          created_by TEXT NOT NULL DEFAULT '',
          data JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_report_snapshots_report_time
        ON report_snapshots (report_id, created_at DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS workspace_activity (
          id BIGSERIAL PRIMARY KEY,
          report_id TEXT,
          report_title TEXT NOT NULL DEFAULT '',
          actor_name TEXT NOT NULL,
          action TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_workspace_activity_time
        ON workspace_activity (created_at DESC)
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_workspace_activity_report_time
        ON workspace_activity (report_id, created_at DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS report_share_links (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          token_ciphertext TEXT NOT NULL,
          created_by TEXT NOT NULL,
          hide_finance BOOLEAN NOT NULL DEFAULT FALSE,
          view_count INTEGER NOT NULL DEFAULT 0,
          expires_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_accessed_at TIMESTAMPTZ
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_report_share_links_report
        ON report_share_links (report_id, revoked_at)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS share_access_attempts (
          id BIGSERIAL PRIMARY KEY,
          ip_hash TEXT NOT NULL,
          success BOOLEAN NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_share_attempts_ip_time
        ON share_access_attempts (ip_hash, created_at DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS report_comments (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          section_key TEXT NOT NULL,
          field_label TEXT NOT NULL DEFAULT '',
          author_name TEXT NOT NULL,
          body TEXT NOT NULL,
          mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
          resolved BOOLEAN NOT NULL DEFAULT FALSE,
          resolved_by TEXT,
          resolved_at TIMESTAMPTZ,
          replies JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_report_comments_report_time
        ON report_comments (report_id, created_at DESC)
      `;
    })().catch((err) => {
      _schemaReady = null;
      throw err;
    });
  }
  return _schemaReady;
}

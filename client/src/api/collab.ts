import type {
  ActivityLogEntry,
  CollaboratorPresence,
  LocalCursorPayload,
  ReportData,
  ReportSnapshotMeta,
  ReportSnapshotRecord,
  ReportSnapshotTrigger,
} from '../../../shared/types';
import {
  appendLocalActivity,
  deleteLocalSnapshot,
  getLocalSnapshot,
  listLocalActivity,
  listLocalSnapshots,
  saveLocalSnapshot,
} from '../state/db';
import { isCloudSyncEnabled } from './cloud';

const CSRF_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'RAC-Studio',
};

const TAB_ID_STORAGE_KEY = 'rac_presence_tab_id_v1';
let memoryTabId: string | null = null;

/**
 * Per-tab presence identifier stored in sessionStorage (isolated per browser tab)
 * so two tabs in the same browser can collaborate and display each other's cursors.
 */
export function getPresenceTabId(): string {
  if (memoryTabId) return memoryTabId;
  try {
    const existing = sessionStorage.getItem(TAB_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,32}$/.test(existing)) {
      memoryTabId = existing;
      return existing;
    }
    const created = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(TAB_ID_STORAGE_KEY, created);
    memoryTabId = created;
    return created;
  } catch {
    memoryTabId = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return memoryTabId;
  }
}

export interface PresencePulseResult {
  collaborators: CollaboratorPresence[];
  latestVersion: number | null;
  latestUpdatedBy: string | null;
  latestUpdatedAt: string | null;
}

export async function sendPresenceHeartbeat(
  reportId: string,
  activeSection: string,
  cursor?: LocalCursorPayload | null
): Promise<PresencePulseResult | null> {
  if (!isCloudSyncEnabled()) return null;
  try {
    const res = await fetch('/api/workspace/collab', {
      method: 'POST',
      credentials: 'same-origin',
      headers: CSRF_HEADERS,
      body: JSON.stringify({
        op: 'heartbeat',
        reportId,
        activeSection,
        tabId: getPresenceTabId(),
        ...(cursor !== undefined ? { cursor } : {}),
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as PresencePulseResult;
  } catch {
    return null;
  }
}

export function sendPresenceLeave(): void {
  if (!isCloudSyncEnabled()) return;
  try {
    void fetch('/api/workspace/collab', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: CSRF_HEADERS,
      body: JSON.stringify({ op: 'leave', tabId: getPresenceTabId() }),
    }).catch(() => {});
  } catch {
    // ignore unload errors
  }
}

export async function listReportSnapshots(reportId: string): Promise<ReportSnapshotMeta[]> {
  if (isCloudSyncEnabled()) {
    try {
      const res = await fetch(
        `/api/workspace/collab?resource=snapshots&reportId=${encodeURIComponent(reportId)}`,
        { credentials: 'same-origin' }
      );
      if (res.ok) {
        const data = (await res.json()) as { snapshots?: ReportSnapshotMeta[] };
        return data.snapshots ?? [];
      }
    } catch {
      // fall through cleanly to local IDB snapshots
    }
  }
  const local = await listLocalSnapshots(reportId);
  return local.map(({ data: _d, ...meta }) => meta);
}

export async function fetchReportSnapshotFull(
  reportId: string,
  snapshotId: string
): Promise<ReportSnapshotRecord | null> {
  if (isCloudSyncEnabled()) {
    try {
      const res = await fetch(
        `/api/workspace/collab?resource=snapshots&reportId=${encodeURIComponent(reportId)}&snapshotId=${encodeURIComponent(snapshotId)}`,
        { credentials: 'same-origin' }
      );
      if (res.ok) {
        const data = (await res.json()) as { snapshot?: ReportSnapshotRecord };
        if (data.snapshot) return data.snapshot;
      }
    } catch {
      // fall back to local IDB
    }
  }
  return getLocalSnapshot(snapshotId);
}

export async function createReportSnapshot(params: {
  report: ReportData;
  label: string;
  triggerType: ReportSnapshotTrigger;
  actorName: string;
}): Promise<ReportSnapshotMeta> {
  const snapId = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  const localRecord: ReportSnapshotRecord = {
    id: snapId,
    reportId: params.report.id,
    version: params.report.version ?? 1,
    label: params.label,
    triggerType: params.triggerType,
    createdBy: params.actorName || 'Member',
    createdAt: now,
    data: structuredClone(params.report),
  };

  // Always save locally as a fast offline safety net
  await saveLocalSnapshot(localRecord).catch(() => {});
  if (params.triggerType === 'manual' || params.triggerType === 'before_restore') {
    await appendLocalActivity({
      id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      reportId: params.report.id,
      reportTitle: params.report.projectName || params.report.title || 'Untitled Report',
      actorName: params.actorName || 'Member',
      action: 'snapshot_created',
      summary: `Saved checkpoint "${params.label}" (v${localRecord.version})`,
      createdAt: now,
    }).catch(() => {});
  }

  if (isCloudSyncEnabled()) {
    try {
      const res = await fetch('/api/workspace/collab', {
        method: 'POST',
        credentials: 'same-origin',
        headers: CSRF_HEADERS,
        body: JSON.stringify({
          op: 'create_snapshot',
          snapshotId: snapId,
          reportId: params.report.id,
          label: params.label,
          triggerType: params.triggerType,
          data: params.report,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { snapshot?: ReportSnapshotMeta };
        if (data.snapshot) return data.snapshot;
      }
    } catch {
      // Keep local snapshot cleanly
    }
  }

  const { data: _d, ...meta } = localRecord;
  return meta;
}

export async function removeReportSnapshot(reportId: string, snapshotId: string): Promise<void> {
  await deleteLocalSnapshot(snapshotId).catch(() => {});
  if (isCloudSyncEnabled()) {
    try {
      await fetch('/api/workspace/collab', {
        method: 'POST',
        credentials: 'same-origin',
        headers: CSRF_HEADERS,
        body: JSON.stringify({ op: 'delete_snapshot', reportId, snapshotId }),
      });
    } catch {
      // ignore
    }
  }
}

export async function listWorkspaceActivity(
  reportId?: string,
  limit = 60
): Promise<ActivityLogEntry[]> {
  if (isCloudSyncEnabled()) {
    try {
      const q = new URLSearchParams({ resource: 'activity', limit: String(limit) });
      if (reportId) q.set('reportId', reportId);
      const res = await fetch(`/api/workspace/collab?${q.toString()}`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = (await res.json()) as { activity?: ActivityLogEntry[] };
        return data.activity ?? [];
      }
    } catch {
      // fallback to local IDB
    }
  }
  return listLocalActivity(reportId, limit);
}

export async function recordWorkspaceActivity(params: {
  reportId: string | null;
  reportTitle: string;
  actorName: string;
  action: ActivityLogEntry['action'];
  summary: string;
}): Promise<void> {
  const entry: ActivityLogEntry = {
    id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    reportId: params.reportId,
    reportTitle: params.reportTitle,
    actorName: params.actorName || 'Member',
    action: params.action,
    summary: params.summary,
    createdAt: new Date().toISOString(),
  };

  await appendLocalActivity(entry).catch(() => {});

  if (isCloudSyncEnabled()) {
    try {
      await fetch('/api/workspace/collab', {
        method: 'POST',
        credentials: 'same-origin',
        headers: CSRF_HEADERS,
        body: JSON.stringify({
          op: 'log_activity',
          reportId: params.reportId,
          reportTitle: params.reportTitle,
          action: params.action,
          summary: params.summary,
        }),
      });
    } catch {
      // ignore background telemetry failures
    }
  }
}

import {
  createDefaultClubDirectory,
  type ActivityLogEntry,
  type ClubDirectory,
  type ReportCommentThread,
  type ReportData,
  type ReportSnapshotRecord,
  type SavedTemplatePreset,
} from '../../../shared/types';

const DB_NAME = 'rotaract_project_reports_v1';
const DB_VERSION = 3;
const STORE_REPORTS = 'reports';
const STORE_TEMPLATES = 'templates';
const STORE_META = 'meta';
const STORE_SNAPSHOTS = 'snapshots';
const STORE_ACTIVITY = 'activity';
const STORE_COMMENTS = 'comments';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_REPORTS)) {
        db.createObjectStore(STORE_REPORTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
        db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ACTIVITY)) {
        db.createObjectStore(STORE_ACTIVITY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_COMMENTS)) {
        db.createObjectStore(STORE_COMMENTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listReports(): Promise<ReportData[]> {
  const all = await runTx<ReportData[]>(STORE_REPORTS, 'readonly', (s) => s.getAll());
  return all.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export async function saveReport(report: ReportData): Promise<void> {
  await runTx(STORE_REPORTS, 'readwrite', (s) => s.put(report));
}

export async function saveReportsBatch(reports: ReportData[]): Promise<void> {
  if (reports.length === 0) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_REPORTS, 'readwrite');
    const store = tx.objectStore(STORE_REPORTS);
    for (const r of reports) {
      store.put(r);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteReport(id: string): Promise<void> {
  await runTx(STORE_REPORTS, 'readwrite', (s) => s.delete(id));
}

export async function listTemplatePresets(): Promise<SavedTemplatePreset[]> {
  const all = await runTx<SavedTemplatePreset[]>(STORE_TEMPLATES, 'readonly', (s) => s.getAll());
  return all.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function saveTemplatePreset(preset: SavedTemplatePreset): Promise<void> {
  await runTx(STORE_TEMPLATES, 'readwrite', (s) => s.put(preset));
}

export async function deleteTemplatePreset(id: string): Promise<void> {
  await runTx(STORE_TEMPLATES, 'readwrite', (s) => s.delete(id));
}

export async function getMeta<T = string>(key: string): Promise<T | null> {
  const rec = await runTx<{ key: string; value: T } | undefined>(STORE_META, 'readonly', (s) => s.get(key));
  return rec ? rec.value : null;
}

export async function setMeta<T = string>(key: string, value: T): Promise<void> {
  await runTx(STORE_META, 'readwrite', (s) => s.put({ key, value }));
}

export async function loadClubDirectory(): Promise<ClubDirectory> {
  const saved = await getMeta<ClubDirectory>('clubDirectory');
  if (!saved) return createDefaultClubDirectory();
  return {
    members: Array.isArray(saved.members) ? saved.members : [],
    rotaractClubs:
      Array.isArray(saved.rotaractClubs) && saved.rotaractClubs.length > 0
        ? saved.rotaractClubs
        : ['Rotaract Club of Edith Cowan University'],
    partners: Array.isArray(saved.partners) ? saved.partners : [],
  };
}

export async function saveClubDirectory(directory: ClubDirectory): Promise<void> {
  await setMeta<ClubDirectory>('clubDirectory', directory);
}

// Local Version History (Snapshots) & Activity Log persistence for offline/local parity
export async function listLocalSnapshots(reportId: string): Promise<ReportSnapshotRecord[]> {
  const all = await runTx<ReportSnapshotRecord[]>(STORE_SNAPSHOTS, 'readonly', (s) => s.getAll());
  return all
    .filter((snap) => snap.reportId === reportId)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function getLocalSnapshot(snapshotId: string): Promise<ReportSnapshotRecord | null> {
  const rec = await runTx<ReportSnapshotRecord | undefined>(STORE_SNAPSHOTS, 'readonly', (s) =>
    s.get(snapshotId)
  );
  return rec ?? null;
}

export async function saveLocalSnapshot(snap: ReportSnapshotRecord): Promise<void> {
  await runTx(STORE_SNAPSHOTS, 'readwrite', (s) => s.put(snap));
  // Keep latest 25 per report cleanly
  const all = await listLocalSnapshots(snap.reportId);
  if (all.length > 25) {
    for (const stale of all.slice(25)) {
      await runTx(STORE_SNAPSHOTS, 'readwrite', (s) => s.delete(stale.id));
    }
  }
}

export async function deleteLocalSnapshot(snapshotId: string): Promise<void> {
  await runTx(STORE_SNAPSHOTS, 'readwrite', (s) => s.delete(snapshotId));
}

export async function listLocalActivity(reportId?: string, limit = 60): Promise<ActivityLogEntry[]> {
  const all = await runTx<ActivityLogEntry[]>(STORE_ACTIVITY, 'readonly', (s) => s.getAll());
  const filtered = reportId ? all.filter((a) => a.reportId === reportId) : all;
  return filtered
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);
}

export async function appendLocalActivity(entry: ActivityLogEntry): Promise<void> {
  await runTx(STORE_ACTIVITY, 'readwrite', (s) => s.put(entry));
  const all = await runTx<ActivityLogEntry[]>(STORE_ACTIVITY, 'readonly', (s) => s.getAll());
  if (all.length > 250) {
    const sorted = all.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    for (const stale of sorted.slice(250)) {
      await runTx(STORE_ACTIVITY, 'readwrite', (s) => s.delete(stale.id));
    }
  }
}

export async function listLocalComments(reportId: string): Promise<ReportCommentThread[]> {
  const all = await runTx<ReportCommentThread[]>(STORE_COMMENTS, 'readonly', (s) => s.getAll());
  return all
    .filter((c) => c.reportId === reportId)
    .sort((a, b) => Number(a.resolved) - Number(b.resolved) || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function saveLocalComment(comment: ReportCommentThread): Promise<void> {
  await runTx(STORE_COMMENTS, 'readwrite', (s) => s.put(comment));
}

export async function deleteLocalComment(commentId: string): Promise<void> {
  await runTx(STORE_COMMENTS, 'readwrite', (s) => s.delete(commentId));
}

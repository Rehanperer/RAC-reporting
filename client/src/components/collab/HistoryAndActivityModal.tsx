import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  History,
  Activity,
  X,
  BookmarkPlus,
  RotateCcw,
  Trash2,
  RefreshCw,
  Clock,
  CheckCircle2,
  Lock,
  Unlock,
  Sparkles,
  Download,
  FileSpreadsheet,
  FileEdit,
  FilePlus2,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import type {
  ActivityLogEntry,
  ReportData,
  ReportSnapshotMeta,
  ReportSnapshotRecord,
  ReportSnapshotTrigger,
} from '../../../../shared/types';
import { computeReportDiff, isFullReportLocked } from '../../../../shared/collab';
import {
  createReportSnapshot,
  fetchReportSnapshotFull,
  listReportSnapshots,
  listWorkspaceActivity,
  removeReportSnapshot,
} from '../../api/collab';

interface HistoryAndActivityModalProps {
  open: boolean;
  initialTab: 'history' | 'activity';
  report: ReportData;
  actorName: string;
  isCloudMode: boolean;
  onRestoreSnapshot: (snapshot: ReportSnapshotRecord) => Promise<void>;
  onSnapshotSaved?: (meta: ReportSnapshotMeta) => void;
  onClose: () => void;
}

const TRIGGER_BADGE: Record<ReportSnapshotTrigger, { label: string; cls: string }> = {
  manual: { label: 'Manual', cls: 'manual' },
  before_ai: { label: 'Before AI', cls: 'ai' },
  before_export: { label: 'Before Export', cls: 'export' },
  before_bulk_import: { label: 'Before Bulk Paste', cls: 'bulk' },
  before_restore: { label: 'Safety Backup', cls: 'restore' },
  auto: { label: 'Auto', cls: 'manual' },
};

function formatRelativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function getInitials(name: string): string {
  const parts = (name || 'M').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function actionBadgeMeta(action: ActivityLogEntry['action']): {
  label: string;
  icon: React.ReactNode;
  cls: string;
} {
  switch (action) {
    case 'section_locked':
      return { label: 'Section Locked', icon: <Lock size={11.5} />, cls: 'warn' };
    case 'section_unlocked':
      return { label: 'Section Unlocked', icon: <Unlock size={11.5} />, cls: 'ok' };
    case 'report_locked':
      return { label: 'Report Approved', icon: <ShieldCheck size={11.5} />, cls: 'warn' };
    case 'report_unlocked':
      return { label: 'Report Unlocked', icon: <Unlock size={11.5} />, cls: 'ok' };
    case 'ai_updated':
      return { label: 'AI Copilot', icon: <Sparkles size={11.5} />, cls: 'ai' };
    case 'bulk_imported':
      return { label: 'Bulk Paste', icon: <FileSpreadsheet size={11.5} />, cls: 'ok' };
    case 'report_exported':
      return { label: 'DOCX Export', icon: <Download size={11.5} />, cls: 'accent' };
    case 'snapshot_created':
      return { label: 'Checkpoint', icon: <BookmarkPlus size={11.5} />, cls: 'accent' };
    case 'snapshot_restored':
      return { label: 'Restored', icon: <RotateCcw size={11.5} />, cls: 'warn' };
    case 'report_created':
      return { label: 'Created', icon: <FilePlus2 size={11.5} />, cls: 'ok' };
    case 'report_imported':
      return { label: 'DOCX Import', icon: <FilePlus2 size={11.5} />, cls: 'accent' };
    case 'report_deleted':
      return { label: 'Deleted', icon: <Trash2 size={11.5} />, cls: 'danger' };
    case 'share_link_created':
      return { label: 'Share Link', icon: <ShieldCheck size={11.5} />, cls: 'ok' };
    case 'share_link_rotated':
      return { label: 'Link Rotated', icon: <RotateCcw size={11.5} />, cls: 'warn' };
    case 'share_link_revoked':
      return { label: 'Link Revoked', icon: <Lock size={11.5} />, cls: 'danger' };
    case 'comment_added':
      return { label: 'Comment', icon: <FileEdit size={11.5} />, cls: 'accent' };
    case 'comment_resolved':
      return { label: 'Resolved', icon: <ShieldCheck size={11.5} />, cls: 'ok' };
    default:
      return { label: 'Saved', icon: <FileEdit size={11.5} />, cls: 'accent' };
  }
}

export const HistoryAndActivityModal: React.FC<HistoryAndActivityModalProps> = ({
  open,
  initialTab,
  report,
  actorName,
  isCloudMode,
  onRestoreSnapshot,
  onSnapshotSaved,
  onClose,
}) => {
  const [tab, setTab] = useState<'history' | 'activity'>(initialTab);
  const [snapshots, setSnapshots] = useState<ReportSnapshotMeta[]>([]);
  const [loadingSnaps, setLoadingSnaps] = useState(false);
  const [selectedSnapId, setSelectedSnapId] = useState<string | null>(null);
  const [loadedSnap, setLoadedSnap] = useState<ReportSnapshotRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const [activityScope, setActivityScope] = useState<'report' | 'all'>('report');
  const [activity, setActivity] = useState<ActivityLogEntry[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const fullLock = isFullReportLocked(report);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  const refreshSnapshots = useCallback(async () => {
    setLoadingSnaps(true);
    try {
      const list = await listReportSnapshots(report.id);
      setSnapshots(list);
      if (list.length > 0 && !list.some((s) => s.id === selectedSnapId)) {
        setSelectedSnapId(list[0].id);
      } else if (list.length === 0) {
        setSelectedSnapId(null);
        setLoadedSnap(null);
      }
    } finally {
      setLoadingSnaps(false);
    }
  }, [report.id, selectedSnapId]);

  const refreshActivity = useCallback(async () => {
    setLoadingActivity(true);
    try {
      const rows = await listWorkspaceActivity(
        activityScope === 'report' ? report.id : undefined,
        80
      );
      setActivity(rows);
    } finally {
      setLoadingActivity(false);
    }
  }, [activityScope, report.id]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'history') {
      void refreshSnapshots();
    } else {
      void refreshActivity();
    }
  }, [open, tab, refreshSnapshots, refreshActivity]);

  useEffect(() => {
    if (!open || tab !== 'history' || !selectedSnapId) return;
    let cancelled = false;
    setLoadingDetail(true);
    fetchReportSnapshotFull(report.id, selectedSnapId)
      .then((rec) => {
        if (!cancelled) setLoadedSnap(rec);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, report.id, selectedSnapId]);

  const diffs = useMemo(() => {
    if (!loadedSnap) return [];
    return computeReportDiff(loadedSnap.data, report);
  }, [loadedSnap, report]);

  if (!open) return null;

  const handleSaveCheckpoint = async () => {
    setSavingCheckpoint(true);
    try {
      const label =
        checkpointLabel.trim() ||
        `Checkpoint (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
      const meta = await createReportSnapshot({
        report,
        label,
        triggerType: 'manual',
        actorName,
      });
      setCheckpointLabel('');
      onSnapshotSaved?.(meta);
      await refreshSnapshots();
      setSelectedSnapId(meta.id);
    } finally {
      setSavingCheckpoint(false);
    }
  };

  const handleRestore = async () => {
    if (!loadedSnap || fullLock) return;
    setRestoring(true);
    try {
      await onRestoreSnapshot(loadedSnap);
      await refreshSnapshots();
      onClose();
    } finally {
      setRestoring(false);
    }
  };

  const handleDeleteSnapshot = async (snapId: string) => {
    await removeReportSnapshot(report.id, snapId);
    if (selectedSnapId === snapId) {
      setSelectedSnapId(null);
      setLoadedSnap(null);
    }
    await refreshSnapshots();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal hist-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Version History and Activity Audit Trail"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header hist-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="hist-header-icon">
              {tab === 'history' ? <History size={18} /> : <Activity size={18} />}
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>
                {tab === 'history' ? 'Version History (Time Machine)' : 'Activity Audit Trail'}
              </h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {report.projectName || report.title || 'Untitled Report'} ·{' '}
                {isCloudMode ? 'Shared Club Cloud + Offline Backup' : 'Saved Locally'}
              </div>
            </div>
          </div>

          <div className="segmented" style={{ marginLeft: 'auto', marginRight: 8 }}>
            <button
              type="button"
              className={tab === 'history' ? 'active' : ''}
              onClick={() => setTab('history')}
            >
              <History size={13} /> Versions
            </button>
            <button
              type="button"
              className={tab === 'activity' ? 'active' : ''}
              onClick={() => setTab('activity')}
            >
              <Activity size={13} /> Activity Log
            </button>
          </div>

          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {tab === 'history' ? (
          <div className="hist-body">
            {/* Save Named Checkpoint Bar */}
            <div className="hist-checkpoint-bar">
              <input
                className="input"
                style={{ flex: 1 }}
                value={checkpointLabel}
                onChange={(e) => setCheckpointLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !savingCheckpoint) void handleSaveCheckpoint();
                }}
                placeholder='Name a checkpoint (e.g., "Before Treasurer Review", "Pre-Submission Draft")...'
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingCheckpoint}
                onClick={() => void handleSaveCheckpoint()}
              >
                <BookmarkPlus size={14} />
                <span>{savingCheckpoint ? 'Saving...' : 'Save Checkpoint'}</span>
              </button>
              <button
                type="button"
                className="btn btn-icon"
                title="Refresh snapshots"
                onClick={() => void refreshSnapshots()}
              >
                <RefreshCw size={14} className={loadingSnaps ? 'anim-spin' : ''} />
              </button>
            </div>

            {/* Split Snapshot List + Diff Inspector */}
            <div className="hist-split">
              <div className="hist-list-col">
                {loadingSnaps && snapshots.length === 0 ? (
                  <div className="hist-empty">Loading restore points...</div>
                ) : snapshots.length === 0 ? (
                  <div className="hist-empty">
                    <History size={22} style={{ opacity: 0.45, marginBottom: 6 }} />
                    <div style={{ fontWeight: 600, fontSize: 13 }}>No snapshots yet</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                      Save a checkpoint above — automatic safety points are also captured before AI edits,
                      bulk imports, and DOCX exports.
                    </div>
                  </div>
                ) : (
                  snapshots.map((snap) => {
                    const trig = TRIGGER_BADGE[snap.triggerType] || TRIGGER_BADGE.manual;
                    const active = snap.id === selectedSnapId;
                    return (
                      <div
                        key={snap.id}
                        className={`hist-snap-row${active ? ' active' : ''}`}
                        onClick={() => setSelectedSnapId(snap.id)}
                      >
                        <div className="hist-snap-top">
                          <span className="hist-snap-label">{snap.label}</span>
                          <span className={`hist-trig-badge ${trig.cls}`}>{trig.label}</span>
                        </div>
                        <div className="hist-snap-meta">
                          <span>
                            <Clock size={11} /> {formatRelativeTime(snap.createdAt)}
                          </span>
                          <span>by {snap.createdBy}</span>
                          <span>v{snap.version}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hist-diff-col">
                {!selectedSnapId ? (
                  <div className="hist-empty">Select a snapshot on the left to inspect changes.</div>
                ) : loadingDetail ? (
                  <div className="hist-empty">Loading snapshot comparison...</div>
                ) : !loadedSnap ? (
                  <div className="hist-empty">Could not load snapshot payload.</div>
                ) : (
                  <>
                    <div className="hist-diff-header">
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{loadedSnap.label}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                          Saved {new Date(loadedSnap.createdAt).toLocaleString()} by {loadedSnap.createdBy} ·{' '}
                          {diffs.length === 0
                            ? 'Matches current live report'
                            : `${diffs.length} field${diffs.length === 1 ? '' : 's'} differ from current report`}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => void handleDeleteSnapshot(loadedSnap.id)}
                          title="Delete this snapshot"
                        >
                          <Trash2 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={restoring || Boolean(fullLock)}
                          onClick={() => void handleRestore()}
                          title={
                            fullLock
                              ? 'Unlock the approved report before restoring a previous version'
                              : 'Automatically saves a backup of your current report, then restores this version'
                          }
                        >
                          <RotateCcw size={13} />
                          <span>{restoring ? 'Restoring...' : 'Restore Version'}</span>
                        </button>
                      </div>
                    </div>

                    {fullLock && (
                      <div className="hist-lock-warn">
                        <Lock size={13.5} />
                        <span>
                          This report is Approved &amp; Locked by {fullLock.lockedBy}. Unlock it first to
                          restore an older snapshot.
                        </span>
                      </div>
                    )}

                    <div className="hist-diff-list">
                      {diffs.length === 0 ? (
                        <div className="hist-identical">
                          <CheckCircle2 size={18} style={{ color: 'var(--success)' }} />
                          <span>This snapshot is identical to your current live report.</span>
                        </div>
                      ) : (
                        diffs.map((d, i) => (
                          <div key={`${d.section}:${d.field}:${i}`} className="hist-diff-card">
                            <div className="hist-diff-card-head">
                              <span className="hist-diff-sec">{d.section}</span>
                              <strong>{d.field}</strong>
                            </div>
                            <div className="hist-diff-compare">
                              <div className="hist-diff-side before">
                                <span className="hist-side-tag">In Snapshot</span>
                                <div className="hist-side-val">{d.beforePreview}</div>
                              </div>
                              <ArrowRight size={14} className="hist-diff-arrow" />
                              <div className="hist-diff-side after">
                                <span className="hist-side-tag">Current Live</span>
                                <div className="hist-side-val">{d.afterPreview}</div>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="act-body">
            <div className="act-toolbar">
              <div className="segmented">
                <button
                  type="button"
                  className={activityScope === 'report' ? 'active' : ''}
                  onClick={() => setActivityScope('report')}
                >
                  This Report
                </button>
                <button
                  type="button"
                  className={activityScope === 'all' ? 'active' : ''}
                  onClick={() => setActivityScope('all')}
                >
                  All Club Activity
                </button>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginLeft: 'auto' }}
                onClick={() => void refreshActivity()}
              >
                <RefreshCw size={13} className={loadingActivity ? 'anim-spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="act-list">
              {loadingActivity && activity.length === 0 ? (
                <div className="hist-empty">Loading audit trail...</div>
              ) : activity.length === 0 ? (
                <div className="hist-empty">
                  <Activity size={22} style={{ opacity: 0.45, marginBottom: 6 }} />
                  <div style={{ fontWeight: 600, fontSize: 13 }}>No activity logged yet</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Section locks, approvals, AI edits, bulk imports, checkpoints, and DOCX exports
                    appear here automatically.
                  </div>
                </div>
              ) : (
                activity.map((entry) => {
                  const meta = actionBadgeMeta(entry.action);
                  return (
                    <div key={entry.id} className="act-row">
                      <div className="act-avatar" title={entry.actorName}>
                        {getInitials(entry.actorName)}
                      </div>
                      <div className="act-main">
                        <div className="act-top">
                          <strong>{entry.actorName}</strong>
                          <span className={`act-badge ${meta.cls}`}>
                            {meta.icon}
                            <span>{meta.label}</span>
                          </span>
                          {activityScope === 'all' && entry.reportTitle && (
                            <span className="act-report-pill">{entry.reportTitle}</span>
                          )}
                          <span className="act-time" title={new Date(entry.createdAt).toLocaleString()}>
                            {formatRelativeTime(entry.createdAt)}
                          </span>
                        </div>
                        <div className="act-summary">{entry.summary}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

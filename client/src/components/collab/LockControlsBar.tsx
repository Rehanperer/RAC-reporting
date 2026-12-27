import React, { useEffect, useState } from 'react';
import { Lock, Unlock, ShieldCheck, Check } from 'lucide-react';
import type { LockableSectionKey, SectionLockEntry } from '../../../../shared/types';
import { LOCKABLE_SECTION_LABELS } from '../../../../shared/collab';

const ROLE_PRESETS: Array<{ role: string; note: string }> = [
  { role: 'Treasurer', note: 'Figures & receipts verified' },
  { role: 'Secretary', note: 'Reviewed & approved for submission' },
  { role: 'Project Chair', note: 'Section finalized' },
  { role: 'President', note: 'Board sign-off complete' },
];

interface LockControlsBarProps {
  section: LockableSectionKey;
  lockInfo: { entry: SectionLockEntry; scope: 'report' | 'section' } | null;
  showFullReportControl?: boolean;
  onLockSection: (section: LockableSectionKey, role?: string, note?: string) => void;
  onUnlockSection: (section: LockableSectionKey) => void;
  onToggleReportLock?: (lock: boolean, role?: string, note?: string) => void;
}

export const LockControlsBar: React.FC<LockControlsBarProps> = ({
  section,
  lockInfo,
  showFullReportControl = false,
  onLockSection,
  onUnlockSection,
  onToggleReportLock,
}) => {
  const [pickerMode, setPickerMode] = useState<'section' | 'report' | null>(null);
  const [selectedRole, setSelectedRole] = useState(
    section === 'sec04' ? 'Treasurer' : 'Secretary'
  );
  const [customNote, setCustomNote] = useState(
    section === 'sec04' ? 'Figures & receipts verified' : 'Section finalized'
  );

  useEffect(() => {
    if (!pickerMode) return;
    const close = () => setPickerMode(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [pickerMode]);

  const secLabel = LOCKABLE_SECTION_LABELS[section] || section;

  const confirmLock = () => {
    if (pickerMode === 'report') {
      onToggleReportLock?.(true, selectedRole, customNote.trim() || undefined);
    } else if (pickerMode === 'section') {
      onLockSection(section, selectedRole, customNote.trim() || undefined);
    }
    setPickerMode(null);
  };

  if (lockInfo) {
    const isFull = lockInfo.scope === 'report';
    return (
      <div className={`lock-banner ${isFull ? 'full' : 'section'}`} data-tour="lock-controls">
        <div className="lock-banner-icon">
          {isFull ? <ShieldCheck size={15} /> : <Lock size={14} />}
        </div>
        <div className="lock-banner-text">
          <div className="lock-banner-title">
            {isFull ? 'Approved & Locked Report (Read-Only)' : `${secLabel} Locked (Read-Only)`}
            {lockInfo.entry.role && <span className="lock-role-chip">{lockInfo.entry.role}</span>}
          </div>
          <div className="lock-banner-meta">
            Locked by <strong>{lockInfo.entry.lockedBy}</strong>
            {lockInfo.entry.note ? ` · "${lockInfo.entry.note}"` : ''}
            {isFull ? ' · Preview, PDF & DOCX Export stay active.' : ''}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm lock-unlock-btn"
          onClick={() => {
            if (isFull) {
              onToggleReportLock?.(false);
            } else {
              onUnlockSection(section);
            }
          }}
        >
          <Unlock size={13} />
          <span>{isFull ? 'Unlock Report' : 'Unlock'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="lock-controls-row" data-tour="lock-controls" onClick={(e) => e.stopPropagation()}>
      <div style={{ position: 'relative', display: 'flex', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`lock-subtle-btn${pickerMode ? ' active' : ''}`}
          onClick={() => {
            if (pickerMode) {
              setPickerMode(null);
              return;
            }
            if (showFullReportControl && onToggleReportLock) {
              setSelectedRole('Secretary');
              setCustomNote('Approved & ready for District submission');
              setPickerMode('report');
            } else {
              setSelectedRole(section === 'sec04' ? 'Treasurer' : 'Project Chair');
              setCustomNote(section === 'sec04' ? 'Figures & receipts verified' : 'Section finalized');
              setPickerMode('section');
            }
          }}
          title={
            showFullReportControl
              ? 'Lock this section or Approve & Lock the entire report'
              : `Lock ${secLabel} so teammates or AI cannot overwrite verified entries`
          }
        >
          <Lock size={12} />
          <span>{section === 'sec04' ? 'Lock Finance' : 'Lock'}</span>
        </button>

        {pickerMode && (
          <div className="lock-popover">
            {showFullReportControl && onToggleReportLock && (
              <div className="segmented" style={{ width: '100%', marginBottom: 10 }}>
                <button
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={pickerMode === 'section' ? 'active' : ''}
                  onClick={() => {
                    setPickerMode('section');
                    setSelectedRole('Project Chair');
                    setCustomNote('Section finalized');
                  }}
                >
                  <Lock size={12} /> Lock Section
                </button>
                <button
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={pickerMode === 'report' ? 'active' : ''}
                  onClick={() => {
                    setPickerMode('report');
                    setSelectedRole('Secretary');
                    setCustomNote('Approved & ready for District submission');
                  }}
                >
                  <ShieldCheck size={12} /> Approve &amp; Lock Report
                </button>
              </div>
            )}
            <div className="lock-popover-title">
              {pickerMode === 'report' ? 'Approve & Lock Entire Report' : `Lock ${secLabel}`}
            </div>
            <div className="lock-preset-chips">
              {ROLE_PRESETS.map((p) => (
                <button
                  key={p.role}
                  type="button"
                  className={`lock-preset-chip${selectedRole === p.role ? ' active' : ''}`}
                  onClick={() => {
                    setSelectedRole(p.role);
                    setCustomNote(p.note);
                  }}
                >
                  {p.role}
                </button>
              ))}
            </div>
            <input
              className="input"
              style={{ marginTop: 8, fontSize: 12 }}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmLock();
              }}
              placeholder="Optional sign-off note..."
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-sm" onClick={() => setPickerMode(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={confirmLock}>
                <Check size={12.5} />
                <span>{pickerMode === 'report' ? 'Approve & Lock' : 'Lock Section'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

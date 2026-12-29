import React, { useEffect, useState } from 'react';
import { RefreshCw, Users, AlertTriangle, MousePointer2, Eye } from 'lucide-react';
import type { CollaboratorPresence, LockableSectionKey } from '../../../../shared/types';
import { LOCKABLE_SECTION_LABELS } from '../../../../shared/collab';
import { colorForCollaborator } from './LiveCursorsOverlay';

function initialsFor(name: string): string {
  const parts = (name || 'M').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function sectionLabel(sec: string): string {
  return LOCKABLE_SECTION_LABELS[sec as LockableSectionKey] || sec;
}

export const TopbarPresenceAvatars: React.FC<{
  collaborators: CollaboratorPresence[];
  align?: 'left' | 'right';
  showCursors?: boolean;
  onToggleCursors?: () => void;
  followingSessionId?: string | null;
  onToggleFollow?: (sessionId: string) => void;
}> = ({
  collaborators,
  align = 'right',
  showCursors = true,
  onToggleCursors,
  followingSessionId = null,
  onToggleFollow,
}) => {
  const [open, setOpen] = useState(false);
  const others = collaborators.filter((c) => !c.isSelf);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [open]);

  if (others.length === 0) return null;

  const visible = others.slice(0, 3);
  const overflow = others.length - visible.length;

  return (
    <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`presence-topbar-pill${followingSessionId ? ' following' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title={
          followingSessionId
            ? 'Following teammate spotlight — click to manage'
            : `${others.length} teammate${others.length === 1 ? '' : 's'} viewing this report right now`
        }
      >
        <div className="presence-avatar-stack">
          {visible.map((c) => (
            <span
              key={c.sessionId}
              className="presence-avatar"
              style={{ background: colorForCollaborator(c.memberName) }}
            >
              {initialsFor(c.memberName)}
            </span>
          ))}
          {overflow > 0 && <span className="presence-avatar overflow">+{overflow}</span>}
        </div>
        <span className="presence-live-dot" />
        <span className="presence-live-count">{others.length} live</span>
      </button>

      {open && (
        <div
          className={`member-menu-popover presence-popover${align === 'left' ? ' popover-left' : ''}`}
          style={{ zIndex: 96 }}
        >
          <div className="member-menu-header">
            <div style={{ fontWeight: 600, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={13} style={{ color: 'var(--success)' }} />
              <span>Teammates on This Report</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Live cursors &amp; section sync active
            </div>
          </div>
          {others.map((c) => {
            const isFollowing = followingSessionId === c.sessionId;
            return (
              <div key={c.sessionId} className={`presence-member-row${isFollowing ? ' following' : ''}`}>
                <span
                  className="presence-avatar"
                  style={{ background: colorForCollaborator(c.memberName), marginLeft: 0 }}
                >
                  {initialsFor(c.memberName)}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.memberName}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Editing: <strong>{sectionLabel(c.activeSection)}</strong>
                  </div>
                </div>
                {onToggleFollow ? (
                  <button
                    type="button"
                    className={`presence-follow-btn${isFollowing ? ' active' : ''}`}
                    onClick={() => {
                      onToggleFollow(c.sessionId);
                      setOpen(false);
                    }}
                    title={isFollowing ? 'Stop following this teammate' : `Follow ${c.memberName}'s active section`}
                  >
                    <Eye size={11.5} />
                    <span>{isFollowing ? 'Following' : 'Follow'}</span>
                  </button>
                ) : (
                  <span className="presence-live-dot" />
                )}
              </div>
            );
          })}
          {onToggleCursors && (
            <>
              <div className="menu-divider" />
              <button
                type="button"
                className="member-menu-item"
                onClick={onToggleCursors}
              >
                <MousePointer2
                  size={13.5}
                  style={{ color: showCursors ? 'var(--success)' : 'var(--text-muted)' }}
                />
                <span>
                  Live Cursors: <strong>{showCursors ? 'On' : 'Off'}</strong>
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const SectionPresenceBanner: React.FC<{
  collaborators: CollaboratorPresence[];
  activeSection: string;
  remoteUpdate: { version: number; updatedBy: string | null } | null;
  onPullLatest: () => void;
  refreshing: boolean;
}> = ({ collaborators, activeSection, remoteUpdate, onPullLatest, refreshing }) => {
  const sameSection = collaborators.filter((c) => !c.isSelf && c.activeSection === activeSection);
  if (sameSection.length === 0 && !remoteUpdate) return null;

  return (
    <div className="presence-banners-wrap">
      {remoteUpdate && (
        <div className="presence-banner update">
          <AlertTriangle size={14.5} style={{ flexShrink: 0 }} />
          <span>
            <strong>Newer cloud version (v{remoteUpdate.version})</strong> saved
            {remoteUpdate.updatedBy ? ` by ${remoteUpdate.updatedBy}` : ''}. Pull latest before saving
            to avoid overwriting their work.
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ marginLeft: 'auto', flexShrink: 0 }}
            disabled={refreshing}
            onClick={onPullLatest}
          >
            <RefreshCw size={12.5} className={refreshing ? 'anim-spin' : ''} />
            <span>Load Latest</span>
          </button>
        </div>
      )}

      {sameSection.length > 0 && (
        <div className="presence-banner collision">
          <div className="presence-avatar-stack">
            {sameSection.slice(0, 3).map((c) => (
              <span
                key={c.sessionId}
                className="presence-avatar"
                style={{ background: colorForCollaborator(c.memberName) }}
              >
                {initialsFor(c.memberName)}
              </span>
            ))}
          </div>
          <span>
            <strong>{sameSection.map((c) => c.memberName).join(', ')}</strong>{' '}
            {sameSection.length === 1 ? 'is' : 'are'} also editing{' '}
            <strong>{sectionLabel(activeSection)}</strong> right now — coordinate edits or lock once
            finalized.
          </span>
        </div>
      )}
    </div>
  );
};

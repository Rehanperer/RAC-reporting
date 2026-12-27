import React, { useEffect, useState } from 'react';
import type { CollaboratorPresence } from '../../../../shared/types';

const COLLAB_COLORS = ['#2563eb', '#8b5cf6', '#059669', '#ea580c', '#db2777', '#0891b2', '#ca8a04'];

export function colorForCollaborator(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return COLLAB_COLORS[hash % COLLAB_COLORS.length];
}

interface LiveCursorsOverlayProps {
  collaborators: CollaboratorPresence[];
  scope: 'editor' | 'design';
  activeSection: string;
  enabled: boolean;
  /** Optional scale compensation when parent uses CSS zoom (e.g. Design Mode) */
  counterScale?: number;
}

const IDLE_FADE_MS = 14_000;
const IDLE_HIDE_MS = 38_000;

export const LiveCursorsOverlay: React.FC<LiveCursorsOverlayProps> = ({
  collaborators,
  scope,
  activeSection,
  enabled,
  counterScale = 1,
}) => {
  const [, setTick] = useState(0);
  const now = Date.now();

  const activeCursors = enabled
    ? collaborators.filter((c) => {
        if (c.isSelf) return false;
        if (c.cursorScope !== scope) return false;
        if (scope === 'editor' && c.activeSection !== activeSection) return false;
        if (
          typeof c.cursorX !== 'number' ||
          typeof c.cursorY !== 'number' ||
          !Number.isFinite(c.cursorX) ||
          !Number.isFinite(c.cursorY)
        ) {
          return false;
        }
        const movedMs = c.cursorMovedAt ? new Date(c.cursorMovedAt).getTime() : new Date(c.updatedAt).getTime();
        if (Number.isFinite(movedMs) && now - movedMs > IDLE_HIDE_MS) return false;
        return true;
      })
    : [];

  // Re-evaluate idle fade/hide smoothly every 3s only when cursors are present
  useEffect(() => {
    if (!enabled || collaborators.length === 0) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 3000);
    return () => window.clearInterval(t);
  }, [enabled, collaborators.length]);

  if (activeCursors.length === 0) return null;

  const clampedScale = Math.max(0.85, Math.min(1.5, counterScale));

  return (
    <div className="live-cursors-layer" aria-hidden="true">
      {activeCursors.map((c) => {
        const color = colorForCollaborator(c.memberName);
        const movedMs = c.cursorMovedAt ? new Date(c.cursorMovedAt).getTime() : new Date(c.updatedAt).getTime();
        const isIdle = Number.isFinite(movedMs) && now - movedMs > IDLE_FADE_MS;
        const leftPct = Math.max(0.5, Math.min(99.5, (c.cursorX ?? 0) * 100));
        const topPct = Math.max(0.5, Math.min(99.5, (c.cursorY ?? 0) * 100));
        const recentClick =
          typeof c.cursorClickTs === 'number' && Math.abs(now - c.cursorClickTs) < 4000;

        return (
          <div
            key={c.sessionId}
            className={`live-cursor${isIdle ? ' idle' : ''}`}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              transform: clampedScale !== 1 ? `scale(${clampedScale})` : undefined,
            }}
          >
            {recentClick && (
              <span
                key={c.cursorClickTs}
                className="live-cursor-ripple"
                style={{ borderColor: color }}
              />
            )}
            <svg
              className="live-cursor-svg"
              width="20"
              height="22"
              viewBox="0 0 20 22"
              fill="none"
            >
              <path
                d="M2.2 1.8L17.6 10.6L10.4 12.1L6.7 19.2L2.2 1.8Z"
                fill={color}
                stroke="#ffffff"
                strokeWidth="1.65"
                strokeLinejoin="round"
              />
            </svg>
            <span className="live-cursor-tag" style={{ background: color }}>
              {c.memberName}
            </span>
          </div>
        );
      })}
    </div>
  );
};

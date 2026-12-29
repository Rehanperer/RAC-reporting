import React, { useEffect, useRef, useState } from 'react';
import type { CollaboratorPresence, LocalCursorPayload } from '../../../../shared/types';

const COLLAB_COLORS = ['#2563eb', '#8b5cf6', '#059669', '#ea580c', '#db2777', '#0891b2', '#ca8a04'];

export function colorForCollaborator(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return COLLAB_COLORS[hash % COLLAB_COLORS.length];
}

/**
 * Computes element-anchored normalized coordinates (0..1) so cursors point to the exact same
 * card, input, or US-Letter page across different screen widths, split panes, and zoom levels.
 */
export function computeAnchoredCursor(
  surface: HTMLElement,
  target: EventTarget | null,
  clientX: number,
  clientY: number,
  scope: 'editor' | 'design',
  clickTs?: number
): LocalCursorPayload | null {
  const surfaceRect = surface.getBoundingClientRect();
  if (surfaceRect.width < 10 || surfaceRect.height < 10) return null;

  const targetEl = target instanceof HTMLElement ? target : null;

  if (scope === 'design') {
    const pageEl = targetEl?.closest<HTMLElement>('[data-design-page]');
    if (pageEl && surface.contains(pageEl)) {
      const pageKey = pageEl.getAttribute('data-design-page');
      const pr = pageEl.getBoundingClientRect();
      if (pageKey && pr.width > 10 && pr.height > 10) {
        return {
          x: Math.max(0, Math.min(1, (clientX - pr.left) / pr.width)),
          y: Math.max(0, Math.min(1, (clientY - pr.top) / pr.height)),
          scope,
          anchor: `page:${pageKey}`,
          ...(clickTs !== undefined ? { clickTs } : {}),
          moved: true,
        };
      }
    }
  } else {
    // Editor mode: anchor to semantic sub-section or card so different pane widths never cause drift
    const subEl = targetEl?.closest<HTMLElement>('[data-sub-id]');
    if (subEl && surface.contains(subEl)) {
      const subId = subEl.getAttribute('data-sub-id');
      const sr = subEl.getBoundingClientRect();
      if (subId && sr.width > 10 && sr.height > 10) {
        return {
          x: Math.max(0, Math.min(1, (clientX - sr.left) / sr.width)),
          y: Math.max(0, Math.min(1, (clientY - sr.top) / sr.height)),
          scope,
          anchor: `sub:${subId}`,
          ...(clickTs !== undefined ? { clickTs } : {}),
          moved: true,
        };
      }
    }

    const cardEl = targetEl?.closest<HTMLElement>('.card');
    if (cardEl && surface.contains(cardEl)) {
      const cards = Array.from(surface.querySelectorAll<HTMLElement>('.card'));
      const idx = cards.indexOf(cardEl);
      const cr = cardEl.getBoundingClientRect();
      if (idx >= 0 && cr.width > 10 && cr.height > 10) {
        return {
          x: Math.max(0, Math.min(1, (clientX - cr.left) / cr.width)),
          y: Math.max(0, Math.min(1, (clientY - cr.top) / cr.height)),
          scope,
          anchor: `card:${idx}`,
          ...(clickTs !== undefined ? { clickTs } : {}),
          moved: true,
        };
      }
    }
  }

  return {
    x: Math.max(0, Math.min(1, (clientX - surfaceRect.left) / surfaceRect.width)),
    y: Math.max(0, Math.min(1, (clientY - surfaceRect.top) / surfaceRect.height)),
    scope,
    anchor: null,
    ...(clickTs !== undefined ? { clickTs } : {}),
    moved: true,
  };
}

function resolveAnchorPositionPct(
  surface: HTMLElement | null,
  cursorX: number,
  cursorY: number,
  anchor?: string | null
): { leftPct: number; topPct: number } {
  if (surface && anchor) {
    const surfaceRect = surface.getBoundingClientRect();
    if (surfaceRect.width > 10 && surfaceRect.height > 10) {
      let anchorEl: HTMLElement | null = null;
      if (anchor.startsWith('page:')) {
        const key = anchor.slice(5);
        anchorEl = surface.querySelector<HTMLElement>(`[data-design-page="${CSS.escape(key)}"]`);
      } else if (anchor.startsWith('sub:')) {
        const key = anchor.slice(4);
        anchorEl = surface.querySelector<HTMLElement>(`[data-sub-id="${CSS.escape(key)}"]`);
      } else if (anchor.startsWith('card:')) {
        const idx = Number(anchor.slice(5));
        if (Number.isInteger(idx) && idx >= 0) {
          const cards = surface.querySelectorAll<HTMLElement>('.card');
          anchorEl = (cards[idx] as HTMLElement | undefined) ?? null;
        }
      }

      if (anchorEl) {
        const ar = anchorEl.getBoundingClientRect();
        if (ar.width > 10 && ar.height > 10) {
          // Dividing visual-pixel delta by visual-pixel surface cancels out CSS zoom across all browsers
          const vx = ar.left - surfaceRect.left + cursorX * ar.width;
          const vy = ar.top - surfaceRect.top + cursorY * ar.height;
          return {
            leftPct: Math.max(0.4, Math.min(99.6, (vx / surfaceRect.width) * 100)),
            topPct: Math.max(0.4, Math.min(99.6, (vy / surfaceRect.height) * 100)),
          };
        }
      }
    }
  }

  return {
    leftPct: Math.max(0.4, Math.min(99.6, cursorX * 100)),
    topPct: Math.max(0.4, Math.min(99.6, cursorY * 100)),
  };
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
  const layerRef = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);
  // Clock-skew-proof click ripple tracking: triggers whenever a collaborator emits a NEW clickTs
  const seenClicksRef = useRef<Map<string, number>>(new Map());
  const [activeRipples, setActiveRipples] = useState<Record<string, number>>({});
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

  // Detect brand-new click timestamps regardless of device clock skew
  useEffect(() => {
    if (!enabled || collaborators.length === 0) return;
    const newlyTriggered: Array<[string, number]> = [];
    for (const c of collaborators) {
      if (c.isSelf || typeof c.cursorClickTs !== 'number') continue;
      const prev = seenClicksRef.current.get(c.sessionId);
      if (prev === undefined) {
        // Record initial click; only ripple if very fresh (< 4s)
        seenClicksRef.current.set(c.sessionId, c.cursorClickTs);
        if (Math.abs(Date.now() - c.cursorClickTs) < 4000) {
          newlyTriggered.push([c.sessionId, c.cursorClickTs]);
        }
      } else if (c.cursorClickTs !== prev) {
        seenClicksRef.current.set(c.sessionId, c.cursorClickTs);
        newlyTriggered.push([c.sessionId, c.cursorClickTs]);
      }
    }
    if (newlyTriggered.length > 0) {
      setActiveRipples((prev) => {
        const next = { ...prev };
        for (const [sid, ts] of newlyTriggered) next[sid] = ts;
        return next;
      });
      const timer = window.setTimeout(() => {
        setActiveRipples((prev) => {
          const next = { ...prev };
          for (const [sid, ts] of newlyTriggered) {
            if (next[sid] === ts) delete next[sid];
          }
          return next;
        });
      }, 850);
      return () => window.clearTimeout(timer);
    }
  }, [collaborators, enabled]);

  // Re-evaluate idle fade/hide smoothly every 3s & re-align anchors on resize
  useEffect(() => {
    if (!enabled || collaborators.length === 0) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 3000);
    const surface = layerRef.current?.parentElement;
    let ro: ResizeObserver | null = null;
    if (surface && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => setTick((n) => n + 1));
      ro.observe(surface);
    }
    return () => {
      window.clearInterval(t);
      ro?.disconnect();
    };
  }, [enabled, collaborators.length]);

  if (activeCursors.length === 0) {
    // Keep lightweight ref anchor mounted only when enabled so parentElement is immediately available
    return enabled ? <div ref={layerRef} className="live-cursors-layer" aria-hidden="true" /> : null;
  }

  const surface = layerRef.current?.parentElement ?? null;
  const clampedScale = Math.max(0.85, Math.min(1.5, counterScale));

  return (
    <div ref={layerRef} className="live-cursors-layer" aria-hidden="true">
      {activeCursors.map((c) => {
        const color = colorForCollaborator(c.memberName);
        const movedMs = c.cursorMovedAt ? new Date(c.cursorMovedAt).getTime() : new Date(c.updatedAt).getTime();
        const isIdle = Number.isFinite(movedMs) && now - movedMs > IDLE_FADE_MS;
        const { leftPct, topPct } = resolveAnchorPositionPct(
          surface,
          c.cursorX ?? 0,
          c.cursorY ?? 0,
          c.cursorAnchor
        );
        const rippleTs = activeRipples[c.sessionId];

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
            {rippleTs !== undefined && (
              <span
                key={rippleTs}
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

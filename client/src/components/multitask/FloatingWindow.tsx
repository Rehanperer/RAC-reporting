import React, { useEffect, useRef, useState } from 'react';
import {
  Minus,
  Maximize2,
  Minimize2,
  X,
  PanelLeft,
  PanelRight,
  PanelBottom,
  GripHorizontal,
} from 'lucide-react';
import {
  WINDOW_META,
  detectSnapZone,
  type DockSlot,
  type FloatingWindowState,
  type SnapZone,
} from './windowTypes';

interface FloatingWindowProps {
  win: FloatingWindowState;
  icon: React.ReactNode;
  subtitle?: string;
  workspaceRef: React.RefObject<HTMLDivElement | null>;
  isActive: boolean;
  onFocus: (id: string) => void;
  onUpdate: (id: string, patch: Partial<FloatingWindowState>) => void;
  onDock: (id: string, slot: DockSlot) => void;
  onSnapApply: (id: string, zone: SnapZone) => void;
  onSnapHover: (zone: SnapZone | null) => void;
  onToggleMaximize: (id: string) => void;
  onMinimize: (id: string) => void;
  onClose: (id: string) => void;
  children: React.ReactNode;
}

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const FloatingWindow: React.FC<FloatingWindowProps> = ({
  win,
  icon,
  subtitle,
  workspaceRef,
  isActive,
  onFocus,
  onUpdate,
  onDock,
  onSnapApply,
  onSnapHover,
  onToggleMaximize,
  onMinimize,
  onClose,
  children,
}) => {
  const dragZoneRef = useRef<SnapZone | null>(null);
  const meta = WINDOW_META[win.kind];
  const winRef = useRef<HTMLElement>(null);
  const prevMinimizedRef = useRef<boolean>(win.minimized);
  const [geniePhase, setGeniePhase] = useState<'idle' | 'minimizing' | 'restoring'>('idle');
  const [genieVector, setGenieVector] = useState<{ gx: number; gy: number }>({ gx: 0, gy: 220 });

  const computeDockDelta = () => {
    const winEl = winRef.current;
    const wsEl = workspaceRef.current;
    if (!winEl) return { gx: 0, gy: 240 };
    const wr = winEl.getBoundingClientRect();
    const dockEl = wsEl?.querySelector<HTMLElement>('.workspace-min-dock');
    const wsRect = wsEl?.getBoundingClientRect();
    const targetX = dockEl
      ? dockEl.getBoundingClientRect().left + dockEl.getBoundingClientRect().width / 2
      : wsRect
        ? wsRect.left + wsRect.width / 2
        : window.innerWidth / 2;
    const targetY = dockEl
      ? dockEl.getBoundingClientRect().top + dockEl.getBoundingClientRect().height / 2
      : wsRect
        ? wsRect.bottom - 26
        : window.innerHeight - 26;
    return {
      gx: Math.round(targetX - (wr.left + wr.width / 2)),
      gy: Math.round(targetY - wr.bottom),
    };
  };

  useEffect(() => {
    if (prevMinimizedRef.current && !win.minimized) {
      setGeniePhase('restoring');
    }
    prevMinimizedRef.current = win.minimized;
  }, [win.minimized]);

  const handleGenieMinimize = () => {
    if (geniePhase === 'minimizing') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onMinimize(win.id);
      return;
    }
    setGenieVector(computeDockDelta());
    setGeniePhase('minimizing');
  };

  const getBounds = () => {
    const el = workspaceRef.current;
    if (!el) return { width: window.innerWidth, height: window.innerHeight - 90, rect: new DOMRect(0, 88, window.innerWidth, window.innerHeight - 88) };
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height, rect };
  };

  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, select, input')) return;
    e.preventDefault();
    onFocus(win.id);

    const { width: wsW, height: wsH, rect } = getBounds();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let baseX = win.x;
    let baseY = win.y;
    let baseW = win.width;
    let baseH = win.height;

    // Pulling a maximized window restores it cleanly beneath the pointer
    if (win.maximized) {
      baseW = win.restoreBounds?.width ?? meta.defaultW;
      baseH = win.restoreBounds?.height ?? meta.defaultH;
      baseX = Math.max(8, Math.min(wsW - baseW - 8, startClientX - rect.left - baseW / 2));
      baseY = Math.max(8, startClientY - rect.top - 18);
      onUpdate(win.id, { maximized: false, x: baseX, y: baseY, width: baseW, height: baseH });
    }

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      const nextX = Math.max(6, Math.min(Math.max(6, wsW - baseW - 6), baseX + dx));
      const nextY = Math.max(6, Math.min(Math.max(6, wsH - 44), baseY + dy));
      onUpdate(win.id, { x: Math.round(nextX), y: Math.round(nextY) });

      const zone = detectSnapZone(ev.clientX, ev.clientY, rect, 'window');
      if (zone !== dragZoneRef.current) {
        dragZoneRef.current = zone;
        onSnapHover(zone);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const finalZone = dragZoneRef.current;
      dragZoneRef.current = null;
      onSnapHover(null);
      if (finalZone) {
        onSnapApply(win.id, finalZone);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (e: React.PointerEvent, dir: ResizeDir) => {
    e.preventDefault();
    e.stopPropagation();
    onFocus(win.id);

    const { width: wsW, height: wsH } = getBounds();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = win.x;
    const origY = win.y;
    const origW = win.width;
    const origH = win.height;
    const minW = Math.min(meta.minW, wsW - 16);
    const minH = Math.min(meta.minH, wsH - 16);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      let x = origX;
      let y = origY;
      let width = origW;
      let height = origH;

      if (dir.includes('e')) {
        width = Math.max(minW, Math.min(wsW - origX - 8, origW + dx));
      }
      if (dir.includes('s')) {
        height = Math.max(minH, Math.min(wsH - origY - 8, origH + dy));
      }
      if (dir.includes('w')) {
        const clampedDx = Math.min(origW - minW, Math.max(-(origX - 8), dx));
        x = origX + clampedDx;
        width = origW - clampedDx;
      }
      if (dir.includes('n')) {
        const clampedDy = Math.min(origH - minH, Math.max(-(origY - 8), dy));
        y = origY + clampedDy;
        height = origH - clampedDy;
      }

      onUpdate(win.id, {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
        maximized: false,
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (win.minimized && geniePhase !== 'minimizing') return null;

  const style: React.CSSProperties = {
    ...(win.maximized
      ? {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8,
          width: 'auto',
          height: 'auto',
          zIndex: win.zIndex,
        }
      : {
          left: win.x,
          top: win.y,
          width: win.width,
          height: win.height,
          zIndex: win.zIndex,
        }),
    ...(geniePhase !== 'idle'
      ? ({
          '--gx': `${genieVector.gx}px`,
          '--gy': `${genieVector.gy}px`,
        } as React.CSSProperties)
      : {}),
  };

  return (
    <section
      ref={winRef}
      className={`float-win${isActive ? ' active' : ''}${win.maximized ? ' maximized' : ''}${geniePhase === 'minimizing' ? ' genie-minimizing' : ''}${geniePhase === 'restoring' ? ' genie-restoring' : ''}`}
      style={style}
      onAnimationEnd={(e) => {
        if (e.target !== e.currentTarget) return;
        if (geniePhase === 'minimizing') {
          setGeniePhase('idle');
          onMinimize(win.id);
        } else if (geniePhase === 'restoring') {
          setGeniePhase('idle');
        }
      }}
      onPointerDown={() => onFocus(win.id)}
      aria-label={win.title}
    >
      {/* DRAGGABLE TITLE BAR (drag to screen edges to Snap / Dock!) */}
      <div
        className="float-win-header"
        onPointerDown={startDrag}
        onDoubleClick={() => onToggleMaximize(win.id)}
        title="Drag to move or drag to left/right/bottom/top edges to snap-dock. Double-click to maximize."
      >
        <div className="float-win-title-group">
          <GripHorizontal size={13} className="float-win-grip" />
          <span className="float-win-icon">{icon}</span>
          <span className="float-win-title">{win.title}</span>
          {subtitle && <span className="float-win-sub">{subtitle}</span>}
        </div>

        <div className="float-win-controls">
          <button
            type="button"
            className="float-win-btn"
            onClick={() => onDock(win.id, 'left')}
            title="Dock to Left Split"
          >
            <PanelLeft size={12.5} />
          </button>
          <button
            type="button"
            className="float-win-btn"
            onClick={() => onDock(win.id, 'bottom')}
            title="Dock to Bottom Tray"
          >
            <PanelBottom size={12.5} />
          </button>
          <button
            type="button"
            className="float-win-btn"
            onClick={() => onDock(win.id, 'right')}
            title="Dock to Right Split"
          >
            <PanelRight size={12.5} />
          </button>
          <span className="float-win-sep" />
          <button
            type="button"
            className="float-win-btn"
            onClick={handleGenieMinimize}
            title="Minimize to Workspace Dock (Genie)"
          >
            <Minus size={12.5} />
          </button>
          <button
            type="button"
            className="float-win-btn"
            onClick={() => onToggleMaximize(win.id)}
            title={win.maximized ? 'Restore size' : 'Maximize in workspace'}
          >
            {win.maximized ? <Minimize2 size={12.5} /> : <Maximize2 size={12.5} />}
          </button>
          <button
            type="button"
            className="float-win-btn close"
            onClick={() => onClose(win.id)}
            title="Close window"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* CONTAINER-QUERY RESPONSIVE BODY */}
      <div className="float-win-body">{children}</div>

      {/* 8-DIRECTION RESIZE HANDLES */}
      {!win.maximized && (
        <>
          <div className="fw-resize n" onPointerDown={(e) => startResize(e, 'n')} />
          <div className="fw-resize s" onPointerDown={(e) => startResize(e, 's')} />
          <div className="fw-resize e" onPointerDown={(e) => startResize(e, 'e')} />
          <div className="fw-resize w" onPointerDown={(e) => startResize(e, 'w')} />
          <div className="fw-resize ne" onPointerDown={(e) => startResize(e, 'ne')} />
          <div className="fw-resize nw" onPointerDown={(e) => startResize(e, 'nw')} />
          <div className="fw-resize se" onPointerDown={(e) => startResize(e, 'se')} />
          <div className="fw-resize sw" onPointerDown={(e) => startResize(e, 'sw')} />
        </>
      )}
    </section>
  );
};

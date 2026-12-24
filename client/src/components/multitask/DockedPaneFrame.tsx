import React, { useRef } from 'react';
import {
  ExternalLink,
  PanelLeft,
  PanelRight,
  PanelBottom,
  X,
  GripHorizontal,
} from 'lucide-react';
import { detectSnapZone, type DockSlot, type SnapZone } from './windowTypes';

interface DockedPaneFrameProps {
  slot: DockSlot;
  title: string;
  icon: React.ReactNode;
  workspaceRef: React.RefObject<HTMLDivElement | null>;
  style?: React.CSSProperties;
  /** Some panels (like SecondaryEditor) render their own custom toolbar; skip default header if desired */
  hideHeader?: boolean;
  onMoveDock: (from: DockSlot, to: DockSlot) => void;
  onPopOut: (slot: DockSlot, atPos?: { x: number; y: number }) => void;
  onClose: (slot: DockSlot) => void;
  onSnapHover: (zone: SnapZone | null) => void;
  children: React.ReactNode;
}

/**
 * Wraps any docked split pane (left, right, or bottom) with:
 * - CSS `container-type: inline-size` so inner grids/tables/toolbars adapt seamlessly to exact pane width
 * - Draggable header bar: drag to opposite edge to re-dock, or drag into center to pop out into a floating window!
 */
export const DockedPaneFrame: React.FC<DockedPaneFrameProps> = ({
  slot,
  title,
  icon,
  workspaceRef,
  style,
  hideHeader = false,
  onMoveDock,
  onPopOut,
  onClose,
  onSnapHover,
  children,
}) => {
  const zoneRef = useRef<SnapZone | null>(null);

  const handleHeaderPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, select, input')) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) {
        dragging = true;
      }
      if (!dragging) return;
      const ws = workspaceRef.current;
      if (!ws) return;
      const rect = ws.getBoundingClientRect();
      const zone = detectSnapZone(ev.clientX, ev.clientY, rect, 'window');
      if (zone !== zoneRef.current) {
        zoneRef.current = zone;
        onSnapHover(zone);
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const finalZone = zoneRef.current;
      zoneRef.current = null;
      onSnapHover(null);
      if (!dragging) return;

      if (finalZone === 'dock-left' && slot !== 'left') {
        onMoveDock(slot, 'left');
      } else if (finalZone === 'dock-right' && slot !== 'right') {
        onMoveDock(slot, 'right');
      } else if (finalZone === 'dock-bottom' && slot !== 'bottom') {
        onMoveDock(slot, 'bottom');
      } else if (!finalZone) {
        // Dragged freely away from dock edge -> pop out smoothly into a floating window right under the pointer!
        const ws = workspaceRef.current;
        if (ws) {
          const rect = ws.getBoundingClientRect();
          onPopOut(slot, {
            x: Math.max(12, Math.round(ev.clientX - rect.left - 200)),
            y: Math.max(12, Math.round(ev.clientY - rect.top - 20)),
          });
        } else {
          onPopOut(slot);
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className={`docked-pane docked-${slot}`} style={style}>
      {!hideHeader && (
        <div
          className="docked-pane-header"
          onPointerDown={handleHeaderPointerDown}
          title="Drag to another edge to re-dock, or drag to center to pop out into a floating window"
        >
          <div className="docked-pane-title-group">
            <GripHorizontal size={12.5} className="float-win-grip" />
            <span className="float-win-icon">{icon}</span>
            <span className="docked-pane-title">{title}</span>
          </div>
          <div className="docked-pane-controls">
            {slot !== 'left' && (
              <button
                type="button"
                className="pane-icon-btn"
                onClick={() => onMoveDock(slot, 'left')}
                title="Dock to Left side"
              >
                <PanelLeft size={12.5} />
              </button>
            )}
            {slot !== 'bottom' && (
              <button
                type="button"
                className="pane-icon-btn"
                onClick={() => onMoveDock(slot, 'bottom')}
                title="Dock to Bottom tray"
              >
                <PanelBottom size={12.5} />
              </button>
            )}
            {slot !== 'right' && (
              <button
                type="button"
                className="pane-icon-btn"
                onClick={() => onMoveDock(slot, 'right')}
                title="Dock to Right side"
              >
                <PanelRight size={12.5} />
              </button>
            )}
            <button
              type="button"
              className="pane-icon-btn"
              onClick={() => onPopOut(slot)}
              title="Pop out to floating resizable window"
            >
              <ExternalLink size={12.5} />
            </button>
            <button
              type="button"
              className="pane-icon-btn close"
              onClick={() => onClose(slot)}
              title="Close pane"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
      <div className="docked-pane-body">{children}</div>
    </div>
  );
};

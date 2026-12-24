import { describe, expect, it } from 'vitest';
import {
  clampFloatingWindow,
  computeSafeHorizontalSplits,
  detectSnapZone,
  getSnapZonePreviewRect,
  tileFloatingWindows,
  type FloatingWindowState,
} from '../../../client/src/components/multitask/windowTypes.js';

describe('Multitasking OS — Safe Split Math, Viewport Clamping, Edge Snap & Tiling', () => {
  it('1. Keeps all docked split panes above safe minimum widths and degrades gracefully on narrow screens', () => {
    // Wide 1440px desktop with Left + Center + Right
    const wide = computeSafeHorizontalSplits({
      workspaceWidth: 1440,
      hasLeft: true,
      hasRight: true,
      leftRatio: 0.3,
      rightRatio: 0.34,
    });
    expect(wide.showLeft).toBe(true);
    expect(wide.showRight).toBe(true);
    expect(wide.leftPx).toBeGreaterThanOrEqual(280);
    expect(wide.rightPx).toBeGreaterThanOrEqual(280);
    expect(wide.centerPx).toBeGreaterThanOrEqual(340);
    expect(wide.leftPx + wide.rightPx + wide.centerPx + 12).toBe(1440);

    // Medium 880px screen with both Left + Right requested -> auto-stashes Left so Right + Center stay roomy
    const med = computeSafeHorizontalSplits({
      workspaceWidth: 880,
      hasLeft: true,
      hasRight: true,
      leftRatio: 0.35,
      rightRatio: 0.4,
    });
    expect(med.showLeft).toBe(false);
    expect(med.showRight).toBe(true);
    expect(med.rightPx).toBeGreaterThanOrEqual(280);
    expect(med.centerPx).toBeGreaterThanOrEqual(340);

    // Very narrow 580px screen -> hides side docks cleanly instead of crushing editor
    const tight = computeSafeHorizontalSplits({
      workspaceWidth: 580,
      hasLeft: false,
      hasRight: true,
      leftRatio: 0.3,
      rightRatio: 0.4,
    });
    expect(tight.showRight).toBe(false);
    expect(tight.centerPx).toBe(580);
  });

  it('2. Clamps floating windows strictly inside resized workspace bounds', () => {
    const offscreenWin: FloatingWindowState = {
      id: 'w1',
      kind: 'ai',
      title: 'AI Copilot',
      x: 1300,
      y: 780,
      width: 600,
      height: 700,
      zIndex: 75,
      minimized: false,
      maximized: false,
    };

    const clamped = clampFloatingWindow(offscreenWin, { width: 820, height: 520 });
    expect(clamped.x).toBeGreaterThanOrEqual(8);
    expect(clamped.y).toBeGreaterThanOrEqual(8);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(820 - 8);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(520 - 8);
  });

  it('3. Detects edge-dock, corner quarter-snap, maximize, and report-tab drag zones accurately', () => {
    const wsRect = { left: 200, top: 88, width: 1200, height: 700 };

    expect(detectSnapZone(220, 420, wsRect, 'window')).toBe('dock-left');
    expect(detectSnapZone(1380, 420, wsRect, 'window')).toBe('dock-right');
    expect(detectSnapZone(800, 770, wsRect, 'window')).toBe('dock-bottom');
    expect(detectSnapZone(800, 100, wsRect, 'window')).toBe('maximize');
    expect(detectSnapZone(220, 105, wsRect, 'window')).toBe('float-top-left');
    expect(detectSnapZone(1380, 770, wsRect, 'window')).toBe('float-bottom-right');
    expect(detectSnapZone(800, 420, wsRect, 'window')).toBeNull();

    // Report tab drag -> left/right/bottom split
    expect(detectSnapZone(300, 300, wsRect, 'tab')).toBe('dock-left');
    expect(detectSnapZone(1200, 300, wsRect, 'tab')).toBe('dock-right');
    expect(detectSnapZone(750, 700, wsRect, 'tab')).toBe('dock-bottom');

    const ghost = getSnapZonePreviewRect('float-top-right', 1200, 700);
    expect(ghost.width).toBeGreaterThan(500);
    expect(ghost.left).toBeGreaterThan(500);
  });

  it('4. Tiles multiple floating windows into a clean non-overlapping grid', () => {
    const mk = (id: string, kind: FloatingWindowState['kind']): FloatingWindowState => ({
      id,
      kind,
      title: id,
      x: 20,
      y: 20,
      width: 400,
      height: 400,
      zIndex: 75,
      minimized: false,
      maximized: true,
    });
    const tiled = tileFloatingWindows(
      [mk('w1', 'ai'), mk('w2', 'scratchpad'), mk('w3', 'audit'), mk('w4', 'directory')],
      { width: 1200, height: 700 }
    );
    expect(tiled.every((w) => !w.maximized)).toBe(true);
    // Top-left (w1) and top-right (w2) do not overlap horizontally
    expect(tiled[0].x + tiled[0].width).toBeLessThan(tiled[1].x);
    // Top-left (w1) and bottom-left (w3) do not overlap vertically
    expect(tiled[0].y + tiled[0].height).toBeLessThan(tiled[2].y);
  });
});

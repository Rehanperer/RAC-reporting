export type MultitaskSectionId =
  | 'cover'
  | 'sec01'
  | 'sec02'
  | 'sec03'
  | 'sec04'
  | 'sec05'
  | 'sec06'
  | 'sec07'
  | 'sec08'
  | 'summary';

export type WindowKind =
  | 'secondary_editor'
  | 'preview'
  | 'ai'
  | 'scratchpad'
  | 'directory'
  | 'audit';

export type DockSlot = 'left' | 'right' | 'bottom';

export type SnapZone =
  | 'dock-left'
  | 'dock-right'
  | 'dock-bottom'
  | 'float-left'
  | 'float-right'
  | 'float-top-left'
  | 'float-top-right'
  | 'float-bottom-left'
  | 'float-bottom-right'
  | 'maximize';

export interface FloatingWindowState {
  id: string;
  kind: WindowKind;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  /** Remembered pre-maximize bounds for instant restore */
  restoreBounds?: { x: number; y: number; width: number; height: number };
  /** Only for secondary_editor windows */
  targetReportId?: string;
  targetSection?: MultitaskSectionId;
}

export interface DockedPaneConfig {
  kind: WindowKind;
  targetReportId?: string;
  targetSection?: MultitaskSectionId;
}

export type WorkspacePresetId =
  | 'classic'
  | 'dual_compare'
  | 'triple_ai'
  | 'audit_desk'
  | 'clean_focus';

export interface MultitaskWorkspaceState {
  /** Open report IDs shown in the multi-report tab bar */
  openTabIds: string[];
  /** Docked side/bottom panes surrounding the primary center editor */
  leftDock: DockedPaneConfig | null;
  rightDock: DockedPaneConfig | null;
  bottomDock: DockedPaneConfig | null;
  /** Proportional ratios (dynamically clamped on resize so no pane ever crushes!) */
  leftRatio: number;
  rightRatio: number;
  bottomRatio: number;
  /** Floating draggable/resizable windows */
  floatingWindows: FloatingWindowState[];
  /** Next stacking counter for floating focus */
  nextZ: number;
}

export const WINDOW_META: Record<
  WindowKind,
  { label: string; shortLabel: string; minW: number; minH: number; defaultW: number; defaultH: number }
> = {
  secondary_editor: {
    label: 'Split Report / Section',
    shortLabel: 'Split Editor',
    minW: 320,
    minH: 280,
    defaultW: 520,
    defaultH: 560,
  },
  preview: {
    label: 'Live Document Preview',
    shortLabel: 'Preview',
    minW: 320,
    minH: 300,
    defaultW: 520,
    defaultH: 600,
  },
  ai: {
    label: 'Rotaract AI Copilot',
    shortLabel: 'AI Copilot',
    minW: 320,
    minH: 340,
    defaultW: 430,
    defaultH: 580,
  },
  scratchpad: {
    label: 'Scratchpad & Notes',
    shortLabel: 'Notes',
    minW: 280,
    minH: 220,
    defaultW: 400,
    defaultH: 420,
  },
  directory: {
    label: 'Club Directory',
    shortLabel: 'Directory',
    minW: 320,
    minH: 280,
    defaultW: 560,
    defaultH: 500,
  },
  audit: {
    label: 'Live Pre-Submission Audit',
    shortLabel: 'Live Audit',
    minW: 310,
    minH: 260,
    defaultW: 460,
    defaultH: 480,
  },
};

export const WORKSPACE_PRESETS: Array<{
  id: WorkspacePresetId;
  name: string;
  description: string;
}> = [
  {
    id: 'classic',
    name: 'Classic Studio',
    description: 'Form Editor + Live Document Preview on the right',
  },
  {
    id: 'dual_compare',
    name: 'Dual Split Compare',
    description: 'Two independent Report / Section editors side-by-side',
  },
  {
    id: 'triple_ai',
    name: 'Triple AI Studio',
    description: 'Form Editor + Live Preview + Docked AI Copilot',
  },
  {
    id: 'audit_desk',
    name: 'Audit & Notes Desk',
    description: 'Form Editor + Live Audit on right + Scratchpad below',
  },
  {
    id: 'clean_focus',
    name: 'Clean Focus',
    description: 'Full-width uncluttered writing editor',
  },
];

export const LAYOUT_STORAGE_KEY = 'rac_multitask_layout_v1';

export function createDefaultMultitaskState(initialReportId?: string): MultitaskWorkspaceState {
  return {
    openTabIds: initialReportId ? [initialReportId] : [],
    leftDock: null,
    rightDock: { kind: 'preview' },
    bottomDock: null,
    leftRatio: 0.3,
    rightRatio: 0.36,
    bottomRatio: 0.3,
    floatingWindows: [],
    nextZ: 74,
  };
}

export function loadSavedMultitaskState(initialReportId?: string): MultitaskWorkspaceState {
  const fallback = createDefaultMultitaskState(initialReportId);
  const storage = (globalThis as { localStorage?: { getItem(k: string): string | null } }).localStorage;
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MultitaskWorkspaceState>;
    const openTabIds = Array.isArray(parsed.openTabIds)
      ? parsed.openTabIds.filter((id): id is string => typeof id === 'string')
      : [];
    if (initialReportId && !openTabIds.includes(initialReportId)) {
      openTabIds.unshift(initialReportId);
    }
    return {
      openTabIds,
      leftDock: parsed.leftDock ?? null,
      rightDock: parsed.rightDock !== undefined ? parsed.rightDock : { kind: 'preview' },
      bottomDock: parsed.bottomDock ?? null,
      leftRatio: clampRatio(parsed.leftRatio ?? 0.3, 0.2, 0.45),
      rightRatio: clampRatio(parsed.rightRatio ?? 0.36, 0.2, 0.55),
      bottomRatio: clampRatio(parsed.bottomRatio ?? 0.3, 0.18, 0.52),
      floatingWindows: Array.isArray(parsed.floatingWindows)
        ? parsed.floatingWindows.slice(0, 8).map((w, idx) => ({
            ...w,
            zIndex: 73 + idx,
          }))
        : [],
      nextZ: 82,
    };
  } catch {
    return fallback;
  }
}

export function clampRatio(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val * 1000) / 1000));
}

/**
 * Computes exact safe pixel widths for docked Left + Center + Right panes so NO pane
 * ever gets crushed below its minimum usable width regardless of window resizing.
 */
export function computeSafeHorizontalSplits(params: {
  workspaceWidth: number;
  hasLeft: boolean;
  hasRight: boolean;
  leftRatio: number;
  rightRatio: number;
}): {
  showLeft: boolean;
  showRight: boolean;
  leftPx: number;
  rightPx: number;
  centerPx: number;
} {
  const MIN_CENTER = 340;
  const MIN_SIDE = 280;
  const SPLITTER = 6;

  const w = Math.max(320, params.workspaceWidth);
  let showLeft = params.hasLeft;
  let showRight = params.hasRight;

  // Gracefully hide secondary docks if workspace shrinks too tight rather than crushing content
  if (showLeft && showRight && w < MIN_CENTER + MIN_SIDE * 2 + SPLITTER * 2) {
    showLeft = false;
  }
  if (showRight && !showLeft && w < MIN_CENTER + MIN_SIDE + SPLITTER) {
    showRight = false;
  }
  if (showLeft && !showRight && w < MIN_CENTER + MIN_SIDE + SPLITTER) {
    showLeft = false;
  }

  let leftPx = 0;
  let rightPx = 0;

  if (showLeft && showRight) {
    const avail = w - SPLITTER * 2;
    let rawL = Math.round(avail * params.leftRatio);
    let rawR = Math.round(avail * params.rightRatio);
    rawL = Math.max(MIN_SIDE, rawL);
    rawR = Math.max(MIN_SIDE, rawR);
    const maxSides = avail - MIN_CENTER;
    if (rawL + rawR > maxSides) {
      const scale = maxSides / Math.max(1, rawL + rawR);
      rawL = Math.max(MIN_SIDE, Math.floor(rawL * scale));
      rawR = Math.max(MIN_SIDE, maxSides - rawL);
    }
    leftPx = rawL;
    rightPx = rawR;
  } else if (showLeft) {
    const avail = w - SPLITTER;
    leftPx = Math.max(MIN_SIDE, Math.min(avail - MIN_CENTER, Math.round(avail * params.leftRatio)));
  } else if (showRight) {
    const avail = w - SPLITTER;
    rightPx = Math.max(MIN_SIDE, Math.min(avail - MIN_CENTER, Math.round(avail * params.rightRatio)));
  }

  const usedSplitters = (showLeft ? SPLITTER : 0) + (showRight ? SPLITTER : 0);
  const centerPx = Math.max(260, w - leftPx - rightPx - usedSplitters);
  return { showLeft, showRight, leftPx, rightPx, centerPx };
}

/**
 * Clamps any floating window cleanly inside the live workspace rectangle so resizing
 * the browser window NEVER strands a window off-screen or oversized.
 */
export function clampFloatingWindow(
  win: FloatingWindowState,
  bounds: { width: number; height: number }
): FloatingWindowState {
  const pad = 8;
  const meta = WINDOW_META[win.kind];
  const maxW = Math.max(260, bounds.width - pad * 2);
  const maxH = Math.max(200, bounds.height - pad * 2);
  const width = Math.min(maxW, Math.max(Math.min(meta.minW, maxW), win.width));
  const height = Math.min(maxH, Math.max(Math.min(meta.minH, maxH), win.height));
  const x = Math.max(pad, Math.min(Math.max(pad, bounds.width - width - pad), win.x));
  const y = Math.max(pad, Math.min(Math.max(pad, bounds.height - height - pad), win.y));
  if (x === win.x && y === win.y && width === win.width && height === win.height) {
    return win;
  }
  return { ...win, x, y, width, height };
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Detects which Snap Assist zone the pointer is hovering during a title-bar or tab drag.
 */
export function detectSnapZone(
  clientX: number,
  clientY: number,
  wsRect: RectLike,
  source: 'window' | 'tab'
): SnapZone | null {
  const relX = clientX - wsRect.left;
  const relY = clientY - wsRect.top;
  const w = wsRect.width;
  const h = wsRect.height;

  if (relX < -24 || relX > w + 24 || relY < -24 || relY > h + 24) return null;

  const edgeX = Math.max(48, Math.min(110, w * 0.1));
  const edgeY = Math.max(44, Math.min(90, h * 0.12));

  if (source === 'tab') {
    if (relX <= w * 0.35) return 'dock-left';
    if (relX >= w * 0.65) return 'dock-right';
    if (relY >= h * 0.72) return 'dock-bottom';
    return 'dock-right';
  }

  // Corner quarter-snapping when dragging floating windows near corners
  const nearLeft = relX <= edgeX;
  const nearRight = relX >= w - edgeX;
  const nearTop = relY <= edgeY;
  const nearBottom = relY >= h - edgeY;

  if (nearLeft && nearTop) return 'float-top-left';
  if (nearRight && nearTop) return 'float-top-right';
  if (nearLeft && nearBottom) return 'float-bottom-left';
  if (nearRight && nearBottom) return 'float-bottom-right';
  if (nearLeft) return 'dock-left';
  if (nearRight) return 'dock-right';
  if (nearBottom) return 'dock-bottom';
  if (nearTop) return 'maximize';
  return null;
}

/**
 * Computes the preview rectangle (relative to workspace) for any SnapZone.
 */
export function getSnapZonePreviewRect(
  zone: SnapZone,
  w: number,
  h: number
): { left: number; top: number; width: number; height: number; label: string } {
  const pad = 10;
  switch (zone) {
    case 'dock-left':
      return { left: pad, top: pad, width: Math.round(w * 0.36) - pad, height: h - pad * 2, label: 'Dock to Left Split' };
    case 'dock-right': {
      const rw = Math.round(w * 0.38) - pad;
      return { left: w - rw - pad, top: pad, width: rw, height: h - pad * 2, label: 'Dock to Right Split' };
    }
    case 'dock-bottom': {
      const bh = Math.round(h * 0.32) - pad;
      return { left: pad, top: h - bh - pad, width: w - pad * 2, height: bh, label: 'Dock to Bottom Tray' };
    }
    case 'float-left':
      return { left: pad, top: pad, width: Math.round(w / 2) - pad * 1.5, height: h - pad * 2, label: 'Snap Left Half' };
    case 'float-right': {
      const hw = Math.round(w / 2) - pad * 1.5;
      return { left: w - hw - pad, top: pad, width: hw, height: h - pad * 2, label: 'Snap Right Half' };
    }
    case 'float-top-left':
      return { left: pad, top: pad, width: Math.round(w / 2) - pad * 1.5, height: Math.round(h / 2) - pad * 1.5, label: 'Snap Top-Left Quarter' };
    case 'float-top-right': {
      const qw = Math.round(w / 2) - pad * 1.5;
      return { left: w - qw - pad, top: pad, width: qw, height: Math.round(h / 2) - pad * 1.5, label: 'Snap Top-Right Quarter' };
    }
    case 'float-bottom-left': {
      const qh = Math.round(h / 2) - pad * 1.5;
      return { left: pad, top: h - qh - pad, width: Math.round(w / 2) - pad * 1.5, height: qh, label: 'Snap Bottom-Left Quarter' };
    }
    case 'float-bottom-right': {
      const qw = Math.round(w / 2) - pad * 1.5;
      const qh = Math.round(h / 2) - pad * 1.5;
      return { left: w - qw - pad, top: h - qh - pad, width: qw, height: qh, label: 'Snap Bottom-Right Quarter' };
    }
    case 'maximize':
      return { left: pad, top: pad, width: w - pad * 2, height: h - pad * 2, label: 'Maximize Window' };
  }
}

/**
 * Auto-arranges all visible floating windows into a clean non-overlapping grid inside bounds.
 */
export function tileFloatingWindows(
  windows: FloatingWindowState[],
  bounds: { width: number; height: number }
): FloatingWindowState[] {
  const visible = windows.filter((w) => !w.minimized);
  if (visible.length === 0) return windows;
  const pad = 12;
  const gap = 10;
  const cols = visible.length === 1 ? 1 : 2;
  const rows = Math.ceil(visible.length / cols);
  const cellW = Math.max(280, Math.floor((bounds.width - pad * 2 - gap * (cols - 1)) / cols));
  const cellH = Math.max(220, Math.floor((bounds.height - pad * 2 - gap * (rows - 1)) / rows));

  const map = new Map<string, { x: number; y: number; width: number; height: number }>();
  visible.forEach((win, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    map.set(win.id, {
      x: pad + col * (cellW + gap),
      y: pad + row * (cellH + gap),
      width: cellW,
      height: cellH,
    });
  });

  return windows.map((w) => {
    const next = map.get(w.id);
    if (!next) return w;
    return { ...w, ...next, maximized: false };
  });
}

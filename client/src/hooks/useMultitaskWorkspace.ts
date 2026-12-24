import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LAYOUT_STORAGE_KEY,
  WINDOW_META,
  clampFloatingWindow,
  clampRatio,
  createDefaultMultitaskState,
  getSnapZonePreviewRect,
  loadSavedMultitaskState,
  tileFloatingWindows,
  type DockSlot,
  type DockedPaneConfig,
  type FloatingWindowState,
  type MultitaskWorkspaceState,
  type SnapZone,
  type WindowKind,
  type WorkspacePresetId,
} from '../components/multitask/windowTypes';
import type { SectionId } from '../components/form/FormSections';

function uidWin(kind: WindowKind): string {
  return `win_${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

export function useMultitaskWorkspace(params: {
  activeReportId: string | undefined;
  allReportIds: string[];
  activeSection: SectionId;
}) {
  const { activeReportId, allReportIds, activeSection } = params;
  const [state, setState] = useState<MultitaskWorkspaceState>(() =>
    loadSavedMultitaskState(activeReportId)
  );
  const [wsSize, setWsSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth - 244 : 1180,
    height: typeof window !== 'undefined' ? window.innerHeight - 90 : 720,
  });
  const [snapPreview, setSnapPreview] = useState<SnapZone | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [workspaceEl, setWorkspaceElState] = useState<HTMLDivElement | null>(null);

  const setWorkspaceRef = useCallback((node: HTMLDivElement | null) => {
    workspaceRef.current = node;
    setWorkspaceElState(node);
  }, []);

  // Persist layout changes to localStorage smoothly
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  // Keep openTabIds synchronized with existing & active reports
  useEffect(() => {
    if (!activeReportId && allReportIds.length === 0) return;
    setState((prev) => {
      const validSet = new Set(allReportIds);
      let nextTabs = prev.openTabIds.filter((id) => validSet.has(id));
      if (activeReportId && validSet.has(activeReportId) && !nextTabs.includes(activeReportId)) {
        nextTabs = [...nextTabs, activeReportId];
      }
      if (nextTabs.length === 0 && activeReportId) {
        nextTabs = [activeReportId];
      }
      const same =
        nextTabs.length === prev.openTabIds.length &&
        nextTabs.every((id, i) => id === prev.openTabIds[i]);
      return same ? prev : { ...prev, openTabIds: nextTabs };
    });
  }, [activeReportId, allReportIds]);

  // Track exact live workspace dimensions whenever `.workspace` mounts OR resizes,
  // and immediately re-clamp all floating windows strictly inside bounds!
  useEffect(() => {
    const el = workspaceEl;
    if (!el) return;

    const sync = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) return;
      const nextBounds = { width: Math.floor(rect.width), height: Math.floor(rect.height) };
      setWsSize((prev) =>
        prev.width === nextBounds.width && prev.height === nextBounds.height ? prev : nextBounds
      );
      setState((prev) => {
        if (prev.floatingWindows.length === 0) return prev;
        let changed = false;
        const clamped = prev.floatingWindows.map((w) => {
          const c = clampFloatingWindow(w, nextBounds);
          if (c !== w) changed = true;
          return c;
        });
        return changed ? { ...prev, floatingWindows: clamped } : prev;
      });
    };

    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    window.addEventListener('resize', sync);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [workspaceEl]);

  const openReportTab = useCallback((reportId: string) => {
    setState((prev) =>
      prev.openTabIds.includes(reportId)
        ? prev
        : { ...prev, openTabIds: [...prev.openTabIds, reportId] }
    );
  }, []);

  const closeReportTab = useCallback((reportId: string) => {
    setState((prev) => {
      if (prev.openTabIds.length <= 1) return prev;
      return { ...prev, openTabIds: prev.openTabIds.filter((id) => id !== reportId) };
    });
  }, []);

  const setDock = useCallback((slot: DockSlot, config: DockedPaneConfig | null) => {
    setState((prev) => {
      const next = { ...prev };
      if (slot === 'left') next.leftDock = config;
      else if (slot === 'right') next.rightDock = config;
      else next.bottomDock = config;
      return next;
    });
  }, []);

  const moveDock = useCallback((from: DockSlot, to: DockSlot) => {
    if (from === to) return;
    setState((prev) => {
      const getSlot = (s: DockSlot) =>
        s === 'left' ? prev.leftDock : s === 'right' ? prev.rightDock : prev.bottomDock;
      const fromCfg = getSlot(from);
      const toCfg = getSlot(to);
      if (!fromCfg) return prev;
      const next = { ...prev };
      const assign = (s: DockSlot, cfg: DockedPaneConfig | null) => {
        if (s === 'left') next.leftDock = cfg;
        else if (s === 'right') next.rightDock = cfg;
        else next.bottomDock = cfg;
      };
      assign(to, fromCfg);
      assign(from, toCfg);
      return next;
    });
  }, []);

  const updateDockConfig = useCallback(
    (slot: DockSlot, patch: Partial<DockedPaneConfig>) => {
      setState((prev) => {
        const cur =
          slot === 'left' ? prev.leftDock : slot === 'right' ? prev.rightDock : prev.bottomDock;
        if (!cur) return prev;
        const updated = { ...cur, ...patch };
        if (slot === 'left') return { ...prev, leftDock: updated };
        if (slot === 'right') return { ...prev, rightDock: updated };
        return { ...prev, bottomDock: updated };
      });
    },
    []
  );

  const openFloatingWindow = useCallback(
    (
      kind: WindowKind,
      opts?: {
        targetReportId?: string;
        targetSection?: SectionId;
        x?: number;
        y?: number;
        allowDuplicate?: boolean;
      }
    ) => {
      setState((prev) => {
        // Measure live bounds right now so newly opened/popped windows never exceed viewport height
        const liveRect = workspaceRef.current?.getBoundingClientRect();
        const bounds =
          liveRect && liveRect.width > 100 && liveRect.height > 100
            ? { width: Math.floor(liveRect.width), height: Math.floor(liveRect.height) }
            : wsSize;

        // If this tool is currently docked, undock it cleanly so there are never duplicate instances!
        const nextLeft = !opts?.allowDuplicate && prev.leftDock?.kind === kind ? null : prev.leftDock;
        const nextRight = !opts?.allowDuplicate && prev.rightDock?.kind === kind ? null : prev.rightDock;
        const nextBottom = !opts?.allowDuplicate && prev.bottomDock?.kind === kind ? null : prev.bottomDock;

        // Focus & restore existing floating window of same kind unless duplicates requested
        if (!opts?.allowDuplicate) {
          const existing = prev.floatingWindows.find((w) => w.kind === kind);
          if (existing) {
            const z = Math.min(88, prev.nextZ);
            return {
              ...prev,
              leftDock: nextLeft,
              rightDock: nextRight,
              bottomDock: nextBottom,
              nextZ: z >= 88 ? 74 : z + 1,
              floatingWindows: prev.floatingWindows.map((w) =>
                w.id === existing.id
                  ? clampFloatingWindow(
                      {
                        ...w,
                        minimized: false,
                        zIndex: z,
                        targetReportId: opts?.targetReportId ?? w.targetReportId,
                        targetSection: opts?.targetSection ?? w.targetSection,
                      },
                      bounds
                    )
                  : w
              ),
            };
          }
        }

        const meta = WINDOW_META[kind];
        const count = prev.floatingWindows.length;
        const pad = 16;
        const width = Math.min(meta.defaultW, Math.max(meta.minW, bounds.width - 32));
        const height = Math.min(meta.defaultH, Math.max(meta.minH, bounds.height - 32));
        const cascadeX = Math.max(pad, bounds.width - width - 24 - (count % 4) * 28);
        const cascadeY = Math.max(pad, 20 + (count % 4) * 28);
        const z = Math.min(88, prev.nextZ);

        const rawWin: FloatingWindowState = {
          id: uidWin(kind),
          kind,
          title: meta.label,
          x: opts?.x ?? cascadeX,
          y: opts?.y ?? cascadeY,
          width,
          height,
          zIndex: z,
          minimized: false,
          maximized: false,
          targetReportId: opts?.targetReportId ?? activeReportId,
          targetSection: opts?.targetSection ?? (activeSection === 'sec02' ? 'sec03' : 'sec02'),
        };

        return {
          ...prev,
          leftDock: nextLeft,
          rightDock: nextRight,
          bottomDock: nextBottom,
          nextZ: z >= 88 ? 74 : z + 1,
          floatingWindows: [...prev.floatingWindows, clampFloatingWindow(rawWin, bounds)],
        };
      });
    },
    [activeReportId, activeSection, wsSize]
  );

  const popOutDock = useCallback(
    (slot: DockSlot, atPos?: { x: number; y: number }) => {
      setState((prev) => {
        const cfg =
          slot === 'left' ? prev.leftDock : slot === 'right' ? prev.rightDock : prev.bottomDock;
        if (!cfg) return prev;
        const meta = WINDOW_META[cfg.kind];
        const z = Math.min(88, prev.nextZ);
        const width = Math.min(meta.defaultW, Math.max(meta.minW, wsSize.width - 32));
        const height = Math.min(meta.defaultH, Math.max(meta.minH, wsSize.height - 32));
        const defaultX = slot === 'left' ? 20 : Math.max(20, wsSize.width - width - 24);
        const defaultY = slot === 'bottom' ? Math.max(20, wsSize.height - height - 24) : 24;

        const nextWin = clampFloatingWindow(
          {
            id: uidWin(cfg.kind),
            kind: cfg.kind,
            title: meta.label,
            x: atPos?.x ?? defaultX,
            y: atPos?.y ?? defaultY,
            width,
            height,
            zIndex: z,
            minimized: false,
            maximized: false,
            targetReportId: cfg.targetReportId ?? activeReportId,
            targetSection: cfg.targetSection ?? activeSection,
          },
          wsSize
        );

        const next = {
          ...prev,
          nextZ: z >= 88 ? 74 : z + 1,
          floatingWindows: [...prev.floatingWindows.filter((w) => w.kind !== cfg.kind), nextWin],
        };
        if (slot === 'left') next.leftDock = null;
        else if (slot === 'right') next.rightDock = null;
        else next.bottomDock = null;
        return next;
      });
    },
    [activeReportId, activeSection, wsSize]
  );

  const dockFloatingWindow = useCallback((winId: string, slot: DockSlot) => {
    setState((prev) => {
      const win = prev.floatingWindows.find((w) => w.id === winId);
      if (!win) return prev;
      const cfg: DockedPaneConfig = {
        kind: win.kind,
        targetReportId: win.targetReportId,
        targetSection: win.targetSection,
      };
      const remaining = prev.floatingWindows.filter((w) => w.id !== winId);
      // Clear duplicate same-kind dock elsewhere
      const next: MultitaskWorkspaceState = {
        ...prev,
        leftDock: prev.leftDock?.kind === win.kind ? null : prev.leftDock,
        rightDock: prev.rightDock?.kind === win.kind ? null : prev.rightDock,
        bottomDock: prev.bottomDock?.kind === win.kind ? null : prev.bottomDock,
        floatingWindows: remaining,
      };
      if (slot === 'left') next.leftDock = cfg;
      else if (slot === 'right') next.rightDock = cfg;
      else next.bottomDock = cfg;
      return next;
    });
  }, []);

  const focusWindow = useCallback((winId: string) => {
    setState((prev) => {
      const maxZ = prev.floatingWindows.reduce((m, w) => Math.max(m, w.zIndex), 72);
      const target = prev.floatingWindows.find((w) => w.id === winId);
      if (!target || (target.zIndex === maxZ && !target.minimized)) return prev;
      // Re-normalize z-indices cleanly within 73..88 so they never bleed into z-index: 100 modals
      const sorted = [...prev.floatingWindows]
        .filter((w) => w.id !== winId)
        .sort((a, b) => a.zIndex - b.zIndex);
      const zMap = new Map<string, number>();
      sorted.forEach((w, i) => zMap.set(w.id, 73 + i));
      zMap.set(winId, 73 + sorted.length);
      return {
        ...prev,
        floatingWindows: prev.floatingWindows.map((w) => ({
          ...w,
          zIndex: zMap.get(w.id) ?? w.zIndex,
          minimized: w.id === winId ? false : w.minimized,
        })),
      };
    });
  }, []);

  const updateFloatingWindow = useCallback(
    (winId: string, patch: Partial<FloatingWindowState>) => {
      setState((prev) => ({
        ...prev,
        floatingWindows: prev.floatingWindows.map((w) => (w.id === winId ? { ...w, ...patch } : w)),
      }));
    },
    []
  );

  const toggleMaximizeWindow = useCallback((winId: string) => {
    setState((prev) => ({
      ...prev,
      floatingWindows: prev.floatingWindows.map((w) => {
        if (w.id !== winId) return w;
        if (w.maximized) {
          return {
            ...w,
            maximized: false,
            ...(w.restoreBounds ?? {}),
          };
        }
        return {
          ...w,
          maximized: true,
          restoreBounds: { x: w.x, y: w.y, width: w.width, height: w.height },
        };
      }),
    }));
  }, []);

  const minimizeWindow = useCallback((winId: string) => {
    setState((prev) => ({
      ...prev,
      floatingWindows: prev.floatingWindows.map((w) =>
        w.id === winId ? { ...w, minimized: true } : w
      ),
    }));
  }, []);

  const closeFloatingWindow = useCallback((winId: string) => {
    setState((prev) => ({
      ...prev,
      floatingWindows: prev.floatingWindows.filter((w) => w.id !== winId),
    }));
  }, []);

  const applySnapToWindow = useCallback(
    (winId: string, zone: SnapZone) => {
      if (zone === 'dock-left') {
        dockFloatingWindow(winId, 'left');
        return;
      }
      if (zone === 'dock-right') {
        dockFloatingWindow(winId, 'right');
        return;
      }
      if (zone === 'dock-bottom') {
        dockFloatingWindow(winId, 'bottom');
        return;
      }
      if (zone === 'maximize') {
        setState((prev) => ({
          ...prev,
          floatingWindows: prev.floatingWindows.map((w) =>
            w.id === winId
              ? {
                  ...w,
                  maximized: true,
                  restoreBounds: w.restoreBounds ?? { x: w.x, y: w.y, width: w.width, height: w.height },
                }
              : w
          ),
        }));
        return;
      }

      const rect = getSnapZonePreviewRect(zone, wsSize.width, wsSize.height);
      updateFloatingWindow(winId, {
        maximized: false,
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      });
    },
    [dockFloatingWindow, updateFloatingWindow, wsSize]
  );

  const snapActiveFloatingWindow = useCallback(
    (zone: 'float-left' | 'float-right') => {
      const visible = state.floatingWindows.filter((w) => !w.minimized);
      if (visible.length === 0) return false;
      const topWin = visible.reduce((a, b) => (b.zIndex > a.zIndex ? b : a), visible[0]);
      applySnapToWindow(topWin.id, zone);
      return true;
    },
    [applySnapToWindow, state.floatingWindows]
  );

  const dropReportTabToSnap = useCallback(
    (reportId: string, zone: SnapZone) => {
      const slot: DockSlot =
        zone === 'dock-left' ? 'left' : zone === 'dock-bottom' ? 'bottom' : 'right';
      const sec: SectionId = reportId === activeReportId
        ? activeSection === 'sec02'
          ? 'sec03'
          : 'sec02'
        : activeSection;
      setDock(slot, { kind: 'secondary_editor', targetReportId: reportId, targetSection: sec });
      openReportTab(reportId);
    },
    [activeReportId, activeSection, openReportTab, setDock]
  );

  const toggleSplitEditor = useCallback(() => {
    setState((prev) => {
      if (prev.rightDock?.kind === 'secondary_editor') {
        return { ...prev, rightDock: { kind: 'preview' } };
      }
      if (prev.leftDock?.kind === 'secondary_editor') {
        return { ...prev, leftDock: null };
      }
      const otherReportId =
        prev.openTabIds.find((id) => id !== activeReportId) ?? activeReportId;
      const sec: SectionId =
        otherReportId === activeReportId
          ? activeSection === 'sec02'
            ? 'sec03'
            : 'sec02'
          : activeSection;
      return {
        ...prev,
        rightDock: {
          kind: 'secondary_editor',
          targetReportId: otherReportId,
          targetSection: sec,
        },
      };
    });
  }, [activeReportId, activeSection]);

  const toggleScratchpad = useCallback(() => {
    setState((prev) => {
      const floating = prev.floatingWindows.find((w) => w.kind === 'scratchpad');
      if (floating && !floating.minimized) {
        return {
          ...prev,
          floatingWindows: prev.floatingWindows.filter((w) => w.id !== floating.id),
        };
      }
      if (prev.bottomDock?.kind === 'scratchpad') {
        return { ...prev, bottomDock: null };
      }
      if (prev.leftDock?.kind === 'scratchpad') {
        return { ...prev, leftDock: null };
      }
      if (prev.rightDock?.kind === 'scratchpad') {
        return { ...prev, rightDock: null };
      }
      return prev;
    });

    // If it wasn't already open, pop it open as a crisp floating window
    const alreadyOpen =
      state.bottomDock?.kind === 'scratchpad' ||
      state.leftDock?.kind === 'scratchpad' ||
      state.rightDock?.kind === 'scratchpad' ||
      state.floatingWindows.some((w) => w.kind === 'scratchpad' && !w.minimized);
    if (!alreadyOpen) {
      openFloatingWindow('scratchpad');
    }
  }, [openFloatingWindow, state]);

  const applyPreset = useCallback(
    (preset: WorkspacePresetId) => {
      const otherReportId =
        state.openTabIds.find((id) => id !== activeReportId) ?? activeReportId;
      const compareSec: SectionId =
        otherReportId === activeReportId
          ? activeSection === 'sec02'
            ? 'sec03'
            : 'sec02'
          : activeSection;

      setState((prev) => {
        if (preset === 'classic') {
          return {
            ...prev,
            leftDock: null,
            rightDock: { kind: 'preview' },
            bottomDock: null,
            rightRatio: 0.36,
            floatingWindows: prev.floatingWindows.map((w) => ({ ...w, minimized: true })),
          };
        }
        if (preset === 'dual_compare') {
          return {
            ...prev,
            leftDock: null,
            rightDock: {
              kind: 'secondary_editor',
              targetReportId: otherReportId,
              targetSection: compareSec,
            },
            bottomDock: null,
            rightRatio: 0.48,
            floatingWindows: prev.floatingWindows.map((w) => ({ ...w, minimized: true })),
          };
        }
        if (preset === 'triple_ai') {
          return {
            ...prev,
            leftDock: { kind: 'ai' },
            rightDock: { kind: 'preview' },
            bottomDock: null,
            leftRatio: 0.28,
            rightRatio: 0.32,
            floatingWindows: prev.floatingWindows.map((w) => ({ ...w, minimized: true })),
          };
        }
        if (preset === 'audit_desk') {
          return {
            ...prev,
            leftDock: null,
            rightDock: { kind: 'audit' },
            bottomDock: { kind: 'scratchpad' },
            rightRatio: 0.32,
            bottomRatio: 0.28,
            floatingWindows: prev.floatingWindows.map((w) => ({ ...w, minimized: true })),
          };
        }
        // clean_focus
        return {
          ...prev,
          leftDock: null,
          rightDock: null,
          bottomDock: null,
          floatingWindows: prev.floatingWindows.map((w) => ({ ...w, minimized: true })),
        };
      });
    },
    [activeReportId, activeSection, state.openTabIds]
  );

  const tileAllFloating = useCallback(() => {
    const liveRect = workspaceRef.current?.getBoundingClientRect();
    const bounds =
      liveRect && liveRect.width > 100 && liveRect.height > 100
        ? { width: Math.floor(liveRect.width), height: Math.floor(liveRect.height) }
        : wsSize;
    setState((prev) => ({
      ...prev,
      floatingWindows: tileFloatingWindows(prev.floatingWindows, bounds),
    }));
  }, [wsSize]);

  const resetLayout = useCallback(() => {
    setState(createDefaultMultitaskState(activeReportId));
  }, [activeReportId]);

  const setRatios = useCallback(
    (patch: { leftRatio?: number; rightRatio?: number; bottomRatio?: number }) => {
      setState((prev) => ({
        ...prev,
        leftRatio:
          patch.leftRatio !== undefined ? clampRatio(patch.leftRatio, 0.18, 0.5) : prev.leftRatio,
        rightRatio:
          patch.rightRatio !== undefined ? clampRatio(patch.rightRatio, 0.2, 0.62) : prev.rightRatio,
        bottomRatio:
          patch.bottomRatio !== undefined
            ? clampRatio(patch.bottomRatio, 0.18, 0.52)
            : prev.bottomRatio,
      }));
    },
    []
  );

  return {
    state,
    wsSize,
    snapPreview,
    setSnapPreview,
    workspaceRef,
    setWorkspaceRef,
    openReportTab,
    closeReportTab,
    setDock,
    moveDock,
    updateDockConfig,
    openFloatingWindow,
    popOutDock,
    dockFloatingWindow,
    focusWindow,
    updateFloatingWindow,
    toggleMaximizeWindow,
    minimizeWindow,
    closeFloatingWindow,
    applySnapToWindow,
    snapActiveFloatingWindow,
    dropReportTabToSnap,
    toggleSplitEditor,
    toggleScratchpad,
    applyPreset,
    tileAllFloating,
    resetLayout,
    setRatios,
  };
}

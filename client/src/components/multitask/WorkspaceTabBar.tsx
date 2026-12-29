import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  X,
  Plus,
  Columns2,
  StickyNote,
  LayoutGrid,
  Sparkles,
  Eye,
  Users,
  ShieldCheck,
  RotateCcw,
  Grid2x2,
  Check,
  ExternalLink,
  Search,
  History,
  Lock,
  ChevronDown,
  Maximize2,
  Minimize2,
  PanelRight,
  MessageSquare,
} from 'lucide-react';
import type { CollaboratorPresence, ReportData } from '../../../../shared/types';
import { isFullReportLocked } from '../../../../shared/collab';
import { TopbarPresenceAvatars } from '../collab/PresencePill';
import {
  WORKSPACE_PRESETS,
  detectSnapZone,
  type FloatingWindowState,
  type SnapZone,
  type WindowKind,
  type WorkspacePresetId,
} from './windowTypes';

interface WorkspaceTabBarProps {
  reports: ReportData[];
  openTabIds: string[];
  activeReportId: string;
  collaborators?: CollaboratorPresence[];
  showCursors?: boolean;
  onToggleCursors?: () => void;
  followingSessionId?: string | null;
  onToggleFollow?: (sessionId: string) => void;
  openCommentCount?: number;
  commentsOpen?: boolean;
  onToggleComments?: () => void;
  hasSplitActive: boolean;
  hasScratchpadOpen: boolean;
  hasRightDock: boolean;
  focusMode: boolean;
  floatingWindows: FloatingWindowState[];
  workspaceRef: React.RefObject<HTMLDivElement | null>;
  onSelectTab: (reportId: string) => void;
  onCloseTab: (reportId: string) => void;
  onOpenReportInTab: (reportId: string) => void;
  onCreateBlankReport: () => void;
  onToggleSplitEditor: () => void;
  onToggleScratchpad: () => void;
  onToggleRightPreview: () => void;
  onToggleFocusMode: () => void;
  onOpenWindow: (kind: WindowKind, reportId?: string) => void;
  onApplyPreset: (preset: WorkspacePresetId) => void;
  onTileWindows: () => void;
  onResetLayout: () => void;
  onOpenCommandPalette: () => void;
  onOpenHistory: (tab?: 'history' | 'activity') => void;
  onTabDragSnapHover: (zone: SnapZone | null) => void;
  onDropReportTabToSnap: (reportId: string, zone: SnapZone) => void;
}

export const WorkspaceTabBar: React.FC<WorkspaceTabBarProps> = ({
  reports,
  openTabIds,
  activeReportId,
  collaborators = [],
  showCursors = true,
  onToggleCursors,
  followingSessionId = null,
  onToggleFollow,
  openCommentCount = 0,
  commentsOpen = false,
  onToggleComments,
  hasSplitActive,
  hasScratchpadOpen,
  hasRightDock,
  focusMode,
  floatingWindows,
  workspaceRef,
  onSelectTab,
  onCloseTab,
  onOpenReportInTab,
  onCreateBlankReport,
  onToggleSplitEditor,
  onToggleScratchpad,
  onToggleRightPreview,
  onToggleFocusMode,
  onOpenWindow,
  onApplyPreset,
  onTileWindows,
  onResetLayout,
  onOpenCommandPalette,
  onOpenHistory,
  onTabDragSnapHover,
  onDropReportTabToSnap,
}) => {
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showLayoutsMenu, setShowLayoutsMenu] = useState(false);
  const [draggingReportId, setDraggingReportId] = useState<string | null>(null);
  const activeZoneRef = useRef<SnapZone | null>(null);

  useEffect(() => {
    if (!showAddMenu && !showLayoutsMenu) return;
    const close = () => {
      setShowAddMenu(false);
      setShowLayoutsMenu(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [showAddMenu, showLayoutsMenu]);

  const tabReports = openTabIds
    .map((id) => reports.find((r) => r.id === id))
    .filter((r): r is ReportData => Boolean(r));

  const closedReports = reports.filter((r) => !openTabIds.includes(r.id));

  // Pointer-based drag from a report tab directly onto left/right/bottom workspace edges to Split!
  const handleTabPointerDown = (e: React.PointerEvent, reportId: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let startedDrag = false;

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!startedDrag && dist > 14) {
        startedDrag = true;
        setDraggingReportId(reportId);
      }
      if (!startedDrag) return;
      const ws = workspaceRef.current;
      if (!ws) return;
      const rect = ws.getBoundingClientRect();
      if (ev.clientY >= rect.top - 8) {
        const zone = detectSnapZone(ev.clientX, ev.clientY, rect, 'tab');
        if (zone !== activeZoneRef.current) {
          activeZoneRef.current = zone;
          onTabDragSnapHover(zone);
        }
      } else if (activeZoneRef.current) {
        activeZoneRef.current = null;
        onTabDragSnapHover(null);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDraggingReportId(null);
      const zone = activeZoneRef.current;
      activeZoneRef.current = null;
      onTabDragSnapHover(null);
      if (startedDrag && zone) {
        onDropReportTabToSnap(reportId, zone);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const openFloatCount = floatingWindows.filter((w) => !w.minimized).length;

  return (
    <div className="workspace-tabbar" role="region" aria-label="Open report tabs and multitasking controls">
      {/* LEFT: MULTI-REPORT TABS (DRAG ANY TAB TO WORKSPACE EDGE TO SPLIT!) + "+" OUTSIDE OVERFLOW CONTAINER */}
      <div className="report-tabs-left">
        <div className="report-tabs-scroll">
          {tabReports.map((rep) => {
            const isActive = rep.id === activeReportId;
            const isDragging = draggingReportId === rep.id;
            return (
              <div
                key={rep.id}
                className={`report-tab${isActive ? ' active' : ''}${isDragging ? ' dragging' : ''}`}
                onClick={() => onSelectTab(rep.id)}
                onPointerDown={(e) => handleTabPointerDown(e, rep.id)}
                onAuxClick={(e) => {
                  if (e.button === 1 && tabReports.length > 1) {
                    e.preventDefault();
                    onCloseTab(rep.id);
                  }
                }}
                title="Click to switch · Drag down to left or right edge to open in Split View"
              >
                <FileText size={12.5} style={{ color: isActive ? 'var(--accent)' : 'var(--text-muted)', flexShrink: 0 }} />
                <span className="report-tab-label">{rep.projectName || rep.title || 'Untitled Report'}</span>
                {isFullReportLocked(rep) && (
                  <Lock size={11} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                )}
                {tabReports.length > 1 && (
                  <button
                    type="button"
                    className="report-tab-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(rep.id);
                    }}
                    title="Close tab (report stays saved)"
                  >
                    <X size={11.5} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* "+" Open another saved report tab or create new (outside overflow-x:auto so popover never clips!) */}
        <div style={{ position: 'relative', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`report-tab-add${showAddMenu ? ' active' : ''}`}
            onClick={() => {
              setShowLayoutsMenu(false);
              setShowAddMenu((v) => !v);
            }}
            title="Open another report in a new tab or side-by-side"
          >
            <Plus size={13.5} />
          </button>

          {showAddMenu && (
            <div className="member-menu-popover popover-left" style={{ minWidth: 268, zIndex: 96 }}>
              <div className="member-menu-header">
                <div style={{ fontWeight: 600, fontSize: 12 }}>Open Report in Tab</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Tip: Drag any open tab to screen edges to split
                </div>
              </div>
              {closedReports.length > 0 ? (
                closedReports.slice(0, 10).map((rep) => (
                  <div key={rep.id} className="tab-picker-row">
                    <button
                      type="button"
                      className="member-menu-item"
                      style={{ flex: 1 }}
                      onClick={() => {
                        setShowAddMenu(false);
                        onOpenReportInTab(rep.id);
                      }}
                    >
                      <FileText size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {rep.projectName || rep.title || 'Untitled Report'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="pane-icon-btn"
                      title="Open side-by-side in Split View"
                      onClick={() => {
                        setShowAddMenu(false);
                        onDropReportTabToSnap(rep.id, 'dock-right');
                      }}
                    >
                      <Columns2 size={12.5} />
                    </button>
                  </div>
                ))
              ) : (
                <div style={{ padding: '8px 12px', fontSize: 11.5, color: 'var(--text-muted)' }}>
                  All saved reports are already open in tabs.
                </div>
              )}
              <div className="menu-divider" />
              <button
                type="button"
                className="member-menu-item"
                onClick={() => {
                  setShowAddMenu(false);
                  onCreateBlankReport();
                }}
              >
                <Plus size={13.5} style={{ color: 'var(--accent)' }} />
                <span>New Blank Report Tab</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT: LIVE PRESENCE + CLEAN GROUPED CONTROLS */}
      <div className="multitask-controls" data-tour="multitask-controls">
        <TopbarPresenceAvatars
          collaborators={collaborators}
          align="right"
          showCursors={showCursors}
          onToggleCursors={onToggleCursors}
          followingSessionId={followingSessionId}
          onToggleFollow={onToggleFollow}
        />

        {onToggleComments && (
          <button
            type="button"
            className={`mt-chip-btn${commentsOpen ? ' active' : ''}`}
            onClick={onToggleComments}
            title="Review Comments & @Mentions"
          >
            <MessageSquare size={12.5} />
            <span>Comments</span>
            {openCommentCount > 0 && <span className="mt-count-dot">{openCommentCount}</span>}
          </button>
        )}

        <button
          type="button"
          data-tour="btn-cmd-palette"
          className="mt-chip-btn cmd-trigger-chip"
          onClick={onOpenCommandPalette}
          title="Open Global Command Palette (⌘/Ctrl + K)"
        >
          <Search size={12.5} />
          <span>Search</span>
          <kbd className="mt-kbd">⌘K</kbd>
        </button>

        <button
          type="button"
          data-tour="btn-history"
          className="mt-chip-btn"
          onClick={() => onOpenHistory('history')}
          title="Version History & Activity Log (Alt + H)"
        >
          <History size={12.5} />
          <span>History</span>
        </button>

        <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`mt-chip-btn${showLayoutsMenu || hasSplitActive || hasScratchpadOpen || openFloatCount > 0 ? ' active' : ''}`}
            onClick={() => {
              setShowAddMenu(false);
              setShowLayoutsMenu((v) => !v);
            }}
            title="Workspace views, Split View, Notes, Floating Windows & Layouts"
          >
            <LayoutGrid size={12.5} />
            <span>Workspace</span>
            {openFloatCount > 0 && <span className="mt-count-dot">{openFloatCount}</span>}
            <ChevronDown size={11.5} style={{ opacity: 0.7 }} />
          </button>

          {showLayoutsMenu && (
            <div className="member-menu-popover layouts-popover">
              <div className="member-menu-header">
                <div style={{ fontWeight: 700, fontSize: 12.5 }}>Workspace &amp; Multitasking</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Drag any window or report tab to screen edges to snap
                </div>
              </div>

              <div className="layouts-quick-toggles">
                <button
                  type="button"
                  className={`layout-win-chip${hasSplitActive ? ' active' : ''}`}
                  onClick={() => {
                    setShowLayoutsMenu(false);
                    onToggleSplitEditor();
                  }}
                >
                  <Columns2 size={13} />
                  <span>Split View</span>
                  <kbd className="mt-kbd" style={{ marginLeft: 'auto' }}>Alt+S</kbd>
                </button>
                <button
                  type="button"
                  className={`layout-win-chip${hasScratchpadOpen ? ' active' : ''}`}
                  onClick={() => {
                    setShowLayoutsMenu(false);
                    onToggleScratchpad();
                  }}
                >
                  <StickyNote size={13} />
                  <span>Notes</span>
                  <kbd className="mt-kbd" style={{ marginLeft: 'auto' }}>Alt+N</kbd>
                </button>
                <button
                  type="button"
                  className={`layout-win-chip${hasRightDock ? ' active' : ''}`}
                  onClick={() => {
                    setShowLayoutsMenu(false);
                    onToggleRightPreview();
                  }}
                >
                  <PanelRight size={13} />
                  <span>{hasRightDock ? 'Hide Preview' : 'Show Preview'}</span>
                  <kbd className="mt-kbd" style={{ marginLeft: 'auto' }}>Alt+R</kbd>
                </button>
                <button
                  type="button"
                  className={`layout-win-chip${focusMode ? ' active' : ''}`}
                  onClick={() => {
                    setShowLayoutsMenu(false);
                    onToggleFocusMode();
                  }}
                >
                  {focusMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span>{focusMode ? 'Exit Focus' : 'Focus'}</span>
                  <kbd className="mt-kbd" style={{ marginLeft: 'auto' }}>⌘\</kbd>
                </button>
              </div>

              <div className="menu-divider" />
              <div className="layouts-section-title">Split-Screen Presets</div>
              <div className="layouts-preset-list">
                {WORKSPACE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="layout-preset-item"
                    onClick={() => {
                      setShowLayoutsMenu(false);
                      onApplyPreset(p.id);
                    }}
                  >
                    <span className={`layout-mini-thumb ${p.id}`} aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <div className="menu-item-stack">
                      <span>{p.name}</span>
                      <small>{p.description}</small>
                    </div>
                  </button>
                ))}
              </div>

              <div className="menu-divider" />
              <div className="layouts-section-title">Pop Out Floating Windows</div>
              <div className="layouts-window-grid">
                {[
                  { kind: 'secondary_editor' as WindowKind, label: 'Split Report', icon: <Columns2 size={13} /> },
                  { kind: 'preview' as WindowKind, label: 'Preview', icon: <Eye size={13} /> },
                  { kind: 'ai' as WindowKind, label: 'AI Copilot', icon: <Sparkles size={13} /> },
                  { kind: 'scratchpad' as WindowKind, label: 'Scratchpad', icon: <StickyNote size={13} /> },
                  { kind: 'directory' as WindowKind, label: 'Directory', icon: <Users size={13} /> },
                  { kind: 'audit' as WindowKind, label: 'Live Audit', icon: <ShieldCheck size={13} /> },
                ].map((item) => {
                  const isOpen = floatingWindows.some((w) => w.kind === item.kind && !w.minimized);
                  return (
                    <button
                      key={item.kind}
                      type="button"
                      className={`layout-win-chip${isOpen ? ' active' : ''}`}
                      onClick={() => {
                        setShowLayoutsMenu(false);
                        onOpenWindow(item.kind);
                      }}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                      {isOpen ? <Check size={11} style={{ marginLeft: 'auto' }} /> : <ExternalLink size={10.5} style={{ marginLeft: 'auto', opacity: 0.6 }} />}
                    </button>
                  );
                })}
              </div>

              <div className="menu-divider" />
              <div style={{ display: 'flex', gap: 6, padding: '4px 8px 6px' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={openFloatCount === 0}
                  onClick={() => {
                    setShowLayoutsMenu(false);
                    onTileWindows();
                  }}
                >
                  <Grid2x2 size={12.5} /> Tile Windows
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => {
                    setShowLayoutsMenu(false);
                    onResetLayout();
                  }}
                >
                  <RotateCcw size={12.5} /> Reset
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

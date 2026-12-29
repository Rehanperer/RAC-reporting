import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Rocket,
  FilePlus2,
  FileUp,
  Copy,
  Trash2,
  Sun,
  Moon,
  Monitor,
  Palette,
  FileEdit,
  Upload,
  FileJson,
  FolderOpen,
  CheckCircle2,
  Users,
  Printer,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  PanelLeft,
  PanelRight,
  Cloud,
  RefreshCw,
  LogOut,
  AlertTriangle,
  User,
  HelpCircle,
  Keyboard,
  Plus,
  Sparkles,
  Sliders,
  Columns2,
  StickyNote,
  Eye,
  ExternalLink,
  X,
  Lock,
  History,
  Activity,
  Search,
  Bookmark,
  Calendar,
  BookOpen,
  Wallet,
  Megaphone,
  Handshake,
  Trophy,
  Camera,
  Star,
  Wrench,
  Share2,
} from 'lucide-react';
import {
  computeReportTotals,
  createDefaultClubDirectory,
  createDefaultDesignConfig,
  createEmptyReport,
  type ClubDirectory,
  type CollaboratorPresence,
  type DesignConfig,
  type DesignPageKey,
  type LocalCursorPayload,
  type LockableSectionKey,
  type ReportCommentThread,
  type ReportData,
  type ReportSnapshotRecord,
  type SavedTemplatePreset,
  type TemplateMetadata,
} from '../../shared/types';
import {
  applySafeAutoFixes,
  mergeReportsIntoDirectory,
  runPreSubmissionAudit,
} from '../../shared/audit';
import {
  LOCKABLE_SECTION_LABELS,
  enforceReportLocks,
  getActiveSectionLock,
  isFullReportLocked,
} from '../../shared/collab';
import { threeWayMergeReports } from '../../shared/autoMerge';
import {
  BULK_TABLE_META,
  type BulkImportPreviewResult,
  type BulkTableTarget,
} from '../../shared/bulkImport';
import { createSamplePracticeReport } from '../../shared/sampleReport';
import {
  deleteReport,
  deleteTemplatePreset,
  getMeta,
  listReports,
  listTemplatePresets,
  loadClubDirectory,
  saveClubDirectory,
  saveReport,
  saveReportsBatch,
  saveTemplatePreset,
  setMeta,
} from './state/db';
import { useTheme } from './state/useTheme';
import { useViewportMode, useVirtualKeyboardOpen } from './hooks/useMobile';
import { useMultitaskWorkspace } from './hooks/useMultitaskWorkspace';
import {
  WINDOW_META,
  computeSafeHorizontalSplits,
  getSnapZonePreviewRect,
  type DockSlot,
  type DockedPaneConfig,
  type WindowKind,
} from './components/multitask/windowTypes';
import { WorkspaceTabBar } from './components/multitask/WorkspaceTabBar';
import { DockedPaneFrame } from './components/multitask/DockedPaneFrame';
import { FloatingWindow } from './components/multitask/FloatingWindow';
import { ScratchpadPanel } from './components/multitask/ScratchpadPanel';
import { SecondaryEditorPane } from './components/multitask/SecondaryEditorPane';
import { exportDocxFile, fetchTemplateMetadata } from './api/client';
import {
  cloudDeleteReport,
  cloudDeleteTemplate,
  cloudGetReport,
  cloudListReports,
  cloudListTemplates,
  cloudLoadDirectory,
  cloudSaveDirectory,
  cloudSaveReport,
  cloudSaveTemplate,
  fetchSession,
  liftInlineImagesToBlob,
  logoutFromClubWorkspace,
  type SaveReportConflictError,
  type SessionInfo,
} from './api/cloud';
import {
  createReportComment,
  createReportSnapshot,
  getPresenceTabId,
  listReportComments,
  recordWorkspaceActivity,
  removeReportComment,
  replyReportComment,
  resolveReportComment,
  sendPresenceHeartbeat,
  sendPresenceLeave,
} from './api/collab';
import { SectionPresenceBanner } from './components/collab/PresencePill';
import { colorForCollaborator, computeAnchoredCursor, LiveCursorsOverlay } from './components/collab/LiveCursorsOverlay';
import {
  extractShareTokenFromUrl,
  resolveShareToken,
  type ShareResolveResult,
} from './api/share';
import { LockControlsBar } from './components/collab/LockControlsBar';
import { ClubLoginScreen } from './components/auth/ClubLoginScreen';
import {
  HelpGuideModal,
  InteractiveTourOverlay,
  OnboardingWelcomeModal,
  TOUR_STEPS,
  type TourTryAction,
} from './components/onboarding/InteractiveOnboarding';
import { FormSections, type SectionId } from './components/form/FormSections';
import type { DesignSelection } from './components/design/selectionTypes';
import {
  MobileBottomNav,
  MobileExportSheet,
  MobileMoreSheet,
  MobileNewSheet,
  MobileSectionSheet,
  MobileSectionStrip,
  MobileTopBar,
  type MobileTab,
} from './components/mobile/MobileChrome';
import {
  ExportRocketOverlay,
  TopActivityBar,
  WorkspaceLoader,
  type RocketLaunchState,
} from './components/ui/MotionEffects';
import { ReportProgressCard } from './components/ui/ReportProgressCard';
import {
  ArcFlightOverlay,
  IconToSearchBar,
  SlidingSegmented,
  TextMorph,
  launchArcBadge,
  useDelegatedCardEdgeGlow,
} from './components/ui/MotionPrimitives';

const PreviewPane = lazy(() =>
  import('./components/preview/PreviewPane').then((m) => ({ default: m.PreviewPane }))
);
const PrintSheet = lazy(() =>
  import('./components/print/PrintSheet').then((m) => ({ default: m.PrintSheet }))
);
const ShareLinkModal = lazy(() =>
  import('./components/share/ShareLinkModal').then((m) => ({ default: m.ShareLinkModal }))
);
const SharedReportView = lazy(() =>
  import('./components/share/SharedReportView').then((m) => ({ default: m.SharedReportView }))
);
const SectionCommentsDrawer = lazy(() =>
  import('./components/collab/SectionCommentsDrawer').then((m) => ({
    default: m.SectionCommentsDrawer,
  }))
);

const PhotoSection = lazy(() =>
  import('./components/photos/PhotoSection').then((m) => ({ default: m.PhotoSection }))
);
const DesignRibbon = lazy(() =>
  import('./components/design/DesignRibbon').then((m) => ({ default: m.DesignRibbon }))
);
const InteractiveDocCanvas = lazy(() =>
  import('./components/design/InteractiveDocCanvas').then((m) => ({
    default: m.InteractiveDocCanvas,
  }))
);
const DesignInspector = lazy(() =>
  import('./components/design/DesignInspector').then((m) => ({ default: m.DesignInspector }))
);
const ClubDirectoryModal = lazy(() =>
  import('./components/directory/ClubDirectoryModal').then((m) => ({
    default: m.ClubDirectoryModal,
  }))
);
const AuditModal = lazy(() =>
  import('./components/audit/AuditModal').then((m) => ({ default: m.AuditModal }))
);
const KeyboardShortcutsModal = lazy(() =>
  import('./components/onboarding/KeyboardShortcutsModal').then((m) => ({
    default: m.KeyboardShortcutsModal,
  }))
);
const ImportDocxModal = lazy(() =>
  import('./components/import/ImportDocxModal').then((m) => ({
    default: m.ImportDocxModal,
  }))
);
const AiAssistantDrawer = lazy(() =>
  import('./components/ai/AiAssistantDrawer').then((m) => ({
    default: m.AiAssistantDrawer,
  }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/command/CommandPaletteModal').then((m) => ({
    default: m.CommandPaletteModal,
  }))
);
const BulkTableImportModal = lazy(() =>
  import('./components/import/BulkTableImportModal').then((m) => ({
    default: m.BulkTableImportModal,
  }))
);
const HistoryAndActivityModal = lazy(() =>
  import('./components/collab/HistoryAndActivityModal').then((m) => ({
    default: m.HistoryAndActivityModal,
  }))
);

interface NavSubItem {
  id: string;
  label: string;
}

type SidebarGroupId = 'setup' | 'core' | 'impact' | 'media';

const SIDEBAR_GROUPS: Array<{ id: SidebarGroupId; label: string }> = [
  { id: 'setup', label: 'Setup' },
  { id: 'core', label: 'Core Details' },
  { id: 'impact', label: 'PR & Outcomes' },
  { id: 'media', label: 'Media & Summary' },
];

const SECTION_ICONS: Record<SectionId, { icon: React.ReactNode; tone: string }> = {
  cover: { icon: <Bookmark size={13} />, tone: 'blue' },
  sec01: { icon: <Calendar size={13} />, tone: 'blue' },
  sec02: { icon: <BookOpen size={13} />, tone: 'violet' },
  sec03: { icon: <Users size={13} />, tone: 'violet' },
  sec04: { icon: <Wallet size={13} />, tone: 'emerald' },
  sec05: { icon: <Megaphone size={13} />, tone: 'rose' },
  sec06: { icon: <Handshake size={13} />, tone: 'amber' },
  sec07: { icon: <Trophy size={13} />, tone: 'amber' },
  sec08: { icon: <Camera size={13} />, tone: 'rose' },
  summary: { icon: <Star size={13} />, tone: 'emerald' },
};

const SECTIONS: Array<{
  id: SectionId;
  group: SidebarGroupId;
  label: string;
  warnKey?: string;
  subItems?: NavSubItem[];
}> = [
  { id: 'cover', group: 'setup', label: 'Cover Page' },
  { id: 'sec01', group: 'setup', label: '01 Initial', warnKey: '01 Initial' },
  {
    id: 'sec02',
    group: 'core',
    label: '02 Description',
    warnKey: '02 Description',
    subItems: [
      { id: 'sec02-desc', label: 'Description & Focus' },
      { id: 'sec02-obj', label: 'Objectives & How Met' },
      { id: 'sec02-sdg', label: 'SDGs (1–17)' },
      { id: 'sec02-rotary', label: 'Rotary Focus & Other' },
    ],
  },
  {
    id: 'sec03',
    group: 'core',
    label: '03 Committee & Attendance',
    warnKey: '03 Committee & Attendance',
    subItems: [
      { id: 'sec03-chairs', label: 'Project Chairs' },
      { id: 'sec03-committee', label: 'Project Committee' },
      { id: 'sec03-rotaract', label: 'Rotaract Attendance' },
      { id: 'sec03-other', label: 'DSC & Other' },
    ],
  },
  {
    id: 'sec04',
    group: 'core',
    label: '04 Finance',
    warnKey: '04 Finance',
    subItems: [
      { id: 'sec04-incomes', label: 'Incomes' },
      { id: 'sec04-expenses', label: 'Expenses & Balance' },
    ],
  },
  {
    id: 'sec05',
    group: 'impact',
    label: '05 Planning & PR',
    warnKey: '05 Planning',
    subItems: [
      { id: 'sec05-plan', label: 'Project Planning' },
      { id: 'sec05-timeline', label: 'PR Timeline' },
      { id: 'sec05-links', label: 'PR Links' },
    ],
  },
  {
    id: 'sec06',
    group: 'impact',
    label: '06 Stakeholders',
    subItems: [
      { id: 'sec06-beneficiaries', label: 'Beneficiaries' },
      { id: 'sec06-partners', label: 'Partners' },
    ],
  },
  {
    id: 'sec07',
    group: 'impact',
    label: '07 Outcomes & Scope',
    subItems: [
      { id: 'sec07-short', label: 'Short Term' },
      { id: 'sec07-long', label: 'Long Term' },
      { id: 'sec07-scope', label: 'Scope for Improvement' },
    ],
  },
  { id: 'sec08', group: 'media', label: '08 Photographs' },
  { id: 'summary', group: 'media', label: 'Annual Report Summary' },
];

function newReportId(): string {
  return `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const App: React.FC = () => {
  const { preference, setPreference, resolvedTheme } = useTheme();
  const { isMobile } = useViewportMode();
  const mobileKeyboardOpen = useVirtualKeyboardOpen(isMobile);

  const [mobileTab, setMobileTab] = useState<MobileTab>('write');
  const [mobileSheet, setMobileSheet] = useState<'sections' | 'export' | 'new' | 'more' | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [syncConflict, setSyncConflict] = useState<{ latestReport: ReportData } | null>(null);
  const [showMemberMenu, setShowMemberMenu] = useState(false);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [refreshingCloud, setRefreshingCloud] = useState(false);

  const [metadata, setMetadata] = useState<TemplateMetadata | null>(null);
  const [reports, setReports] = useState<ReportData[]>([]);
  const [activeReport, setActiveReport] = useState<ReportData | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplatePreset[]>([]);
  const [directory, setDirectory] = useState<ClubDirectory>(createDefaultClubDirectory);
  const [activeSection, setActiveSection] = useState<SectionId>('cover');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [highlightedSubSection, setHighlightedSubSection] = useState<string | null>(null);
  const [appMode, setAppMode] = useState<'data' | 'design'>('data');
  const [focusMode, setFocusMode] = useState(false);

  const editorScrollRef = useRef<HTMLDivElement>(null);
  const directoryRef = useRef<ClubDirectory>(directory);
  directoryRef.current = directory;
  const activeReportRef = useRef<ReportData | null>(activeReport);
  activeReportRef.current = activeReport;

  // Design Mode undo/redo stacks & interactive canvas state
  const [designPast, setDesignPast] = useState<DesignConfig[]>([]);
  const [designFuture, setDesignFuture] = useState<DesignConfig[]>([]);
  const [designSelection, setDesignSelection] = useState<DesignSelection>(null);
  const [designActivePage, setDesignActivePage] = useState<Exclude<DesignPageKey, 'header'>>('cover');
  const [designZoom, setDesignZoom] = useState(0.85);
  const [designAutoFit, setDesignAutoFit] = useState(true);
  const [designSnap, setDesignSnap] = useState(true);
  const [showAccurateModal, setShowAccurateModal] = useState(false);

  // UI state (responsive initial defaults for narrow windows)
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 860 : true
  );
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 960 : true
  );
  const prevVwRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1440);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [exporting, setExporting] = useState(false);
  const [rocketState, setRocketState] = useState<RocketLaunchState | null>(null);
  const [showReportsModal, setShowReportsModal] = useState(false);
  const [reportsModalQuery, setReportsModalQuery] = useState('');
  const editorCardGlow = useDelegatedCardEdgeGlow();
  const [showImportDocxModal, setShowImportDocxModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(() => extractShareTokenFromUrl());
  const [shareLoading, setShareLoading] = useState<boolean>(() => Boolean(extractShareTokenFromUrl()));
  const [shareResult, setShareResult] = useState<ShareResolveResult | null>(null);
  const pendingShareReportIdRef = useRef<string | null>(null);
  const [showDirectoryModal, setShowDirectoryModal] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [queuedAiPrompt, setQueuedAiPrompt] = useState<string | null>(null);
  const [showMobileScratchpad, setShowMobileScratchpad] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [bulkImportModal, setBulkImportModal] = useState<{
    open: boolean;
    target: BulkTableTarget;
    reportId: string | null;
  }>({ open: false, target: 'committee', reportId: null });
  const [historyModal, setHistoryModal] = useState<{
    open: boolean;
    tab: 'history' | 'activity';
  }>({ open: false, tab: 'history' });
  const [collaborators, setCollaborators] = useState<CollaboratorPresence[]>([]);
  const [followingSessionId, setFollowingSessionId] = useState<string | null>(null);
  const [comments, setComments] = useState<ReportCommentThread[]>([]);
  const [showCommentsDrawer, setShowCommentsDrawer] = useState(false);
  const lastSyncedReportMapRef = useRef<Map<string, ReportData>>(new Map());
  const autoMergingRef = useRef<boolean>(false);
  const [showLiveCursors, setShowLiveCursors] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rac_live_cursors_v1') !== '0';
    } catch {
      return true;
    }
  });
  const [remoteUpdate, setRemoteUpdate] = useState<{
    version: number;
    updatedBy: string | null;
  } | null>(null);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const lockWarnThrottleRef = useRef<number>(0);
  const localCursorRef = useRef<LocalCursorPayload | null | undefined>(undefined);
  const lastCursorMoveTsRef = useRef<number>(0);
  const dirtyCursorRef = useRef<boolean>(false);
  const broadcastCursorRef = useRef<((cursor: LocalCursorPayload | null) => void) | null>(null);
  const lastBroadcastTsRef = useRef<number>(0);
  const hasTeammatesRef = useRef<boolean>(false);
  const immediatePulseRef = useRef<(() => void) | null>(null);
  const lastImmediateTsRef = useRef<number>(0);
  const [auditModalState, setAuditModalState] = useState<{ open: boolean; fromExport: boolean }>({
    open: false,
    fromExport: false,
  });
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const rocketTimerRef = useRef<number | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef<SessionInfo | null>(session);
  sessionRef.current = session;

  useEffect(() => {
    if (!showNewMenu && !showToolsMenu && !showMemberMenu) return;
    const closeAll = () => {
      setShowNewMenu(false);
      setShowToolsMenu(false);
      setShowMemberMenu(false);
    };
    window.addEventListener('click', closeAll);
    return () => window.removeEventListener('click', closeAll);
  }, [showNewMenu, showToolsMenu, showMemberMenu]);

  useEffect(() => {
    return () => {
      if (rocketTimerRef.current) window.clearTimeout(rocketTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const isCloudMode = session?.mode === 'cloud' && session.authenticated;
  const actorName = session?.memberName || 'Club Member';

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Warn before closing tab if a save is still in flight
  useEffect(() => {
    if (saveState !== 'saving') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveState]);

  // 1. Check workspace authentication session on boot
  useEffect(() => {
    fetchSession()
      .then(setSession)
      .catch(() => setSession({ mode: 'local', authenticated: true }));
  }, []);

  // 1b. Resolve /s/<token> shareable link on boot (guests -> read-only preview; logged-in -> direct editor)
  useEffect(() => {
    if (!shareToken) return;
    let cancelled = false;
    setShareLoading(true);
    fetchTemplateMetadata()
      .then((m) => {
        if (!cancelled) setMetadata(m);
      })
      .catch(() => {});

    resolveShareToken(shareToken)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.mode === 'editor') {
          pendingShareReportIdRef.current = res.reportId;
          setShareToken(null);
          setShareResult(null);
          try {
            window.history.replaceState({}, '', '/');
          } catch {
            // ignore history restriction
          }
          notify('Opened shared report in edit mode.');
        } else {
          setShareResult(res);
        }
      })
      .finally(() => {
        if (!cancelled) setShareLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shareToken, notify]);

  const handleSessionExpired = useCallback(() => {
    setSession({ mode: 'cloud', authenticated: false });
    notify('Your club session expired or was signed out. Please sign in again.');
  }, [notify]);

  // 2. Load metadata + reports, templates, and Club Directory once authenticated
  const loadWorkspaceData = useCallback(
    async (mode: 'local' | 'cloud', showToast = false) => {
      try {
        setRefreshingCloud(true);
        const lastId = await getMeta<string>('activeReportId');

        if (mode === 'cloud') {
          let [loadedReports, loadedTemplates, loadedDir] = await Promise.all([
            cloudListReports(),
            cloudListTemplates(),
            cloudLoadDirectory(),
          ]);

          // First-time cloud bootstrap: if Neon is empty, preserve any non-empty local drafts!
          if (loadedReports.length === 0) {
            const localReports = await listReports();
            const nonEmptyLocal = localReports.filter(
              (r) => r.projectName.trim() || r.projectDescription.trim() || r.photos.length > 0
            );
            if (nonEmptyLocal.length > 0) {
              const migrated: ReportData[] = [];
              for (const lr of nonEmptyLocal) {
                const prepared = await liftInlineImagesToBlob(lr);
                const saved = await cloudSaveReport(prepared, { force: true });
                migrated.push(saved);
              }
              loadedReports = migrated;
              notify(`Synced ${migrated.length} existing local draft(s) to the Shared Club Workspace.`);
            } else {
              const initial = createEmptyReport(newReportId(), 'My First Project Report');
              const saved = await cloudSaveReport(initial, { force: true });
              loadedReports = [saved];
            }
          }

          setSavedTemplates(loadedTemplates);
          const { directory: syncedDir, changed } = mergeReportsIntoDirectory(loadedDir, loadedReports);
          if (changed) {
            await cloudSaveDirectory(syncedDir);
          }
          await saveClubDirectory(syncedDir);
          setDirectory(syncedDir);

          await saveReportsBatch(loadedReports);
          for (const lr of loadedReports) {
            lastSyncedReportMapRef.current.set(lr.id, structuredClone(lr));
          }

          setReports(loadedReports);
          setSyncConflict(null);
          setRemoteUpdate(null);
          setActiveReport((cur) => {
            const shareTargetId = pendingShareReportIdRef.current;
            if (shareTargetId) {
              const target = loadedReports.find((r) => r.id === shareTargetId);
              if (target) {
                pendingShareReportIdRef.current = null;
                void setMeta('activeReportId', target.id);
                return target;
              }
            }
            const keepId = cur?.id || lastId;
            return loadedReports.find((r) => r.id === keepId) ?? loadedReports[0];
          });
          if (showToast) notify('Synced latest club reports & directory from cloud.');
        } else {
          const [loadedReports, loadedTemplates, loadedDir] = await Promise.all([
            listReports(),
            listTemplatePresets(),
            loadClubDirectory(),
          ]);
          setSavedTemplates(loadedTemplates);
          const { directory: syncedDir, changed } = mergeReportsIntoDirectory(loadedDir, loadedReports);
          if (changed) {
            await saveClubDirectory(syncedDir);
          }
          setDirectory(syncedDir);
          if (loadedReports.length === 0) {
            const initial = createEmptyReport(newReportId(), 'My First Project Report');
            await saveReport(initial);
            await setMeta('activeReportId', initial.id);
            setReports([initial]);
            setActiveReport(initial);
          } else {
            setReports(loadedReports);
            const found = loadedReports.find((r) => r.id === lastId) ?? loadedReports[0];
            setActiveReport(found);
          }
        }
      } catch (err) {
        if ((err as Error).message === 'SESSION_EXPIRED') {
          handleSessionExpired();
          return;
        }
        notify(`Workspace sync error: ${(err as Error).message}`);
      } finally {
        setRefreshingCloud(false);
      }
    },
    [handleSessionExpired, notify]
  );

  useEffect(() => {
    if (!session || !session.authenticated) return;
    fetchTemplateMetadata()
      .then(setMetadata)
      .catch((err) => notify(`Template load error: ${(err as Error).message}`));
    void loadWorkspaceData(session.mode, false);
  }, [session, loadWorkspaceData, notify]);

  // Autosave to IndexedDB + Neon Cloud (when in Cloud mode) + auto-sync Club Directory
  const persistReport = useCallback(
    async (rep: ReportData, force = false) => {
      setSaveState('saving');
      const stamped = { ...rep, updatedAt: new Date().toISOString() };
      await saveReport(stamped);

      if (sessionRef.current?.mode === 'cloud' && sessionRef.current.authenticated) {
        try {
          const prepared = await liftInlineImagesToBlob(stamped);
          const saved = await cloudSaveReport(prepared, {
            expectedVersion: force ? undefined : prepared.version,
            force,
          });
          await saveReport(saved);
          lastSyncedReportMapRef.current.set(saved.id, structuredClone(saved));
          setSyncConflict(null);
          setRemoteUpdate(null);

          // Update ONLY sync metadata on activeReport so we never clobber in-progress typing
          setActiveReport((cur) =>
            cur && cur.id === saved.id
              ? {
                  ...cur,
                  version: saved.version,
                  updatedBy: saved.updatedBy,
                  updatedAt: saved.updatedAt,
                }
              : cur
          );
          setReports((prev) => {
            const exists = prev.some((r) => r.id === saved.id);
            const next = exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
            return next.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
          });

          const { directory: nextDir, changed } = mergeReportsIntoDirectory(directoryRef.current, [saved]);
          if (changed) {
            setDirectory(nextDir);
            await saveClubDirectory(nextDir);
            void cloudSaveDirectory(nextDir).catch(() => {});
          }
          setSaveState('saved');
          return;
        } catch (err) {
          const maybeConflict = err as SaveReportConflictError;
          if (maybeConflict.conflict && maybeConflict.latestReport) {
            const remote = maybeConflict.latestReport;
            const base = lastSyncedReportMapRef.current.get(stamped.id);
            if (base && !force) {
              const mergeRes = threeWayMergeReports(base, stamped, remote);
              if (mergeRes.conflicts.length === 0) {
                try {
                  const preparedMerged = await liftInlineImagesToBlob(mergeRes.merged);
                  const savedMerged = await cloudSaveReport(preparedMerged, {
                    expectedVersion: remote.version,
                  });
                  await saveReport(savedMerged);
                  lastSyncedReportMapRef.current.set(savedMerged.id, structuredClone(savedMerged));
                  setSyncConflict(null);
                  setRemoteUpdate(null);
                  setActiveReport((cur) => (cur && cur.id === savedMerged.id ? savedMerged : cur));
                  setReports((prev) =>
                    prev
                      .map((r) => (r.id === savedMerged.id ? savedMerged : r))
                      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
                  );
                  setSaveState('saved');
                  if (mergeRes.remoteAppliedFields.length > 0) {
                    notify(
                      `Auto-merged ${mergeRes.remoteAppliedFields.slice(0, 2).join(', ')} from ${remote.updatedBy || 'teammate'}.`
                    );
                  }
                  return;
                } catch {
                  // Fall through to manual conflict UI if second race occurred
                }
              }
            }
            setSyncConflict({ latestReport: remote });
            setSaveState('error');
            notify(`Conflict: updated by ${remote.updatedBy || 'a teammate'}.`);
            return;
          }
          if ((err as Error).message === 'SESSION_EXPIRED') {
            setSaveState('error');
            handleSessionExpired();
            return;
          }
          setSaveState('error');
          notify(`Cloud save failed (kept locally): ${(err as Error).message}`);
          return;
        }
      }

      setReports((prev) => {
        const exists = prev.some((r) => r.id === stamped.id);
        const next = exists ? prev.map((r) => (r.id === stamped.id ? stamped : r)) : [stamped, ...prev];
        return next.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      });

      const { directory: nextDir, changed } = mergeReportsIntoDirectory(directoryRef.current, [stamped]);
      if (changed) {
        setDirectory(nextDir);
        await saveClubDirectory(nextDir);
      }
      setSaveState('saved');
    },
    [handleSessionExpired, notify]
  );

  const selectSection = useCallback((secId: SectionId) => {
    setActiveSection(secId);
    setDesignActivePage(secId as Exclude<DesignPageKey, 'header'>);
    const sec = SECTIONS.find((s) => s.id === secId);
    setExpandedSections(sec?.subItems?.length ? { [secId]: true } : {});
    if (editorScrollRef.current) {
      editorScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const navigateToSubSection = useCallback(
    (secId: SectionId, subId?: string) => {
      selectSection(secId);
      if (subId) {
        setHighlightedSubSection(subId);
        window.setTimeout(() => {
          const container = editorScrollRef.current;
          const target = container?.querySelector(`[data-subsection="${subId}"]`);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 60);
        window.setTimeout(() => {
          setHighlightedSubSection((cur) => (cur === subId ? null : cur));
        }, 2200);
      }
    },
    [selectSection]
  );

  const notifyLockedAttempt = useCallback(
    (sections: LockableSectionKey[]) => {
      const now = Date.now();
      if (now - lockWarnThrottleRef.current < 1800) return;
      lockWarnThrottleRef.current = now;
      const names = sections.map((s) => LOCKABLE_SECTION_LABELS[s] || s).join(', ');
      notify(`Read-only: ${names} is locked. Unlock it first to edit.`);
    },
    [notify]
  );

  const updateActiveReport = useCallback(
    (updater: (prev: ReportData) => ReportData) => {
      setActiveReport((prev) => {
        if (!prev) return prev;
        const rawNext = updater(prev);
        const { safeReport, blockedSections } = enforceReportLocks(prev, rawNext);
        if (blockedSections.length > 0) {
          notifyLockedAttempt(blockedSections);
        }
        if (safeReport === prev) return prev;
        setSaveState('saving');
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = window.setTimeout(() => {
          void persistReport(safeReport);
        }, 450);
        return safeReport;
      });
    },
    [notifyLockedAttempt, persistReport]
  );

  const allReportIds = useMemo(() => reports.map((r) => r.id), [reports]);
  const mt = useMultitaskWorkspace({
    activeReportId: activeReport?.id,
    allReportIds,
    activeSection,
  });

  const secondarySaveTimersRef = useRef<Record<string, number>>({});
  const updateReportById = useCallback(
    (reportId: string, updater: (prev: ReportData) => ReportData) => {
      if (activeReportRef.current?.id === reportId) {
        updateActiveReport(updater);
        return;
      }
      setReports((prev) =>
        prev.map((rep) => {
          if (rep.id !== reportId) return rep;
          const rawNext = updater(rep);
          const { safeReport, blockedSections } = enforceReportLocks(rep, rawNext);
          if (blockedSections.length > 0) {
            notifyLockedAttempt(blockedSections);
          }
          setSaveState('saving');
          const oldTimer = secondarySaveTimersRef.current[reportId];
          if (oldTimer) window.clearTimeout(oldTimer);
          secondarySaveTimersRef.current[reportId] = window.setTimeout(() => {
            void persistReport(safeReport);
          }, 500);
          return safeReport;
        })
      );
    },
    [notifyLockedAttempt, persistReport, updateActiveReport]
  );

  // Live Teammate Presence, Canva-Style Live Cursors & Proactive Remote-Update Detection (Cloud Mode)
  const presenceSection = appMode === 'design' ? 'design' : activeSection;
  const activeReportIdForPresence = activeReport?.id ?? null;

  const handleToggleLiveCursors = useCallback(() => {
    setShowLiveCursors((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('rac_live_cursors_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      notify(next ? 'Live teammate cursors enabled.' : 'Live teammate cursors hidden.');
      return next;
    });
  }, [notify]);

  const handleLocalCursorEvent = useCallback(
    (cursor: LocalCursorPayload | null, immediate = false) => {
      localCursorRef.current = cursor;
      const now = Date.now();
      if (cursor?.moved) {
        lastCursorMoveTsRef.current = now;
        dirtyCursorRef.current = true;
      }

      // 1. Instant ~30fps BroadcastChannel stream for same-browser side-by-side tabs
      if (immediate || cursor === null || now - lastBroadcastTsRef.current >= 32) {
        lastBroadcastTsRef.current = now;
        broadcastCursorRef.current?.(cursor);
      }

      // 2. Fast trailing-edge coalesced push to Neon for cross-device teammates (~220ms)
      if (hasTeammatesRef.current) {
        const minGap = immediate ? 160 : 220;
        if ((immediate || cursor?.moved) && now - lastImmediateTsRef.current >= minGap) {
          lastImmediateTsRef.current = now;
          immediatePulseRef.current?.();
        }
      }
    },
    []
  );

  // Clear local cursor coordinate when switching section/mode so stale pointer never ghosts into another section
  useEffect(() => {
    localCursorRef.current = null;
    dirtyCursorRef.current = false;
  }, [presenceSection, activeReportIdForPresence]);

  useEffect(() => {
    if (!isCloudMode || !activeReportIdForPresence) {
      setCollaborators([]);
      setRemoteUpdate(null);
      hasTeammatesRef.current = false;
      immediatePulseRef.current = null;
      broadcastCursorRef.current = null;
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let inFlight = false;
    const myTabSuffix = getPresenceTabId().slice(-10);
    let serverPeers: CollaboratorPresence[] = [];
    const fastLocalPeers = new Map<string, CollaboratorPresence & { _fastTs: number }>();

    const mergeAndPublish = () => {
      if (cancelled) return;
      const nowMs = Date.now();
      // Drop stale BroadcastChannel entries (> 25s)
      for (const [k, v] of fastLocalPeers.entries()) {
        if (nowMs - v._fastTs > 25_000) fastLocalPeers.delete(k);
      }

      const byKey = new Map<string, CollaboratorPresence>();
      for (const peer of serverPeers) {
        byKey.set(peer.sessionId, peer);
      }
      for (const [tabSuffix, fastPeer] of fastLocalPeers.entries()) {
        // Match existing server peer with same tab suffix so we never double-render a tab
        let matchedId: string | null = null;
        for (const sid of byKey.keys()) {
          if (sid.endsWith(`_${tabSuffix}`)) {
            matchedId = sid;
            break;
          }
        }
        const targetId = matchedId ?? `bc_${tabSuffix}`;
        const existing = matchedId ? byKey.get(matchedId) : undefined;
        const { _fastTs: _ignore, ...cleanFast } = fastPeer;
        const serverMovedMs = existing?.cursorMovedAt ? new Date(existing.cursorMovedAt).getTime() : 0;
        const fastMovedMs = cleanFast.cursorMovedAt ? new Date(cleanFast.cursorMovedAt).getTime() : 0;
        if (!existing || fastMovedMs >= serverMovedMs - 200) {
          byKey.set(targetId, { ...cleanFast, sessionId: targetId });
        }
      }

      const merged = Array.from(byKey.values());
      hasTeammatesRef.current = merged.length > 0;
      setCollaborators(merged);
    };

    // Instant zero-latency same-browser BroadcastChannel for silky 30fps multi-tab collaboration
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('rac_live_cursors_v1');
        bc.onmessage = (ev: MessageEvent) => {
          const msg = ev.data as {
            type?: string;
            tabSuffix?: string;
            reportId?: string;
            memberName?: string;
            activeSection?: string;
            cursor?: LocalCursorPayload | null;
            ts?: number;
          };
          if (!msg || !msg.tabSuffix || msg.tabSuffix === myTabSuffix) return;
          if (msg.type === 'leave' || msg.reportId !== activeReportIdForPresence) {
            if (fastLocalPeers.delete(msg.tabSuffix)) mergeAndPublish();
            return;
          }
          if (msg.type === 'cursor') {
            const isoNow = new Date(msg.ts || Date.now()).toISOString();
            const cur = msg.cursor;
            fastLocalPeers.set(msg.tabSuffix, {
              sessionId: `bc_${msg.tabSuffix}`,
              memberName: msg.memberName || 'Member',
              activeSection: msg.activeSection || 'cover',
              updatedAt: isoNow,
              isSelf: false,
              cursorX: cur ? cur.x : null,
              cursorY: cur ? cur.y : null,
              cursorScope: cur ? cur.scope : null,
              cursorAnchor: cur?.anchor ?? null,
              cursorClickTs: cur?.clickTs ?? null,
              cursorMovedAt: cur ? isoNow : null,
              _fastTs: Date.now(),
            });
            mergeAndPublish();
          }
        };
      } catch {
        bc = null;
      }
    }

    broadcastCursorRef.current = (cursor) => {
      if (!bc) return;
      try {
        bc.postMessage({
          type: 'cursor',
          tabSuffix: myTabSuffix,
          reportId: activeReportIdForPresence,
          memberName: sessionRef.current?.memberName || 'Member',
          activeSection: presenceSection,
          cursor,
          ts: Date.now(),
        });
      } catch {
        // ignore closed channel
      }
    };

    const scheduleNext = () => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      // Trailing-edge flush: if pointer moved while a request was in flight, dispatch right away after 160ms!
      const recentlyMoved = Date.now() - lastCursorMoveTsRef.current < 2800;
      const delayMs = hasTeammatesRef.current
        ? dirtyCursorRef.current
          ? 160
          : recentlyMoved
            ? 240
            : 650
        : 2800;
      timerId = window.setTimeout(() => void ping(), delayMs);
    };

    const ping = async () => {
      if (cancelled || document.hidden || inFlight) {
        if (!cancelled && !inFlight) scheduleNext();
        return;
      }
      inFlight = true;
      dirtyCursorRef.current = false;
      const pendingCursor = localCursorRef.current;
      // After consuming a move/click payload, mark moved=false so server idle-timer tracks real pauses
      if (pendingCursor && typeof pendingCursor === 'object') {
        localCursorRef.current = {
          x: pendingCursor.x,
          y: pendingCursor.y,
          scope: pendingCursor.scope,
          anchor: pendingCursor.anchor ?? null,
          moved: false,
        };
      }
      try {
        const res = await sendPresenceHeartbeat(
          activeReportIdForPresence,
          presenceSection,
          pendingCursor
        );
        if (cancelled || !res) return;
        serverPeers = (res.collaborators || []).filter((c) => !c.isSelf);
        mergeAndPublish();
        const curReport = activeReportRef.current;
        const curVer = curReport?.version ?? 0;
        if (res.latestVersion && curVer > 0 && res.latestVersion > curVer && curReport) {
          // Live Field-Level Auto-Merge (#7): silently merge non-overlapping teammate edits in real time!
          if (!autoMergingRef.current) {
            autoMergingRef.current = true;
            void cloudGetReport(activeReportIdForPresence)
              .then(async (remote) => {
                if (cancelled || !remote) return;
                const latestLocal = activeReportRef.current;
                if (!latestLocal || latestLocal.id !== remote.id) return;
                const base = lastSyncedReportMapRef.current.get(remote.id) ?? latestLocal;
                const mergeRes = threeWayMergeReports(base, latestLocal, remote);
                if (mergeRes.conflicts.length === 0) {
                  lastSyncedReportMapRef.current.set(remote.id, structuredClone(remote));
                  await saveReport(mergeRes.merged);
                  setActiveReport((cur) => (cur && cur.id === remote.id ? mergeRes.merged : cur));
                  setReports((prev) =>
                    prev
                      .map((r) => (r.id === remote.id ? mergeRes.merged : r))
                      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
                  );
                  setRemoteUpdate(null);
                  setSyncConflict(null);
                  if (mergeRes.remoteAppliedFields.length > 0) {
                    const summary = mergeRes.remoteAppliedFields.slice(0, 2).join(', ');
                    notify(`Live synced ${summary} from ${remote.updatedBy || 'teammate'}.`);
                  }
                  if (mergeRes.localKeptFields.length > 0) {
                    void persistReport(mergeRes.merged);
                  }
                } else {
                  setRemoteUpdate({ version: res.latestVersion!, updatedBy: res.latestUpdatedBy });
                }
              })
              .catch(() => {
                if (!cancelled) {
                  setRemoteUpdate({ version: res.latestVersion!, updatedBy: res.latestUpdatedBy });
                }
              })
              .finally(() => {
                autoMergingRef.current = false;
              });
          }
        } else {
          setRemoteUpdate(null);
        }
      } finally {
        inFlight = false;
        scheduleNext();
      }
    };

    immediatePulseRef.current = () => {
      if (!inFlight) void ping();
    };

    void ping();
    const onVisibility = () => {
      if (!document.hidden) void ping();
    };
    const onFocus = () => {
      if (!document.hidden) void ping();
    };
    const onUnload = () => {
      try {
        bc?.postMessage({ type: 'leave', tabSuffix: myTabSuffix });
      } catch {
        // ignore
      }
      sendPresenceLeave();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      cancelled = true;
      immediatePulseRef.current = null;
      broadcastCursorRef.current = null;
      try {
        bc?.postMessage({ type: 'leave', tabSuffix: myTabSuffix });
        bc?.close();
      } catch {
        // ignore
      }
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [isCloudMode, activeReportIdForPresence, presenceSection, notify, persistReport]);

  // #9 Live "Follow Teammate" Spotlight (Figma-style): mirror followed teammate's section/mode in real time
  const followedTeammate = useMemo(
    () => (followingSessionId ? collaborators.find((c) => c.sessionId === followingSessionId) ?? null : null),
    [collaborators, followingSessionId]
  );

  useEffect(() => {
    if (!followingSessionId) return;
    if (!followedTeammate) {
      setFollowingSessionId(null);
      notify('Stopped following (teammate left this report).');
      return;
    }
    const targetSec = followedTeammate.activeSection;
    if (targetSec === 'design') {
      if (appMode !== 'design') {
        setFocusMode(false);
        setAppMode('design');
      }
    } else if (SECTIONS.some((s) => s.id === targetSec)) {
      if (appMode !== 'data') setAppMode('data');
      if (activeSection !== targetSec) {
        selectSection(targetSec as SectionId);
      }
    }
  }, [followingSessionId, followedTeammate, appMode, activeSection, selectSection, notify]);

  const handleToggleFollow = useCallback(
    (sessionId: string) => {
      setFollowingSessionId((cur) => {
        if (cur === sessionId) {
          notify('Stopped following teammate.');
          return null;
        }
        const peer = collaborators.find((c) => c.sessionId === sessionId);
        if (peer) notify(`Following ${peer.memberName}'s view.`);
        return sessionId;
      });
    },
    [collaborators, notify]
  );

  // #6 Inline Review Comments & @Mentions loader + gentle live refresh
  useEffect(() => {
    const repId = activeReport?.id;
    if (!repId || !session?.authenticated) {
      setComments([]);
      return;
    }
    let cancelled = false;
    const refreshComments = () => {
      void listReportComments(repId)
        .then((list) => {
          if (!cancelled) setComments(list);
        })
        .catch(() => {});
    };
    refreshComments();
    if (!isCloudMode) {
      return () => {
        cancelled = true;
      };
    }
    const interval = window.setInterval(
      () => {
        if (!document.hidden && (showCommentsDrawer || collaborators.length > 0)) {
          refreshComments();
        }
      },
      showCommentsDrawer ? 8000 : 18000
    );
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeReport?.id, session?.authenticated, isCloudMode, showCommentsDrawer, collaborators.length]);

  const openCommentCount = useMemo(
    () => comments.filter((c) => !c.resolved).length,
    [comments]
  );

  // Section & Full-Report Locking Handlers (Treasurer / Secretary Controls)
  const handleLockSection = useCallback(
    (reportId: string, section: LockableSectionKey, role?: string, note?: string) => {
      const entry = {
        lockedBy: actorName,
        lockedAt: new Date().toISOString(),
        role,
        note,
      };
      const repTitle =
        (reports.find((r) => r.id === reportId) ?? activeReportRef.current)?.projectName ||
        (reports.find((r) => r.id === reportId) ?? activeReportRef.current)?.title ||
        'Report';

      updateReportById(reportId, (prev) => ({
        ...prev,
        locks: {
          ...prev.locks,
          sections: { ...(prev.locks?.sections ?? {}), [section]: entry },
        },
      }));
      void recordWorkspaceActivity({
        reportId,
        reportTitle: repTitle,
        actorName,
        action: 'section_locked',
        summary: `Locked ${LOCKABLE_SECTION_LABELS[section]}${role ? ` (${role})` : ''}${note ? ` — "${note}"` : ''}`,
      });
      notify(`Locked ${LOCKABLE_SECTION_LABELS[section]} (Read-only).`);
    },
    [actorName, notify, reports, updateReportById]
  );

  const handleUnlockSection = useCallback(
    (reportId: string, section: LockableSectionKey) => {
      const repTitle =
        (reports.find((r) => r.id === reportId) ?? activeReportRef.current)?.projectName ||
        (reports.find((r) => r.id === reportId) ?? activeReportRef.current)?.title ||
        'Report';

      updateReportById(reportId, (prev) => {
        const nextSecs = { ...(prev.locks?.sections ?? {}) };
        delete nextSecs[section];
        return {
          ...prev,
          locks: { ...prev.locks, sections: nextSecs },
        };
      });
      void recordWorkspaceActivity({
        reportId,
        reportTitle: repTitle,
        actorName,
        action: 'section_unlocked',
        summary: `Unlocked ${LOCKABLE_SECTION_LABELS[section]} for editing`,
      });
      notify(`Unlocked ${LOCKABLE_SECTION_LABELS[section]}.`);
    },
    [actorName, notify, reports, updateReportById]
  );

  const handleToggleReportLock = useCallback(
    (reportId: string, lock: boolean, role?: string, note?: string) => {
      const rep = reports.find((r) => r.id === reportId) ?? activeReportRef.current;
      const repTitle = rep?.projectName || rep?.title || 'Report';
      updateReportById(reportId, (prev) => ({
        ...prev,
        locks: {
          ...prev.locks,
          reportLocked: lock
            ? {
                lockedBy: actorName,
                lockedAt: new Date().toISOString(),
                role: role || 'Secretary',
                note: note || 'Approved & finalized',
              }
            : null,
        },
      }));
      void recordWorkspaceActivity({
        reportId,
        reportTitle: repTitle,
        actorName,
        action: lock ? 'report_locked' : 'report_unlocked',
        summary: lock
          ? `Approved & locked entire report${role ? ` (${role})` : ''}${note ? ` — "${note}"` : ''}`
          : 'Unlocked report for editing',
      });
      notify(lock ? 'Report approved & locked (Read-only).' : 'Report unlocked for editing.');
    },
    [actorName, notify, reports, updateReportById]
  );

  // Version History Manual Checkpoint & Restore
  const handleSaveManualCheckpoint = useCallback(
    async (customLabel?: string) => {
      const cur = activeReportRef.current;
      if (!cur) return;
      const label =
        customLabel?.trim() ||
        `Checkpoint (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
      await createReportSnapshot({
        report: cur,
        label,
        triggerType: 'manual',
        actorName,
      });
      notify(`Saved checkpoint "${label}" to Version History.`);
    },
    [actorName, notify]
  );

  const handleRestoreSnapshot = useCallback(
    async (snap: ReportSnapshotRecord) => {
      const cur = activeReportRef.current;
      if (!cur) return;
      if (isFullReportLocked(cur)) {
        notify('Unlock the approved report before restoring an older snapshot.');
        return;
      }
      // Automatically back up the current live state before restoring!
      await createReportSnapshot({
        report: cur,
        label: `Auto-backup before restoring "${snap.label}"`,
        triggerType: 'before_restore',
        actorName,
      });

      const restored: ReportData = {
        ...structuredClone(snap.data),
        id: cur.id,
        version: cur.version,
        locks: cur.locks,
        updatedAt: new Date().toISOString(),
      };
      setActiveReport(restored);
      await persistReport(restored);
      void recordWorkspaceActivity({
        reportId: cur.id,
        reportTitle: restored.projectName || restored.title || 'Report',
        actorName,
        action: 'snapshot_restored',
        summary: `Restored version "${snap.label}" (saved ${new Date(snap.createdAt).toLocaleString()})`,
      });
      notify(`Restored "${snap.label}" (your previous state was auto-saved as a backup).`);
    },
    [actorName, notify, persistReport]
  );

  // Smart Excel / Google Sheets Bulk Table Importer Apply
  const handleApplyBulkImport = useCallback(
    (mode: 'append' | 'replace', result: BulkImportPreviewResult) => {
      const targetId = bulkImportModal.reportId || activeReportRef.current?.id;
      if (!targetId) return;
      const targetRep =
        (targetId === activeReportRef.current?.id
          ? activeReportRef.current
          : reports.find((r) => r.id === targetId)) ?? activeReportRef.current;
      if (!targetRep) return;

      const secKey: LockableSectionKey =
        result.target === 'incomes' || result.target === 'expenses'
          ? 'sec04'
          : result.target === 'prLinks'
            ? 'sec05'
            : 'sec03';
      const lock = getActiveSectionLock(targetRep, secKey);
      if (lock) {
        notify(`Cannot bulk paste — ${LOCKABLE_SECTION_LABELS[secKey]} is locked by ${lock.entry.lockedBy}.`);
        return;
      }

      // Auto-capture safety snapshot before bulk import
      void createReportSnapshot({
        report: targetRep,
        label: `Before Bulk Paste (${BULK_TABLE_META[result.target].title})`,
        triggerType: 'before_bulk_import',
        actorName,
      });

      updateReportById(targetId, (prev) => {
        if (result.target === 'committee' && result.committee) {
          const existing = prev.committee.filter(
            (m) => m.name.trim() || m.role.trim() || m.volunteerHours.trim()
          );
          return {
            ...prev,
            committee: mode === 'replace' ? result.committee : [...existing, ...result.committee],
          };
        }
        if (result.target === 'rotaractAttendance' && result.attendance) {
          const existing = prev.rotaractAttendance.filter((a) => a.clubName.trim() || a.count.trim());
          return {
            ...prev,
            rotaractAttendance:
              mode === 'replace' ? result.attendance : [...existing, ...result.attendance],
          };
        }
        if (result.target === 'otherAttendance' && result.attendance) {
          const existing = prev.otherAttendance.filter((a) => a.clubName.trim() || a.count.trim());
          return {
            ...prev,
            otherAttendance:
              mode === 'replace' ? result.attendance : [...existing, ...result.attendance],
          };
        }
        if (result.target === 'incomes' && result.finance) {
          const existing = prev.incomes.filter((f) => f.what.trim() || f.amount.trim());
          return {
            ...prev,
            incomes: mode === 'replace' ? result.finance : [...existing, ...result.finance],
          };
        }
        if (result.target === 'expenses' && result.finance) {
          const existing = prev.expenses.filter((f) => f.what.trim() || f.amount.trim());
          return {
            ...prev,
            expenses: mode === 'replace' ? result.finance : [...existing, ...result.finance],
          };
        }
        if (result.target === 'prLinks' && result.prLinks) {
          const existing = prev.prLinks.filter((l) => l.url.trim());
          return {
            ...prev,
            prLinks: mode === 'replace' ? result.prLinks : [...existing, ...result.prLinks],
          };
        }
        return prev;
      });

      void recordWorkspaceActivity({
        reportId: targetRep.id,
        reportTitle: targetRep.projectName || targetRep.title || 'Report',
        actorName,
        action: 'bulk_imported',
        summary: `Bulk ${mode === 'replace' ? 'replaced' : 'imported'} ${result.validCount} row(s) into ${BULK_TABLE_META[result.target].title}`,
      });
      notify(
        `${mode === 'replace' ? 'Replaced table with' : 'Appended'} ${result.validCount} row(s) in ${BULK_TABLE_META[result.target].title}.`
      );
    },
    [actorName, bulkImportModal.reportId, notify, reports, updateReportById]
  );

  const handleSendScratchpadToAi = useCallback(
    (promptText: string) => {
      setQueuedAiPrompt(promptText);
      if (isMobile) {
        setShowMobileScratchpad(false);
        setMobileTab('ai');
        setShowAiDrawer(true);
        return;
      }
      const hasDockedAi =
        mt.state.leftDock?.kind === 'ai' ||
        mt.state.rightDock?.kind === 'ai' ||
        mt.state.bottomDock?.kind === 'ai';
      const floatAi = mt.state.floatingWindows.find((w) => w.kind === 'ai');
      if (floatAi) {
        mt.focusWindow(floatAi.id);
      } else if (!hasDockedAi) {
        setShowAiDrawer(true);
      }
    },
    [isMobile, mt]
  );

  // Proportional Pointer-Event splitters for Left, Right & Bottom docked panes (zero layout breakage!)
  const startDockSplitter = useCallback(
    (e: React.PointerEvent, edge: 'left' | 'right' | 'bottom') => {
      e.preventDefault();
      setDraggingSplit(true);
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = mt.state.leftRatio;
      const startRight = mt.state.rightRatio;
      const startBottom = mt.state.bottomRatio;
      const wsW = Math.max(400, mt.wsSize.width);
      const wsH = Math.max(300, mt.wsSize.height);

      const onMove = (ev: PointerEvent) => {
        if (edge === 'left') {
          mt.setRatios({ leftRatio: startLeft + (ev.clientX - startX) / wsW });
        } else if (edge === 'right') {
          mt.setRatios({ rightRatio: startRight - (ev.clientX - startX) / wsW });
        } else {
          mt.setRatios({ bottomRatio: startBottom - (ev.clientY - startY) / wsH });
        }
      };
      const onUp = () => {
        setDraggingSplit(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [mt]
  );

  // Design Mode helpers with Undo/Redo
  const handleUpdateDesign = useCallback(
    (nextDesign: DesignConfig) => {
      if (!activeReport) return;
      if (getActiveSectionLock(activeReport, 'design')) {
        notifyLockedAttempt(['design']);
        return;
      }
      setDesignPast((p) => [...p.slice(-30), activeReport.design]);
      setDesignFuture([]);
      updateActiveReport((prev) => ({ ...prev, design: nextDesign }));
    },
    [activeReport, notifyLockedAttempt, updateActiveReport]
  );

  const handleDesignUndo = useCallback(() => {
    if (!activeReport || designPast.length === 0) return;
    const previous = designPast[designPast.length - 1];
    setDesignPast((p) => p.slice(0, -1));
    setDesignFuture((f) => [activeReport.design, ...f]);
    updateActiveReport((prev) => ({ ...prev, design: previous }));
  }, [activeReport, designPast, updateActiveReport]);

  const handleDesignRedo = useCallback(() => {
    if (!activeReport || designFuture.length === 0) return;
    const next = designFuture[0];
    setDesignFuture((f) => f.slice(1));
    setDesignPast((p) => [...p, activeReport.design]);
    updateActiveReport((prev) => ({ ...prev, design: next }));
  }, [activeReport, designFuture, updateActiveReport]);

  const handleResetDesign = useCallback(() => {
    handleUpdateDesign(createDefaultDesignConfig());
    notify('Reset to original template design.');
  }, [handleUpdateDesign, notify]);

  const deferredReport = useDeferredValue(activeReport);

  const audit = useMemo(
    () =>
      deferredReport
        ? runPreSubmissionAudit(deferredReport)
        : { issues: [], mandatoryMissing: 0, qualityWarnings: 0, tipsCount: 0, completionPct: 0 },
    [deferredReport]
  );

  const reportTotals = useMemo(
    () =>
      deferredReport
        ? computeReportTotals(deferredReport)
        : {
            rotaractParticipants: 0,
            dscParticipants: 0,
            otherParticipants: 0,
            totalParticipants: 0,
            totalVolunteerHours: 0,
            totalIncome: 0,
            totalExpense: 0,
            netBalance: 0,
            sdgsMetCount: 0,
            sdgsMetSummary: '',
          },
    [deferredReport]
  );

  const activeSectionIssues = useMemo(
    () => audit.issues.filter((i) => i.sectionId === activeSection),
    [audit.issues, activeSection]
  );

  const handleOpenDirectoryModal = useCallback(() => setShowDirectoryModal(true), []);
  const handleOpenAuditModal = useCallback(
    () => setAuditModalState({ open: true, fromExport: false }),
    []
  );
  const handleOpenActiveBulkImport = useCallback((target: BulkTableTarget) => {
    setBulkImportModal({ open: true, target, reportId: activeReportRef.current?.id ?? null });
  }, []);
  const handleLockActiveSection = useCallback(
    (sec: LockableSectionKey, role?: string, note?: string) => {
      const id = activeReportRef.current?.id;
      if (id) handleLockSection(id, sec, role, note);
    },
    [handleLockSection]
  );
  const handleUnlockActiveSection = useCallback(
    (sec: LockableSectionKey) => {
      const id = activeReportRef.current?.id;
      if (id) handleUnlockSection(id, sec);
    },
    [handleUnlockSection]
  );
  const handleToggleActiveReportLock = useCallback(
    (lock: boolean, role?: string, note?: string) => {
      const id = activeReportRef.current?.id;
      if (id) handleToggleReportLock(id, lock, role, note);
    },
    [handleToggleReportLock]
  );

  const handleSaveDirectory = useCallback(
    async (next: ClubDirectory) => {
      setDirectory(next);
      await saveClubDirectory(next);
      if (sessionRef.current?.mode === 'cloud' && sessionRef.current.authenticated) {
        try {
          await cloudSaveDirectory(next);
        } catch (err) {
          if ((err as Error).message === 'SESSION_EXPIRED') {
            handleSessionExpired();
          } else {
            notify(`Directory cloud sync error: ${(err as Error).message}`);
          }
        }
      }
    },
    [handleSessionExpired, notify]
  );

  const handleAutoFix = useCallback(() => {
    if (!activeReport) return;
    const { report: fixed, fixedCount } = applySafeAutoFixes(activeReport);
    if (fixedCount > 0) {
      updateActiveReport(() => fixed);
      notify(`Auto-fixed ${fixedCount} formatting issue(s).`);
    } else {
      notify('No auto-fixable issues found.');
    }
  }, [activeReport, notify, updateActiveReport]);

  useEffect(() => {
    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  const handlePrintPdf = useCallback(() => {
    setIsPrinting(true);
    notify('Preparing PDF print sheet — enable Background graphics for header & borders.');
    window.setTimeout(() => {
      window.print();
    }, 220);
  }, [notify]);

  const performDocxExport = useCallback(async () => {
    if (!activeReport) return;
    const safeName =
      (activeReport.projectName || activeReport.title || 'Project_Report')
        .replace(/[^a-zA-Z0-9_\- ]+/g, '')
        .trim()
        .replace(/\s+/g, '_') || 'Project_Report';
    const fileName = `${safeName}.docx`;

    if (rocketTimerRef.current) window.clearTimeout(rocketTimerRef.current);
    setExporting(true);
    setAuditModalState({ open: false, fromExport: false });
    setRocketState({ phase: 'launching', fileName });

    // Auto-create a pre-export restore checkpoint & record export in Activity Audit Trail
    void createReportSnapshot({
      report: activeReport,
      label: `Before Export (${fileName})`,
      triggerType: 'before_export',
      actorName,
    });
    void recordWorkspaceActivity({
      reportId: activeReport.id,
      reportTitle: activeReport.projectName || activeReport.title || 'Report',
      actorName,
      action: 'report_exported',
      summary: `Exported Word report "${fileName}"`,
    });

    try {
      const [blob] = await Promise.all([
        exportDocxFile(activeReport),
        new Promise((r) => window.setTimeout(r, 440)),
      ]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);

      setRocketState({ phase: 'landed', fileName });
      rocketTimerRef.current = window.setTimeout(() => {
        setRocketState(null);
      }, 1450);
    } catch (err) {
      setRocketState(null);
      notify(`Export failed: ${(err as Error).message}`);
    } finally {
      setExporting(false);
    }
  }, [activeReport, actorName, notify]);

  const handleExportClick = useCallback(() => {
    if (audit.mandatoryMissing > 0 || audit.qualityWarnings > 0) {
      setAuditModalState({ open: true, fromExport: true });
    } else {
      void performDocxExport();
    }
  }, [audit.mandatoryMissing, audit.qualityWarnings, performDocxExport]);

  const handleExportJson = useCallback(() => {
    if (!activeReport) return;
    const blob = new Blob([JSON.stringify(activeReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeReport.title || 'project_report').replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported report JSON.');
  }, [activeReport, notify]);

  const cycleTheme = useCallback(() => {
    setPreference(preference === 'system' ? 'light' : preference === 'light' ? 'dark' : 'system');
  }, [preference, setPreference]);

  // Comprehensive power-user keyboard shortcuts (cross-platform macOS Option / Windows Alt + Cmd/Ctrl)
  useEffect(() => {
    if (!session?.authenticated) return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Let Interactive Tour handle its own Escape / Arrow keys when active
      if (tourStep !== null) return;

      const target = e.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.metaKey || e.ctrlKey;

      // 1. Escape closes modals/popovers or clears Design Mode selection
      if (e.key === 'Escape') {
        if (showCommandPalette) {
          e.preventDefault();
          setShowCommandPalette(false);
          return;
        }
        if (bulkImportModal.open) {
          e.preventDefault();
          setBulkImportModal((s) => ({ ...s, open: false }));
          return;
        }
        if (historyModal.open) {
          e.preventDefault();
          setHistoryModal((s) => ({ ...s, open: false }));
          return;
        }
        if (showShortcutsModal) {
          e.preventDefault();
          setShowShortcutsModal(false);
          return;
        }
        if (showImportDocxModal) {
          e.preventDefault();
          setShowImportDocxModal(false);
          return;
        }
        if (showAiDrawer) {
          e.preventDefault();
          setShowAiDrawer(false);
          return;
        }
        if (showHelpModal) {
          e.preventDefault();
          setShowHelpModal(false);
          return;
        }
        if (showDirectoryModal) {
          e.preventDefault();
          setShowDirectoryModal(false);
          return;
        }
        if (showReportsModal) {
          e.preventDefault();
          setShowReportsModal(false);
          return;
        }
        if (auditModalState.open) {
          e.preventDefault();
          setAuditModalState({ open: false, fromExport: false });
          return;
        }
        if (showAccurateModal) {
          e.preventDefault();
          setShowAccurateModal(false);
          return;
        }
        if (showMemberMenu || showNewMenu || showToolsMenu) {
          e.preventDefault();
          setShowMemberMenu(false);
          setShowNewMenu(false);
          setShowToolsMenu(false);
          return;
        }
        if (appMode === 'design' && designSelection) {
          e.preventDefault();
          setDesignSelection(null);
          return;
        }
        return;
      }

      // 2. Cmd/Ctrl shortcuts (File, Cloud, Export, Focus, Shortcuts Modal, Design Undo/Redo)
      if (mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 's') {
          e.preventDefault();
          if (e.shiftKey) {
            if (isCloudMode) {
              void loadWorkspaceData('cloud', true);
            } else {
              notify('Cloud sync is active when signed into the Shared Club Workspace.');
            }
          } else if (activeReportRef.current) {
            void persistReport(activeReportRef.current).then(() =>
              notify(isCloudMode ? 'Synced to Shared Club Workspace.' : 'Saved locally to browser storage.')
            );
          }
          return;
        }
        if (lower === 'e') {
          e.preventDefault();
          if (e.shiftKey) handleExportJson();
          else handleExportClick();
          return;
        }
        if (lower === 'p') {
          e.preventDefault();
          handlePrintPdf();
          return;
        }
        if (lower === 'k') {
          e.preventDefault();
          setShowCommandPalette((o) => !o);
          return;
        }
        if (lower === 'i' && e.shiftKey) {
          e.preventDefault();
          setShowImportDocxModal((o) => !o);
          return;
        }
        if (e.key === '\\') {
          e.preventDefault();
          setAppMode('data');
          setFocusMode((f) => !f);
          return;
        }
        if (e.key === '/') {
          e.preventDefault();
          setShowShortcutsModal((o) => !o);
          return;
        }
        if (appMode === 'design' && !isEditable) {
          if (lower === 'z') {
            e.preventDefault();
            if (e.shiftKey) handleDesignRedo();
            else handleDesignUndo();
            return;
          }
          if (lower === 'y') {
            e.preventDefault();
            handleDesignRedo();
            return;
          }
        }
        return;
      }

      // 3. Alt / Option shortcuts (use e.code so macOS Option+Key works identically to Windows Alt+Key!)
      if (e.altKey && !mod) {
        // Alt + 0..9 -> Jump straight to Cover (0), Section 01..08 (1..8), Annual Summary (9)
        if (/^Digit[0-9]$/.test(e.code)) {
          const idx = Number(e.code.slice(5));
          const targetSec = SECTIONS[idx];
          if (targetSec) {
            e.preventDefault();
            selectSection(targetSec.id);
          }
          return;
        }
        if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
          e.preventDefault();
          const curIdx = SECTIONS.findIndex((s) => s.id === activeSection);
          const nextIdx =
            e.code === 'ArrowDown'
              ? Math.min(SECTIONS.length - 1, curIdx + 1)
              : Math.max(0, curIdx - 1);
          const targetSec = SECTIONS[nextIdx];
          if (targetSec) {
            selectSection(targetSec.id);
          }
          return;
        }
        if (e.code === 'KeyI') {
          e.preventDefault();
          setShowAiDrawer((o) => !o);
          return;
        }
        if (e.code === 'KeyD') {
          e.preventDefault();
          setFocusMode(false);
          setAppMode((m) => (m === 'data' ? 'design' : 'data'));
          return;
        }
        if (e.code === 'KeyA') {
          e.preventDefault();
          setAuditModalState((s) => ({ open: !s.open, fromExport: false }));
          return;
        }
        if (e.code === 'KeyU') {
          e.preventDefault();
          setShowDirectoryModal((o) => !o);
          return;
        }
        if (e.code === 'KeyH') {
          e.preventDefault();
          setHistoryModal((s) => ({ open: !s.open, tab: 'history' }));
          return;
        }
        if (e.code === 'KeyL') {
          e.preventDefault();
          setSidebarOpen((o) => !o);
          return;
        }
        if (e.code === 'KeyR') {
          e.preventDefault();
          if (appMode === 'design') setInspectorOpen((o) => !o);
          else if (mt.state.rightDock) mt.setDock('right', null);
          else mt.setDock('right', { kind: 'preview' });
          return;
        }
        if (e.code === 'KeyS') {
          e.preventDefault();
          mt.toggleSplitEditor();
          notify('Toggled Dual Split View (Alt + S).');
          return;
        }
        if (e.code === 'KeyN') {
          e.preventDefault();
          if (isMobile) setShowMobileScratchpad((o) => !o);
          else mt.toggleScratchpad();
          return;
        }
        if (e.code === 'KeyW') {
          e.preventDefault();
          mt.tileAllFloating();
          notify('Tiled open floating windows.');
          return;
        }
        if (e.code === 'BracketLeft') {
          e.preventDefault();
          mt.snapActiveFloatingWindow('float-left');
          return;
        }
        if (e.code === 'BracketRight') {
          e.preventDefault();
          mt.snapActiveFloatingWindow('float-right');
          return;
        }
        if (e.code === 'KeyT') {
          e.preventDefault();
          cycleTheme();
          return;
        }
        return;
      }

      // 4. Single-key shortcuts when NOT typing inside an input/textarea
      if (isEditable) return;

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((o) => !o);
        return;
      }

      // Design Mode canvas navigation, zoom, delete & arrow-key nudging
      const curReport = activeReportRef.current;
      if (appMode === 'design' && curReport) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          setDesignAutoFit(false);
          setDesignZoom((z) => Math.min(1.4, Math.round((z + 0.1) * 100) / 100));
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          setDesignAutoFit(false);
          setDesignZoom((z) => Math.max(0.4, Math.round((z - 0.1) * 100) / 100));
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          setDesignAutoFit(true);
          return;
        }

        if (designSelection && (e.key === 'Delete' || e.key === 'Backspace')) {
          e.preventDefault();
          const d = curReport.design;
          if (designSelection.kind === 'textBox') {
            handleUpdateDesign({
              ...d,
              enabled: true,
              addedTextBoxes: d.addedTextBoxes.filter((b) => b.id !== designSelection.id),
            });
            setDesignSelection(null);
            notify('Deleted text box (⌘/Ctrl+Z to undo).');
          } else if (designSelection.kind === 'image') {
            handleUpdateDesign({
              ...d,
              enabled: true,
              addedImages: d.addedImages.filter((im) => im.id !== designSelection.id),
            });
            setDesignSelection(null);
            notify('Deleted inserted image (⌘/Ctrl+Z to undo).');
          } else if (designSelection.kind === 'customBlock') {
            handleUpdateDesign({
              ...d,
              enabled: true,
              customBlocks: (d.customBlocks ?? []).filter((b) => b.id !== designSelection.id),
            });
            setDesignSelection(null);
            notify('Deleted custom paragraph (⌘/Ctrl+Z to undo).');
          } else if (designSelection.kind === 'graphic') {
            handleUpdateDesign({
              ...d,
              enabled: true,
              [designSelection.key]: { ...d[designSelection.key], visible: false },
            });
            setDesignSelection(null);
            notify('Hidden template graphic (restore in Inspector or ⌘/Ctrl+Z).');
          }
          return;
        }

        if (
          designSelection &&
          (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          const step = e.shiftKey ? 0.05 : 0.125;
          const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
          const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
          const d = curReport.design;
          if (designSelection.kind === 'textBox') {
            e.preventDefault();
            handleUpdateDesign({
              ...d,
              enabled: true,
              addedTextBoxes: d.addedTextBoxes.map((b) =>
                b.id === designSelection.id
                  ? {
                      ...b,
                      xIn: Math.max(0, Math.round((b.xIn + dx) * 1000) / 1000),
                      yIn: Math.max(0, Math.round((b.yIn + dy) * 1000) / 1000),
                    }
                  : b
              ),
            });
          } else if (designSelection.kind === 'image') {
            e.preventDefault();
            handleUpdateDesign({
              ...d,
              enabled: true,
              addedImages: d.addedImages.map((im) =>
                im.id === designSelection.id
                  ? {
                      ...im,
                      xIn: Math.max(0, Math.round((im.xIn + dx) * 1000) / 1000),
                      yIn: Math.max(0, Math.round((im.yIn + dy) * 1000) / 1000),
                    }
                  : im
              ),
            });
          } else if (designSelection.kind === 'graphic') {
            e.preventDefault();
            const g = d[designSelection.key];
            handleUpdateDesign({
              ...d,
              enabled: true,
              [designSelection.key]: {
                ...g,
                offsetXIn: Math.round((g.offsetXIn + dx) * 1000) / 1000,
                offsetYIn: Math.round((g.offsetYIn + dy) * 1000) / 1000,
              },
            });
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSection,
    appMode,
    auditModalState.open,
    cycleTheme,
    designSelection,
    handleDesignRedo,
    handleDesignUndo,
    handleExportClick,
    handleExportJson,
    handlePrintPdf,
    handleUpdateDesign,
    isCloudMode,
    isMobile,
    loadWorkspaceData,
    mt,
    notify,
    persistReport,
    selectSection,
    session?.authenticated,
    showAccurateModal,
    showAiDrawer,
    showCommandPalette,
    showDirectoryModal,
    showHelpModal,
    showImportDocxModal,
    showMemberMenu,
    showNewMenu,
    showReportsModal,
    showShortcutsModal,
    showToolsMenu,
    bulkImportModal.open,
    historyModal.open,
    tourStep,
  ]);

  // Gracefully auto-collapse sidebar/inspector when browser narrows across breakpoints
  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const prevVw = prevVwRef.current;
      prevVwRef.current = vw;

      if (prevVw >= 860 && vw < 860) {
        setSidebarOpen(false);
      } else if (prevVw < 1080 && vw >= 1080) {
        setSidebarOpen(true);
      }
      if (prevVw >= 960 && vw < 960) {
        setInspectorOpen(false);
      } else if (prevVw < 1080 && vw >= 1080) {
        setInspectorOpen(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Auto-open Welcome onboarding once for first-time members after workspace loads
  useEffect(() => {
    if (!activeReport || !session?.authenticated) return;
    try {
      const done = localStorage.getItem('rac_onboarding_v2_done');
      if (!done) {
        const t = window.setTimeout(() => setShowWelcomeModal(true), 350);
        return () => window.clearTimeout(t);
      }
    } catch {
      // ignore storage errors
    }
  }, [activeReport, session?.authenticated]);

  const markOnboardingSeen = useCallback(() => {
    try {
      localStorage.setItem('rac_onboarding_v2_done', '1');
    } catch {
      // ignore
    }
  }, []);

  const applyTourStep = useCallback(
    (idx: number) => {
      const safeIdx = Math.max(0, Math.min(TOUR_STEPS.length - 1, idx));
      const step = TOUR_STEPS[safeIdx];
      const prep = step.prepare;
      if (prep) {
        if (prep.appMode) setAppMode(prep.appMode);
        if (prep.focusMode !== undefined) setFocusMode(prep.focusMode);
        if (prep.section) {
          selectSection(prep.section);
        }
        if (prep.needSidebar && window.innerWidth > 720) setSidebarOpen(true);
        if (prep.needPreview && window.innerWidth > 720) mt.setDock('right', { kind: 'preview' });
        if (prep.needInspector && window.innerWidth > 960) setInspectorOpen(true);
      }
      setTourStep(safeIdx);
    },
    [mt, selectSection]
  );

  const startTourAt = useCallback(
    (idx = 0) => {
      markOnboardingSeen();
      setShowWelcomeModal(false);
      setShowHelpModal(false);
      applyTourStep(idx);
    },
    [applyTourStep, markOnboardingSeen]
  );

  const finishTour = useCallback(() => {
    markOnboardingSeen();
    setTourStep(null);
    setAppMode('data');
    notify('Tour complete! Reopen "Interactive Guide" from the ⋯ menu or press ⌘K anytime.');
  }, [markOnboardingSeen, notify]);

  const handleTourTryAction = useCallback(
    (action: TourTryAction) => {
      markOnboardingSeen();
      setTourStep(null);
      if (action === 'import_docx') {
        setShowImportDocxModal(true);
      } else if (action === 'bulk_paste') {
        setAppMode('data');
        selectSection('sec03');
        setBulkImportModal({ open: true, target: 'committee', reportId: activeReportRef.current?.id ?? null });
      } else if (action === 'directory') {
        setShowDirectoryModal(true);
      } else if (action === 'ai') {
        if (isMobile) setMobileTab('ai');
        setShowAiDrawer(true);
      } else if (action === 'split') {
        setAppMode('data');
        mt.toggleSplitEditor();
      } else if (action === 'command_palette') {
        setShowCommandPalette(true);
      } else if (action === 'history') {
        setHistoryModal({ open: true, tab: 'history' });
      } else if (action === 'audit') {
        setAuditModalState({ open: true, fromExport: false });
      }
    },
    [isMobile, markOnboardingSeen, mt, selectSection]
  );

  const handleLoadSampleReport = useCallback(
    async (andStartTour = false) => {
      const existingSample = reports.find((r) => r.title.startsWith('[Sample]'));
      if (existingSample) {
        setActiveReport(existingSample);
        await setMeta('activeReportId', existingSample.id);
        setSyncConflict(null);
        notify('Switched to the Sample Practice Report.');
        if (andStartTour) startTourAt(0);
        return;
      }

      let sample = createSamplePracticeReport(newReportId());
      if (isCloudMode) {
        try {
          sample = await cloudSaveReport(sample, { force: true });
        } catch (err) {
          if ((err as Error).message === 'SESSION_EXPIRED') {
            handleSessionExpired();
            return;
          }
          notify(`Could not save sample report to cloud: ${(err as Error).message}`);
          return;
        }
      }
      await saveReport(sample);
      await setMeta('activeReportId', sample.id);
      setReports((prev) => [sample, ...prev]);
      setActiveReport(sample);
      setSyncConflict(null);
      notify('Loaded Sample Practice Report — feel free to explore Preview, Audit, Design Mode & Export!');
      if (andStartTour) startTourAt(0);
    },
    [handleSessionExpired, isCloudMode, notify, reports, startTourAt]
  );

  // Multi-report CRUD & JSON import/export
  const handleCreateReport = async (initial?: Partial<ReportData>): Promise<ReportData | null> => {
    const base = createEmptyReport(
      newReportId(),
      initial?.title || initial?.projectName || `Project Report ${reports.length + 1}`
    );
    let rep: ReportData = {
      ...base,
      ...initial,
      id: base.id,
      version: undefined,
    };
    if (isCloudMode) {
      try {
        rep = await cloudSaveReport(rep, { force: true });
      } catch (err) {
        if ((err as Error).message === 'SESSION_EXPIRED') {
          handleSessionExpired();
          return null;
        }
        notify(`Could not create cloud report: ${(err as Error).message}`);
        return null;
      }
    }
    await saveReport(rep);
    await setMeta('activeReportId', rep.id);
    setReports((prev) => [rep, ...prev]);
    setActiveReport(rep);
    setSyncConflict(null);
    setDesignPast([]);
    setDesignFuture([]);
    setShowReportsModal(false);
    selectSection('sec01');
    void recordWorkspaceActivity({
      reportId: rep.id,
      reportTitle: rep.projectName || rep.title || 'Report',
      actorName,
      action: 'report_created',
      summary: `Created new project report "${rep.projectName || rep.title}"`,
    });
    notify(`Created "${rep.projectName || rep.title}".`);
    return rep;
  };

  const handleSwitchReport = async (r: ReportData) => {
    setActiveReport(r);
    await setMeta('activeReportId', r.id);
    setSyncConflict(null);
    setDesignPast([]);
    setDesignFuture([]);
    setShowReportsModal(false);
    notify(`Switched to "${r.projectName || r.title || 'Untitled Report'}".`);
  };

  const handleDuplicateReport = async (src: ReportData) => {
    const now = new Date().toISOString();
    let copy: ReportData = {
      ...structuredClone(src),
      id: newReportId(),
      version: undefined,
      title: `${src.title || src.projectName || 'Report'} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    if (isCloudMode) {
      try {
        copy = await cloudSaveReport(copy, { force: true });
      } catch (err) {
        if ((err as Error).message === 'SESSION_EXPIRED') {
          handleSessionExpired();
          return;
        }
        notify(`Could not duplicate report: ${(err as Error).message}`);
        return;
      }
    }
    await saveReport(copy);
    await setMeta('activeReportId', copy.id);
    setReports((prev) => [copy, ...prev]);
    setActiveReport(copy);
    setSyncConflict(null);
    setShowReportsModal(false);
    notify('Duplicated report.');
  };

  const handleDeleteReport = async (id: string) => {
    const targetRep = reports.find((r) => r.id === id);
    if (targetRep && isFullReportLocked(targetRep)) {
      notify('Cannot delete an Approved & Locked report. Unlock it first.');
      return;
    }
    if (reports.length <= 1) {
      notify('Cannot delete the only report.');
      return;
    }
    if (isCloudMode) {
      try {
        await cloudDeleteReport(id);
      } catch (err) {
        if ((err as Error).message === 'SESSION_EXPIRED') {
          handleSessionExpired();
          return;
        }
        notify(`Could not delete cloud report: ${(err as Error).message}`);
        return;
      }
    }
    await deleteReport(id);
    const remaining = reports.filter((r) => r.id !== id);
    setReports(remaining);
    if (activeReport?.id === id) {
      setActiveReport(remaining[0]);
      setSyncConflict(null);
      await setMeta('activeReportId', remaining[0].id);
    }
    void recordWorkspaceActivity({
      reportId: id,
      reportTitle: targetRep?.projectName || targetRep?.title || 'Report',
      actorName,
      action: 'report_deleted',
      summary: `Deleted report "${targetRep?.projectName || targetRep?.title || id}"`,
    });
    notify('Report deleted.');
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<ReportData>;
      const base = createEmptyReport(newReportId(), parsed.title || parsed.projectName || 'Imported Report');
      let merged: ReportData = {
        ...base,
        ...parsed,
        id: base.id,
        version: undefined,
        design: { ...createDefaultDesignConfig(), ...(parsed.design || {}) },
        annualSummary: { ...base.annualSummary, ...(parsed.annualSummary || {}) },
        updatedAt: new Date().toISOString(),
      };
      if (isCloudMode) {
        merged = await liftInlineImagesToBlob(merged);
        merged = await cloudSaveReport(merged, { force: true });
      }
      await saveReport(merged);
      await setMeta('activeReportId', merged.id);
      setReports((prev) => [merged, ...prev]);
      setActiveReport(merged);
      setSyncConflict(null);
      setShowReportsModal(false);
      notify('Imported report JSON.');
    } catch (err) {
      notify(`Invalid JSON file: ${(err as Error).message}`);
    }
  };

  const handleConfirmImportedDocx = async (
    imported: import('../../shared/docx/docxImporterCore').ImportedDocxResult
  ) => {
    let saved = imported.report;
    if (isCloudMode) {
      try {
        const prepared = await liftInlineImagesToBlob(saved);
        saved = await cloudSaveReport(prepared, { force: true });
      } catch (err) {
        if ((err as Error).message === 'SESSION_EXPIRED') {
          handleSessionExpired();
          return;
        }
        throw err;
      }
    }
    await saveReport(saved);
    await setMeta('activeReportId', saved.id);

    const { directory: nextDir, changed } = mergeReportsIntoDirectory(directoryRef.current, [saved]);
    if (changed) {
      setDirectory(nextDir);
      await saveClubDirectory(nextDir);
      if (isCloudMode) {
        void cloudSaveDirectory(nextDir).catch(() => {});
      }
    }

    setReports((prev) => [saved, ...prev]);
    setActiveReport(saved);
    setSyncConflict(null);
    setDesignPast([]);
    setDesignFuture([]);
    setAppMode('data');
    setFocusMode(false);
    selectSection('sec01');
    setShowImportDocxModal(false);
    setShowReportsModal(false);
    const photoNote =
      imported.summary.photosCount > 0 ? ` + ${imported.summary.photosCount} photo(s)` : '';
    void recordWorkspaceActivity({
      reportId: saved.id,
      reportTitle: saved.projectName || saved.title || 'Report',
      actorName,
      action: 'report_imported',
      summary: `Imported Word report "${saved.projectName || saved.title}"${photoNote}`,
    });
    notify(`Imported "${saved.projectName || saved.title}"${photoNote}.`);
  };

  const handleSignOut = async (allDevices = false) => {
    setShowMemberMenu(false);
    try {
      await logoutFromClubWorkspace(allDevices);
      setActiveReport(null);
      setReports([]);
      setSyncConflict(null);
      setSession({ mode: 'cloud', authenticated: false });
      notify(allDevices ? 'Signed out all club devices.' : 'Signed out.');
    } catch (err) {
      notify(`Sign out failed: ${(err as Error).message}`);
    }
  };

  // Shareable link route (/s/<token>): guests see clean read-only details/document preview;
  // signing in seamlessly upgrades them straight into full edit mode for that exact report.
  if (shareToken) {
    return (
      <>
        <Suspense
          fallback={
            <div className="login-shell">
              <TopActivityBar active />
              <WorkspaceLoader label="Opening shared report preview..." />
            </div>
          }
        >
          <SharedReportView
            loading={shareLoading}
            result={shareResult}
            metadata={metadata}
            theme={resolvedTheme}
            onToggleTheme={() => setPreference(resolvedTheme === 'dark' ? 'light' : 'dark')}
            onAuthenticatedFromShare={(nextSession) => {
              const token = shareToken;
              void (async () => {
                if (token) {
                  const resolved = await resolveShareToken(token);
                  if (resolved.ok && resolved.mode === 'editor') {
                    pendingShareReportIdRef.current = resolved.reportId;
                  }
                }
                setShareToken(null);
                setShareResult(null);
                try {
                  window.history.replaceState({}, '', '/');
                } catch {
                  // ignore
                }
                setSession(nextSession);
                notify(`Welcome, ${nextSession.memberName || 'Member'}! Opening shared report...`);
              })();
            }}
          />
        </Suspense>
        <ArcFlightOverlay />
      {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  if (session === null) {
    return (
      <div className="login-shell">
        <TopActivityBar active />
        <WorkspaceLoader label="Connecting to workspace..." />
      </div>
    );
  }

  if (session.mode === 'cloud' && !session.authenticated) {
    return (
      <>
        <ClubLoginScreen
          onAuthenticated={(nextSession) => {
            setSession(nextSession);
            notify(`Welcome, ${nextSession.memberName || 'Member'}!`);
          }}
        />
        <ArcFlightOverlay />
      {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  if (!activeReport) {
    return (
      <div className="login-shell">
        <TopActivityBar active />
        <WorkspaceLoader label="Loading club workspace..." />
      </div>
    );
  }

  const activeSecIdx = SECTIONS.findIndex((s) => s.id === activeSection);
  const isZenActive = !isMobile && appMode === 'data' && focusMode;
  const isFullyReady =
    audit.mandatoryMissing === 0 && audit.qualityWarnings === 0 && audit.completionPct === 100;
  const renderReport = deferredReport ?? activeReport;

  const handleSelectMobileTab = (tab: MobileTab) => {
    setMobileSheet(null);
    setMobileTab(tab);
    if (tab === 'design') {
      setFocusMode(false);
      setAppMode('design');
      setShowAiDrawer(false);
    } else if (tab === 'ai') {
      setShowAiDrawer(true);
    } else {
      setAppMode('data');
      setShowAiDrawer(false);
    }
  };

  const renderAiCopilot = (opts?: { asMobileTab?: boolean; embedded?: boolean; hideHeader?: boolean; headerExtra?: React.ReactNode }) => (
    <Suspense fallback={<WorkspaceLoader label="Opening AI Copilot..." compact />}>
      <AiAssistantDrawer
        open
        isMobileTab={opts?.asMobileTab}
        embedded={opts?.embedded}
        hideHeader={opts?.hideHeader}
        headerExtra={opts?.headerExtra}
        queuedPrompt={queuedAiPrompt}
        onQueuedPromptConsumed={() => setQueuedAiPrompt(null)}
        onClose={() => {
          setShowAiDrawer(false);
          if (isMobile) setMobileTab('write');
        }}
        activeReport={activeReport}
        reports={reports}
        metadata={metadata}
        directory={directory}
        activeSection={activeSection}
        appMode={appMode}
        focusMode={focusMode}
        memberName={session.memberName}
        multitasking={{
          openTabsCount: mt.state.openTabIds.length,
          leftDock: mt.state.leftDock?.kind ?? null,
          rightDock: mt.state.rightDock?.kind ?? null,
          bottomDock: mt.state.bottomDock?.kind ?? null,
          floatingWindows: mt.state.floatingWindows
            .filter((w) => !w.minimized)
            .map((w) => w.kind),
        }}
        collaborators={collaborators}
        actionContext={{
          activeReport,
          reports,
          metadata,
          directory,
          updateActiveReport,
          handleUpdateDesign,
          handleResetDesign,
          selectSection: (secId) => {
            selectSection(secId);
            if (isMobile) setMobileTab('write');
          },
          setAppMode: (m) => {
            setAppMode(m);
            if (isMobile) setMobileTab(m === 'design' ? 'design' : 'write');
          },
          setFocusMode,
          setSidebarOpen,
          setTheme: setPreference,
          syncCloud: async () => {
            if (isCloudMode) await loadWorkspaceData('cloud', true);
          },
          switchToReport: handleSwitchReport,
          createNewReport: handleCreateReport,
          duplicateCurrentReport: () => handleDuplicateReport(activeReport),
          exportDocx: (skipAudit) => {
            if (skipAudit) void performDocxExport();
            else handleExportClick();
          },
          exportPdf: handlePrintPdf,
          exportJson: handleExportJson,
          runAutoFix: handleAutoFix,
          openModal: (modal) => {
            if (modal === 'reports') setShowReportsModal(true);
            else if (modal === 'import_docx') setShowImportDocxModal(true);
            else if (modal === 'directory') setShowDirectoryModal(true);
            else if (modal === 'audit') setAuditModalState({ open: true, fromExport: false });
            else if (modal === 'command_palette') setShowCommandPalette(true);
            else if (modal === 'history') setHistoryModal({ open: true, tab: 'history' });
            else if (modal === 'activity') setHistoryModal({ open: true, tab: 'activity' });
            else if (modal === 'bulk_import')
              setBulkImportModal({ open: true, target: 'committee', reportId: activeReport.id });
            else if (modal === 'shortcuts') setShowShortcutsModal(true);
            else if (modal === 'guide') setShowHelpModal(true);
            else if (modal === 'load_sample') void handleLoadSampleReport(false);
          },
          multitask: {
            toggleSplitEditor: () => mt.toggleSplitEditor(),
            openSplitWith: ({ reportId, section, slot }) => {
              const dockSlot = slot || 'right';
              mt.setDock(dockSlot, {
                kind: 'secondary_editor',
                targetReportId: reportId || activeReport.id,
                targetSection: section || (activeSection === 'sec02' ? 'sec03' : 'sec02'),
              });
            },
            applyPreset: (preset) => {
              if (preset === 'triple_ai') setShowAiDrawer(false);
              mt.applyPreset(preset);
            },
            dockPane: (slot, kind, opts) => {
              if (kind === 'ai') setShowAiDrawer(false);
              mt.setDock(slot, {
                kind,
                targetReportId: opts?.reportId,
                targetSection: opts?.section,
              });
            },
            closeDock: (slot) => mt.setDock(slot, null),
            openFloating: (kind, opts) => {
              if (kind === 'ai') setShowAiDrawer(false);
              mt.openFloatingWindow(kind, {
                targetReportId: opts?.reportId,
                targetSection: opts?.section,
              });
            },
            closeFloatingByKind: (kind) => {
              mt.state.floatingWindows
                .filter((w) => w.kind === kind)
                .forEach((w) => mt.closeFloatingWindow(w.id));
            },
            tileWindows: () => mt.tileAllFloating(),
            snapActiveFloating: (zone) => {
              const visible = mt.state.floatingWindows.filter((w) => !w.minimized);
              if (visible.length === 0) return;
              const top = visible.reduce((a, b) => (b.zIndex > a.zIndex ? b : a));
              mt.applySnapToWindow(top.id, zone);
            },
            openReportTab: (reportId) => mt.openReportTab(reportId),
            closeReportTab: (reportId) => {
              if (reportId === activeReport.id) {
                const otherId = mt.state.openTabIds.find((id) => id !== reportId);
                const other = reports.find((r) => r.id === otherId);
                if (other) void handleSwitchReport(other);
              }
              mt.closeReportTab(reportId);
            },
            resetLayout: () => mt.resetLayout(),
          },
          governance: {
            lockSection: (sec, role, note) => handleLockSection(activeReport.id, sec, role, note),
            unlockSection: (sec) => handleUnlockSection(activeReport.id, sec),
            toggleReportLock: (lock, role, note) => handleToggleReportLock(activeReport.id, lock, role, note),
            saveCheckpoint: (label) => handleSaveManualCheckpoint(label),
            openHistory: (tab) => setHistoryModal({ open: true, tab }),
          },
          bulkImport: {
            openModal: (target) =>
              setBulkImportModal({ open: true, target, reportId: activeReport.id }),
            applyRows: (mode, result) => handleApplyBulkImport(mode, result),
          },
        }}
        onRestoreUndoSnapshot={(snap) => {
          updateActiveReport(() => snap);
          notify('Reverted AI changes.');
        }}
        onBeforeAiMutation={(preSnapshot, summary) => {
          void createReportSnapshot({
            report: preSnapshot,
            label: `Before AI: ${summary.slice(0, 48)}`,
            triggerType: 'before_ai',
            actorName,
          });
          void recordWorkspaceActivity({
            reportId: preSnapshot.id,
            reportTitle: preSnapshot.projectName || preSnapshot.title || 'Report',
            actorName,
            action: 'ai_updated',
            summary: `AI Copilot: ${summary}`,
          });
        }}
        onSessionExpired={handleSessionExpired}
      />
    </Suspense>
  );

  const getWindowIcon = (kind: WindowKind) => {
    switch (kind) {
      case 'secondary_editor':
        return <Columns2 size={13} />;
      case 'preview':
        return <Eye size={13} />;
      case 'ai':
        return <Sparkles size={13} />;
      case 'scratchpad':
        return <StickyNote size={13} />;
      case 'directory':
        return <Users size={13} />;
      case 'audit':
        return <ShieldCheck size={13} />;
    }
  };

  const renderMultitaskContent = (
    cfg: DockedPaneConfig,
    placement: { mode: 'dock'; slot: DockSlot } | { mode: 'float'; winId: string }
  ) => {
    if (cfg.kind === 'preview') {
      return (
        <Suspense fallback={<WorkspaceLoader label="Loading live viewer..." compact />}>
          <PreviewPane
            report={renderReport}
            metadata={metadata}
            activeSection={activeSection}
            allowExpand={placement.mode === 'dock'}
          />
        </Suspense>
      );
    }
    if (cfg.kind === 'ai') {
      return renderAiCopilot({ embedded: true, hideHeader: true });
    }
    if (cfg.kind === 'scratchpad') {
      return <ScratchpadPanel onSendToAi={handleSendScratchpadToAi} onNotify={notify} />;
    }
    if (cfg.kind === 'directory') {
      return (
        <Suspense fallback={<WorkspaceLoader label="Loading Club Directory..." compact />}>
          <ClubDirectoryModal
            embedded
            directory={directory}
            currentReport={activeReport}
            onSaveDirectory={(next) => void handleSaveDirectory(next)}
            onClose={() => {
              if (placement.mode === 'dock') mt.setDock(placement.slot, null);
              else mt.closeFloatingWindow(placement.winId);
            }}
            onNotify={notify}
          />
        </Suspense>
      );
    }
    if (cfg.kind === 'audit') {
      return (
        <Suspense fallback={<WorkspaceLoader label="Loading Smart Audit..." compact />}>
          <AuditModal
            embedded
            audit={audit}
            exportTriggered={false}
            onJumpToSection={(secId, subId) => {
              setAppMode('data');
              navigateToSubSection(secId, subId);
            }}
            onAutoFix={handleAutoFix}
            onExportAnyway={() => void performDocxExport()}
            onClose={() => {
              if (placement.mode === 'dock') mt.setDock(placement.slot, null);
              else mt.closeFloatingWindow(placement.winId);
            }}
          />
        </Suspense>
      );
    }
    // secondary_editor
    const targetRepId = cfg.targetReportId || activeReport.id;
    const targetSec: SectionId = cfg.targetSection || (activeSection === 'sec02' ? 'sec03' : 'sec02');
    return (
      <SecondaryEditorPane
        reports={reports}
        activeReportId={activeReport.id}
        targetReportId={targetRepId}
        targetSection={targetSec}
        metadata={metadata}
        directory={directory}
        isFloating={placement.mode === 'float'}
        dockSide={placement.mode === 'dock' ? placement.slot : undefined}
        onChangeTargetReport={(nextId) => {
          if (placement.mode === 'dock') mt.updateDockConfig(placement.slot, { targetReportId: nextId });
          else mt.updateFloatingWindow(placement.winId, { targetReportId: nextId });
        }}
        onChangeTargetSection={(nextSec) => {
          if (placement.mode === 'dock') mt.updateDockConfig(placement.slot, { targetSection: nextSec });
          else mt.updateFloatingWindow(placement.winId, { targetSection: nextSec });
        }}
        onUpdateTargetReport={updateReportById}
        onSwapWithPrimary={() => {
          const prevPrimaryId = activeReport.id;
          const prevPrimarySec = activeSection;
          const targetRep = reports.find((r) => r.id === targetRepId);
          if (targetRep && targetRep.id !== prevPrimaryId) {
            void handleSwitchReport(targetRep);
          }
          selectSection(targetSec);
          if (placement.mode === 'dock') {
            mt.updateDockConfig(placement.slot, {
              targetReportId: prevPrimaryId,
              targetSection: prevPrimarySec,
            });
          } else {
            mt.updateFloatingWindow(placement.winId, {
              targetReportId: prevPrimaryId,
              targetSection: prevPrimarySec,
            });
          }
          notify('Swapped primary & split panes.');
        }}
        onPopOut={placement.mode === 'dock' ? () => mt.popOutDock(placement.slot) : undefined}
        onFlipDockSide={
          placement.mode === 'dock'
            ? () => mt.moveDock(placement.slot, placement.slot === 'right' ? 'left' : 'right')
            : undefined
        }
        onClose={placement.mode === 'dock' ? () => mt.setDock(placement.slot, null) : undefined}
        onOpenDirectory={() => setShowDirectoryModal(true)}
        onLockSection={handleLockSection}
        onUnlockSection={handleUnlockSection}
        onToggleReportLock={handleToggleReportLock}
        onOpenBulkImport={(target, reportId) => setBulkImportModal({ open: true, target, reportId })}
        onNotify={notify}
      />
    );
  };

  // Compute safe, non-crushing proportional docked widths on desktop
  const splitLayout = computeSafeHorizontalSplits({
    workspaceWidth:
      mt.wsSize.width - (!isMobile && !isZenActive && sidebarOpen && window.innerWidth > 860 ? (window.innerWidth <= 1120 ? 214 : 244) : 0),
    hasLeft: !isMobile && !isZenActive && appMode === 'data' && Boolean(mt.state.leftDock),
    hasRight: !isMobile && !isZenActive && appMode === 'data' && Boolean(mt.state.rightDock),
    leftRatio: mt.state.leftRatio,
    rightRatio: mt.state.rightRatio,
  });
  const showBottomDock =
    !isMobile &&
    !isZenActive &&
    appMode === 'data' &&
    Boolean(mt.state.bottomDock) &&
    mt.wsSize.height >= 440;
  const bottomDockPx = showBottomDock
    ? Math.max(185, Math.min(mt.wsSize.height - 230, Math.round(mt.wsSize.height * mt.state.bottomRatio)))
    : 0;
  const hasSplitActive =
    mt.state.leftDock?.kind === 'secondary_editor' ||
    mt.state.rightDock?.kind === 'secondary_editor' ||
    mt.state.bottomDock?.kind === 'secondary_editor' ||
    mt.state.floatingWindows.some((w) => w.kind === 'secondary_editor' && !w.minimized);
  const hasScratchpadOpen =
    mt.state.leftDock?.kind === 'scratchpad' ||
    mt.state.rightDock?.kind === 'scratchpad' ||
    mt.state.bottomDock?.kind === 'scratchpad' ||
    mt.state.floatingWindows.some((w) => w.kind === 'scratchpad' && !w.minimized);
  const minimizedFloating = mt.state.floatingWindows.filter((w) => w.minimized);
  const stashedDocks: Array<{ slot: DockSlot; cfg: DockedPaneConfig }> = [];
  if (!isMobile && !isZenActive && appMode === 'data') {
    if (mt.state.leftDock && !splitLayout.showLeft) stashedDocks.push({ slot: 'left', cfg: mt.state.leftDock });
    if (mt.state.rightDock && !splitLayout.showRight) stashedDocks.push({ slot: 'right', cfg: mt.state.rightDock });
  }
  const topFloatingZ = mt.state.floatingWindows.reduce((m, w) => (w.minimized ? m : Math.max(m, w.zIndex)), 0);
  const snapGhost = mt.snapPreview ? getSnapZonePreviewRect(mt.snapPreview, mt.wsSize.width, mt.wsSize.height) : null;

  return (
    <>
    <TopActivityBar active={refreshingCloud || exporting || saveState === 'saving'} />
    <div className={`app-shell${isMobile ? ' is-mobile-shell' : ''}`}>
      {/* TOP BAR — Mobile Slim Studio Header OR Desktop Single-Row Studio Chrome */}
      {isMobile ? (
        <>
          <MobileTopBar
            projectTitle={activeReport.projectName || activeReport.title || 'Untitled Report'}
            reportsCount={reports.length}
            isCloudMode={isCloudMode}
            saveState={saveState}
            refreshingCloud={refreshingCloud}
            audit={audit}
            onOpenReports={() => setShowReportsModal(true)}
            onSyncCloud={() => void loadWorkspaceData('cloud', true)}
            onOpenAudit={() => setAuditModalState({ open: true, fromExport: false })}
            onOpenNewSheet={() => setMobileSheet('new')}
            onOpenMoreSheet={() => setMobileSheet('more')}
          />
          {mobileTab === 'write' && (
            <MobileSectionStrip
              sections={SECTIONS}
              activeSection={activeSection}
              highlightedSubSection={highlightedSubSection}
              audit={audit}
              onSelectSection={selectSection}
              onSelectSubSection={navigateToSubSection}
              onOpenSectionSheet={() => setMobileSheet('sections')}
            />
          )}
        </>
      ) : (
      <header
        className="topbar"
        onClick={() => {
          if (showNewMenu) setShowNewMenu(false);
          if (showToolsMenu) setShowToolsMenu(false);
          if (showMemberMenu) setShowMemberMenu(false);
        }}
      >
        <div className="topbar-left">
          {!isZenActive && (
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={() => setSidebarOpen((o) => !o)}
              title={sidebarOpen ? 'Hide section sidebar (Alt + L)' : 'Show section sidebar (Alt + L)'}
            >
              <PanelLeft size={15} />
            </button>
          )}
          <div className="brand">
            <span className="brand-dot" />
            <span className="brand-name">Rotaract Studio</span>
          </div>

          <span className="topbar-divider" />

          {/* Clear Project Switcher Dropdown */}
          <button
            type="button"
            className="btn btn-sm project-switcher-btn"
            data-tour="report-switcher"
            onClick={() => setShowReportsModal(true)}
            title={`Switch or manage all ${reports.length} club report(s) (Cmd/Ctrl + K for Global Search)`}
          >
            <FolderOpen size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span className="project-switcher-title">
              {activeReport.projectName || activeReport.title || 'Untitled Report'}
            </span>
            {isFullReportLocked(activeReport) && (
              <Lock size={12} style={{ color: 'var(--warning)', flexShrink: 0 }} />
            )}
            <ChevronDown size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          </button>

          {/* Unmistakable "+ New" Project Action Menu */}
          <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              data-tour="btn-new-project"
              className="btn btn-sm btn-new-project"
              onClick={() => {
                setShowToolsMenu(false);
                setShowMemberMenu(false);
                setShowNewMenu((v) => !v);
              }}
              title="Start a new project report or import an existing Word (.docx) report"
            >
              <Plus size={14} />
              <span>New</span>
              <ChevronDown size={12} style={{ opacity: 0.75 }} />
            </button>
            {showNewMenu && (
              <div className="member-menu-popover popover-left" style={{ minWidth: 248 }}>
                <div className="member-menu-header">
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Create or Open Project</div>
                </div>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowNewMenu(false);
                    void handleCreateReport();
                  }}
                >
                  <FilePlus2 size={14} style={{ color: 'var(--accent)' }} />
                  <div className="menu-item-stack">
                    <span>Blank Project Report</span>
                    <small>Start fresh from official template</small>
                  </div>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowNewMenu(false);
                    setShowImportDocxModal(true);
                  }}
                >
                  <FileUp size={14} style={{ color: 'var(--accent)' }} />
                  <div className="menu-item-stack">
                    <span>Import Word Report (.docx)</span>
                    <small>Load an existing finished report + photos</small>
                  </div>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowNewMenu(false);
                    void handleLoadSampleReport(false);
                  }}
                >
                  <Sparkles size={14} style={{ color: 'var(--warning)' }} />
                  <div className="menu-item-stack">
                    <span>Sample Practice Report</span>
                    <small>Explore with pre-filled demo data</small>
                  </div>
                </button>
                <div className="menu-divider" />
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowNewMenu(false);
                    setShowReportsModal(true);
                  }}
                >
                  <FolderOpen size={14} />
                  <span>All Club Reports ({reports.length})</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘K</kbd>
                </button>
              </div>
            )}
          </div>

          <span
            className={`pill-status${saveState === 'saved' ? ' just-saved' : ''}`}
            title={isCloudMode ? 'Autosynced to Shared Club Workspace (Neon)' : 'Autosaved locally in browser'}
          >
            {isCloudMode ? (
              <Cloud
                size={13}
                className={saveState === 'saving' ? 'anim-pulse-soft' : ''}
                style={{ color: saveState === 'saved' ? 'var(--success)' : saveState === 'error' ? 'var(--danger)' : 'var(--warning)' }}
              />
            ) : (
              <CheckCircle2
                size={13}
                className={saveState === 'saving' ? 'anim-pulse-soft' : ''}
                style={{ color: saveState === 'saved' ? 'var(--success)' : 'var(--warning)' }}
              />
            )}
            <span className="hide-on-tight">
              <TextMorph
                text={
                  saveState === 'saved'
                    ? isCloudMode
                      ? 'Synced'
                      : 'Saved'
                    : saveState === 'error'
                      ? 'Conflict'
                      : 'Saving...'
                }
              />
            </span>
          </span>

          {/* Compact progress pill in topbar ONLY when sidebar is hidden or in Focus Mode */}
          {(isZenActive || !sidebarOpen) && (
            <button
              type="button"
              className={`readiness-pill${isFullyReady ? ' is-ready' : ''}`}
              data-tour="btn-readiness"
              onClick={handleOpenAuditModal}
              title="Open Smart Pre-Submission Audit (Alt + A)"
            >
              <ShieldCheck
                size={13}
                style={{
                  color:
                    audit.mandatoryMissing === 0 && audit.qualityWarnings === 0
                      ? 'var(--success)'
                      : 'var(--accent)',
                }}
              />
              <span>{audit.completionPct}%</span>
            </button>
          )}
        </div>

        <div className="topbar-center">
          <SlidingSegmented
            activeKey={`${appMode}-${activeReport.design.enabled ? 'on' : 'off'}`}
            className="mode-segmented"
          >
            <button
              type="button"
              className={appMode === 'data' ? 'active' : ''}
              onClick={() => setAppMode('data')}
            >
              <FileEdit size={13.5} /> Data Entry
            </button>
            <button
              type="button"
              data-tour="design-mode-btn"
              className={appMode === 'design' ? 'active' : ''}
              onClick={() => {
                setFocusMode(false);
                setAppMode('design');
              }}
            >
              <Palette size={13.5} /> Design Mode {activeReport.design.enabled ? '•' : ''}
            </button>
          </SlidingSegmented>
        </div>

        <div className="topbar-right">
          {isZenActive && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setFocusMode(false)}
              title="Exit Focus Mode (Cmd/Ctrl + \\)"
            >
              <Minimize2 size={14} />
              <span>Exit Focus</span>
            </button>
          )}
          {appMode === 'design' && (
            <button
              type="button"
              className={`btn btn-sm btn-icon ${inspectorOpen ? '' : 'btn-primary'}`}
              onClick={() => setInspectorOpen((o) => !o)}
              title={inspectorOpen ? 'Hide design inspector (Alt + R)' : 'Show design inspector (Alt + R)'}
            >
              <PanelRight size={15} />
            </button>
          )}

          {/* Clean Grouped Tools Menu (Directory, History, Export, Focus, Theme, Guide) */}
          <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              data-tour="btn-directory"
              className={`btn btn-sm${showToolsMenu ? ' btn-primary' : ''}`}
              onClick={() => {
                setShowNewMenu(false);
                setShowMemberMenu(false);
                setShowToolsMenu((v) => !v);
              }}
              title="Club Directory, History, PDF, Import DOCX, Focus, Theme & Help"
            >
              <Wrench size={13.5} />
              <span className="hide-on-tight">Tools</span>
              <ChevronDown size={12} style={{ opacity: 0.7 }} />
            </button>
            {showToolsMenu && (
              <div className="member-menu-popover" style={{ minWidth: 250 }}>
                <div className="member-menu-header">
                  <div style={{ fontWeight: 600, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Club &amp; History
                  </div>
                </div>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowDirectoryModal(true);
                  }}
                >
                  <Users size={13.5} style={{ color: 'var(--accent)' }} />
                  <span>Directory</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>Alt+U</kbd>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setHistoryModal({ open: true, tab: 'history' });
                  }}
                >
                  <History size={13.5} style={{ color: '#8b5cf6' }} />
                  <span>Version History</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>Alt+H</kbd>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setHistoryModal({ open: true, tab: 'activity' });
                  }}
                >
                  <Activity size={13.5} style={{ color: 'var(--success)' }} />
                  <span>Activity Audit Trail</span>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowCommandPalette(true);
                  }}
                >
                  <Search size={13.5} style={{ color: 'var(--accent)' }} />
                  <span>Command Palette</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘K</kbd>
                </button>
                <div className="menu-divider" />
                <div className="member-menu-header" style={{ paddingTop: 4 }}>
                  <div style={{ fontWeight: 600, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Files &amp; Export
                  </div>
                </div>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowImportDocxModal(true);
                  }}
                >
                  <FileUp size={13.5} style={{ color: 'var(--accent)' }} />
                  <span>Import Word (.docx)</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘⇧I</kbd>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    handlePrintPdf();
                  }}
                >
                  <Printer size={13.5} />
                  <span>Print / Save as PDF</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘P</kbd>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    handleExportJson();
                  }}
                >
                  <FileJson size={13.5} />
                  <span>Export JSON Backup</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘⇧E</kbd>
                </button>
                <div className="menu-divider" />
                <div className="member-menu-header" style={{ paddingTop: 4 }}>
                  <div style={{ fontWeight: 600, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    View &amp; Help
                  </div>
                </div>
                {appMode === 'data' && (
                  <button
                    type="button"
                    className="member-menu-item"
                    onClick={() => {
                      setShowToolsMenu(false);
                      setFocusMode((f) => !f);
                    }}
                  >
                    {focusMode ? <Minimize2 size={13.5} /> : <Maximize2 size={13.5} />}
                    <span>{focusMode ? 'Exit Focus' : 'Focus Mode'}</span>
                    <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘\</kbd>
                  </button>
                )}
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => cycleTheme()}
                >
                  {preference === 'light' ? <Sun size={13.5} /> : preference === 'dark' ? <Moon size={13.5} /> : <Monitor size={13.5} />}
                  <span>Theme: <strong style={{ textTransform: 'capitalize' }}>{preference}</strong></span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>Alt+T</kbd>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowHelpModal(true);
                  }}
                >
                  <HelpCircle size={13.5} />
                  <span>Interactive Guide &amp; Tour</span>
                </button>
                <button
                  type="button"
                  className="member-menu-item"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowShortcutsModal(true);
                  }}
                >
                  <Keyboard size={13.5} />
                  <span>Keyboard Shortcuts</span>
                  <kbd className="shortcut-kbd" style={{ marginLeft: 'auto' }}>⌘/</kbd>
                </button>
              </div>
            )}
          </div>

          {isCloudMode && (
            <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setShowNewMenu(false);
                  setShowToolsMenu(false);
                  setShowMemberMenu((v) => !v);
                }}
                title={`Signed in as ${session.memberName}`}
              >
                <User size={13} />
                <span className="hide-on-tight" style={{ maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {session.memberName}
                </span>
                <ChevronDown size={12} style={{ opacity: 0.7 }} />
              </button>
              {showMemberMenu && (
                <div className="member-menu-popover">
                  <div className="member-menu-header">
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{session.memberName}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Shared Club Workspace</div>
                  </div>
                  <button
                    type="button"
                    className="member-menu-item"
                    disabled={refreshingCloud}
                    onClick={() => {
                      setShowMemberMenu(false);
                      void loadWorkspaceData('cloud', true);
                    }}
                  >
                    <RefreshCw size={13} className={refreshingCloud ? 'anim-spin' : ''} /> Sync Latest from Cloud
                  </button>
                  <button
                    type="button"
                    className="member-menu-item"
                    onClick={() => void handleSignOut(false)}
                  >
                    <LogOut size={13} /> Sign Out (This Device)
                  </button>
                  <button
                    type="button"
                    className="member-menu-item danger"
                    onClick={() => void handleSignOut(true)}
                  >
                    <ShieldCheck size={13} /> Sign Out All Club Devices
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setShowNewMenu(false);
              setShowToolsMenu(false);
              setShowMemberMenu(false);
              setShowShareModal(true);
            }}
            title="Create or manage a secure shareable link for this report"
          >
            <Share2 size={13.5} />
            <span className="hide-on-tight">Share</span>
          </button>

          <button
            type="button"
            data-tour="btn-ai-copilot"
            className={`btn btn-sm btn-ai-copilot${showAiDrawer ? ' active' : ''}`}
            onClick={() => setShowAiDrawer((o) => !o)}
            title="Open Rotaract AI Copilot — interview, write, map SDGs & run actions (Alt + I)"
          >
            <Sparkles size={14} />
            <span>AI</span>
          </button>

          <button
            type="button"
            className={`btn btn-primary btn-export-cta${isFullyReady ? ' is-ready' : ''}`}
            data-tour="btn-export"
            onClick={handleExportClick}
            disabled={exporting}
            title="Export DOCX (Cmd/Ctrl + E)"
          >
            {exporting ? <Rocket size={15} /> : <Download size={15} />}
            <TextMorph text={exporting ? 'Launching...' : 'Export DOCX'} />
            {audit.mandatoryMissing + audit.qualityWarnings > 0 && (
              <span
                style={{
                  background: 'rgba(255,255,255,0.22)',
                  padding: '1px 6px',
                  borderRadius: 999,
                  fontSize: 11,
                }}
              >
                {audit.mandatoryMissing + audit.qualityWarnings}
              </span>
            )}
          </button>
        </div>
      </header>
      )}

      {/* MULTI-REPORT TABS & MULTITASKING WORKSPACE STRIP (Desktop & Large Tablets) */}
      {!isMobile && !isZenActive && (
        <WorkspaceTabBar
          reports={reports}
          openTabIds={mt.state.openTabIds}
          activeReportId={activeReport.id}
          collaborators={collaborators}
          showCursors={showLiveCursors}
          onToggleCursors={handleToggleLiveCursors}
          followingSessionId={followingSessionId}
          onToggleFollow={handleToggleFollow}
          openCommentCount={openCommentCount}
          commentsOpen={showCommentsDrawer}
          onToggleComments={() => setShowCommentsDrawer((v) => !v)}
          hasSplitActive={hasSplitActive}
          hasScratchpadOpen={hasScratchpadOpen}
          hasRightDock={Boolean(mt.state.rightDock)}
          focusMode={focusMode}
          floatingWindows={mt.state.floatingWindows}
          workspaceRef={mt.workspaceRef}
          onSelectTab={(repId) => {
            const target = reports.find((r) => r.id === repId);
            if (target && target.id !== activeReport.id) void handleSwitchReport(target);
          }}
          onCloseTab={(repId) => {
            if (repId === activeReport.id) {
              const otherId = mt.state.openTabIds.find((id) => id !== repId);
              const other = reports.find((r) => r.id === otherId);
              if (other) void handleSwitchReport(other);
            }
            mt.closeReportTab(repId);
          }}
          onOpenReportInTab={(repId) => {
            mt.openReportTab(repId);
            const target = reports.find((r) => r.id === repId);
            if (target) void handleSwitchReport(target);
          }}
          onCreateBlankReport={() => void handleCreateReport()}
          onToggleSplitEditor={() => {
            setAppMode('data');
            mt.toggleSplitEditor();
          }}
          onToggleScratchpad={() => mt.toggleScratchpad()}
          onToggleRightPreview={() => {
            if (mt.state.rightDock) mt.setDock('right', null);
            else mt.setDock('right', { kind: 'preview' });
          }}
          onToggleFocusMode={() => {
            setAppMode('data');
            setFocusMode((f) => !f);
          }}
          onOpenWindow={(kind, repId) => {
            if (kind === 'ai') setShowAiDrawer(false);
            mt.openFloatingWindow(kind, { targetReportId: repId });
          }}
          onApplyPreset={(preset) => {
            setAppMode('data');
            if (preset === 'triple_ai') setShowAiDrawer(false);
            mt.applyPreset(preset);
            notify(`Switched workspace layout.`);
          }}
          onTileWindows={() => {
            mt.tileAllFloating();
            notify('Tiled open floating windows.');
          }}
          onResetLayout={() => {
            mt.resetLayout();
            notify('Reset workspace layout to Classic Studio.');
          }}
          onOpenCommandPalette={() => setShowCommandPalette(true)}
          onOpenHistory={(tab) => setHistoryModal({ open: true, tab: tab || 'history' })}
          onTabDragSnapHover={mt.setSnapPreview}
          onDropReportTabToSnap={(repId, zone) => {
            setAppMode('data');
            mt.dropReportTabToSnap(repId, zone);
            const rep = reports.find((r) => r.id === repId);
            notify(`Opened "${rep?.projectName || rep?.title || 'Report'}" side-by-side.`);
          }}
        />
      )}

      {/* MAIN WORKSPACE */}
      <div className="workspace" ref={mt.setWorkspaceRef}>
        {/* LEFT NAVIGATION (desktop & tablet only; phones use MobileSectionStrip + Section Bottom Sheet) */}
        {!isMobile && !isZenActive && sidebarOpen && (() => {
          const openSubCount = Object.values(expandedSections).filter(Boolean).length;
          return (
          <>
          <div className="tablet-drawer-scrim" onClick={() => setSidebarOpen(false)} />
          <nav className="sidebar" data-tour="sidebar-nav">
            <div className="sidebar-scroll">
              <ReportProgressCard
                audit={audit}
                totals={reportTotals}
                photosCount={renderReport.photos.length}
                onOpenAudit={handleOpenAuditModal}
                onJumpToSection={(secId, subId) => {
                  setAppMode('data');
                  navigateToSubSection(secId, subId);
                }}
              />

              <div className="sidebar-section-label sidebar-section-header">
                <span>Report Sections</span>
                <button
                  type="button"
                  className="sidebar-header-action"
                  onClick={() => {
                    if (openSubCount > 0) {
                      setExpandedSections({});
                    } else {
                      const allOpen: Record<string, boolean> = {};
                      SECTIONS.forEach((s) => {
                        if (s.subItems?.length) allOpen[s.id] = true;
                      });
                      setExpandedSections(allOpen);
                    }
                  }}
                  title={openSubCount > 0 ? 'Collapse open sub-sections' : 'Expand all sub-sections'}
                >
                  {openSubCount > 0 ? 'Collapse' : 'Expand all'}
                </button>
              </div>
              {SIDEBAR_GROUPS.map((grp) => (
                <div key={grp.id} className="sidebar-chapter-group">
                  <div className="sidebar-chapter-label">{grp.label}</div>
                  {SECTIONS.filter((sec) => sec.group === grp.id).map((sec, idx) => {
                    const secIssues = audit.issues.filter(
                      (i) => i.sectionId === sec.id && (i.severity === 'mandatory' || i.severity === 'warning')
                    );
                    const hasSub = Boolean(sec.subItems && sec.subItems.length > 0);
                    const isExpanded = hasSub && Boolean(expandedSections[sec.id]);
                    const iconMeta = SECTION_ICONS[sec.id];

                    return (
                      <div
                        key={sec.id}
                        className="nav-group stagger-item"
                        style={{ '--stagger-i': idx } as React.CSSProperties}
                      >
                        <div className={`nav-item-row ${activeSection === sec.id ? 'active' : ''}`}>
                          {hasSub ? (
                            <button
                              type="button"
                              className="nav-chevron"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedSections(isExpanded ? {} : { [sec.id]: true });
                              }}
                              title={isExpanded ? 'Collapse sub-sections' : 'Expand sub-sections'}
                            >
                              <ChevronRight size={13} className={`nav-chevron-icon${isExpanded ? ' open' : ''}`} />
                            </button>
                          ) : (
                            <span className="nav-chevron-spacer" />
                          )}
                          <button
                            type="button"
                            className="nav-item-main"
                            onClick={() => {
                              selectSection(sec.id);
                              if (window.innerWidth <= 860) {
                                setSidebarOpen(false);
                              }
                            }}
                          >
                            <span className={`nav-sec-icon ${iconMeta.tone}`} aria-hidden="true">
                              {iconMeta.icon}
                            </span>
                            <span className="nav-sec-label">{sec.label}</span>
                            {getActiveSectionLock(activeReport, sec.id) && (
                              <Lock
                                size={11}
                                style={{ color: 'var(--warning)', flexShrink: 0, marginLeft: 'auto' }}
                              />
                            )}
                            {sec.warnKey && (
                              <span
                                key={`${sec.id}-${secIssues.length === 0 ? 'ok' : 'warn'}`}
                                className={`nav-badge ${secIssues.length > 0 ? 'warn' : 'ok pop-in'}`}
                              >
                                {secIssues.length > 0 ? secIssues.length : '✓'}
                              </span>
                            )}
                          </button>
                        </div>

                        {hasSub && sec.subItems && (
                          <div className={`nav-sub-collapse${isExpanded ? ' open' : ''}`} aria-hidden={!isExpanded}>
                            <div className="nav-sub-collapse-inner">
                              <div className="nav-sub-list">
                                {sec.subItems.map((sub) => {
                                  const subWarn = secIssues.some((i) => i.subSectionId === sub.id);
                                  return (
                                    <button
                                      key={sub.id}
                                      type="button"
                                      tabIndex={isExpanded ? 0 : -1}
                                      className={`nav-sub-item ${highlightedSubSection === sub.id ? 'active' : ''}`}
                                      onClick={() => {
                                        navigateToSubSection(sec.id, sub.id);
                                        if (window.innerWidth <= 860) setSidebarOpen(false);
                                      }}
                                    >
                                      <span>{sub.label}</span>
                                      {subWarn && <span className="nav-sub-dot" title="Needs attention" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="sidebar-footer">
              <button
                type="button"
                className="sidebar-shortcuts-btn"
                onClick={() => setShowShortcutsModal(true)}
                title="View all keyboard shortcuts (Cmd/Ctrl + / or ?)"
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Keyboard size={14} />
                  <span>Shortcuts</span>
                </span>
                <kbd className="shortcut-kbd">⌘/</kbd>
              </button>
            </div>
          </nav>
          </>
          );
        })()}

        {isMobile && mobileTab === 'ai' ? (
          <div className="mobile-tab-pane">{renderAiCopilot({ asMobileTab: true })}</div>
        ) : isMobile && mobileTab === 'preview' ? (
          <div className="mobile-tab-pane">
            <Suspense fallback={<WorkspaceLoader label="Loading document viewer..." compact />}>
              <PreviewPane
                report={renderReport}
                metadata={metadata}
                activeSection={activeSection}
                allowExpand={false}
              />
            </Suspense>
          </div>
        ) : (isMobile ? mobileTab === 'design' : appMode === 'design') ? (
          /* WORD-LIKE INTERACTIVE DESIGN MODE STUDIO (lazy-loaded) */
          <Suspense
            fallback={
              <div className="design-studio-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
                <WorkspaceLoader label="Opening Design Studio..." compact />
              </div>
            }
          >
          <div className="design-studio-shell section-enter">
            <DesignRibbon
              design={activeReport.design}
              activePage={designActivePage}
              selection={designSelection}
              zoom={designZoom}
              autoFit={designAutoFit}
              snapEnabled={designSnap}
              canUndo={designPast.length > 0}
              canRedo={designFuture.length > 0}
              savedTemplates={savedTemplates}
              onUpdateDesign={handleUpdateDesign}
              onSelect={setDesignSelection}
              onUndo={handleDesignUndo}
              onRedo={handleDesignRedo}
              onResetToOriginal={() => {
                handleResetDesign();
                setDesignSelection(null);
              }}
              onZoomChange={(z) => {
                setDesignAutoFit(false);
                setDesignZoom(z);
              }}
              onFitZoom={() => setDesignAutoFit(true)}
              onToggleSnap={() => setDesignSnap((s) => !s)}
              onSaveTemplate={async (name) => {
                let preset: SavedTemplatePreset = {
                  id: `tpl_${Date.now().toString(36)}`,
                  name,
                  createdAt: new Date().toISOString(),
                  createdBy: session?.memberName,
                  design: structuredClone(activeReport.design),
                };
                if (isCloudMode) {
                  try {
                    preset = await cloudSaveTemplate(preset);
                  } catch (err) {
                    notify(`Failed to save club template: ${(err as Error).message}`);
                    return;
                  }
                }
                await saveTemplatePreset(preset);
                setSavedTemplates((prev) => [preset, ...prev]);
                notify(`Saved template "${name}".`);
              }}
              onLoadTemplate={(preset) => {
                handleUpdateDesign(structuredClone(preset.design));
                notify(`Applied template "${preset.name}".`);
              }}
              onDeleteTemplate={async (id) => {
                if (isCloudMode) {
                  try {
                    await cloudDeleteTemplate(id);
                  } catch (err) {
                    notify(`Failed to delete club template: ${(err as Error).message}`);
                    return;
                  }
                }
                await deleteTemplatePreset(id);
                setSavedTemplates((prev) => prev.filter((t) => t.id !== id));
                notify('Deleted saved template.');
              }}
              onOpenAccuratePreview={() => setShowAccurateModal(true)}
              onNotify={notify}
            />
            <div className="design-studio-body">
              {getActiveSectionLock(activeReport, 'design') && (
                <div style={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)', zIndex: 35, width: 'min(640px, calc(100% - 24px))' }}>
                  <LockControlsBar
                    section="design"
                    lockInfo={getActiveSectionLock(activeReport, 'design')}
                    onLockSection={(sec, role, note) => handleLockSection(activeReport.id, sec, role, note)}
                    onUnlockSection={(sec) => handleUnlockSection(activeReport.id, sec)}
                    onToggleReportLock={(lock, role, note) => handleToggleReportLock(activeReport.id, lock, role, note)}
                  />
                </div>
              )}
              <InteractiveDocCanvas
                report={activeReport}
                metadata={metadata}
                activeSection={activeSection}
                selection={designSelection}
                zoom={designZoom}
                autoFit={designAutoFit}
                snapEnabled={designSnap}
                designLocked={Boolean(getActiveSectionLock(activeReport, 'design'))}
                collaborators={collaborators}
                showCursors={showLiveCursors}
                onLocalCursorEvent={handleLocalCursorEvent}
                onSelect={setDesignSelection}
                onActivePageChange={setDesignActivePage}
                onUpdateReport={updateActiveReport}
                onUpdateDesign={handleUpdateDesign}
                onComputedFitZoom={setDesignZoom}
              />
              {inspectorOpen && (
                <>
                  <div className="tablet-drawer-scrim inspector-scrim" onClick={() => setInspectorOpen(false)} />
                  <DesignInspector
                    design={activeReport.design}
                    selection={designSelection}
                    onUpdateDesign={handleUpdateDesign}
                    onSelect={setDesignSelection}
                    onClose={() => setInspectorOpen(false)}
                    onNotify={notify}
                  />
                </>
              )}
              {isMobile && !inspectorOpen && (
                <button
                  type="button"
                  className="btn btn-primary mobile-design-fab"
                  onClick={() => setInspectorOpen(true)}
                >
                  <Sliders size={15} /> Style &amp; Layout
                </button>
              )}
            </div>
          </div>
          </Suspense>
        ) : (
          <div className="workspace-main-col">
            <div className="workspace-split-row">
              {/* LEFT DOCKED SPLIT PANE */}
              {splitLayout.showLeft && mt.state.leftDock && (
                <>
                  <DockedPaneFrame
                    slot="left"
                    title={WINDOW_META[mt.state.leftDock.kind].label}
                    icon={getWindowIcon(mt.state.leftDock.kind)}
                    workspaceRef={mt.workspaceRef}
                    style={{ width: splitLayout.leftPx }}
                    hideHeader={mt.state.leftDock.kind === 'secondary_editor'}
                    onMoveDock={mt.moveDock}
                    onPopOut={mt.popOutDock}
                    onClose={(s) => mt.setDock(s, null)}
                    onSnapHover={mt.setSnapPreview}
                  >
                    {renderMultitaskContent(mt.state.leftDock, { mode: 'dock', slot: 'left' })}
                  </DockedPaneFrame>
                  <div
                    className={`splitter ${draggingSplit ? 'dragging' : ''}`}
                    onPointerDown={(e) => startDockSplitter(e, 'left')}
                    title="Drag to resize left split pane"
                  />
                </>
              )}

              {/* CENTER PRIMARY DATA ENTRY FORM */}
              <main className="editor-pane" data-tour="editor-pane">
              {syncConflict && (
                <div className="conflict-banner" role="alert">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <AlertTriangle size={15} style={{ flexShrink: 0, color: 'var(--warning)' }} />
                    <span>
                      <strong>Sync Conflict:</strong> Updated by{' '}
                      <strong>{syncConflict.latestReport.updatedBy || 'a teammate'}</strong> while you were editing.
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={async () => {
                        const latest = syncConflict.latestReport;
                        setActiveReport(latest);
                        setReports((prev) => prev.map((r) => (r.id === latest.id ? latest : r)));
                        await saveReport(latest);
                        setSyncConflict(null);
                        setSaveState('saved');
                        notify('Loaded latest club version.');
                      }}
                    >
                      Load Latest Version
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        if (activeReport) {
                          void persistReport(activeReport, true);
                        }
                      }}
                    >
                      Keep My Version
                    </button>
                  </div>
                </div>
              )}
              <SectionPresenceBanner
                collaborators={collaborators}
                activeSection={presenceSection}
                remoteUpdate={syncConflict ? null : remoteUpdate}
                onPullLatest={() => void loadWorkspaceData('cloud', true)}
                refreshing={refreshingCloud}
              />
              <div ref={editorScrollRef} className={`editor-scroll ${isZenActive ? 'focus-mode-scroll' : ''}`}>
                <div
                  key={activeSection}
                  className={`${isZenActive ? 'focus-mode-editor ' : ''}editor-content-surface section-enter`}
                  onPointerMove={(e) => {
                    editorCardGlow.onPointerMove(e);
                    if (!isCloudMode) return;
                    const payload = computeAnchoredCursor(
                      e.currentTarget,
                      e.target,
                      e.clientX,
                      e.clientY,
                      'editor'
                    );
                    if (payload) handleLocalCursorEvent(payload);
                  }}
                  onPointerLeave={editorCardGlow.onPointerLeave}
                  onPointerDown={(e) => {
                    if (!isCloudMode) return;
                    const payload = computeAnchoredCursor(
                      e.currentTarget,
                      e.target,
                      e.clientX,
                      e.clientY,
                      'editor',
                      Date.now()
                    );
                    if (payload) handleLocalCursorEvent(payload, true);
                  }}
                >
                  <LiveCursorsOverlay
                    collaborators={collaborators}
                    scope="editor"
                    activeSection={activeSection}
                    enabled={showLiveCursors}
                  />
                  {activeSection === 'sec08' ? (
                    <Suspense fallback={<WorkspaceLoader label="Loading photo studio..." compact />}>
                      <PhotoSection
                        report={activeReport}
                        isLocked={Boolean(getActiveSectionLock(activeReport, 'sec08'))}
                        lockInfo={getActiveSectionLock(activeReport, 'sec08')}
                        onLockSection={handleLockActiveSection}
                        onUnlockSection={handleUnlockActiveSection}
                        onToggleReportLock={handleToggleActiveReportLock}
                        onChange={updateActiveReport}
                        onNotify={notify}
                      />
                    </Suspense>
                  ) : (
                    <FormSections
                      section={activeSection}
                      report={activeReport}
                      metadata={metadata}
                      directory={directory}
                      sectionIssues={activeSectionIssues}
                      highlightedSubSection={highlightedSubSection}
                      isLocked={Boolean(getActiveSectionLock(activeReport, activeSection))}
                      lockInfo={getActiveSectionLock(activeReport, activeSection)}
                      financeLocked={Boolean(getActiveSectionLock(activeReport, 'sec04'))}
                      onLockSection={handleLockActiveSection}
                      onUnlockSection={handleUnlockActiveSection}
                      onToggleReportLock={handleToggleActiveReportLock}
                      onOpenBulkImport={handleOpenActiveBulkImport}
                      onOpenDirectory={handleOpenDirectoryModal}
                      onChange={updateActiveReport}
                    />
                  )}

                  {isMobile && (
                    <div className="mobile-section-stepper">
                      <button
                        type="button"
                        className="btn"
                        disabled={activeSecIdx <= 0}
                        onClick={() => selectSection(SECTIONS[activeSecIdx - 1].id)}
                      >
                        <ChevronLeft size={15} />
                        <span>{activeSecIdx > 0 ? SECTIONS[activeSecIdx - 1].label.replace(/^\d+\s+/, '') : 'Start'}</span>
                      </button>
                      {activeSecIdx < SECTIONS.length - 1 ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => selectSection(SECTIONS[activeSecIdx + 1].id)}
                        >
                          <span>Next: {SECTIONS[activeSecIdx + 1].label.replace(/^\d+\s+/, '')}</span>
                          <ChevronRight size={15} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => setMobileSheet('export')}
                        >
                          <Download size={15} />
                          <span>Review &amp; Export</span>
                        </button>
                      )}
                    </div>
                  )}

                  {isZenActive && (
                    <div className="focus-stepper">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={activeSecIdx <= 0}
                        onClick={() => selectSection(SECTIONS[activeSecIdx - 1].id)}
                      >
                        <ChevronLeft size={14} /> Previous
                      </button>
                      <select
                        className="select"
                        style={{ flex: '1 1 160px', maxWidth: 240, minWidth: 0 }}
                        value={activeSection}
                        onChange={(e) => selectSection(e.target.value as SectionId)}
                      >
                        {SECTIONS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={activeSecIdx >= SECTIONS.length - 1}
                        onClick={() => selectSection(SECTIONS[activeSecIdx + 1].id)}
                      >
                        Next <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </main>

            {/* RIGHT DOCKED SPLIT PANE */}
            {splitLayout.showRight && mt.state.rightDock && (
              <>
                <div
                  className={`splitter ${draggingSplit ? 'dragging' : ''}`}
                  onPointerDown={(e) => startDockSplitter(e, 'right')}
                  title="Drag to resize right split pane"
                />
                <DockedPaneFrame
                  slot="right"
                  title={WINDOW_META[mt.state.rightDock.kind].label}
                  icon={getWindowIcon(mt.state.rightDock.kind)}
                  workspaceRef={mt.workspaceRef}
                  style={{ width: splitLayout.rightPx }}
                  hideHeader={mt.state.rightDock.kind === 'secondary_editor'}
                  onMoveDock={mt.moveDock}
                  onPopOut={mt.popOutDock}
                  onClose={(s) => mt.setDock(s, null)}
                  onSnapHover={mt.setSnapPreview}
                >
                  {renderMultitaskContent(mt.state.rightDock, { mode: 'dock', slot: 'right' })}
                </DockedPaneFrame>
              </>
            )}
            </div>

            {/* BOTTOM DOCKED TRAY PANE */}
            {showBottomDock && mt.state.bottomDock && (
              <>
                <div
                  className={`splitter-h ${draggingSplit ? 'dragging' : ''}`}
                  onPointerDown={(e) => startDockSplitter(e, 'bottom')}
                  title="Drag to resize bottom tray"
                />
                <DockedPaneFrame
                  slot="bottom"
                  title={WINDOW_META[mt.state.bottomDock.kind].label}
                  icon={getWindowIcon(mt.state.bottomDock.kind)}
                  workspaceRef={mt.workspaceRef}
                  style={{ height: bottomDockPx }}
                  hideHeader={mt.state.bottomDock.kind === 'secondary_editor'}
                  onMoveDock={mt.moveDock}
                  onPopOut={mt.popOutDock}
                  onClose={(s) => mt.setDock(s, null)}
                  onSnapHover={mt.setSnapPreview}
                >
                  {renderMultitaskContent(mt.state.bottomDock, { mode: 'dock', slot: 'bottom' })}
                </DockedPaneFrame>
              </>
            )}
          </div>
        )}

        {/* FLOATING DRAGGABLE & 8-WAY RESIZABLE WINDOWS (Desktop & Large Tablets) */}
        {!isMobile &&
          mt.state.floatingWindows.map((win) => (
            <FloatingWindow
              key={win.id}
              win={win}
              icon={getWindowIcon(win.kind)}
              workspaceRef={mt.workspaceRef}
              isActive={!win.minimized && win.zIndex === topFloatingZ}
              onFocus={mt.focusWindow}
              onUpdate={mt.updateFloatingWindow}
              onDock={mt.dockFloatingWindow}
              onSnapApply={mt.applySnapToWindow}
              onSnapHover={mt.setSnapPreview}
              onToggleMaximize={mt.toggleMaximizeWindow}
              onMinimize={mt.minimizeWindow}
              onClose={mt.closeFloatingWindow}
            >
              {renderMultitaskContent(
                {
                  kind: win.kind,
                  targetReportId: win.targetReportId,
                  targetSection: win.targetSection,
                },
                { mode: 'float', winId: win.id }
              )}
            </FloatingWindow>
          ))}

        {/* DRAG-TO-EDGE SNAP ASSIST GHOST OVERLAY */}
        {!isMobile && snapGhost && (
          <div
            className="snap-zone-overlay"
            style={{
              left: snapGhost.left,
              top: snapGhost.top,
              width: snapGhost.width,
              height: snapGhost.height,
            }}
          >
            <span className="snap-zone-pill">{snapGhost.label}</span>
          </div>
        )}

        {/* MINIMIZED FLOATING WINDOWS & AUTO-STASHED DOCKS BAR */}
        {!isMobile && (minimizedFloating.length > 0 || stashedDocks.length > 0) && (
          <div className="workspace-min-dock" role="region" aria-label="Minimized windows">
            {stashedDocks.map(({ slot, cfg }) => (
              <button
                key={`stash-${slot}`}
                type="button"
                className="min-dock-pill"
                onClick={() => mt.popOutDock(slot)}
                title={`Viewport is tight — click to pop open ${WINDOW_META[cfg.kind].label} as a floating window`}
              >
                {getWindowIcon(cfg.kind)}
                <span>{WINDOW_META[cfg.kind].shortLabel}</span>
                <ExternalLink size={11} style={{ opacity: 0.65 }} />
              </button>
            ))}
            {minimizedFloating.map((w) => (
              <div key={w.id} className="min-dock-pill-wrap">
                <button
                  type="button"
                  className="min-dock-pill"
                  onClick={() => mt.focusWindow(w.id)}
                  title={`Restore ${w.title}`}
                >
                  {getWindowIcon(w.kind)}
                  <span>{WINDOW_META[w.kind].shortLabel}</span>
                </button>
                <button
                  type="button"
                  className="min-dock-x"
                  onClick={() => mt.closeFloatingWindow(w.id)}
                  title="Close window"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SAVED REPORTS MANAGER MODAL */}
      {showReportsModal && (
        <div className="modal-backdrop" onClick={() => setShowReportsModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>{isCloudMode ? 'Shared Club Reports' : 'Saved Reports'} ({reports.length})</strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <IconToSearchBar
                  value={reportsModalQuery}
                  onChange={setReportsModalQuery}
                  placeholder="Filter reports..."
                  ariaLabel="Filter saved reports"
                  expandedWidth={186}
                  align="right"
                />
                {isCloudMode && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={refreshingCloud}
                    onClick={() => void loadWorkspaceData('cloud', true)}
                  >
                    <RefreshCw size={13} className={refreshingCloud ? 'anim-spin' : ''} /> Refresh
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setShowReportsModal(false);
                    setShowImportDocxModal(true);
                  }}
                >
                  <FileUp size={13} /> Import DOCX
                </button>
                <button type="button" className="btn btn-sm" onClick={() => jsonImportRef.current?.click()}>
                  <Upload size={13} /> Import JSON
                </button>
                <input
                  ref={jsonImportRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportJson(f);
                    e.target.value = '';
                  }}
                />
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void handleCreateReport()}>
                  <FilePlus2 size={13} /> New Report
                </button>
              </div>
            </div>
            <div className="modal-body">
              {reports
                .filter((r) => {
                  const q = reportsModalQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (r.projectName || '').toLowerCase().includes(q) ||
                    (r.title || '').toLowerCase().includes(q) ||
                    (r.avenue || '').toLowerCase().includes(q) ||
                    (r.projectDate || '').toLowerCase().includes(q)
                  );
                })
                .map((r, rIdx) => (
                <div
                  key={r.id}
                  className="stagger-item"
                  style={
                    {
                      '--stagger-i': rIdx,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: `1px solid ${r.id === activeReport.id ? 'var(--accent)' : 'var(--border)'}`,
                      background: r.id === activeReport.id ? 'var(--bg-active)' : 'var(--bg-subtle)',
                      marginBottom: 8,
                    } as React.CSSProperties
                  }
                >
                  <div
                    style={{ cursor: 'pointer', flex: '1 1 180px', minWidth: 0 }}
                    onClick={async () => {
                      setActiveReport(r);
                      await setMeta('activeReportId', r.id);
                      setDesignPast([]);
                      setDesignFuture([]);
                      setShowReportsModal(false);
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>{r.projectName || r.title || 'Untitled Report'}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {r.updatedBy ? `Edited by ${r.updatedBy} • ` : ''}
                      Updated {new Date(r.updatedAt).toLocaleString()} • {r.photos.length} photo(s)
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      title="Duplicate report"
                      onClick={() => void handleDuplicateReport(r)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-icon btn-danger"
                      title="Delete report"
                      onClick={() => void handleDeleteReport(r.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setShowReportsModal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SMART PRE-SUBMISSION AUDIT MODAL */}
      {auditModalState.open && (
        <Suspense fallback={null}>
          <AuditModal
            audit={audit}
            exportTriggered={auditModalState.fromExport}
            onJumpToSection={(secId, subId) => {
              setAppMode('data');
              if (isMobile) setMobileTab('write');
              navigateToSubSection(secId, subId);
            }}
            onAutoFix={handleAutoFix}
            onExportAnyway={() => void performDocxExport()}
            onClose={() => setAuditModalState({ open: false, fromExport: false })}
          />
        </Suspense>
      )}

      {/* CLUB DIRECTORY MODAL */}
      {showDirectoryModal && (
        <Suspense fallback={null}>
          <ClubDirectoryModal
            directory={directory}
            currentReport={activeReport}
            onSaveDirectory={(next) => void handleSaveDirectory(next)}
            onClose={() => setShowDirectoryModal(false)}
            onNotify={notify}
          />
        </Suspense>
      )}

      {/* ON-DEMAND ACCURATE DOCX VERIFY MODAL FROM DESIGN MODE */}
      {showAccurateModal && (
        <div className="modal-backdrop" onClick={() => setShowAccurateModal(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: 960, height: '88dvh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <strong>Verify Generated DOCX Output</strong>
              <button type="button" className="btn btn-sm" onClick={() => setShowAccurateModal(false)}>
                Close
              </button>
            </div>
            <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
              <Suspense fallback={<WorkspaceLoader label="Rendering DOCX preview..." compact />}>
                <PreviewPane
                  report={activeReport}
                  metadata={metadata}
                  activeSection={activeSection}
                  initialMode="accurate"
                  allowExpand={false}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* INTERACTIVE ONBOARDING WELCOME, LIVE SPOTLIGHT TOUR & HELP GUIDE */}
      {showWelcomeModal && tourStep === null && (
        <OnboardingWelcomeModal
          memberName={session.memberName}
          isCloudMode={isCloudMode}
          onStartTour={() => startTourAt(0)}
          onLoadSampleAndTour={() => void handleLoadSampleReport(true)}
          onDismiss={() => {
            markOnboardingSeen();
            setShowWelcomeModal(false);
          }}
        />
      )}

      {tourStep !== null && (
        <InteractiveTourOverlay
          stepIndex={tourStep}
          onStepChange={applyTourStep}
          onComplete={finishTour}
          onTryAction={handleTourTryAction}
          onLoadSample={() => void handleLoadSampleReport(false)}
          hasSampleLoaded={Boolean(activeReport?.title.startsWith('[Sample]'))}
        />
      )}

      {showHelpModal && (
        <HelpGuideModal
          onStartTourAt={startTourAt}
          onLoadSampleReport={() => void handleLoadSampleReport(false)}
          onClose={() => setShowHelpModal(false)}
        />
      )}

      {showShortcutsModal && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal onClose={() => setShowShortcutsModal(false)} />
        </Suspense>
      )}

      {showImportDocxModal && (
        <Suspense fallback={null}>
          <ImportDocxModal
            metadata={metadata}
            newReportId={newReportId}
            onConfirmImport={handleConfirmImportedDocx}
            onClose={() => setShowImportDocxModal(false)}
          />
        </Suspense>
      )}

      {showShareModal && (
        <Suspense fallback={null}>
          <ShareLinkModal
            open={showShareModal}
            onClose={() => setShowShareModal(false)}
            reportId={activeReport.id}
            reportTitle={activeReport.projectName || activeReport.title || 'Untitled Report'}
            isCloudMode={isCloudMode}
            onNotify={notify}
          />
        </Suspense>
      )}

      {/* #9 FIGMA-STYLE FOLLOW TEAMMATE SPOTLIGHT BAR */}
      {followedTeammate && (
        <div
          className="follow-spotlight-bar"
          style={{ borderColor: colorForCollaborator(followedTeammate.memberName) }}
        >
          <span
            className="follow-spotlight-dot"
            style={{ background: colorForCollaborator(followedTeammate.memberName) }}
          />
          <span>
            Following <strong>{followedTeammate.memberName}</strong> ·{' '}
            {LOCKABLE_SECTION_LABELS[followedTeammate.activeSection as LockableSectionKey] ||
              followedTeammate.activeSection}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setFollowingSessionId(null)}
          >
            Stop Following
          </button>
        </div>
      )}

      {/* #6 INLINE REVIEW COMMENTS & @MENTIONS DRAWER */}
      {showCommentsDrawer && (
        <Suspense fallback={null}>
          <SectionCommentsDrawer
            open={showCommentsDrawer}
            onClose={() => setShowCommentsDrawer(false)}
            activeSection={presenceSection as LockableSectionKey}
            comments={comments}
            directory={directory}
            collaborators={collaborators}
            actorName={actorName}
            onCreateComment={async ({ sectionKey, fieldLabel, body }) => {
              const created = await createReportComment({
                reportId: activeReport.id,
                reportTitle: activeReport.projectName || activeReport.title || 'Untitled Report',
                sectionKey,
                fieldLabel,
                authorName: actorName,
                body,
              });
              setComments((prev) => [created, ...prev]);
              launchArcBadge({
                fromPoint: { x: window.innerWidth - 200, y: 240 },
                toSelector: '[data-arc-target="rp-progress"]',
                label: 'Note Posted',
                color: '#2b83f6',
              });
              notify('Posted review comment.');
            }}
            onReplyComment={async (thread, body) => {
              const updated = await replyReportComment({
                reportId: activeReport.id,
                comment: thread,
                authorName: actorName,
                body,
              });
              setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            }}
            onResolveComment={async (thread, resolved) => {
              const updated = await resolveReportComment({
                reportId: activeReport.id,
                reportTitle: activeReport.projectName || activeReport.title || 'Untitled Report',
                comment: thread,
                actorName,
                resolved,
              });
              setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
              notify(resolved ? 'Marked comment resolved.' : 'Reopened comment thread.');
            }}
            onDeleteComment={async (commentId) => {
              await removeReportComment(activeReport.id, commentId);
              setComments((prev) => prev.filter((c) => c.id !== commentId));
              notify('Deleted comment thread.');
            }}
            onJumpToSection={(secKey) => {
              if (secKey === 'design') {
                setAppMode('design');
              } else {
                setAppMode('data');
                selectSection(secKey as SectionId);
              }
            }}
          />
        </Suspense>
      )}

      {!isMobile &&
        showAiDrawer &&
        renderAiCopilot({
          headerExtra: (
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={() => {
                setShowAiDrawer(false);
                mt.openFloatingWindow('ai');
              }}
              title="Pop out into a draggable & snap-dockable floating window"
            >
              <ExternalLink size={13} />
            </button>
          ),
        })}

      {/* MOBILE SCRATCHPAD SHEET */}
      {isMobile && showMobileScratchpad && (
        <div className="modal-backdrop" onClick={() => setShowMobileScratchpad(false)}>
          <div className="modal-card" style={{ height: '78dvh' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>Scratchpad &amp; WhatsApp Notes</strong>
              <button type="button" className="btn btn-sm" onClick={() => setShowMobileScratchpad(false)}>
                Close
              </button>
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
              <ScratchpadPanel onSendToAi={handleSendScratchpadToAi} onNotify={notify} />
            </div>
          </div>
        </div>
      )}

      {/* MOBILE BOTTOM NAVIGATION & SHEETS */}
      {isMobile && (
        <>
          <MobileBottomNav
            activeTab={mobileTab}
            hidden={mobileKeyboardOpen}
            issueCount={audit.mandatoryMissing + audit.qualityWarnings}
            designEnabled={activeReport.design.enabled}
            onSelectTab={handleSelectMobileTab}
            onOpenExportSheet={() => setMobileSheet('export')}
          />

          {mobileSheet === 'sections' && (
            <MobileSectionSheet
              sections={SECTIONS}
              activeSection={activeSection}
              audit={audit}
              onSelectSection={(secId) => {
                selectSection(secId);
                setMobileTab('write');
              }}
              onClose={() => setMobileSheet(null)}
            />
          )}

          {mobileSheet === 'export' && (
            <MobileExportSheet
              projectTitle={activeReport.projectName || activeReport.title || 'Untitled Report'}
              audit={audit}
              exporting={exporting}
              onExportDocx={handleExportClick}
              onOpenShare={() => setShowShareModal(true)}
              onOpenAudit={() => setAuditModalState({ open: true, fromExport: false })}
              onPrintPdf={handlePrintPdf}
              onExportJson={handleExportJson}
              onClose={() => setMobileSheet(null)}
            />
          )}

          {mobileSheet === 'new' && (
            <MobileNewSheet
              reportsCount={reports.length}
              onCreateBlank={() => void handleCreateReport()}
              onImportDocx={() => setShowImportDocxModal(true)}
              onLoadSample={() => void handleLoadSampleReport(false)}
              onOpenReports={() => setShowReportsModal(true)}
              onClose={() => setMobileSheet(null)}
            />
          )}

          {mobileSheet === 'more' && (
            <MobileMoreSheet
              isCloudMode={isCloudMode}
              memberName={session.memberName}
              refreshingCloud={refreshingCloud}
              inDesignTab={mobileTab === 'design'}
              theme={preference}
              onSetTheme={setPreference}
              onOpenDirectory={() => setShowDirectoryModal(true)}
              onOpenScratchpad={() => setShowMobileScratchpad(true)}
              onOpenCommandPalette={() => setShowCommandPalette(true)}
              onOpenHistory={(tab) => setHistoryModal({ open: true, tab })}
              onToggleInspector={() => setInspectorOpen((o) => !o)}
              onOpenGuide={() => setShowHelpModal(true)}
              onSyncCloud={() => void loadWorkspaceData('cloud', true)}
              onSignOut={(all) => void handleSignOut(all)}
              onClose={() => setMobileSheet(null)}
            />
          )}
        </>
      )}

      {/* GLOBAL COMMAND PALETTE (⌘K) */}
      {showCommandPalette && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            open={showCommandPalette}
            reports={reports}
            activeReport={activeReport}
            activeSection={activeSection}
            sections={SECTIONS}
            audit={audit}
            appMode={appMode}
            focusMode={focusMode}
            isCloudMode={isCloudMode}
            theme={preference}
            onClose={() => setShowCommandPalette(false)}
            onSwitchReport={(rep, jumpSec) => {
              void handleSwitchReport(rep);
              if (jumpSec) {
                setAppMode('data');
                selectSection(jumpSec);
                if (isMobile) setMobileTab('write');
              }
            }}
            onOpenReportInSplit={(repId, jumpSec) => {
              setAppMode('data');
              mt.dropReportTabToSnap(repId, 'dock-right');
              if (jumpSec) mt.updateDockConfig('right', { targetSection: jumpSec });
              const target = reports.find((r) => r.id === repId);
              notify(`Opened "${target?.projectName || target?.title || 'Report'}" in Split View.`);
            }}
            onSelectSection={(secId, subId) => {
              setAppMode('data');
              if (isMobile) setMobileTab('write');
              navigateToSubSection(secId, subId);
            }}
            onOpenBulkImport={(target) => {
              setAppMode('data');
              setBulkImportModal({ open: true, target, reportId: activeReport.id });
            }}
            onOpenHistory={(tab) => setHistoryModal({ open: true, tab })}
            onSaveCheckpoint={() => void handleSaveManualCheckpoint()}
            onToggleSectionLock={(sec) => {
              const curLock = getActiveSectionLock(activeReport, sec);
              if (curLock?.scope === 'section') {
                handleUnlockSection(activeReport.id, sec);
              } else if (curLock?.scope === 'report') {
                notify('Entire report is Approved & Locked. Unlock the report first.');
              } else {
                handleLockSection(
                  activeReport.id,
                  sec,
                  sec === 'sec04' ? 'Treasurer' : 'Project Chair',
                  sec === 'sec04' ? 'Figures & receipts verified' : 'Section finalized'
                );
              }
            }}
            onToggleFullReportLock={() =>
              handleToggleReportLock(activeReport.id, !isFullReportLocked(activeReport))
            }
            onRunAiWorkflow={(prompt) => handleSendScratchpadToAi(prompt)}
            onApplyPreset={(preset) => {
              setAppMode('data');
              if (preset === 'triple_ai') setShowAiDrawer(false);
              mt.applyPreset(preset);
              notify('Applied workspace layout preset.');
            }}
            onToggleSplitView={() => {
              setAppMode('data');
              mt.toggleSplitEditor();
            }}
            onOpenFloatingWindow={(kind) => {
              if (kind === 'ai') setShowAiDrawer(false);
              mt.openFloatingWindow(kind);
            }}
            onTileWindows={() => mt.tileAllFloating()}
            onResetLayout={() => mt.resetLayout()}
            onExportDocx={handleExportClick}
            onPrintPdf={handlePrintPdf}
            onExportJson={handleExportJson}
            onOpenAudit={() => setAuditModalState({ open: true, fromExport: false })}
            onAutoFix={handleAutoFix}
            onNewReport={() => void handleCreateReport()}
            onDuplicateReport={() => void handleDuplicateReport(activeReport)}
            onImportDocx={() => setShowImportDocxModal(true)}
            onOpenDirectory={() => setShowDirectoryModal(true)}
            onToggleDesignMode={() => {
              setFocusMode(false);
              setAppMode((m) => (m === 'data' ? 'design' : 'data'));
            }}
            onToggleFocusMode={() => {
              setAppMode('data');
              setFocusMode((f) => !f);
            }}
            onSetTheme={setPreference}
            onSyncCloud={() => void loadWorkspaceData('cloud', true)}
            onOpenShortcuts={() => setShowShortcutsModal(true)}
            onOpenGuide={() => setShowHelpModal(true)}
          />
        </Suspense>
      )}

      {/* SMART EXCEL / GOOGLE SHEETS BULK TABLE IMPORTER MODAL */}
      {bulkImportModal.open && (
        <Suspense fallback={null}>
          <BulkTableImportModal
            open={bulkImportModal.open}
            initialTarget={bulkImportModal.target}
            directory={directory}
            onApply={handleApplyBulkImport}
            onClose={() => setBulkImportModal((s) => ({ ...s, open: false }))}
          />
        </Suspense>
      )}

      {/* VERSION HISTORY (TIME MACHINE) & ACTIVITY AUDIT TRAIL MODAL */}
      {historyModal.open && (
        <Suspense fallback={null}>
          <HistoryAndActivityModal
            open={historyModal.open}
            initialTab={historyModal.tab}
            report={activeReport}
            actorName={actorName}
            isCloudMode={isCloudMode}
            onRestoreSnapshot={handleRestoreSnapshot}
            onSnapshotSaved={(meta) => notify(`Saved checkpoint "${meta.label}".`)}
            onClose={() => setHistoryModal((s) => ({ ...s, open: false }))}
          />
        </Suspense>
      )}

      <ExportRocketOverlay state={rocketState} />
      <ArcFlightOverlay />
      {toast && <div className="toast">{toast}</div>}
    </div>
    {isPrinting && (
      <Suspense fallback={null}>
        <PrintSheet report={renderReport} metadata={metadata} />
      </Suspense>
    )}
    </>
  );
};

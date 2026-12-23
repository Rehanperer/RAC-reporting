import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FilePlus2,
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
} from 'lucide-react';
import {
  createDefaultClubDirectory,
  createDefaultDesignConfig,
  createEmptyReport,
  type ClubDirectory,
  type DesignConfig,
  type DesignPageKey,
  type ReportData,
  type SavedTemplatePreset,
  type TemplateMetadata,
} from '../../shared/types';
import {
  applySafeAutoFixes,
  mergeReportsIntoDirectory,
  runPreSubmissionAudit,
} from '../../shared/audit';
import {
  deleteReport,
  deleteTemplatePreset,
  getMeta,
  listReports,
  listTemplatePresets,
  loadClubDirectory,
  saveClubDirectory,
  saveReport,
  saveTemplatePreset,
  setMeta,
} from './state/db';
import { useTheme } from './state/useTheme';
import { exportDocxFile, fetchTemplateMetadata } from './api/client';
import { FormSections, type SectionId } from './components/form/FormSections';
import { PhotoSection } from './components/photos/PhotoSection';
import { DesignRibbon } from './components/design/DesignRibbon';
import { InteractiveDocCanvas } from './components/design/InteractiveDocCanvas';
import { DesignInspector } from './components/design/DesignInspector';
import type { DesignSelection } from './components/design/selectionTypes';
import { PreviewPane } from './components/preview/PreviewPane';
import { ClubDirectoryModal } from './components/directory/ClubDirectoryModal';
import { AuditModal } from './components/audit/AuditModal';
import { PrintSheet } from './components/print/PrintSheet';

interface NavSubItem {
  id: string;
  label: string;
}

const SECTIONS: Array<{ id: SectionId; label: string; warnKey?: string; subItems?: NavSubItem[] }> = [
  { id: 'cover', label: 'Cover Page' },
  { id: 'sec01', label: '01 Initial', warnKey: '01 Initial' },
  {
    id: 'sec02',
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
    label: '04 Finance',
    warnKey: '04 Finance',
    subItems: [
      { id: 'sec04-incomes', label: 'Incomes' },
      { id: 'sec04-expenses', label: 'Expenses & Balance' },
    ],
  },
  {
    id: 'sec05',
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
    label: '06 Stakeholders',
    subItems: [
      { id: 'sec06-beneficiaries', label: 'Beneficiaries' },
      { id: 'sec06-partners', label: 'Partners' },
    ],
  },
  {
    id: 'sec07',
    label: '07 Outcomes & Scope',
    subItems: [
      { id: 'sec07-short', label: 'Short Term' },
      { id: 'sec07-long', label: 'Long Term' },
      { id: 'sec07-scope', label: 'Scope for Improvement' },
    ],
  },
  { id: 'sec08', label: '08 Photographs' },
  { id: 'summary', label: 'Annual Report Summary' },
];

function newReportId(): string {
  return `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const App: React.FC = () => {
  const { preference, setPreference } = useTheme();

  const [metadata, setMetadata] = useState<TemplateMetadata | null>(null);
  const [reports, setReports] = useState<ReportData[]>([]);
  const [activeReport, setActiveReport] = useState<ReportData | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplatePreset[]>([]);
  const [directory, setDirectory] = useState<ClubDirectory>(createDefaultClubDirectory);
  const [activeSection, setActiveSection] = useState<SectionId>('cover');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    sec02: true,
    sec03: true,
    sec04: true,
    sec05: true,
  });
  const [highlightedSubSection, setHighlightedSubSection] = useState<string | null>(null);
  const [appMode, setAppMode] = useState<'data' | 'design'>('data');
  const [focusMode, setFocusMode] = useState(false);

  const editorScrollRef = useRef<HTMLDivElement>(null);
  const directoryRef = useRef<ClubDirectory>(directory);
  directoryRef.current = directory;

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
  const [previewOpen, setPreviewOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 860 : true
  );
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 960 : true
  );
  const prevVwRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1440);
  const [previewWidth, setPreviewWidth] = useState(() =>
    typeof window !== 'undefined' ? Math.min(540, Math.max(300, Math.round(window.innerWidth * 0.36))) : 520
  );
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [exporting, setExporting] = useState(false);
  const [showReportsModal, setShowReportsModal] = useState(false);
  const [showDirectoryModal, setShowDirectoryModal] = useState(false);
  const [auditModalState, setAuditModalState] = useState<{ open: boolean; fromExport: boolean }>({
    open: false,
    fromExport: false,
  });
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Load metadata + IndexedDB reports & saved templates on boot
  useEffect(() => {
    fetchTemplateMetadata()
      .then(setMetadata)
      .catch((err) => notify(`Backend connection error: ${(err as Error).message}`));

    Promise.all([
      listReports(),
      listTemplatePresets(),
      getMeta<string>('activeReportId'),
      loadClubDirectory(),
    ])
      .then(async ([loadedReports, loadedTemplates, lastId, loadedDir]) => {
        setSavedTemplates(loadedTemplates);
        // Automatically learn members, clubs, partners & beneficiaries from all existing reports!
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
      })
      .catch((err) => notify(`Storage error: ${(err as Error).message}`));
  }, [notify]);

  // Autosave to IndexedDB whenever activeReport changes + auto-sync Club Directory
  const persistReport = useCallback(async (rep: ReportData) => {
    setSaveState('saving');
    const stamped = { ...rep, updatedAt: new Date().toISOString() };
    await saveReport(stamped);
    setReports((prev) => {
      const exists = prev.some((r) => r.id === stamped.id);
      const next = exists ? prev.map((r) => (r.id === stamped.id ? stamped : r)) : [stamped, ...prev];
      return next.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    });

    // Auto-update Club Directory & Frequent Partners from newly typed report entries
    const { directory: nextDir, changed } = mergeReportsIntoDirectory(directoryRef.current, [stamped]);
    if (changed) {
      setDirectory(nextDir);
      await saveClubDirectory(nextDir);
    }
    setSaveState('saved');
  }, []);

  const navigateToSubSection = useCallback((secId: SectionId, subId?: string) => {
    setActiveSection(secId);
    setDesignActivePage(secId as Exclude<DesignPageKey, 'header'>);
    setExpandedSections((prev) => ({ ...prev, [secId]: true }));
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
  }, []);

  const updateActiveReport = useCallback(
    (updater: (prev: ReportData) => ReportData) => {
      setActiveReport((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        setSaveState('saving');
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = window.setTimeout(() => {
          void persistReport(next);
        }, 450);
        return next;
      });
    },
    [persistReport]
  );

  // Design Mode helpers with Undo/Redo
  const handleUpdateDesign = useCallback(
    (nextDesign: DesignConfig) => {
      if (!activeReport) return;
      setDesignPast((p) => [...p.slice(-30), activeReport.design]);
      setDesignFuture([]);
      updateActiveReport((prev) => ({ ...prev, design: nextDesign }));
    },
    [activeReport, updateActiveReport]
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

  const audit = useMemo(
    () =>
      activeReport
        ? runPreSubmissionAudit(activeReport)
        : { issues: [], mandatoryMissing: 0, qualityWarnings: 0, tipsCount: 0, completionPct: 0 },
    [activeReport]
  );

  const handleSaveDirectory = useCallback(
    async (next: ClubDirectory) => {
      setDirectory(next);
      await saveClubDirectory(next);
    },
    []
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

  const handlePrintPdf = useCallback(() => {
    notify('Opening print dialog — choose "Save as PDF" with Background graphics enabled.');
    window.setTimeout(() => window.print(), 120);
  }, [notify]);

  const performDocxExport = useCallback(async () => {
    if (!activeReport) return;
    setExporting(true);
    setAuditModalState({ open: false, fromExport: false });
    try {
      const blob = await exportDocxFile(activeReport);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName =
        (activeReport.projectName || activeReport.title || 'Project_Report')
          .replace(/[^a-zA-Z0-9_\- ]+/g, '')
          .trim()
          .replace(/\s+/g, '_') || 'Project_Report';
      a.href = url;
      a.download = `${safeName}.docx`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported ${safeName}.docx`);
    } catch (err) {
      notify(`Export failed: ${(err as Error).message}`);
    } finally {
      setExporting(false);
    }
  }, [activeReport, notify]);

  const handleExportClick = useCallback(() => {
    if (audit.mandatoryMissing > 0 || audit.qualityWarnings > 0) {
      setAuditModalState({ open: true, fromExport: true });
    } else {
      void performDocxExport();
    }
  }, [audit.mandatoryMissing, audit.qualityWarnings, performDocxExport]);

  // Keyboard shortcuts: Cmd/Ctrl+S, Cmd/Ctrl+E, Cmd/Ctrl+P, Cmd/Ctrl+\, Cmd/Ctrl+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeReport) {
          void persistReport(activeReport).then(() => notify('Saved locally to browser storage.'));
        }
      } else if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        handleExportClick();
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintPdf();
      } else if (e.key === '\\') {
        e.preventDefault();
        setAppMode('data');
        setFocusMode((f) => !f);
      } else if (appMode === 'design' && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleDesignRedo();
        else handleDesignUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeReport, appMode, handleDesignRedo, handleDesignUndo, handleExportClick, handlePrintPdf, notify, persistReport]);

  // Keep layout panes cleanly clamped & gracefully auto-collapsed across window resizes
  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const prevVw = prevVwRef.current;
      prevVwRef.current = vw;

      const sideW = sidebarOpen && !focusMode && vw > 860 ? (vw <= 1120 ? 214 : 244) : 0;
      const minEditor = vw < 960 ? 280 : 360;
      const maxPreview = Math.max(260, vw - sideW - minEditor);
      setPreviewWidth((cur) => Math.max(260, Math.min(maxPreview, cur)));

      if (prevVw >= 860 && vw < 860) {
        setPreviewOpen(false);
        setSidebarOpen(false);
      } else if (prevVw < 1080 && vw >= 1080) {
        setSidebarOpen(true);
        setPreviewOpen(true);
      }
      if (prevVw >= 960 && vw < 960) {
        setInspectorOpen(false);
      } else if (prevVw < 1080 && vw >= 1080) {
        setInspectorOpen(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [sidebarOpen, focusMode]);

  // Splitter drag (dynamically clamped against viewport width so editor never crushes!)
  const startSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setDraggingSplit(true);
    const startX = e.clientX;
    const startW = previewWidth;
    const vw = window.innerWidth;
    const sideW = sidebarOpen && !focusMode && vw > 860 ? (vw <= 1120 ? 214 : 244) : 0;
    const minEditor = vw < 960 ? 300 : 380;
    const maxPreview = Math.max(280, Math.min(820, vw - sideW - minEditor));

    const onMove = (ev: MouseEvent) => {
      const delta = startX - ev.clientX;
      setPreviewWidth(Math.max(280, Math.min(maxPreview, startW + delta)));
    };
    const onUp = () => {
      setDraggingSplit(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Multi-report CRUD & JSON import/export
  const handleCreateReport = async () => {
    const rep = createEmptyReport(newReportId(), `Project Report ${reports.length + 1}`);
    await saveReport(rep);
    await setMeta('activeReportId', rep.id);
    setReports((prev) => [rep, ...prev]);
    setActiveReport(rep);
    setDesignPast([]);
    setDesignFuture([]);
    setShowReportsModal(false);
    notify('Created new report.');
  };

  const handleDuplicateReport = async (src: ReportData) => {
    const now = new Date().toISOString();
    const copy: ReportData = {
      ...structuredClone(src),
      id: newReportId(),
      title: `${src.title || src.projectName || 'Report'} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    await saveReport(copy);
    await setMeta('activeReportId', copy.id);
    setReports((prev) => [copy, ...prev]);
    setActiveReport(copy);
    setShowReportsModal(false);
    notify('Duplicated report.');
  };

  const handleDeleteReport = async (id: string) => {
    if (reports.length <= 1) {
      notify('Cannot delete the only report.');
      return;
    }
    await deleteReport(id);
    const remaining = reports.filter((r) => r.id !== id);
    setReports(remaining);
    if (activeReport?.id === id) {
      setActiveReport(remaining[0]);
      await setMeta('activeReportId', remaining[0].id);
    }
    notify('Report deleted.');
  };

  const handleExportJson = () => {
    if (!activeReport) return;
    const blob = new Blob([JSON.stringify(activeReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeReport.title || 'project_report').replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported report JSON.');
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<ReportData>;
      const base = createEmptyReport(newReportId(), parsed.title || parsed.projectName || 'Imported Report');
      const merged: ReportData = {
        ...base,
        ...parsed,
        id: base.id,
        design: { ...createDefaultDesignConfig(), ...(parsed.design || {}) },
        annualSummary: { ...base.annualSummary, ...(parsed.annualSummary || {}) },
        updatedAt: new Date().toISOString(),
      };
      await saveReport(merged);
      await setMeta('activeReportId', merged.id);
      setReports((prev) => [merged, ...prev]);
      setActiveReport(merged);
      setShowReportsModal(false);
      notify('Imported report JSON.');
    } catch (err) {
      notify(`Invalid JSON file: ${(err as Error).message}`);
    }
  };

  const cycleTheme = () => {
    setPreference(preference === 'system' ? 'light' : preference === 'light' ? 'dark' : 'system');
  };

  if (!activeReport) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        Loading workspace...
      </div>
    );
  }

  const activeSecIdx = SECTIONS.findIndex((s) => s.id === activeSection);
  const isZenActive = appMode === 'data' && focusMode;

  return (
    <>
    <div className="app-shell">
      {/* TOP BAR */}
      <header className="topbar">
        <div className="topbar-left">
          {!isZenActive && (
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={() => setSidebarOpen((o) => !o)}
              title={sidebarOpen ? 'Hide section sidebar' : 'Show section sidebar'}
            >
              <PanelLeft size={15} />
            </button>
          )}
          <div className="brand">
            <span className="brand-dot" />
            <span>Rotaract Report Studio</span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowReportsModal(true)}
            title="Manage saved reports"
          >
            <FolderOpen size={14} />
            <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeReport.projectName || activeReport.title || 'Untitled Report'}
            </span>
          </button>
          <span className="pill-status">
            <CheckCircle2 size={13} style={{ color: saveState === 'saved' ? 'var(--success)' : 'var(--warning)' }} />
            {saveState === 'saved' ? 'Saved' : 'Saving...'}
          </span>

          {/* Live Completion Progress Pill -> opens Smart Pre-Submission Audit */}
          <button
            type="button"
            className="readiness-pill"
            onClick={() => setAuditModalState({ open: true, fromExport: false })}
            title="Open Smart Pre-Submission Audit"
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
            <span className="readiness-bar">
              <span
                className="readiness-bar-fill"
                style={{
                  width: `${audit.completionPct}%`,
                  background:
                    audit.mandatoryMissing === 0 && audit.qualityWarnings === 0
                      ? 'var(--success)'
                      : 'var(--accent)',
                }}
              />
            </span>
          </button>
        </div>

        <div className="topbar-center">
          <div className="segmented">
            <button
              type="button"
              className={appMode === 'data' ? 'active' : ''}
              onClick={() => setAppMode('data')}
            >
              <FileEdit size={14} /> Data Entry
            </button>
            <button
              type="button"
              className={appMode === 'design' ? 'active' : ''}
              onClick={() => {
                setFocusMode(false);
                setAppMode('design');
              }}
            >
              <Palette size={14} /> Design Mode {activeReport.design.enabled ? '•' : ''}
            </button>
          </div>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowDirectoryModal(true)}
            title="Saved Club Members, Rotaract Clubs & Frequent Partners"
          >
            <Users size={14} /> Directory
          </button>
          {appMode === 'data' && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${focusMode ? 'btn-primary' : ''}`}
                onClick={() => setFocusMode((f) => !f)}
                title="Focus / Zen Writing Mode (Cmd/Ctrl + \\)"
              >
                {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                {focusMode ? 'Exit Focus' : 'Focus'}
              </button>
              {!focusMode && (
                <button
                  type="button"
                  className={`btn btn-sm btn-icon ${previewOpen ? '' : 'btn-primary'}`}
                  onClick={() => setPreviewOpen((p) => !p)}
                  title={previewOpen ? 'Hide preview pane' : 'Show preview pane'}
                >
                  <PanelRight size={15} />
                </button>
              )}
            </>
          )}
          {appMode === 'design' && (
            <button
              type="button"
              className={`btn btn-sm btn-icon ${inspectorOpen ? '' : 'btn-primary'}`}
              onClick={() => setInspectorOpen((o) => !o)}
              title={inspectorOpen ? 'Hide design inspector' : 'Show design inspector'}
            >
              <PanelRight size={15} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={handlePrintPdf}
            title="Print or Save as PDF (Cmd/Ctrl + P)"
          >
            <Printer size={14} /> PDF
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={handleExportJson}
            title="Export report data as JSON"
          >
            <FileJson size={14} />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={cycleTheme}
            title={`Theme: ${preference} (click to switch)`}
          >
            {preference === 'light' ? <Sun size={15} /> : preference === 'dark' ? <Moon size={15} /> : <Monitor size={15} />}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleExportClick}
            disabled={exporting}
            title="Export DOCX (Cmd/Ctrl + E)"
          >
            <Download size={15} />
            {exporting ? 'Generating...' : 'Export DOCX'}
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

      {/* MAIN WORKSPACE */}
      <div className="workspace">
        {/* LEFT NAVIGATION (hidden in Focus / Zen mode or collapsed) */}
        {!isZenActive && sidebarOpen && (
          <nav className="sidebar">
            <div className="sidebar-scroll">
              <div className="sidebar-section-label">Report Sections</div>
              {SECTIONS.map((sec) => {
                const secIssues = audit.issues.filter(
                  (i) => i.sectionId === sec.id && (i.severity === 'mandatory' || i.severity === 'warning')
                );
                const hasSub = Boolean(sec.subItems && sec.subItems.length > 0);
                const isExpanded = hasSub && (expandedSections[sec.id] ?? activeSection === sec.id);

                return (
                  <div key={sec.id} className="nav-group">
                    <div className={`nav-item-row ${activeSection === sec.id ? 'active' : ''}`}>
                      {hasSub ? (
                        <button
                          type="button"
                          className="nav-chevron"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedSections((prev) => ({ ...prev, [sec.id]: !isExpanded }));
                          }}
                          title={isExpanded ? 'Collapse sub-sections' : 'Expand sub-sections'}
                        >
                          {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        </button>
                      ) : (
                        <span className="nav-chevron-spacer" />
                      )}
                      <button
                        type="button"
                        className="nav-item-main"
                        onClick={() => {
                          setActiveSection(sec.id);
                          setDesignActivePage(sec.id as Exclude<DesignPageKey, 'header'>);
                          if (hasSub) {
                            setExpandedSections((prev) => ({ ...prev, [sec.id]: true }));
                          }
                          if (window.innerWidth <= 860) {
                            setSidebarOpen(false);
                          }
                        }}
                      >
                        <span>{sec.label}</span>
                        {sec.warnKey && (
                          <span className={`nav-badge ${secIssues.length > 0 ? 'warn' : 'ok'}`}>
                            {secIssues.length > 0 ? secIssues.length : '✓'}
                          </span>
                        )}
                      </button>
                    </div>

                    {isExpanded && sec.subItems && (
                      <div className="nav-sub-list">
                        {sec.subItems.map((sub) => {
                          const subWarn = secIssues.some((i) => i.subSectionId === sub.id);
                          return (
                            <button
                              key={sub.id}
                              type="button"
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
                    )}
                  </div>
                );
              })}

              <div className="sidebar-section-label" style={{ marginTop: 14 }}>
                Shortcuts
              </div>
              <div style={{ padding: '0 10px', fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                <div><code>⌘/Ctrl + S</code> Save now</div>
                <div><code>⌘/Ctrl + E</code> Export DOCX</div>
                <div><code>⌘/Ctrl + P</code> Print / PDF</div>
                <div><code>⌘/Ctrl + \</code> Focus Mode</div>
                <div><code>⌘/Ctrl + Z</code> Undo (Design)</div>
              </div>
            </div>
          </nav>
        )}

        {appMode === 'design' ? (
          /* WORD-LIKE INTERACTIVE DESIGN MODE STUDIO */
          <div className="design-studio-shell">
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
                const preset: SavedTemplatePreset = {
                  id: `tpl_${Date.now().toString(36)}`,
                  name,
                  createdAt: new Date().toISOString(),
                  design: structuredClone(activeReport.design),
                };
                await saveTemplatePreset(preset);
                setSavedTemplates((prev) => [preset, ...prev]);
                notify(`Saved template "${name}".`);
              }}
              onLoadTemplate={(preset) => {
                handleUpdateDesign(structuredClone(preset.design));
                notify(`Applied template "${preset.name}".`);
              }}
              onDeleteTemplate={async (id) => {
                await deleteTemplatePreset(id);
                setSavedTemplates((prev) => prev.filter((t) => t.id !== id));
                notify('Deleted saved template.');
              }}
              onOpenAccuratePreview={() => setShowAccurateModal(true)}
              onNotify={notify}
            />
            <div className="design-studio-body">
              <InteractiveDocCanvas
                report={activeReport}
                metadata={metadata}
                activeSection={activeSection}
                selection={designSelection}
                zoom={designZoom}
                autoFit={designAutoFit}
                snapEnabled={designSnap}
                onSelect={setDesignSelection}
                onActivePageChange={setDesignActivePage}
                onUpdateReport={updateActiveReport}
                onUpdateDesign={handleUpdateDesign}
                onComputedFitZoom={setDesignZoom}
              />
              {inspectorOpen && (
                <DesignInspector
                  design={activeReport.design}
                  selection={designSelection}
                  onUpdateDesign={handleUpdateDesign}
                  onSelect={setDesignSelection}
                  onClose={() => setInspectorOpen(false)}
                  onNotify={notify}
                />
              )}
            </div>
          </div>
        ) : (
          <>
            {/* CENTER DATA ENTRY FORM */}
            <main className="editor-pane">
              <div ref={editorScrollRef} className={`editor-scroll ${isZenActive ? 'focus-mode-scroll' : ''}`}>
                <div className={isZenActive ? 'focus-mode-editor' : ''}>
                  {activeSection === 'sec08' ? (
                    <PhotoSection
                      report={activeReport}
                      onChange={updateActiveReport}
                      onNotify={notify}
                    />
                  ) : (
                    <FormSections
                      section={activeSection}
                      report={activeReport}
                      metadata={metadata}
                      directory={directory}
                      sectionIssues={audit.issues.filter((i) => i.sectionId === activeSection)}
                      highlightedSubSection={highlightedSubSection}
                      onOpenDirectory={() => setShowDirectoryModal(true)}
                      onChange={updateActiveReport}
                    />
                  )}

                  {isZenActive && (
                    <div className="focus-stepper">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={activeSecIdx <= 0}
                        onClick={() => setActiveSection(SECTIONS[activeSecIdx - 1].id)}
                      >
                        <ChevronLeft size={14} /> Previous
                      </button>
                      <select
                        className="select"
                        style={{ flex: '1 1 160px', maxWidth: 240, minWidth: 0 }}
                        value={activeSection}
                        onChange={(e) => setActiveSection(e.target.value as SectionId)}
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
                        onClick={() => setActiveSection(SECTIONS[activeSecIdx + 1].id)}
                      >
                        Next <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </main>

            {!isZenActive && previewOpen && (
              <>
                {/* RESIZABLE SPLITTER */}
                <div
                  className={`splitter ${draggingSplit ? 'dragging' : ''}`}
                  onMouseDown={startSplitResize}
                  title="Drag to resize preview"
                />

                {/* RIGHT PREVIEW PANE */}
                <PreviewPane
                  report={activeReport}
                  metadata={metadata}
                  activeSection={activeSection}
                  widthPx={previewWidth}
                />
              </>
            )}
          </>
        )}
      </div>

      {/* SAVED REPORTS MANAGER MODAL */}
      {showReportsModal && (
        <div className="modal-backdrop" onClick={() => setShowReportsModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>Saved Reports ({reports.length})</strong>
              <div style={{ display: 'flex', gap: 6 }}>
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
              {reports.map((r) => (
                <div
                  key={r.id}
                  style={{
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
                  }}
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
        <AuditModal
          audit={audit}
          exportTriggered={auditModalState.fromExport}
          onJumpToSection={(secId, subId) => {
            setAppMode('data');
            navigateToSubSection(secId, subId);
          }}
          onAutoFix={handleAutoFix}
          onExportAnyway={() => void performDocxExport()}
          onClose={() => setAuditModalState({ open: false, fromExport: false })}
        />
      )}

      {/* CLUB DIRECTORY MODAL */}
      {showDirectoryModal && (
        <ClubDirectoryModal
          directory={directory}
          currentReport={activeReport}
          onSaveDirectory={(next) => void handleSaveDirectory(next)}
          onClose={() => setShowDirectoryModal(false)}
          onNotify={notify}
        />
      )}

      {/* ON-DEMAND ACCURATE DOCX VERIFY MODAL FROM DESIGN MODE */}
      {showAccurateModal && (
        <div className="modal-backdrop" onClick={() => setShowAccurateModal(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: 960, height: '88vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <strong>Verify Generated DOCX Output</strong>
              <button type="button" className="btn btn-sm" onClick={() => setShowAccurateModal(false)}>
                Close
              </button>
            </div>
            <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
              <PreviewPane
                report={activeReport}
                metadata={metadata}
                activeSection={activeSection}
                initialMode="accurate"
              />
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
    <PrintSheet report={activeReport} metadata={metadata} />
    </>
  );
};

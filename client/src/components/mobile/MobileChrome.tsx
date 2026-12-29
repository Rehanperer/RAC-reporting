import React from 'react';
import {
  FolderOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CheckCircle2,
  ShieldCheck,
  Plus,
  MoreHorizontal,
  FileEdit,
  Eye,
  Sparkles,
  Palette,
  Download,
  Rocket,
  FilePlus2,
  FileUp,
  Printer,
  FileJson,
  Users,
  Sun,
  Moon,
  Monitor,
  HelpCircle,
  RefreshCw,
  LogOut,
  X,
  List,
  Sliders,
  StickyNote,
  Search,
  History,
  Activity,
  Share2,
} from 'lucide-react';
import type { AuditSummary } from '../../../../shared/types';
import type { SectionId } from '../form/FormSections';
import type { ThemePreference } from '../../state/useTheme';

export type MobileTab = 'write' | 'preview' | 'ai' | 'design';

export interface MobileSectionDef {
  id: SectionId;
  label: string;
  warnKey?: string;
  subItems?: Array<{ id: string; label: string }>;
}

interface MobileTopBarProps {
  projectTitle: string;
  reportsCount: number;
  isCloudMode: boolean;
  saveState: 'saved' | 'saving' | 'error';
  refreshingCloud: boolean;
  audit: AuditSummary;
  onOpenReports: () => void;
  onSyncCloud: () => void;
  onOpenAudit: () => void;
  onOpenNewSheet: () => void;
  onOpenMoreSheet: () => void;
}

export const MobileTopBar: React.FC<MobileTopBarProps> = ({
  projectTitle,
  reportsCount,
  isCloudMode,
  saveState,
  refreshingCloud,
  audit,
  onOpenReports,
  onSyncCloud,
  onOpenAudit,
  onOpenNewSheet,
  onOpenMoreSheet,
}) => {
  const isReady = audit.mandatoryMissing === 0 && audit.qualityWarnings === 0;
  return (
    <header className="mobile-topbar">
      <button
        type="button"
        className="mobile-project-pill"
        onClick={onOpenReports}
        title={`Switch among ${reportsCount} saved report(s)`}
      >
        <FolderOpen size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <span className="mobile-project-title">{projectTitle || 'Untitled Report'}</span>
        <ChevronDown size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
      </button>

      <div className="mobile-topbar-actions">
        <button
          type="button"
          className="mobile-icon-btn"
          onClick={isCloudMode ? onSyncCloud : undefined}
          title={
            saveState === 'saved'
              ? isCloudMode
                ? 'Synced with Shared Club Workspace (tap to refresh)'
                : 'Saved locally'
              : saveState === 'error'
                ? 'Sync conflict or error'
                : 'Saving...'
          }
          aria-label="Save status"
        >
          {isCloudMode ? (
            <Cloud
              size={16}
              className={saveState === 'saving' || refreshingCloud ? 'anim-pulse-soft' : ''}
              style={{
                color:
                  saveState === 'saved'
                    ? 'var(--success)'
                    : saveState === 'error'
                      ? 'var(--danger)'
                      : 'var(--warning)',
              }}
            />
          ) : (
            <CheckCircle2
              size={16}
              style={{ color: saveState === 'saved' ? 'var(--success)' : 'var(--warning)' }}
            />
          )}
        </button>

        <button
          type="button"
          className={`mobile-readiness-chip${isReady ? ' ready' : ''}`}
          onClick={onOpenAudit}
          title="Open Smart Pre-Submission Audit"
        >
          <ShieldCheck size={13} />
          <span>{audit.completionPct}%</span>
        </button>

        <button
          type="button"
          className="mobile-icon-btn accent"
          onClick={onOpenNewSheet}
          title="New or Import project report"
          aria-label="New or Import report"
        >
          <Plus size={17} />
        </button>

        <button
          type="button"
          className="mobile-icon-btn"
          onClick={onOpenMoreSheet}
          title="More tools & settings"
          aria-label="More tools"
        >
          <MoreHorizontal size={17} />
        </button>
      </div>
    </header>
  );
};

interface MobileSectionStripProps {
  sections: MobileSectionDef[];
  activeSection: SectionId;
  highlightedSubSection: string | null;
  audit: AuditSummary;
  onSelectSection: (id: SectionId) => void;
  onSelectSubSection: (secId: SectionId, subId: string) => void;
  onOpenSectionSheet: () => void;
}

export const MobileSectionStrip: React.FC<MobileSectionStripProps> = ({
  sections,
  activeSection,
  highlightedSubSection,
  audit,
  onSelectSection,
  onSelectSubSection,
  onOpenSectionSheet,
}) => {
  const idx = Math.max(0, sections.findIndex((s) => s.id === activeSection));
  const current = sections[idx] ?? sections[0];
  const secIssues = audit.issues.filter(
    (i) => i.sectionId === current.id && (i.severity === 'mandatory' || i.severity === 'warning')
  );

  return (
    <div className="mobile-section-strip">
      {/* Slim cool gradient progress rail right under the mobile top bar */}
      <div className="mobile-progress-rail" aria-hidden="true">
        <div
          className={`mobile-progress-rail-fill${audit.completionPct === 100 && audit.mandatoryMissing === 0 ? ' complete' : ''}`}
          style={{ width: `${Math.max(audit.completionPct, 4)}%` }}
        />
      </div>
      <div className="mobile-section-bar">
        <button type="button" className="mobile-section-trigger" onClick={onOpenSectionSheet}>
          <List size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span className="mobile-section-trigger-label">{current.label}</span>
          <span className="mobile-section-step-pill">
            {idx + 1}/{sections.length}
          </span>
          {secIssues.length > 0 && <span className="nav-badge warn">{secIssues.length}</span>}
          <ChevronDown size={14} style={{ color: 'var(--text-muted)', marginLeft: 'auto', flexShrink: 0 }} />
        </button>

        <div className="mobile-section-arrows">
          <button
            type="button"
            className="mobile-icon-btn sm"
            disabled={idx <= 0}
            onClick={() => onSelectSection(sections[idx - 1].id)}
            aria-label="Previous section"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="mobile-icon-btn sm"
            disabled={idx >= sections.length - 1}
            onClick={() => onSelectSection(sections[idx + 1].id)}
            aria-label="Next section"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {current.subItems && current.subItems.length > 0 && (
        <div className="mobile-sub-strip">
          {current.subItems.map((sub) => {
            const hasWarn = secIssues.some((i) => i.subSectionId === sub.id);
            return (
              <button
                key={sub.id}
                type="button"
                className={`mobile-sub-chip${highlightedSubSection === sub.id ? ' active' : ''}`}
                onClick={() => onSelectSubSection(current.id, sub.id)}
              >
                <span>{sub.label}</span>
                {hasWarn && <span className="nav-sub-dot" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface MobileBottomNavProps {
  activeTab: MobileTab;
  hidden: boolean;
  issueCount: number;
  designEnabled: boolean;
  onSelectTab: (tab: MobileTab) => void;
  onOpenExportSheet: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  hidden,
  issueCount,
  designEnabled,
  onSelectTab,
  onOpenExportSheet,
}) => {
  if (hidden) return null;
  return (
    <nav className="mobile-bottom-nav" aria-label="Primary studio navigation">
      <button
        type="button"
        className={`mobile-tab-btn${activeTab === 'write' ? ' active' : ''}`}
        onClick={() => onSelectTab('write')}
      >
        <FileEdit size={19} />
        <span>Write</span>
      </button>
      <button
        type="button"
        className={`mobile-tab-btn${activeTab === 'preview' ? ' active' : ''}`}
        onClick={() => onSelectTab('preview')}
      >
        <Eye size={19} />
        <span>Preview</span>
      </button>
      <button
        type="button"
        className={`mobile-tab-btn ai${activeTab === 'ai' ? ' active' : ''}`}
        onClick={() => onSelectTab('ai')}
      >
        <Sparkles size={19} />
        <span>AI</span>
      </button>
      <button
        type="button"
        className={`mobile-tab-btn${activeTab === 'design' ? ' active' : ''}`}
        onClick={() => onSelectTab('design')}
      >
        <Palette size={19} />
        <span>Design{designEnabled ? ' •' : ''}</span>
      </button>
      <button type="button" className="mobile-tab-btn export" onClick={onOpenExportSheet}>
        <span className="mobile-tab-icon-wrap">
          <Download size={19} />
          {issueCount > 0 && <span className="mobile-tab-badge">{issueCount > 9 ? '9+' : issueCount}</span>}
        </span>
        <span>Export</span>
      </button>
    </nav>
  );
};

interface MobileSheetProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

const MobileSheet: React.FC<MobileSheetProps> = ({ title, subtitle, onClose, children }) => (
  <div className="mobile-sheet-backdrop" onClick={onClose}>
    <div className="mobile-sheet" onClick={(e) => e.stopPropagation()}>
      <div className="mobile-sheet-handle" />
      <div className="mobile-sheet-header">
        <div>
          <strong>{title}</strong>
          {subtitle && <div className="mobile-sheet-sub">{subtitle}</div>}
        </div>
        <button type="button" className="mobile-icon-btn sm" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <div className="mobile-sheet-body">{children}</div>
    </div>
  </div>
);

export const MobileSectionSheet: React.FC<{
  sections: MobileSectionDef[];
  activeSection: SectionId;
  audit: AuditSummary;
  onSelectSection: (id: SectionId) => void;
  onClose: () => void;
}> = ({ sections, activeSection, audit, onSelectSection, onClose }) => (
  <MobileSheet
    title="Report Sections"
    subtitle={`${audit.completionPct}% complete · ${audit.mandatoryMissing} mandatory remaining`}
    onClose={onClose}
  >
    <div className="mobile-sheet-progress">
      <div
        className="mobile-sheet-progress-fill"
        style={{
          width: `${audit.completionPct}%`,
          background:
            audit.mandatoryMissing === 0 && audit.qualityWarnings === 0 ? 'var(--success)' : 'var(--accent)',
        }}
      />
    </div>
    <div className="mobile-sheet-list">
      {sections.map((sec, idx) => {
        const secIssues = audit.issues.filter(
          (i) => i.sectionId === sec.id && (i.severity === 'mandatory' || i.severity === 'warning')
        );
        const isCurrent = sec.id === activeSection;
        return (
          <button
            key={sec.id}
            type="button"
            className={`mobile-section-row${isCurrent ? ' active' : ''}`}
            onClick={() => {
              onSelectSection(sec.id);
              onClose();
            }}
          >
            <span className="mobile-section-num">{idx + 1}</span>
            <span className="mobile-section-name">{sec.label}</span>
            {sec.warnKey ? (
              <span className={`nav-badge ${secIssues.length > 0 ? 'warn' : 'ok'}`}>
                {secIssues.length > 0 ? secIssues.length : '✓'}
              </span>
            ) : (
              <ChevronRight size={15} style={{ color: 'var(--text-muted)' }} />
            )}
          </button>
        );
      })}
    </div>
  </MobileSheet>
);

export const MobileExportSheet: React.FC<{
  projectTitle: string;
  audit: AuditSummary;
  exporting: boolean;
  onExportDocx: () => void;
  onOpenShare: () => void;
  onOpenAudit: () => void;
  onPrintPdf: () => void;
  onExportJson: () => void;
  onClose: () => void;
}> = ({ projectTitle, audit, exporting, onExportDocx, onOpenShare, onOpenAudit, onPrintPdf, onExportJson, onClose }) => {
  const issuesTotal = audit.mandatoryMissing + audit.qualityWarnings;
  return (
    <MobileSheet
      title="Export & Share Report"
      subtitle={projectTitle || 'Untitled Report'}
      onClose={onClose}
    >
      <div className="mobile-export-status">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>Readiness Score</span>
          <strong style={{ color: issuesTotal === 0 ? 'var(--success)' : 'var(--accent)' }}>
            {audit.completionPct}%
          </strong>
        </div>
        <div className="mobile-sheet-progress" style={{ marginBottom: 6 }}>
          <div
            className="mobile-sheet-progress-fill"
            style={{
              width: `${audit.completionPct}%`,
              background: issuesTotal === 0 ? 'var(--success)' : 'var(--accent)',
            }}
          />
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {issuesTotal === 0
            ? 'All mandatory fields and quality checks passed!'
            : `${audit.mandatoryMissing} mandatory missing · ${audit.qualityWarnings} quality check(s) to review`}
        </div>
      </div>

      <button
        type="button"
        className="btn btn-primary mobile-sheet-cta"
        disabled={exporting}
        onClick={() => {
          onClose();
          onExportDocx();
        }}
      >
        {exporting ? <Rocket size={17} /> : <Download size={17} />}
        <span>{exporting ? 'Generating Word DOCX...' : 'Export Word Document (.docx)'}</span>
      </button>

      <div className="mobile-sheet-list" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="mobile-action-row"
          onClick={() => {
            onClose();
            onOpenShare();
          }}
        >
          <Share2 size={17} style={{ color: 'var(--success)' }} />
          <div className="menu-item-stack">
            <span>Shareable Link</span>
            <small>Read-only preview for guests · Direct edit for members</small>
          </div>
        </button>

        <button
          type="button"
          className="mobile-action-row"
          onClick={() => {
            onClose();
            onOpenAudit();
          }}
        >
          <ShieldCheck size={17} style={{ color: 'var(--accent)' }} />
          <div className="menu-item-stack">
            <span>Smart Pre-Submission Audit</span>
            <small>Inspect gaps &amp; auto-fix URLs and spacing</small>
          </div>
          {issuesTotal > 0 && <span className="nav-badge warn">{issuesTotal}</span>}
        </button>

        <button
          type="button"
          className="mobile-action-row"
          onClick={() => {
            onClose();
            onPrintPdf();
          }}
        >
          <Printer size={17} />
          <div className="menu-item-stack">
            <span>Print / Save as PDF</span>
            <small>Shareable PDF sheet via system print dialog</small>
          </div>
        </button>

        <button
          type="button"
          className="mobile-action-row"
          onClick={() => {
            onClose();
            onExportJson();
          }}
        >
          <FileJson size={17} />
          <div className="menu-item-stack">
            <span>Download JSON Backup</span>
            <small>Save raw structured data to your device</small>
          </div>
        </button>
      </div>
    </MobileSheet>
  );
};

export const MobileNewSheet: React.FC<{
  reportsCount: number;
  onCreateBlank: () => void;
  onImportDocx: () => void;
  onLoadSample: () => void;
  onOpenReports: () => void;
  onClose: () => void;
}> = ({ reportsCount, onCreateBlank, onImportDocx, onLoadSample, onOpenReports, onClose }) => (
  <MobileSheet title="Create or Open Report" onClose={onClose}>
    <div className="mobile-sheet-list">
      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onCreateBlank();
        }}
      >
        <FilePlus2 size={18} style={{ color: 'var(--accent)' }} />
        <div className="menu-item-stack">
          <span>Blank Project Report</span>
          <small>Start fresh from official Rotaract template</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onImportDocx();
        }}
      >
        <FileUp size={18} style={{ color: 'var(--accent)' }} />
        <div className="menu-item-stack">
          <span>Import Existing Word (.docx)</span>
          <small>Extract text, tables, SDGs &amp; photos cleanly</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onLoadSample();
        }}
      >
        <Sparkles size={18} style={{ color: 'var(--warning)' }} />
        <div className="menu-item-stack">
          <span>Sample Practice Report</span>
          <small>Explore with pre-filled demo data</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenReports();
        }}
      >
        <FolderOpen size={18} />
        <div className="menu-item-stack">
          <span>All Club Reports ({reportsCount})</span>
          <small>Switch, duplicate, import JSON, or delete</small>
        </div>
      </button>
    </div>
  </MobileSheet>
);

export const MobileMoreSheet: React.FC<{
  isCloudMode: boolean;
  memberName?: string;
  refreshingCloud: boolean;
  inDesignTab: boolean;
  theme: ThemePreference;
  onSetTheme: (pref: ThemePreference) => void;
  onOpenDirectory: () => void;
  onOpenScratchpad: () => void;
  onOpenCommandPalette: () => void;
  onOpenHistory: (tab: 'history' | 'activity') => void;
  onToggleInspector: () => void;
  onOpenGuide: () => void;
  onSyncCloud: () => void;
  onSignOut: (allDevices: boolean) => void;
  onClose: () => void;
}> = ({
  isCloudMode,
  memberName,
  refreshingCloud,
  inDesignTab,
  theme,
  onSetTheme,
  onOpenDirectory,
  onOpenScratchpad,
  onOpenCommandPalette,
  onOpenHistory,
  onToggleInspector,
  onOpenGuide,
  onSyncCloud,
  onSignOut,
  onClose,
}) => (
  <MobileSheet
    title="Studio Tools & Settings"
    subtitle={isCloudMode && memberName ? `Signed in as ${memberName}` : 'Local Workspace'}
    onClose={onClose}
  >
    <div className="mobile-theme-row">
      <span style={{ fontSize: 13, fontWeight: 600 }}>Appearance</span>
      <div className="segmented">
        <button type="button" className={theme === 'light' ? 'active' : ''} onClick={() => onSetTheme('light')}>
          <Sun size={13} /> Light
        </button>
        <button type="button" className={theme === 'dark' ? 'active' : ''} onClick={() => onSetTheme('dark')}>
          <Moon size={13} /> Dark
        </button>
        <button type="button" className={theme === 'system' ? 'active' : ''} onClick={() => onSetTheme('system')}>
          <Monitor size={13} /> Auto
        </button>
      </div>
    </div>

    <div className="mobile-sheet-list">
      {inDesignTab && (
        <button
          type="button"
          className="mobile-action-row"
          onClick={() => {
            onClose();
            onToggleInspector();
          }}
        >
          <Sliders size={17} style={{ color: 'var(--accent)' }} />
          <div className="menu-item-stack">
            <span>Style &amp; Layout Inspector</span>
            <small>Edit fonts, colors, margins &amp; selected element</small>
          </div>
        </button>
      )}

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenCommandPalette();
        }}
      >
        <Search size={17} style={{ color: 'var(--accent)' }} />
        <div className="menu-item-stack">
          <span>Quick Search &amp; Actions</span>
          <small>Search inside all reports, jump sections, AI &amp; bulk paste</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenHistory('history');
        }}
      >
        <History size={17} style={{ color: 'var(--accent)' }} />
        <div className="menu-item-stack">
          <span>Version History (Time Machine)</span>
          <small>Save checkpoints, inspect diffs &amp; restore older versions</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenHistory('activity');
        }}
      >
        <Activity size={17} style={{ color: 'var(--success)' }} />
        <div className="menu-item-stack">
          <span>Activity Audit Trail</span>
          <small>See who edited, locked, imported, or exported reports</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenScratchpad();
        }}
      >
        <StickyNote size={17} style={{ color: 'var(--warning)' }} />
        <div className="menu-item-stack">
          <span>Scratchpad &amp; WhatsApp Notes</span>
          <small>Paste rough notes or send them straight to AI Copilot</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenDirectory();
        }}
      >
        <Users size={17} style={{ color: 'var(--accent)' }} />
        <div className="menu-item-stack">
          <span>Club Directory &amp; Partners</span>
          <small>Saved members, Rotaract clubs &amp; beneficiaries</small>
        </div>
      </button>

      <button
        type="button"
        className="mobile-action-row"
        onClick={() => {
          onClose();
          onOpenGuide();
        }}
      >
        <HelpCircle size={17} />
        <div className="menu-item-stack">
          <span>Interactive Guide &amp; Help</span>
          <small>Quick walkthrough and reporting tips</small>
        </div>
      </button>

      {isCloudMode && (
        <>
          <button
            type="button"
            className="mobile-action-row"
            disabled={refreshingCloud}
            onClick={() => {
              onClose();
              onSyncCloud();
            }}
          >
            <RefreshCw size={17} className={refreshingCloud ? 'anim-spin' : ''} />
            <div className="menu-item-stack">
              <span>Sync Latest from Cloud</span>
              <small>Pull updates from teammates now</small>
            </div>
          </button>

          <button
            type="button"
            className="mobile-action-row"
            onClick={() => {
              onClose();
              onSignOut(false);
            }}
          >
            <LogOut size={17} />
            <div className="menu-item-stack">
              <span>Sign Out (This Device)</span>
              <small>Lock workspace on this phone</small>
            </div>
          </button>

          <button
            type="button"
            className="mobile-action-row danger"
            onClick={() => {
              onClose();
              onSignOut(true);
            }}
          >
            <ShieldCheck size={17} />
            <div className="menu-item-stack">
              <span>Sign Out All Club Devices</span>
              <small>Revoke all active sessions immediately</small>
            </div>
          </button>
        </>
      )}
    </div>
  </MobileSheet>
);

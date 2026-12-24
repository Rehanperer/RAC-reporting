import React, { Suspense, lazy } from 'react';
import { ArrowLeftRight, ExternalLink, PanelLeft, PanelRight, X } from 'lucide-react';
import type { ClubDirectory, ReportData, TemplateMetadata } from '../../../../shared/types';
import { runPreSubmissionAudit } from '../../../../shared/audit';
import { FormSections, type SectionId } from '../form/FormSections';
import { WorkspaceLoader } from '../ui/MotionEffects';

const PhotoSection = lazy(() =>
  import('../photos/PhotoSection').then((m) => ({ default: m.PhotoSection }))
);

const SECTION_OPTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'cover', label: 'Cover Page' },
  { id: 'sec01', label: '01 · Initial' },
  { id: 'sec02', label: '02 · Description' },
  { id: 'sec03', label: '03 · Committee & Attendance' },
  { id: 'sec04', label: '04 · Finance' },
  { id: 'sec05', label: '05 · Planning & PR' },
  { id: 'sec06', label: '06 · Stakeholders' },
  { id: 'sec07', label: '07 · Outcomes & Scope' },
  { id: 'sec08', label: '08 · Photographs' },
  { id: 'summary', label: 'Annual Report Summary' },
];

interface SecondaryEditorPaneProps {
  reports: ReportData[];
  activeReportId: string;
  targetReportId: string;
  targetSection: SectionId;
  metadata: TemplateMetadata | null;
  directory: ClubDirectory;
  isFloating?: boolean;
  dockSide?: 'left' | 'right' | 'bottom';
  onChangeTargetReport: (reportId: string) => void;
  onChangeTargetSection: (secId: SectionId) => void;
  onUpdateTargetReport: (reportId: string, updater: (prev: ReportData) => ReportData) => void;
  onSwapWithPrimary: () => void;
  onPopOut?: () => void;
  onFlipDockSide?: () => void;
  onClose?: () => void;
  onOpenDirectory: () => void;
  onNotify: (msg: string) => void;
}

export const SecondaryEditorPane: React.FC<SecondaryEditorPaneProps> = ({
  reports,
  activeReportId,
  targetReportId,
  targetSection,
  metadata,
  directory,
  isFloating = false,
  dockSide = 'right',
  onChangeTargetReport,
  onChangeTargetSection,
  onUpdateTargetReport,
  onSwapWithPrimary,
  onPopOut,
  onFlipDockSide,
  onClose,
  onOpenDirectory,
  onNotify,
}) => {
  const targetReport =
    reports.find((r) => r.id === targetReportId) ??
    reports.find((r) => r.id === activeReportId) ??
    reports[0];

  if (!targetReport) return null;

  const isSameReport = targetReport.id === activeReportId;
  const audit = runPreSubmissionAudit(targetReport);
  const secIssues = audit.issues.filter((i) => i.sectionId === targetSection);

  return (
    <div className="secondary-editor-root">
      <div className="secondary-editor-toolbar">
        <div className="secondary-editor-selects">
          <select
            className="secondary-select"
            value={targetReport.id}
            onChange={(e) => onChangeTargetReport(e.target.value)}
            title="Choose which report to view/edit in this split pane"
          >
            {reports.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id === activeReportId ? '★ ' : ''}
                {r.projectName || r.title || 'Untitled Report'}
                {r.id === activeReportId ? ' (Current)' : ''}
              </option>
            ))}
          </select>

          <select
            className="secondary-select section"
            value={targetSection}
            onChange={(e) => onChangeTargetSection(e.target.value as SectionId)}
            title="Jump to section in this split pane"
          >
            {SECTION_OPTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="secondary-editor-actions">
          <button
            type="button"
            className="pane-icon-btn"
            onClick={onSwapWithPrimary}
            title="Swap report & section with primary editor"
          >
            <ArrowLeftRight size={13} />
          </button>
          {!isFloating && onFlipDockSide && (
            <button
              type="button"
              className="pane-icon-btn"
              onClick={onFlipDockSide}
              title={dockSide === 'right' ? 'Move split to Left side' : 'Move split to Right side'}
            >
              {dockSide === 'right' ? <PanelLeft size={13} /> : <PanelRight size={13} />}
            </button>
          )}
          {!isFloating && onPopOut && (
            <button
              type="button"
              className="pane-icon-btn"
              onClick={onPopOut}
              title="Pop out into a floating resizable window"
            >
              <ExternalLink size={13} />
            </button>
          )}
          {!isFloating && onClose && (
            <button
              type="button"
              className="pane-icon-btn close"
              onClick={onClose}
              title="Close split pane"
            >
              <X size={13.5} />
            </button>
          )}
        </div>
      </div>

      <div className="secondary-editor-badge-bar">
        <span className={`secondary-mode-pill${isSameReport ? ' synced' : ' ref'}`}>
          {isSameReport ? 'Live-Synced Same Report' : 'Side-by-Side Editable Report'}
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Changes autosave automatically
        </span>
      </div>

      <div className="secondary-editor-scroll">
        {targetSection === 'sec08' ? (
          <Suspense fallback={<WorkspaceLoader label="Loading photos..." compact />}>
            <PhotoSection
              report={targetReport}
              onChange={(updater) => onUpdateTargetReport(targetReport.id, updater)}
              onNotify={onNotify}
            />
          </Suspense>
        ) : (
          <FormSections
            section={targetSection}
            report={targetReport}
            metadata={metadata}
            directory={directory}
            sectionIssues={secIssues}
            highlightedSubSection={null}
            onOpenDirectory={onOpenDirectory}
            onChange={(updater) => onUpdateTargetReport(targetReport.id, updater)}
          />
        )}
      </div>
    </div>
  );
};

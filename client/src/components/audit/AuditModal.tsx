import React from 'react';
import {
  AlertTriangle,
  AlertCircle,
  Info,
  ArrowRight,
  Wand2,
  Download,
  CheckCircle2,
} from 'lucide-react';
import type { AuditIssue, AuditSummary } from '../../../../shared/types';
import type { SectionId } from '../form/FormSections';

interface AuditModalProps {
  audit: AuditSummary;
  exportTriggered: boolean;
  embedded?: boolean;
  onJumpToSection: (sectionId: SectionId, subSectionId?: string) => void;
  onAutoFix: () => void;
  onExportAnyway: () => void;
  onClose: () => void;
}

export const AuditModal: React.FC<AuditModalProps> = ({
  audit,
  exportTriggered,
  embedded = false,
  onJumpToSection,
  onAutoFix,
  onExportAnyway,
  onClose,
}) => {
  const mandatoryIssues = audit.issues.filter((i) => i.severity === 'mandatory');
  const warningIssues = audit.issues.filter((i) => i.severity === 'warning');
  const tipIssues = audit.issues.filter((i) => i.severity === 'info');
  const hasAutoFixable = audit.issues.some((i) => i.autoFixable);

  const renderGroup = (
    title: string,
    items: AuditIssue[],
    icon: React.ReactNode,
    colorVar: string
  ) => {
    if (items.length === 0) return null;
    return (
      <div style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12.5,
            fontWeight: 700,
            color: colorVar,
            marginBottom: 8,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          {icon} {title} ({items.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {items.map((item) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                fontSize: 12.5,
              }}
            >
              <div style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong style={{ color: 'var(--text-primary)' }}>{item.sectionLabel}</strong>
                <span style={{ color: 'var(--text-muted)' }}> · {item.field} — </span>
                <span style={{ color: 'var(--text-secondary)' }}>{item.message}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => {
                  onJumpToSection(item.sectionId, item.subSectionId);
                  if (!embedded) onClose();
                }}
              >
                Go <ArrowRight size={12} />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const content = (
    <div
      className={embedded ? 'embedded-panel-card' : 'modal-card'}
      style={embedded ? undefined : { maxWidth: 660 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="modal-header">
        <div>
          <strong>Smart Pre-Submission Audit</strong>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            Report readiness: <strong style={{ color: 'var(--text-primary)' }}>{audit.completionPct}%</strong>
            {' · '}
            {audit.mandatoryMissing} mandatory missing · {audit.qualityWarnings} quality check(s)
          </div>
        </div>
        {hasAutoFixable && (
          <button type="button" className="btn btn-sm btn-primary" onClick={onAutoFix}>
            <Wand2 size={13} /> Auto-Fix URLs &amp; Spacing
          </button>
        )}
        </div>

        {/* Readiness Bar */}
        <div style={{ padding: '10px 18px 0' }}>
          <div className="audit-progress-track">
            <div
              className="audit-progress-fill"
              style={{
                width: `${audit.completionPct}%`,
                background:
                  audit.mandatoryMissing === 0 && audit.qualityWarnings === 0
                    ? 'var(--success)'
                    : 'var(--accent)',
              }}
            />
          </div>
        </div>

        <div className="modal-body">
          {audit.issues.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '28px 16px',
                color: 'var(--success)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <CheckCircle2 size={32} />
              <strong style={{ fontSize: 15 }}>All mandatory fields & quality checks passed!</strong>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Your report is ready for final DOCX or PDF export.
              </span>
            </div>
          ) : (
            <>
              {renderGroup(
                'Mandatory Fields Missing',
                mandatoryIssues,
                <AlertCircle size={14} />,
                'var(--danger)'
              )}
              {renderGroup(
                'Quality & Logic Checks',
                warningIssues,
                <AlertTriangle size={14} />,
                'var(--warning)'
              )}
              {renderGroup(
                'Suggestions & Polish Tips',
                tipIssues,
                <Info size={14} />,
                'var(--accent)'
              )}
            </>
          )}
        </div>

      <div className="modal-footer">
        {!embedded && (
          <button type="button" className="btn" onClick={onClose}>
            {exportTriggered ? 'Back to Edit' : 'Close'}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={onExportAnyway}>
          <Download size={14} />
          {audit.mandatoryMissing > 0 ? 'Export Draft DOCX Anyway' : 'Export DOCX Now'}
        </button>
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      {content}
    </div>
  );
};

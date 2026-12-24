import React, { useRef, useState } from 'react';
import {
  FileUp,
  CheckCircle2,
  AlertTriangle,
  Image as ImageIcon,
  FileText,
  X,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import type { TemplateMetadata } from '../../../../shared/types';
import type { ImportedDocxResult } from '../../../../shared/docx/docxImporterCore';
import { importDocxReportFile } from '../../api/client';
import { WorkspaceLoader } from '../ui/MotionEffects';

interface ImportDocxModalProps {
  metadata: TemplateMetadata | null;
  newReportId: () => string;
  onConfirmImport: (result: ImportedDocxResult) => Promise<void>;
  onClose: () => void;
}

export const ImportDocxModal: React.FC<ImportDocxModalProps> = ({
  metadata,
  newReportId,
  onConfirmImport,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progressMsg, setProgressMsg] = useState('Reading Word XML, tables & photographs...');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportedDocxResult | null>(null);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setError('Please choose a Microsoft Word (.docx) report file.');
      return;
    }
    setError(null);
    setParsing(true);
    setProgressMsg('Extracting sections, dropdowns, tables & photographs...');
    try {
      const parsed = await importDocxReportFile(file, newReportId(), metadata, (status) => {
        setProgressMsg(status);
      });
      setResult(parsed);
    } catch (err) {
      setError((err as Error).message || 'Could not import this Word document.');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirm = async () => {
    if (!result || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onConfirmImport(result);
    } catch (err) {
      setError((err as Error).message || 'Failed to save imported report.');
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !parsing && !saving && onClose()}>
      <div
        className="modal-card"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileUp size={16} style={{ color: 'var(--accent)' }} />
            <strong>Import Existing Word Report (.docx)</strong>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            disabled={parsing || saving}
            onClick={onClose}
            title="Close"
          >
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {parsing ? (
            <WorkspaceLoader label={progressMsg} compact />
          ) : !result ? (
            <>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Import any completed Rotaract Project Report (`.docx`) created in Microsoft Word, Google Docs, or
                Rotaract Report Studio. Every section, dropdown, table, and photograph in Section 08 is mapped cleanly
                into a new editable report without overwriting existing drafts.
              </p>

              <div
                className={`import-dropzone${dragOver ? ' drag-over' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFile(f);
                }}
              >
                <div className="import-dropzone-icon">
                  <FileText size={24} />
                </div>
                <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>
                  Drop a finished `.docx` report here, or click to browse
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Extracts Cover, Sections 01–08, SDGs, Tables, Finance, PR Links, Photos &amp; Annual Summary
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = '';
                }}
              />

              {error && (
                <div className="import-alert danger" style={{ marginTop: 12 }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}
            </>
          ) : (
            <div className="section-enter">
              <div className="import-success-banner">
                <CheckCircle2 size={18} style={{ color: 'var(--success)', flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {result.summary.projectName}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Parsed from <code>{result.summary.fileName}</code>
                    {result.report.projectDate ? ` • ${result.report.projectDate}` : ''}
                    {result.report.avenue ? ` • ${result.report.avenue}` : ''}
                    {` • ${result.report.currency}`}
                  </div>
                </div>
              </div>

              {/* Extracted Data Breakdown */}
              <div className="import-stats-grid">
                <div className="import-stat">
                  <span className="import-stat-num">
                    {result.summary.filledNarrativeFields}/{result.summary.totalNarrativeFields}
                  </span>
                  <span className="import-stat-lbl">Text Sections</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">{result.summary.sdgsCount}</span>
                  <span className="import-stat-lbl">SDGs Selected</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">{result.summary.rotaryFocusCount}</span>
                  <span className="import-stat-lbl">Rotary Focus</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">{result.summary.committeeCount}</span>
                  <span className="import-stat-lbl">Committee</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">{result.summary.attendanceCount}</span>
                  <span className="import-stat-lbl">Attendance Rows</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">
                    {result.summary.incomesCount + result.summary.expensesCount}
                  </span>
                  <span className="import-stat-lbl">Finance Rows</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">{result.summary.prLinksCount}</span>
                  <span className="import-stat-lbl">PR Links</span>
                </div>
                <div className="import-stat">
                  <span className="import-stat-num">{result.summary.photosCount}</span>
                  <span className="import-stat-lbl">Photos Extracted</span>
                </div>
              </div>

              {/* Photo Thumbnail Verification Strip */}
              {result.report.photos.length > 0 && (
                <div className="import-photos-box">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                      <ImageIcon size={13} style={{ color: 'var(--accent)' }} />
                      Extracted Photographs ({result.report.photos.length})
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Layout: {result.summary.detectedLayoutMode === 'free' ? 'Free Canvas' : `${result.report.photoPreset}/page Grid`}
                    </span>
                  </div>
                  <div className="import-photo-strip">
                    {result.report.photos.slice(0, 16).map((p) => (
                      <div key={p.id} className="import-photo-thumb" title={p.caption || p.fileName}>
                        <img src={p.dataUrl} alt={p.caption || p.fileName} />
                        <span className="import-photo-tag">{p.group}</span>
                      </div>
                    ))}
                    {result.report.photos.length > 16 && (
                      <div className="import-photo-more">+{result.report.photos.length - 16}</div>
                    )}
                  </div>
                </div>
              )}

              {/* Warnings / Notes */}
              {(result.summary.warnings.length > 0 || result.summary.unmappedNotes.length > 0) && (
                <div className="import-alert warning" style={{ marginTop: 12, flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                    <AlertTriangle size={14} />
                    <span>Import Notes ({result.summary.warnings.length + result.summary.unmappedNotes.length})</span>
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.55 }}>
                    {result.summary.warnings.map((w, i) => (
                      <li key={`w-${i}`}>{w}</li>
                    ))}
                    {result.summary.unmappedNotes.map((n, i) => (
                      <li key={`u-${i}`}>Extra text: {n}</li>
                    ))}
                  </ul>
                </div>
              )}

              {error && (
                <div className="import-alert danger" style={{ marginTop: 12 }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {result && (
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => {
                setResult(null);
                setError(null);
              }}
            >
              <RotateCcw size={13} /> Choose Different File
            </button>
          )}
          <button type="button" className="btn" disabled={parsing || saving} onClick={onClose}>
            Cancel
          </button>
          {result && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void handleConfirm()}
            >
              {saving ? 'Saving to Workspace...' : 'Open as New Report'}
              {!saving && <ArrowRight size={14} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

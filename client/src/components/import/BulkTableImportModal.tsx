import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  X,
  CheckCircle2,
  Sparkles,
  Trash2,
  ArrowRight,
  Info,
} from 'lucide-react';
import type { ClubDirectory } from '../../../../shared/types';
import {
  BULK_TABLE_META,
  analyzeBulkPaste,
  buildBulkImportRows,
  type BulkImportPreviewResult,
  type BulkTableTarget,
} from '../../../../shared/bulkImport';

interface BulkTableImportModalProps {
  open: boolean;
  initialTarget: BulkTableTarget;
  directory: ClubDirectory;
  onApply: (mode: 'append' | 'replace', result: BulkImportPreviewResult) => void;
  onClose: () => void;
}

const TARGET_ORDER: BulkTableTarget[] = [
  'committee',
  'rotaractAttendance',
  'otherAttendance',
  'incomes',
  'expenses',
  'prLinks',
];

const DELIM_LABELS: Record<string, string> = {
  '\t': 'Tab-separated (Excel / Google Sheets)',
  ',': 'Comma-separated (CSV)',
  ';': 'Semicolon-separated',
  '|': 'Pipe-separated',
};

export const BulkTableImportModal: React.FC<BulkTableImportModalProps> = ({
  open,
  initialTarget,
  directory,
  onApply,
  onClose,
}) => {
  const [target, setTarget] = useState<BulkTableTarget>(initialTarget);
  const [rawText, setRawText] = useState('');
  const [hasHeaderOverride, setHasHeaderOverride] = useState<boolean | null>(null);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTarget(initialTarget);
      setRawText('');
      setHasHeaderOverride(null);
      setMapping({});
    }
  }, [open, initialTarget]);

  const parsed = useMemo(() => analyzeBulkPaste(rawText, target), [rawText, target]);

  // Re-initialize column mapping whenever pasted data or target changes
  useEffect(() => {
    setMapping(parsed.suggestedMapping);
    setHasHeaderOverride(null);
  }, [rawText, target, parsed.suggestedMapping]);

  const effectiveHasHeader = hasHeaderOverride ?? parsed.hasHeader;

  const effectiveHeadersAndRows = useMemo(() => {
    if (!rawText.trim()) return { headers: [] as string[], rows: [] as string[][] };
    if (effectiveHasHeader === parsed.hasHeader) {
      return { headers: parsed.headers, rows: parsed.rows };
    }
    // User manually toggled the header checkbox
    const combined = parsed.hasHeader ? [parsed.headers, ...parsed.rows] : parsed.rows;
    if (combined.length === 0) return { headers: [], rows: [] };
    if (effectiveHasHeader) {
      return {
        headers: combined[0].map((c, idx) => c || `Column ${idx + 1}`),
        rows: combined.slice(1),
      };
    }
    const colCount = Math.max(...combined.map((r) => r.length));
    return {
      headers: Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`),
      rows: combined,
    };
  }, [rawText, effectiveHasHeader, parsed]);

  const preview = useMemo<BulkImportPreviewResult>(() => {
    return buildBulkImportRows({
      target,
      rows: effectiveHeadersAndRows.rows,
      mapping,
      directory,
    });
  }, [target, effectiveHeadersAndRows.rows, mapping, directory]);

  if (!open) return null;

  const meta = BULK_TABLE_META[target];

  const handleFileUpload = async (file: File) => {
    try {
      const text = await file.text();
      setRawText(text);
    } catch {
      // ignore read errors
    }
  };

  const renderPreviewRows = () => {
    if (target === 'committee' && preview.committee) {
      return (
        <table className="bulk-preview-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Name</th>
              <th>Job Role</th>
              <th>Hours</th>
            </tr>
          </thead>
          <tbody>
            {preview.committee.slice(0, 40).map((m, i) => (
              <tr key={m.id}>
                <td>{i + 1}</td>
                <td>{m.name || <em className="muted-cell">—</em>}</td>
                <td>{m.role || <em className="muted-cell">—</em>}</td>
                <td>{m.volunteerHours || '0'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if ((target === 'rotaractAttendance' || target === 'otherAttendance') && preview.attendance) {
      return (
        <table className="bulk-preview-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{target === 'rotaractAttendance' ? 'Rotaract Club' : 'Organization / Group'}</th>
              <th>Attendance</th>
            </tr>
          </thead>
          <tbody>
            {preview.attendance.slice(0, 40).map((a, i) => (
              <tr key={a.id}>
                <td>{i + 1}</td>
                <td>{a.clubName || <em className="muted-cell">—</em>}</td>
                <td>{a.count || '0'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if ((target === 'incomes' || target === 'expenses') && preview.finance) {
      return (
        <table className="bulk-preview-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Description (What?)</th>
              <th>Date (YYYY-MM-DD)</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {preview.finance.slice(0, 40).map((f, i) => (
              <tr key={f.id}>
                <td>{i + 1}</td>
                <td>{f.what || <em className="muted-cell">—</em>}</td>
                <td>{f.date || <em className="muted-cell">—</em>}</td>
                <td>{f.amount || '0'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if (target === 'prLinks' && preview.prLinks) {
      return (
        <table className="bulk-preview-table">
          <thead>
            <tr>
              <th>#</th>
              <th>URL</th>
              <th>Phase</th>
              <th>Paid</th>
            </tr>
          </thead>
          <tbody>
            {preview.prLinks.slice(0, 40).map((l, i) => (
              <tr key={l.id}>
                <td>{i + 1}</td>
                <td className="bulk-url-cell">{l.url}</td>
                <td>{l.phase || <em className="muted-cell">—</em>}</td>
                <td>{l.paid || <em className="muted-cell">—</em>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    return null;
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal bulk-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Smart Excel and Google Sheets Bulk Importer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="bulk-header-icon">
              <FileSpreadsheet size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Smart Excel / Google Sheets Bulk Paste</h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {meta.subtitle}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="bulk-modal-body">
          {/* Target Table Switcher */}
          <div className="bulk-target-row">
            <label className="bulk-label">Target Table</label>
            <div className="bulk-target-pills">
              {TARGET_ORDER.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`bulk-target-pill${target === t ? ' active' : ''}`}
                  onClick={() => setTarget(t)}
                >
                  {BULK_TABLE_META[t].title.replace(/^Section \d+: /, '')}
                </button>
              ))}
            </div>
          </div>

          {/* Paste / Upload Input */}
          <div className="bulk-paste-section">
            <div className="bulk-section-head">
              <span className="bulk-label">
                1. Paste copied cells from Excel, Google Sheets, or Google Forms
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={12.5} /> Upload CSV/TSV
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setRawText(meta.samplePaste)}
                >
                  <Sparkles size={12.5} /> Load Example
                </button>
                {rawText && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setRawText('')}
                  >
                    <Trash2 size={12.5} /> Clear
                  </button>
                )}
              </div>
            </div>

            <textarea
              className="bulk-textarea"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Copy rows directly in Excel / Google Sheets and press Ctrl+V / ⌘V here...\n\nExample:\n${meta.samplePaste}`}
              spellCheck={false}
            />
          </div>

          {/* Detected Format + Column Mapping */}
          {effectiveHeadersAndRows.headers.length > 0 && (
            <>
              <div className="bulk-detect-bar">
                <span className="bulk-detect-pill">
                  <CheckCircle2 size={13} style={{ color: 'var(--success)' }} />
                  {DELIM_LABELS[parsed.delimiter] || 'Delimited table'}
                </span>
                <label className="bulk-header-toggle">
                  <input
                    type="checkbox"
                    checked={effectiveHasHeader}
                    onChange={(e) => setHasHeaderOverride(e.target.checked)}
                  />
                  <span>First row is column headers</span>
                </label>
                <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted)' }}>
                  {preview.validCount} ready row{preview.validCount === 1 ? '' : 's'}
                  {preview.skippedCount > 0 ? ` · ${preview.skippedCount} blank skipped` : ''}
                </span>
              </div>

              <div className="bulk-mapping-grid">
                {meta.fields.map((field) => (
                  <div key={field.key} className="bulk-map-card">
                    <label className="bulk-map-label">
                      {field.label}
                      {field.required && <span className="req-star"> *</span>}
                    </label>
                    <select
                      className="input"
                      value={mapping[field.key] ?? -1}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: Number(e.target.value),
                        }))
                      }
                    >
                      <option value={-1}>— Skip / Leave Blank —</option>
                      {effectiveHeadersAndRows.headers.map((h, idx) => (
                        <option key={idx} value={idx}>
                          Col {idx + 1}: {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {preview.notes.length > 0 && (
                <div className="bulk-notes-bar">
                  <Info size={13.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  <span>{preview.notes.join(' · ')}</span>
                </div>
              )}

              {/* Live Preview Table */}
              <div className="bulk-preview-wrap">
                <div className="bulk-section-head" style={{ marginBottom: 6 }}>
                  <span className="bulk-label">
                    2. Cleaned Preview ({preview.validCount} row{preview.validCount === 1 ? '' : 's'})
                  </span>
                  {preview.validCount > 40 && (
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Showing first 40 rows (all {preview.validCount} will import)
                    </span>
                  )}
                </div>
                <div className="bulk-preview-scroll">
                  {preview.validCount > 0 ? (
                    renderPreviewRows()
                  ) : (
                    <div className="bulk-preview-empty">
                      No valid rows found with the current column mapping. Adjust the dropdowns above.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer bulk-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-danger-soft"
              disabled={preview.validCount === 0}
              onClick={() => {
                onApply('replace', preview);
                onClose();
              }}
              title="Clear current rows in this table and replace with imported rows"
            >
              Replace Table ({preview.validCount})
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={preview.validCount === 0}
              onClick={() => {
                onApply('append', preview);
                onClose();
              }}
              title="Add imported rows after any existing rows"
            >
              <span>Append {preview.validCount} Row{preview.validCount === 1 ? '' : 's'}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

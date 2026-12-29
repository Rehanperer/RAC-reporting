import React, { useMemo, useState } from 'react';
import { Plus, Trash2, RotateCcw, Users, AlertTriangle, FileSpreadsheet, Sparkles, Check, X } from 'lucide-react';
import {
  computeReportTotals,
  parseNumericValue,
  type AuditIssue,
  type ClubDirectory,
  type CurrencyCode,
  type LockableSectionKey,
  type ReportData,
  type SdgAutoMapResult,
  type SectionLockEntry,
  type TemplateMetadata,
} from '../../../../shared/types';
import { countWords, detectPrPlatform } from '../../../../shared/audit';
import { hasRichContent, richTextToPlainText } from '../../../../shared/richText';
import { heuristicAutoMapSdgsAndRotary } from '../../../../shared/sdgMapper';
import type { BulkTableTarget } from '../../../../shared/bulkImport';
import { RichTextEditor } from '../ui/RichTextEditor';
import { LockControlsBar } from '../collab/LockControlsBar';
import {
  IconToSearchBar,
  RingCheckbox,
  TextMorph,
  launchArcBadge,
  useEdgeGlow,
} from '../ui/MotionPrimitives';

export type SectionId =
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

interface FormSectionProps {
  section: SectionId;
  report: ReportData;
  metadata: TemplateMetadata | null;
  directory: ClubDirectory;
  sectionIssues: AuditIssue[];
  highlightedSubSection: string | null;
  isLocked?: boolean;
  lockInfo?: { entry: SectionLockEntry; scope: 'report' | 'section' } | null;
  financeLocked?: boolean;
  onLockSection?: (section: LockableSectionKey, role?: string, note?: string) => void;
  onUnlockSection?: (section: LockableSectionKey) => void;
  onToggleReportLock?: (lock: boolean, role?: string, note?: string) => void;
  onOpenBulkImport?: (target: BulkTableTarget) => void;
  onOpenDirectory: () => void;
  onChange: (updater: (prev: ReportData) => ReportData) => void;
}

const WordCount: React.FC<{ text: string }> = React.memo(({ text }) => {
  const words = useMemo(() => countWords(text), [text]);
  return (
    <span className="word-count-badge">
      {words} {words === 1 ? 'word' : 'words'}
    </span>
  );
});

const CURRENCIES: CurrencyCode[] = ['LKR', 'USD', 'AUD', 'GBP', 'EUR', 'INR'];

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

const FormSectionsInner: React.FC<FormSectionProps> = ({
  section,
  report,
  metadata,
  directory,
  sectionIssues,
  highlightedSubSection,
  isLocked = false,
  lockInfo = null,
  financeLocked = false,
  onLockSection,
  onUnlockSection,
  onToggleReportLock,
  onOpenBulkImport,
  onOpenDirectory,
  onChange,
}) => {
  const [sdgQuery, setSdgQuery] = useState('');
  const [sdgSelectedOnly, setSdgSelectedOnly] = useState(false);
  const [autoMapLoading, setAutoMapLoading] = useState(false);
  const [autoMapResult, setAutoMapResult] = useState<SdgAutoMapResult | null>(null);
  const [autoMapError, setAutoMapError] = useState<string | null>(null);
  const [checkedSdgs, setCheckedSdgs] = useState<Record<number, boolean>>({});
  const [checkedRotary, setCheckedRotary] = useState<Record<string, boolean>>({});
  const autoMapGlow = useEdgeGlow<HTMLDivElement>();

  const runSdgAndRotaryAutoMap = async () => {
    if (!metadata || autoMapLoading || isLocked) return;
    const combinedText = [
      report.projectName,
      report.projectType,
      report.avenue,
      report.secondaryAvenue,
      richTextToPlainText(report.projectDescription),
      richTextToPlainText(report.focusArea1),
      richTextToPlainText(report.focusArea2),
      richTextToPlainText(report.focusArea3),
      richTextToPlainText(report.overallGoalsAndTakeaways),
      richTextToPlainText(report.objective1),
      richTextToPlainText(report.objective2),
      richTextToPlainText(report.objective3),
      richTextToPlainText(report.howObjective1Met),
      richTextToPlainText(report.howObjective2Met),
      richTextToPlainText(report.howObjective3Met),
      richTextToPlainText(report.shortTermOutcomes),
      richTextToPlainText(report.longTermOutcomes),
      (report.beneficiaries ?? []).join(', '),
    ]
      .filter((s) => s && s.trim())
      .join('\n');

    if (combinedText.trim().length < 12) {
      setAutoMapError('Add a Project Name, Description, or Objectives first so the mapper has context to analyze.');
      return;
    }

    setAutoMapLoading(true);
    setAutoMapError(null);

    try {
      let result: SdgAutoMapResult | null = null;
      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'RAC-Studio',
          },
          body: JSON.stringify({
            mode: 'auto_map_sdgs',
            reportText: combinedText,
            sdgs: metadata.sdgs,
            rotaryFocusAreas: metadata.rotaryFocusAreas,
          }),
        });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            result = (await res.json()) as SdgAutoMapResult;
          }
        }
      } catch {
        // Offline / local fallback below
      }

      if (!result) {
        result = heuristicAutoMapSdgsAndRotary(
          combinedText,
          metadata.sdgs,
          metadata.rotaryFocusAreas
        );
      }

      setAutoMapResult(result);
      const nextSdgChecks: Record<number, boolean> = {};
      for (const s of result.sdgs) nextSdgChecks[s.sdgNumber] = true;
      setCheckedSdgs(nextSdgChecks);
      const nextRotaryChecks: Record<string, boolean> = {};
      for (const r of result.rotaryFocusAreas) nextRotaryChecks[r.value] = true;
      setCheckedRotary(nextRotaryChecks);
    } catch (err) {
      setAutoMapError((err as Error).message || 'Could not auto-map SDGs right now.');
    } finally {
      setAutoMapLoading(false);
    }
  };

  const applyAutoMappedSelections = (triggerEl?: HTMLElement | null) => {
    if (!autoMapResult || isLocked) return;
    const chosenSdgs = autoMapResult.sdgs.filter((s) => checkedSdgs[s.sdgNumber]);
    const chosenRotary = autoMapResult.rotaryFocusAreas
      .filter((r) => checkedRotary[r.value])
      .slice(0, 3);

    if (chosenSdgs.length > 0) {
      launchArcBadge({
        fromEl: triggerEl,
        toSelector: '[data-arc-target="rp-sdgs"]',
        label: `+${chosenSdgs.length} SDG${chosenSdgs.length === 1 ? '' : 's'}`,
        color: '#d41367',
      });
    }

    onChange((prev) => {
      const nextSdgs = { ...prev.sdgSelections };
      for (const s of chosenSdgs) {
        nextSdgs[s.sdgNumber] = s.subGoalValue;
      }
      const nextRotary: [string, string, string] = [...prev.rotaryFocusAreas] as [string, string, string];
      if (chosenRotary.length > 0) {
        for (let i = 0; i < 3; i++) {
          nextRotary[i] = chosenRotary[i]?.value || '';
        }
      }
      return {
        ...prev,
        sdgSelections: nextSdgs,
        rotaryFocusAreas: nextRotary,
      };
    });
    setAutoMapResult(null);
  };

  const needsTotals =
    section === 'sec02' || section === 'sec03' || section === 'sec04' || section === 'summary';
  const totals = useMemo(
    () =>
      needsTotals
        ? computeReportTotals(report)
        : {
            totalVolunteerHours: 0,
            rotaractParticipants: 0,
            dscParticipants: 0,
            otherParticipants: 0,
            totalParticipants: 0,
            totalIncome: 0,
            totalExpense: 0,
            netBalance: 0,
            sdgsMetCount: 0,
            sdgsMetSummary: '',
          },
    [needsTotals, report]
  );

  const setField = <K extends keyof ReportData>(key: K, value: ReportData[K]) => {
    onChange((prev) => ({ ...prev, [key]: value }));
  };

  const actionableIssues = sectionIssues.filter(
    (i) => i.severity === 'mandatory' || i.severity === 'warning'
  );

  const renderSectionIssueBanner = () => {
    if (actionableIssues.length === 0) return null;
    const hasMandatory = actionableIssues.some((i) => i.severity === 'mandatory');
    return (
      <div className={`section-audit-banner ${hasMandatory ? 'mandatory' : 'warning'}`}>
        <div className="section-audit-banner-title">
          <AlertTriangle size={14} />
          <span>
            {actionableIssues.length} item{actionableIssues.length === 1 ? '' : 's'} to review in this section
          </span>
        </div>
        <ul>
          {actionableIssues.map((iss) => (
            <li key={iss.id}>
              <strong>{iss.field}:</strong> {iss.message}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const subCardClass = (subId: string) =>
    `card${highlightedSubSection === subId ? ' card-highlight-flash' : ''}`;

  const renderLockBar = (showFullReportControl = false) =>
    onLockSection && onUnlockSection ? (
      <LockControlsBar
        section={section}
        lockInfo={lockInfo}
        showFullReportControl={showFullReportControl}
        onLockSection={onLockSection}
        onUnlockSection={onUnlockSection}
        onToggleReportLock={onToggleReportLock}
      />
    ) : null;

  const wrapSection = (body: React.ReactNode, opts?: { showFullReportControl?: boolean; withIssues?: boolean }) => (
    <>
      {renderLockBar(Boolean(opts?.showFullReportControl))}
      {opts?.withIssues && renderSectionIssueBanner()}
      <fieldset disabled={isLocked} className="lock-fieldset">
        {body}
      </fieldset>
    </>
  );

  if (section === 'cover') {
    return wrapSection(
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Cover Page & Report Settings</h2>
            <p className="card-subtitle">
              Project Name appears on both the Cover Page and Section 01.
            </p>
          </div>
        </div>
        <div className="field-grid">
          <div className="field field-full">
            <label>
              Project Name <span className="req-star">*</span>
            </label>
            <input
              className="input"
              placeholder="e.g., Green Campus Initiative 2026"
              value={report.projectName}
              onChange={(e) => setField('projectName', e.target.value)}
            />
          </div>
          <div className="field">
            <label>Saved Report Label (App Sidebar Only)</label>
            <input
              className="input"
              placeholder="Untitled Project Report"
              value={report.title}
              onChange={(e) => setField('title', e.target.value)}
            />
          </div>
          <div className="field">
            <label>
              Report Currency (Section 04 Finance)
              {financeLocked && !isLocked && (
                <span style={{ fontSize: 11, color: 'var(--warning)', marginLeft: 6 }}>(Finance locked)</span>
              )}
            </label>
            <select
              className="select"
              disabled={isLocked || financeLocked}
              value={report.currency}
              onChange={(e) => setField('currency', e.target.value as CurrencyCode)}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>,
      { showFullReportControl: true }
    );
  }

  if (section === 'sec01') {
    const dateOrderBad =
      Boolean(report.projectDate && report.projectInitiatedDate) &&
      report.projectInitiatedDate > report.projectDate;
    return wrapSection(
      <div className="card" data-subsection="sec01-main">
        <div className="card-header">
          <div>
            <h2 className="card-title">Section 01: Initial</h2>
            <p className="card-subtitle">
              Fields marked with <span className="req-star">*</span> are mandatory in the template.
            </p>
          </div>
        </div>
        <div className="field-grid">
          <div className="field field-full">
            <label>
              Project Name <span className="req-star">*</span>
            </label>
            <input
              className={`input${!report.projectName.trim() ? ' field-issue-err' : ''}`}
              value={report.projectName}
              onChange={(e) => setField('projectName', e.target.value)}
              placeholder="Synced with Cover Page"
            />
          </div>
          <div className="field">
            <label>
              Project Type <span className="req-star">*</span>
            </label>
            <input
              className={`input${!report.projectType.trim() ? ' field-issue-err' : ''}`}
              list="project-type-suggestions"
              value={report.projectType}
              onChange={(e) => setField('projectType', e.target.value)}
              placeholder="Type project type (e.g., Club Project, Joint Project...)"
            />
            <datalist id="project-type-suggestions">
              {(metadata?.projectTypes ?? [
                { displayText: 'Club Project', value: 'Club Project' },
                { displayText: 'Joint Project', value: 'Joint Project' },
                { displayText: 'District Project', value: 'District Project' },
              ]).map((opt) => (
                <option key={opt.value} value={opt.value} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label>
              Clubs <span className="req-star">*</span>
            </label>
            <input
              className={`input${!report.clubs.trim() ? ' field-issue-err' : ''}`}
              list="dir-clubs-list"
              value={report.clubs}
              onChange={(e) => setField('clubs', e.target.value)}
              placeholder="Rotaract Club of Edith Cowan University"
            />
            <datalist id="dir-clubs-list">
              {directory.rotaractClubs.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label>
              Project Date <span className="req-star">*</span>
            </label>
            <input
              type="date"
              className={`input${!report.projectDate.trim() ? ' field-issue-err' : dateOrderBad ? ' field-issue-warn' : ''}`}
              value={report.projectDate}
              onChange={(e) => setField('projectDate', e.target.value)}
            />
          </div>
          <div className="field">
            <label>
              Project Initiated Date <span className="req-star">*</span>
            </label>
            <input
              type="date"
              className={`input${!report.projectInitiatedDate.trim() ? ' field-issue-err' : dateOrderBad ? ' field-issue-warn' : ''}`}
              value={report.projectInitiatedDate}
              onChange={(e) => setField('projectInitiatedDate', e.target.value)}
            />
            {dateOrderBad && (
              <span className="field-inline-warn">Initiated date is after the project date.</span>
            )}
          </div>
          <div className="field field-full">
            <label>
              Venue <span className="req-star">*</span>
            </label>
            <input
              className={`input${!report.venue.trim() ? ' field-issue-err' : ''}`}
              value={report.venue}
              onChange={(e) => setField('venue', e.target.value)}
              placeholder="Location or Online Platform"
            />
          </div>
          <div className="field">
            <label>
              Avenue <span className="req-star">*</span>
            </label>
            <select
              className={`select${!report.avenue.trim() ? ' field-issue-err' : ''}`}
              value={report.avenue}
              onChange={(e) => setField('avenue', e.target.value)}
            >
              <option value="">Select Avenue...</option>
              {report.avenue &&
                !(metadata?.avenues ?? []).some((o) => o.value === report.avenue) && (
                  <option value={report.avenue}>{report.avenue}</option>
                )}
              {(metadata?.avenues ?? []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.displayText}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Secondary Avenue</label>
            <select
              className="select"
              value={report.secondaryAvenue}
              onChange={(e) => setField('secondaryAvenue', e.target.value)}
            >
              {report.secondaryAvenue &&
                !(metadata?.secondaryAvenues ?? []).some((o) => o.value === report.secondaryAvenue) && (
                  <option value={report.secondaryAvenue}>{report.secondaryAvenue}</option>
                )}
              {(metadata?.secondaryAvenues ?? []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.displayText}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>,
      { withIssues: true }
    );
  }

  if (section === 'sec02') {
    const obj2Mismatch = hasRichContent(report.objective2) !== hasRichContent(report.howObjective2Met);
    const obj3Mismatch = hasRichContent(report.objective3) !== hasRichContent(report.howObjective3Met);
    return wrapSection(
      <>
        <div className={subCardClass('sec02-desc')} data-subsection="sec02-desc">
          <div className="card-header">
            <div>
              <h2 className="card-title">Section 02: Description & Focus Areas</h2>
              <p className="card-subtitle">
                Format with bold, lists, colors &amp; headings, or paste formatted text directly from Word, Google Docs, or ChatGPT. Sinhala, Tamil, RTL &amp; emoji supported.
              </p>
            </div>
          </div>
          <div className="field">
            <div className="field-label-row">
              <label>
                Project Description <span className="req-star">*</span>
              </label>
              <WordCount text={report.projectDescription} />
            </div>
            <RichTextEditor
              readOnly={isLocked}
              value={report.projectDescription}
              onChange={(val) => setField('projectDescription', val)}
              minHeight={130}
              placeholder="Describe the project, context, and key activities — or paste formatted text directly..."
            />
          </div>
          <div className="field">
            <div className="field-label-row">
              <label>
                1. Focus Area 1 <span className="req-star">*</span>
              </label>
              <WordCount text={report.focusArea1} />
            </div>
            <RichTextEditor
              readOnly={isLocked}
              value={report.focusArea1}
              onChange={(val) => setField('focusArea1', val)}
              minHeight={72}
              compact
            />
          </div>
          <div className="field">
            <div className="field-label-row">
              <label>2. Focus Area 2 (Optional)</label>
              <WordCount text={report.focusArea2} />
            </div>
            <RichTextEditor
              readOnly={isLocked}
              value={report.focusArea2}
              onChange={(val) => setField('focusArea2', val)}
              minHeight={72}
              compact
            />
          </div>
          <div className="field">
            <div className="field-label-row">
              <label>3. Focus Area 3 (Optional)</label>
              <WordCount text={report.focusArea3} />
            </div>
            <RichTextEditor
              readOnly={isLocked}
              value={report.focusArea3}
              onChange={(val) => setField('focusArea3', val)}
              minHeight={72}
              compact
            />
          </div>
          <div className="field">
            <div className="field-label-row">
              <label>
                Overall Goals and Takeaways <span className="req-star">*</span>
              </label>
              <WordCount text={report.overallGoalsAndTakeaways} />
            </div>
            <RichTextEditor
              readOnly={isLocked}
              value={report.overallGoalsAndTakeaways}
              onChange={(val) => setField('overallGoalsAndTakeaways', val)}
              minHeight={96}
            />
          </div>
        </div>

        <div className={subCardClass('sec02-obj')} data-subsection="sec02-obj">
          <div className="card-header">
            <h2 className="card-title">Project Objectives & How They Were Met</h2>
          </div>
          {[
            { idx: 1, objKey: 'objective1' as const, metKey: 'howObjective1Met' as const, req: true, mismatch: false },
            { idx: 2, objKey: 'objective2' as const, metKey: 'howObjective2Met' as const, req: false, mismatch: obj2Mismatch },
            { idx: 3, objKey: 'objective3' as const, metKey: 'howObjective3Met' as const, req: false, mismatch: obj3Mismatch },
          ].map(({ idx, objKey, metKey, req, mismatch }) => (
            <div className="field-grid" key={idx} style={{ marginBottom: 14 }}>
              <div className="field">
                <label>
                  Objective {idx} {req && <span className="req-star">*</span>}
                </label>
                <RichTextEditor
                  readOnly={isLocked}
                  className={mismatch && !hasRichContent(report[objKey]) ? 'field-issue-warn' : ''}
                  minHeight={84}
                  compact
                  value={report[objKey]}
                  onChange={(val) => setField(objKey, val)}
                  placeholder={idx === 1 ? 'Ex – Enhance Fellowship among club members' : ''}
                />
                {mismatch && !hasRichContent(report[objKey]) && (
                  <span className="field-inline-warn">Fill Objective {idx} to match "How Objective {idx} was met".</span>
                )}
              </div>
              <div className="field">
                <label>
                  How Objective {idx} was met {req && <span className="req-star">*</span>}
                </label>
                <RichTextEditor
                  readOnly={isLocked}
                  className={mismatch && !hasRichContent(report[metKey]) ? 'field-issue-warn' : ''}
                  minHeight={84}
                  compact
                  value={report[metKey]}
                  onChange={(val) => setField(metKey, val)}
                  placeholder={idx === 1 ? 'Ex – Conducting interactive ice-breaker sessions' : ''}
                />
                {mismatch && !hasRichContent(report[metKey]) && (
                  <span className="field-inline-warn">Explain how Objective {idx} was met.</span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className={subCardClass('sec02-sdg')} data-subsection="sec02-sdg">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Sustainable Development Goals <span className="req-star">*</span>
              </h2>
              <p className="card-subtitle">
                {totals.sdgsMetCount} of 17 selected. Search below or auto-map exact UN SDG sub-goals &amp; Rotary Focus Areas with justifications.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ai-copilot"
              disabled={autoMapLoading || isLocked || !metadata}
              onClick={() => void runSdgAndRotaryAutoMap()}
              title="Analyze your project description & objectives to recommend exact official SDG sub-goals & Rotary Focus Areas"
            >
              <Sparkles size={13.5} className={autoMapLoading ? 'anim-spin' : ''} />
              <TextMorph text={autoMapLoading ? 'Analyzing...' : 'Auto-Map SDGs & Rotary'} />
            </button>
          </div>
          {autoMapError && (
            <div className="sdg-automap-error">
              <AlertTriangle size={13.5} />
              <span>{autoMapError}</span>
            </div>
          )}
          {autoMapResult && (
            <div
              ref={autoMapGlow.ref}
              className="sdg-automap-panel"
              onPointerEnter={autoMapGlow.onPointerEnter}
              onPointerMove={autoMapGlow.onPointerMove}
              onPointerLeave={autoMapGlow.onPointerLeave}
            >
              <div className="sdg-automap-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Sparkles size={14} style={{ color: '#8b5cf6' }} />
                  <strong>
                    Recommended UN SDGs &amp; Rotary Focus Areas
                  </strong>
                  <span className="sdg-automap-badge">
                    {autoMapResult.source === 'groq' ? 'Groq AI' : 'Smart Match'}
                  </span>
                </div>
                <button
                  type="button"
                  className="pane-icon-btn"
                  onClick={() => setAutoMapResult(null)}
                  title="Dismiss recommendations"
                >
                  <X size={13.5} />
                </button>
              </div>
              <p className="sdg-automap-summary">{autoMapResult.summaryNote}</p>

              {autoMapResult.sdgs.length > 0 && (
                <div className="sdg-automap-list">
                  <div className="sdg-automap-sublabel">UN Sustainable Development Goals</div>
                  {autoMapResult.sdgs.map((s, idx) => (
                    <label
                      key={s.sdgNumber}
                      className="sdg-automap-item stagger-item"
                      style={{ '--stagger-i': idx } as React.CSSProperties}
                    >
                      <RingCheckbox
                        checked={Boolean(checkedSdgs[s.sdgNumber])}
                        ariaLabel={`Select ${s.sdgLabel}`}
                        onChange={(checked) =>
                          setCheckedSdgs((prev) => ({ ...prev, [s.sdgNumber]: checked }))
                        }
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="sdg-automap-item-title">
                          <strong>{s.sdgLabel}: {s.mainGoal}</strong>
                          <span className={`sdg-conf-pill ${s.confidence}`}>{s.confidence}</span>
                        </div>
                        <div className="sdg-automap-subgoal">{s.subGoalValue}</div>
                        <div className="sdg-automap-reason">{s.reason}</div>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {autoMapResult.rotaryFocusAreas.length > 0 && (
                <div className="sdg-automap-list" style={{ marginTop: 10 }}>
                  <div className="sdg-automap-sublabel">Rotary Areas of Focus (Top {autoMapResult.rotaryFocusAreas.length})</div>
                  {autoMapResult.rotaryFocusAreas.map((r, idx) => (
                    <label
                      key={r.value}
                      className="sdg-automap-item stagger-item"
                      style={{ '--stagger-i': idx + autoMapResult.sdgs.length } as React.CSSProperties}
                    >
                      <RingCheckbox
                        checked={Boolean(checkedRotary[r.value])}
                        ariaLabel={`Select ${r.value}`}
                        onChange={(checked) =>
                          setCheckedRotary((prev) => ({ ...prev, [r.value]: checked }))
                        }
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="sdg-automap-item-title">
                          <strong>{r.value}</strong>
                        </div>
                        <div className="sdg-automap-reason">{r.reason}</div>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              <div className="sdg-automap-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={(e) => applyAutoMappedSelections(e.currentTarget)}
                  disabled={
                    Object.values(checkedSdgs).every((v) => !v) &&
                    Object.values(checkedRotary).every((v) => !v)
                  }
                >
                  <Check size={13.5} />
                  <span>Apply Selected to Section 02</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setAutoMapResult(null)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          <div className="sdg-filter-bar">
            <IconToSearchBar
              value={sdgQuery}
              onChange={setSdgQuery}
              placeholder="Search SDGs (e.g. Climate, 13)..."
              ariaLabel="Search Sustainable Development Goals"
              expandedWidth={268}
              align="left"
            />
            <button
              type="button"
              className={`btn btn-sm${sdgSelectedOnly ? ' btn-primary' : ''}`}
              onClick={() => setSdgSelectedOnly((v) => !v)}
            >
              Selected ({totals.sdgsMetCount})
            </button>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Sustainable Development Goals">
          <table className="data-table mobile-cards sdg-mobile-cards" style={{ minWidth: 500 }}>
            <thead>
              <tr>
                <th style={{ width: 76 }}>SDG</th>
                <th style={{ width: 185 }}>Main Goal</th>
                <th>Sub-Goal (Template Dropdown)</th>
              </tr>
            </thead>
            <tbody>
              {(metadata?.sdgs ?? [])
                .filter((sdg) => {
                  if (sdgSelectedOnly && !report.sdgSelections[sdg.number]) return false;
                  const q = sdgQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    sdg.label.toLowerCase().includes(q) ||
                    String(sdg.number) === q ||
                    sdg.mainGoal.toLowerCase().includes(q) ||
                    (report.sdgSelections[sdg.number] || '').toLowerCase().includes(q)
                  );
                })
                .map((sdg) => (
                <tr key={sdg.number} className={report.sdgSelections[sdg.number] ? 'sdg-row-selected' : ''}>
                  <td data-label="SDG" style={{ fontWeight: 600 }}>{sdg.label}</td>
                  <td data-label="Main Goal">{sdg.mainGoal}</td>
                  <td data-label="Sub-Goal">
                    <select
                      className="select"
                      value={report.sdgSelections[sdg.number] || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          sdgSelections: { ...prev.sdgSelections, [sdg.number]: val },
                        }));
                      }}
                    >
                      <option value="">— Not applicable —</option>
                      {report.sdgSelections[sdg.number] &&
                        !sdg.options.some((o) => o.value === report.sdgSelections[sdg.number]) && (
                          <option value={report.sdgSelections[sdg.number]}>
                            {report.sdgSelections[sdg.number]}
                          </option>
                        )}
                      {sdg.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.displayText}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        <div className={subCardClass('sec02-rotary')} data-subsection="sec02-rotary">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Rotary Focus Areas <span className="req-star">*</span> & Other Goals
              </h2>
              <p className="card-subtitle">
                Tip: Copy + Paste Section 2 into ChatGPT to identify the relevant Rotary Focus Areas (hint is hidden on export).
              </p>
            </div>
          </div>
          <div className="field-grid cols-3" style={{ marginBottom: 14 }}>
            {[0, 1, 2].map((idx) => (
              <div className="field" key={idx}>
                <label>
                  Rotary Focus Area {idx + 1} {idx === 0 && <span className="req-star">*</span>}
                </label>
                <select
                  className="select"
                  value={report.rotaryFocusAreas[idx]}
                  onChange={(e) => {
                    const val = e.target.value;
                    onChange((prev) => {
                      const next: [string, string, string] = [...prev.rotaryFocusAreas] as [string, string, string];
                      next[idx] = val;
                      return { ...prev, rotaryFocusAreas: next };
                    });
                  }}
                >
                  <option value="">Choose an item...</option>
                  {report.rotaryFocusAreas[idx] &&
                    !(metadata?.rotaryFocusAreas ?? []).some((o) => o.value === report.rotaryFocusAreas[idx]) && (
                      <option value={report.rotaryFocusAreas[idx]}>
                        {report.rotaryFocusAreas[idx]}
                      </option>
                    )}
                  {(metadata?.rotaryFocusAreas ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.displayText}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="field">
            <label>Other Goals (Optional)</label>
            <RichTextEditor
              readOnly={isLocked}
              minHeight={84}
              value={report.otherGoals}
              onChange={(val) => setField('otherGoals', val)}
              placeholder="Any additional district or club goals..."
            />
          </div>
        </div>
      </>,
      { withIssues: true }
    );
  }

  if (section === 'sec03') {
    const memberByName = new Map(
      directory.members.map((m) => [m.name.toLowerCase(), m])
    );

    const quickAddCommitteeMember = (name: string, defaultRole: string) => {
      onChange((prev) => {
        const emptyIdx = prev.committee.findIndex((c) => !c.name.trim() && !c.role.trim());
        if (emptyIdx >= 0) {
          return {
            ...prev,
            committee: prev.committee.map((c, i) =>
              i === emptyIdx ? { ...c, name, role: defaultRole } : c
            ),
          };
        }
        return {
          ...prev,
          committee: [...prev.committee, { id: uid('c'), name, role: defaultRole, volunteerHours: '' }],
        };
      });
    };

    const quickAddRotaractClub = (clubName: string) => {
      onChange((prev) => {
        if (prev.rotaractAttendance.some((r) => r.clubName.toLowerCase() === clubName.toLowerCase())) {
          return prev;
        }
        const emptyIdx = prev.rotaractAttendance.findIndex((r) => !r.clubName.trim());
        if (emptyIdx >= 0) {
          return {
            ...prev,
            rotaractAttendance: prev.rotaractAttendance.map((r, i) =>
              i === emptyIdx ? { ...r, clubName } : r
            ),
          };
        }
        return {
          ...prev,
          rotaractAttendance: [...prev.rotaractAttendance, { id: uid('ra'), clubName, count: '' }],
        };
      });
    };

    const nameCounts = new Map<string, number>();
    for (const cm of report.committee) {
      const k = cm.name.trim().toLowerCase();
      if (k) nameCounts.set(k, (nameCounts.get(k) ?? 0) + 1);
    }

    return wrapSection(
      <>
        <datalist id="dir-members-list">
          {directory.members.map((m) => (
            <option key={m.id} value={m.name}>{m.defaultRole ? `${m.name} (${m.defaultRole})` : m.name}</option>
          ))}
        </datalist>
        <datalist id="dir-clubs-att-list">
          {directory.rotaractClubs.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>

        <div className={subCardClass('sec03-chairs')} data-subsection="sec03-chairs">
          <div className="card-header">
            <h2 className="card-title">Project Chairs</h2>
            <button type="button" className="btn btn-sm" onClick={onOpenDirectory}>
              <Users size={13} /> Club Directory ({directory.members.length})
            </button>
          </div>
          <div className="field-grid cols-3">
            {[0, 1, 2].map((idx) => (
              <div className="field" key={idx}>
                <label>
                  Project Chair 0{idx + 1} {idx === 0 && <span className="req-star">*</span>}
                </label>
                <input
                  className="input"
                  list="dir-members-list"
                  value={report.chairs[idx]}
                  onChange={(e) => {
                    const val = e.target.value;
                    onChange((prev) => {
                      const next: [string, string, string] = [...prev.chairs] as [string, string, string];
                      next[idx] = val;
                      return { ...prev, chairs: next };
                    });
                  }}
                  placeholder={idx === 0 ? 'Lead Project Chair' : 'Optional co-chair'}
                />
              </div>
            ))}
          </div>
        </div>

        <div className={subCardClass('sec03-committee')} data-subsection="sec03-committee">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Project Committee <span className="req-star">*</span>
              </h2>
              <p className="card-subtitle">Rows expand automatically in the DOCX with repeated headers.</p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onOpenBulkImport && (
                <button
                  type="button"
                  data-tour="btn-bulk-paste"
                  className="btn btn-sm"
                  onClick={() => onOpenBulkImport('committee')}
                  title="Copy-paste rows from Excel, Google Sheets, or Google Forms"
                >
                  <FileSpreadsheet size={13.5} style={{ color: 'var(--success)' }} /> Paste Excel / Sheets
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    committee: [...prev.committee, { id: uid('c'), name: '', role: '', volunteerHours: '' }],
                  }))
                }
              >
                <Plus size={14} /> Add Member
              </button>
            </div>
          </div>

          {directory.members.length > 0 && (
            <div className="dir-chips" style={{ marginBottom: 10 }}>
              <span className="dir-chips-label">Quick add:</span>
              {directory.members.slice(0, 10).map((dm) => (
                <button
                  key={dm.id}
                  type="button"
                  className="dir-chip"
                  onClick={() => quickAddCommitteeMember(dm.name, dm.defaultRole)}
                  title={dm.defaultRole ? `Add ${dm.name} as ${dm.defaultRole}` : `Add ${dm.name}`}
                >
                  + {dm.name}
                </button>
              ))}
            </div>
          )}

          <div className="table-scroll" tabIndex={0} role="region" aria-label="Project Committee">
          <table className="data-table mobile-cards" style={{ minWidth: 460 }}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Job Role</th>
                <th style={{ width: 130 }}>Volunteer Hours</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {report.committee.map((m, idx) => {
                const nm = m.name.trim();
                const isDup = nm.length > 0 && (nameCounts.get(nm.toLowerCase()) ?? 0) > 1;
                const missingRole = nm.length > 0 && !m.role.trim();
                const badHours = nm.length > 0 && parseNumericValue(m.volunteerHours) <= 0;
                return (
                <tr key={m.id} className={isDup || missingRole || badHours ? 'row-issue-warn' : ''}>
                  <td data-label="Member Name">
                    <input
                      className={`input${isDup ? ' field-issue-warn' : ''}`}
                      list="dir-members-list"
                      title={isDup ? `Duplicate member name: "${nm}"` : undefined}
                      placeholder="Member name"
                      value={m.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        const matched = memberByName.get(val.trim().toLowerCase());
                        onChange((prev) => ({
                          ...prev,
                          committee: prev.committee.map((x, i) =>
                            i === idx
                              ? { ...x, name: val, role: !x.role.trim() && matched?.defaultRole ? matched.defaultRole : x.role }
                              : x
                          ),
                        }));
                      }}
                    />
                    {isDup && <span className="field-inline-warn">Duplicate name</span>}
                  </td>
                  <td data-label="Job Role">
                    <input
                      className={`input${missingRole ? ' field-issue-warn' : ''}`}
                      placeholder="Role (e.g. Logistics)"
                      value={m.role}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          committee: prev.committee.map((x, i) => (i === idx ? { ...x, role: val } : x)),
                        }));
                      }}
                    />
                    {missingRole && <span className="field-inline-warn">Missing role</span>}
                  </td>
                  <td data-label="Volunteer Hours">
                    <input
                      className={`input${badHours ? ' field-issue-warn' : ''}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.5"
                      placeholder="0"
                      value={m.volunteerHours}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          committee: prev.committee.map((x, i) => (i === idx ? { ...x, volunteerHours: val } : x)),
                        }));
                      }}
                    />
                    {badHours && <span className="field-inline-warn">0 / blank hrs</span>}
                  </td>
                  <td className="mobile-card-action">
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      title="Remove row"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          committee: prev.committee.length > 1 ? prev.committee.filter((_, i) => i !== idx) : prev.committee,
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <div className="summary-strip">
            <div className="stat-chip">
              <span className="stat-chip-label">Committee Count</span>
              <span className="stat-chip-val">{report.committee.filter((m) => m.name.trim()).length}</span>
            </div>
            <div className="stat-chip">
              <span className="stat-chip-label">Total Volunteer Hours</span>
              <span className="stat-chip-val">{totals.totalVolunteerHours}</span>
            </div>
          </div>
        </div>

        <div className={subCardClass('sec03-rotaract')} data-subsection="sec03-rotaract">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Project Attendance <span className="req-star">*</span>
              </h2>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <div style={{ minWidth: 0 }}>
              <strong>Rotaract Clubs</strong>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                List down all the Rotaract clubs that attended and number of participants for each club.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onOpenBulkImport && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenBulkImport('rotaractAttendance')}
                  title="Paste Rotaract club attendance counts from Excel or Google Sheets"
                >
                  <FileSpreadsheet size={13.5} style={{ color: 'var(--success)' }} /> Paste Excel / Sheets
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    rotaractAttendance: [...prev.rotaractAttendance, { id: uid('ra'), clubName: '', count: '' }],
                  }))
                }
              >
                <Plus size={14} /> Add Club
              </button>
            </div>
          </div>
          {directory.rotaractClubs.length > 0 && (
            <div className="dir-chips" style={{ marginBottom: 8 }}>
              <span className="dir-chips-label">Saved clubs:</span>
              {directory.rotaractClubs.slice(0, 8).map((cn) => (
                <button
                  key={cn}
                  type="button"
                  className="dir-chip"
                  onClick={() => quickAddRotaractClub(cn)}
                >
                  + {cn}
                </button>
              ))}
            </div>
          )}
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Rotaract Club Attendance" style={{ marginBottom: 16 }}>
          <table className="data-table mobile-cards" style={{ minWidth: 340 }}>
            <thead>
              <tr>
                <th>Rotaract Club Name</th>
                <th style={{ width: 140 }}>No. of Attendance</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {report.rotaractAttendance.map((r, idx) => {
                const missingCount = Boolean(r.clubName.trim() && !r.count.trim());
                return (
                <tr key={r.id} className={missingCount ? 'row-issue-warn' : ''}>
                  <td data-label="Rotaract Club">
                    <input
                      className="input"
                      list="dir-clubs-att-list"
                      placeholder="Club name"
                      value={r.clubName}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          rotaractAttendance: prev.rotaractAttendance.map((x, i) =>
                            i === idx ? { ...x, clubName: val } : x
                          ),
                        }));
                      }}
                    />
                  </td>
                  <td data-label="Attendance Count">
                    <input
                      className={`input${missingCount ? ' field-issue-warn' : ''}`}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      placeholder="0"
                      value={r.count}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          rotaractAttendance: prev.rotaractAttendance.map((x, i) =>
                            i === idx ? { ...x, count: val } : x
                          ),
                        }));
                      }}
                    />
                    {missingCount && <span className="field-inline-warn">Enter count</span>}
                  </td>
                  <td className="mobile-card-action">
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          rotaractAttendance:
                            prev.rotaractAttendance.length > 1
                              ? prev.rotaractAttendance.filter((_, i) => i !== idx)
                              : prev.rotaractAttendance,
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>

          <div className="field" data-subsection="sec03-other" style={{ maxWidth: 260, marginBottom: 16 }}>
            <label>District Steering Committee Attendance</label>
            <input
              className="input"
              type="number"
              inputMode="numeric"
              min="0"
              value={report.dscAttendance}
              onChange={(e) => setField('dscAttendance', e.target.value)}
              placeholder="0"
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <strong>Other Project Attendance (Rotary / Interact / Corporate / Other)</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onOpenBulkImport && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenBulkImport('otherAttendance')}
                  title="Paste other attendance rows from Excel or Google Sheets"
                >
                  <FileSpreadsheet size={13.5} style={{ color: 'var(--success)' }} /> Paste Excel / Sheets
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    otherAttendance: [...prev.otherAttendance, { id: uid('oa'), clubName: '', count: '' }],
                  }))
                }
              >
                <Plus size={14} /> Add Group
              </button>
            </div>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Other Project Attendance">
          <table className="data-table mobile-cards" style={{ minWidth: 340 }}>
            <thead>
              <tr>
                <th>Other Club / Organization</th>
                <th style={{ width: 140 }}>No. of Attendance</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {report.otherAttendance.map((r, idx) => (
                <tr key={r.id}>
                  <td data-label="Organization / Group">
                    <input
                      className="input"
                      placeholder="Organization or group"
                      value={r.clubName}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          otherAttendance: prev.otherAttendance.map((x, i) =>
                            i === idx ? { ...x, clubName: val } : x
                          ),
                        }));
                      }}
                    />
                  </td>
                  <td data-label="Attendance Count">
                    <input
                      className="input"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      placeholder="0"
                      value={r.count}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          otherAttendance: prev.otherAttendance.map((x, i) =>
                            i === idx ? { ...x, count: val } : x
                          ),
                        }));
                      }}
                    />
                  </td>
                  <td className="mobile-card-action">
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          otherAttendance:
                            prev.otherAttendance.length > 1
                              ? prev.otherAttendance.filter((_, i) => i !== idx)
                              : prev.otherAttendance,
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="summary-strip">
            <div className="stat-chip">
              <span className="stat-chip-label">Rotaract</span>
              <span className="stat-chip-val">{totals.rotaractParticipants}</span>
            </div>
            <div className="stat-chip">
              <span className="stat-chip-label">DSC</span>
              <span className="stat-chip-val">{totals.dscParticipants}</span>
            </div>
            <div className="stat-chip">
              <span className="stat-chip-label">Other</span>
              <span className="stat-chip-val">{totals.otherParticipants}</span>
            </div>
            <div className="stat-chip">
              <span className="stat-chip-label">Total Participants</span>
              <span className="stat-chip-val">{totals.totalParticipants}</span>
            </div>
          </div>
        </div>
      </>,
      { withIssues: true }
    );
  }

  if (section === 'sec04') {
    const fmt = (n: number) =>
      `${report.currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    return wrapSection(
      <div className={subCardClass('sec04-incomes')} data-subsection="sec04-incomes">
          <div className="card-header">
            <div>
              <h2 className="card-title">Section 04: Finance</h2>
              <p className="card-subtitle">Please attach receipts on e-mail when submitting.</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Currency:</span>
              <select
                className="select"
                style={{ width: 96 }}
                value={report.currency}
                onChange={(e) => setField('currency', e.target.value as CurrencyCode)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <strong>
              Incomes <span className="req-star">*</span>
            </strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onOpenBulkImport && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenBulkImport('incomes')}
                  title="Paste treasurer income rows from Excel or Google Sheets"
                >
                  <FileSpreadsheet size={13.5} style={{ color: 'var(--success)' }} /> Paste Excel / Sheets
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    incomes: [...prev.incomes, { id: uid('inc'), what: '', date: '', amount: '' }],
                  }))
                }
              >
                <Plus size={14} /> Add Income
              </button>
            </div>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Incomes" style={{ marginBottom: 20 }}>
          <table className="data-table mobile-cards" style={{ minWidth: 500 }}>
            <thead>
              <tr>
                <th>What?</th>
                <th style={{ width: 146 }}>Received Date</th>
                <th style={{ width: 140 }}>Amount ({report.currency})</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {report.incomes.map((row, idx) => {
                const missWhat = Boolean(!row.what.trim() && row.amount.trim());
                const missAmt = Boolean(row.what.trim() && !row.amount.trim());
                return (
                <tr key={row.id} className={missWhat || missAmt ? 'row-issue-warn' : ''}>
                  <td data-label="Income Description">
                    <input
                      className={`input${missWhat ? ' field-issue-warn' : ''}`}
                      placeholder="Source / item"
                      value={row.what}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          incomes: prev.incomes.map((x, i) => (i === idx ? { ...x, what: val } : x)),
                        }));
                      }}
                    />
                    {missWhat && <span className="field-inline-warn">Missing description</span>}
                  </td>
                  <td data-label="Received Date">
                    <input
                      type="date"
                      className="input"
                      value={row.date}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          incomes: prev.incomes.map((x, i) => (i === idx ? { ...x, date: val } : x)),
                        }));
                      }}
                    />
                  </td>
                  <td data-label={`Amount (${report.currency})`}>
                    <input
                      className={`input${missAmt ? ' field-issue-warn' : ''}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      placeholder="0.00"
                      value={row.amount}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          incomes: prev.incomes.map((x, i) => (i === idx ? { ...x, amount: val } : x)),
                        }));
                      }}
                    />
                    {missAmt && <span className="field-inline-warn">Missing amount</span>}
                  </td>
                  <td className="mobile-card-action">
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          incomes: prev.incomes.length > 1 ? prev.incomes.filter((_, i) => i !== idx) : prev.incomes,
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>

          <div
            data-subsection="sec04-expenses"
            className={highlightedSubSection === 'sec04-expenses' ? 'card-highlight-flash' : ''}
            style={{ borderRadius: 8, padding: highlightedSubSection === 'sec04-expenses' ? 6 : 0 }}
          >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <strong>
              Expenses <span className="req-star">*</span>
            </strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onOpenBulkImport && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenBulkImport('expenses')}
                  title="Paste treasurer expense rows from Excel or Google Sheets"
                >
                  <FileSpreadsheet size={13.5} style={{ color: 'var(--success)' }} /> Paste Excel / Sheets
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    expenses: [...prev.expenses, { id: uid('exp'), what: '', date: '', amount: '' }],
                  }))
                }
              >
                <Plus size={14} /> Add Expense
              </button>
            </div>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Expenses">
          <table className="data-table mobile-cards" style={{ minWidth: 500 }}>
            <thead>
              <tr>
                <th>What?</th>
                <th style={{ width: 146 }}>Paid Date</th>
                <th style={{ width: 140 }}>Amount ({report.currency})</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {report.expenses.map((row, idx) => {
                const missWhat = Boolean(!row.what.trim() && row.amount.trim());
                const missAmt = Boolean(row.what.trim() && !row.amount.trim());
                return (
                <tr key={row.id} className={missWhat || missAmt ? 'row-issue-warn' : ''}>
                  <td data-label="Expense Description">
                    <input
                      className={`input${missWhat ? ' field-issue-warn' : ''}`}
                      placeholder="Expense item"
                      value={row.what}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          expenses: prev.expenses.map((x, i) => (i === idx ? { ...x, what: val } : x)),
                        }));
                      }}
                    />
                    {missWhat && <span className="field-inline-warn">Missing description</span>}
                  </td>
                  <td data-label="Paid Date">
                    <input
                      type="date"
                      className="input"
                      value={row.date}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          expenses: prev.expenses.map((x, i) => (i === idx ? { ...x, date: val } : x)),
                        }));
                      }}
                    />
                  </td>
                  <td data-label={`Amount (${report.currency})`}>
                    <input
                      className={`input${missAmt ? ' field-issue-warn' : ''}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      placeholder="0.00"
                      value={row.amount}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          expenses: prev.expenses.map((x, i) => (i === idx ? { ...x, amount: val } : x)),
                        }));
                      }}
                    />
                    {missAmt && <span className="field-inline-warn">Missing amount</span>}
                  </td>
                  <td className="mobile-card-action">
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          expenses: prev.expenses.length > 1 ? prev.expenses.filter((_, i) => i !== idx) : prev.expenses,
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          </div>

          <div className="summary-strip">
            <div className="stat-chip">
              <span className="stat-chip-label">Total Income</span>
              <span className="stat-chip-val">{fmt(totals.totalIncome)}</span>
            </div>
            <div className="stat-chip">
              <span className="stat-chip-label">Total Expenses</span>
              <span className="stat-chip-val">{fmt(totals.totalExpense)}</span>
            </div>
            <div className="stat-chip">
              <span className="stat-chip-label">Net Balance</span>
              <span
                className="stat-chip-val"
                style={{ color: totals.netBalance >= 0 ? 'var(--success)' : 'var(--danger)' }}
              >
                {fmt(totals.netBalance)}
              </span>
            </div>
          </div>
        </div>,
      { withIssues: true }
    );
  }

  if (section === 'sec05') {
    return wrapSection(
      <>
        <div className={subCardClass('sec05-plan')} data-subsection="sec05-plan">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Section 05: Project Planning <span className="req-star">*</span>
              </h2>
              <p className="card-subtitle">Detailed plan about how the project was executed.</p>
            </div>
            <WordCount text={report.projectPlanning} />
          </div>
          <RichTextEditor
            readOnly={isLocked}
            minHeight={148}
            value={report.projectPlanning}
            onChange={(val) => setField('projectPlanning', val)}
            placeholder="Outline planning meetings, task assignments, logistics, and execution timeline..."
          />
        </div>

        <div className={subCardClass('sec05-timeline')} data-subsection="sec05-timeline">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Public Relations Plan & Content Timeline <span className="req-star">*</span>
              </h2>
              <p className="card-subtitle">Example only – Explain in detail for each point (helper text is removed on export).</p>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                onChange((prev) => ({ ...prev, prPlanTimeline: [...prev.prPlanTimeline, ''] }))
              }
            >
              <Plus size={14} /> Add Point
            </button>
          </div>
          {report.prPlanTimeline.map((item, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
              <span style={{ width: 22, fontWeight: 600, color: 'var(--text-muted)' }}>{idx + 1}.</span>
              <input
                className="input"
                value={item}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange((prev) => ({
                    ...prev,
                    prPlanTimeline: prev.prPlanTimeline.map((x, i) => (i === idx ? val : x)),
                  }));
                }}
              />
              <button
                type="button"
                className="btn btn-icon btn-danger"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    prPlanTimeline:
                      prev.prPlanTimeline.length > 1
                        ? prev.prPlanTimeline.filter((_, i) => i !== idx)
                        : prev.prPlanTimeline,
                  }))
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className={subCardClass('sec05-links')} data-subsection="sec05-links">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Public Relations Links <span className="req-star">*</span>
              </h2>
              <p className="card-subtitle">Each row keeps real Word dropdowns for Phase and Paid status.</p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onOpenBulkImport && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenBulkImport('prLinks')}
                  title="Paste PR links, phase, and paid status from Excel or Google Sheets"
                >
                  <FileSpreadsheet size={13.5} style={{ color: 'var(--success)' }} /> Paste Excel / Sheets
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    prLinks: [...prev.prLinks, { id: uid('pr'), url: '', phase: '', paid: '' }],
                  }))
                }
              >
                <Plus size={14} /> Add Link
              </button>
            </div>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Public Relations Links">
          <table className="data-table mobile-cards" style={{ minWidth: 540 }}>
            <thead>
              <tr>
                <th>URL (Instagram / TikTok / Facebook etc.)</th>
                <th style={{ width: 165 }}>Pre / During / Post</th>
                <th style={{ width: 110 }}>PR Paid</th>
                <th style={{ width: 42 }} />
              </tr>
            </thead>
            <tbody>
              {report.prLinks.map((row, idx) => {
                const u = row.url.trim();
                const badProto = u.length > 0 && !/^https?:\/\//i.test(u);
                const missPhase = u.length > 0 && !row.phase.trim();
                const missPaid = u.length > 0 && !row.paid.trim();
                return (
                <tr key={row.id} className={badProto || missPhase || missPaid ? 'row-issue-warn' : ''}>
                  <td data-label="PR Link URL">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="url"
                        inputMode="url"
                        className={`input${badProto ? ' field-issue-warn' : ''}`}
                        placeholder="https://..."
                        value={row.url}
                        onChange={(e) => {
                          const val = e.target.value;
                          onChange((prev) => ({
                            ...prev,
                            prLinks: prev.prLinks.map((x, i) => (i === idx ? { ...x, url: val } : x)),
                          }));
                        }}
                      />
                      {detectPrPlatform(row.url) && (
                        <span className="platform-badge">{detectPrPlatform(row.url)}</span>
                      )}
                    </div>
                    {badProto && <span className="field-inline-warn">Missing https:// prefix</span>}
                  </td>
                  <td data-label="Phase (Pre / During / Post)">
                    <select
                      className={`select${missPhase ? ' field-issue-warn' : ''}`}
                      value={row.phase}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          prLinks: prev.prLinks.map((x, i) => (i === idx ? { ...x, phase: val } : x)),
                        }));
                      }}
                    >
                      <option value="">Choose...</option>
                      {row.phase &&
                        !(metadata?.prPhases ?? []).some((o) => o.value === row.phase) && (
                          <option value={row.phase}>{row.phase}</option>
                        )}
                      {(metadata?.prPhases ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.displayText}
                        </option>
                      ))}
                    </select>
                    {missPhase && <span className="field-inline-warn">Select phase</span>}
                  </td>
                  <td data-label="PR Paid">
                    <select
                      className={`select${missPaid ? ' field-issue-warn' : ''}`}
                      value={row.paid}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          prLinks: prev.prLinks.map((x, i) => (i === idx ? { ...x, paid: val } : x)),
                        }));
                      }}
                    >
                      <option value="">Choose...</option>
                      {row.paid &&
                        !(metadata?.prPaidOptions ?? []).some((o) => o.value === row.paid) && (
                          <option value={row.paid}>{row.paid}</option>
                        )}
                      {(metadata?.prPaidOptions ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.displayText}
                        </option>
                      ))}
                    </select>
                    {missPaid && <span className="field-inline-warn">Select YES/NO</span>}
                  </td>
                  <td className="mobile-card-action">
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          prLinks: prev.prLinks.length > 1 ? prev.prLinks.filter((_, i) => i !== idx) : prev.prLinks,
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      </>,
      { withIssues: true }
    );
  }

  if (section === 'sec06') {
    const savedBeneficiaries = directory.partners.filter((p) => p.kind === 'beneficiary');
    const savedPartners = directory.partners.filter((p) => p.kind === 'partner');

    const quickAddStakeholder = (field: 'beneficiaries' | 'partners', name: string) => {
      onChange((prev) => {
        const list = prev[field];
        if (list.some((x) => x.toLowerCase() === name.toLowerCase())) return prev;
        const emptyIdx = list.findIndex((x) => !x.trim());
        if (emptyIdx >= 0) {
          return { ...prev, [field]: list.map((x, i) => (i === emptyIdx ? name : x)) };
        }
        return { ...prev, [field]: [...list, name] };
      });
    };

    return wrapSection(
      <div className="field-grid stakeholders-grid">
        <datalist id="dir-beneficiaries-list">
          {savedBeneficiaries.map((b) => (
            <option key={b.id} value={b.name} />
          ))}
        </datalist>
        <datalist id="dir-partners-list">
          {savedPartners.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>

        <div className={subCardClass('sec06-beneficiaries')} data-subsection="sec06-beneficiaries">
          <div className="card-header">
            <div>
              <h2 className="card-title">Beneficiaries</h2>
              <p className="card-subtitle">Stakeholders who benefit from the project.</p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={onOpenDirectory}>
                <Users size={13} /> Directory
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onChange((prev) => ({ ...prev, beneficiaries: [...prev.beneficiaries, ''] }))}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>
          {savedBeneficiaries.length > 0 && (
            <div className="dir-chips" style={{ marginBottom: 10 }}>
              {savedBeneficiaries.slice(0, 8).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className="dir-chip"
                  onClick={() => quickAddStakeholder('beneficiaries', b.name)}
                >
                  + {b.name}
                </button>
              ))}
            </div>
          )}
          {report.beneficiaries.map((b, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <input
                className="input"
                list="dir-beneficiaries-list"
                value={b}
                placeholder="Beneficiary group or community"
                onChange={(e) => {
                  const val = e.target.value;
                  onChange((prev) => ({
                    ...prev,
                    beneficiaries: prev.beneficiaries.map((x, i) => (i === idx ? val : x)),
                  }));
                }}
              />
              <button
                type="button"
                className="btn btn-icon btn-danger"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    beneficiaries:
                      prev.beneficiaries.length > 1
                        ? prev.beneficiaries.filter((_, i) => i !== idx)
                        : prev.beneficiaries,
                  }))
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className={subCardClass('sec06-partners')} data-subsection="sec06-partners">
          <div className="card-header">
            <div>
              <h2 className="card-title">Partners</h2>
              <p className="card-subtitle">Stakeholders collaborating for project success.</p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={onOpenDirectory}>
                <Users size={13} /> Directory
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onChange((prev) => ({ ...prev, partners: [...prev.partners, ''] }))}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>
          {savedPartners.length > 0 && (
            <div className="dir-chips" style={{ marginBottom: 10 }}>
              {savedPartners.slice(0, 8).map((pt) => (
                <button
                  key={pt.id}
                  type="button"
                  className="dir-chip"
                  onClick={() => quickAddStakeholder('partners', pt.name)}
                >
                  + {pt.name}
                </button>
              ))}
            </div>
          )}
          {report.partners.map((p, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <input
                className="input"
                list="dir-partners-list"
                value={p}
                placeholder="Partner club, sponsor, or institution"
                onChange={(e) => {
                  const val = e.target.value;
                  onChange((prev) => ({
                    ...prev,
                    partners: prev.partners.map((x, i) => (i === idx ? val : x)),
                  }));
                }}
              />
              <button
                type="button"
                className="btn btn-icon btn-danger"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    partners:
                      prev.partners.length > 1 ? prev.partners.filter((_, i) => i !== idx) : prev.partners,
                  }))
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'sec07') {
    return wrapSection(
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Section 07: Outcomes & Scope</h2>
        </div>
        <div className={`field${highlightedSubSection === 'sec07-short' ? ' card-highlight-flash' : ''}`} data-subsection="sec07-short">
          <div className="field-label-row">
            <label>Project Outcomes: Short term</label>
            <WordCount text={report.shortTermOutcomes} />
          </div>
          <RichTextEditor
            readOnly={isLocked}
            minHeight={104}
            value={report.shortTermOutcomes}
            onChange={(val) => setField('shortTermOutcomes', val)}
          />
        </div>
        <div className={`field${highlightedSubSection === 'sec07-long' ? ' card-highlight-flash' : ''}`} data-subsection="sec07-long">
          <div className="field-label-row">
            <label>Project Outcomes: Long term</label>
            <WordCount text={report.longTermOutcomes} />
          </div>
          <RichTextEditor
            readOnly={isLocked}
            minHeight={104}
            value={report.longTermOutcomes}
            onChange={(val) => setField('longTermOutcomes', val)}
          />
        </div>
        <div className={`field${highlightedSubSection === 'sec07-scope' ? ' card-highlight-flash' : ''}`} data-subsection="sec07-scope">
          <div className="field-label-row">
            <label>Scope for Improvement</label>
            <WordCount text={report.scopeForImprovement} />
          </div>
          <RichTextEditor
            readOnly={isLocked}
            minHeight={104}
            value={report.scopeForImprovement}
            onChange={(val) => setField('scopeForImprovement', val)}
          />
        </div>
      </div>
    );
  }

  if (section === 'summary') {
    const autoChairs = report.chairs.filter((c) => c.trim()).join(', ') || '—';
    const autoParticipants = String(totals.totalParticipants);
    const autoHours = String(totals.totalVolunteerHours);
    const autoSdgs = totals.sdgsMetSummary || 'None selected';

    const updateSummary = (patch: Partial<ReportData['annualSummary']>) => {
      onChange((prev) => ({
        ...prev,
        annualSummary: { ...prev.annualSummary, ...patch },
      }));
    };

    return wrapSection(
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Annual Report Summary</h2>
            <p className="card-subtitle">
              What needs to be included: project chairs, total participants, total volunteer hours, SDGs met, and a short overall description paragraph (auto-filled below; template checklist is removed on export by default).
            </p>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: 13 }}>
            <RingCheckbox
              checked={report.annualSummary.keepInstructions}
              ariaLabel='Keep template "What needs to be included" instructions'
              onChange={(checked) => updateSummary({ keepInstructions: checked })}
            />
            <span>Keep template &quot;What needs to be included&quot; instructions</span>
          </label>
        </div>

        {[
          {
            label: 'Project Chairs',
            override: report.annualSummary.chairsOverride,
            autoVal: autoChairs,
            onSet: (v: string | null) => updateSummary({ chairsOverride: v }),
          },
          {
            label: 'Total Participants',
            override: report.annualSummary.totalParticipantsOverride,
            autoVal: autoParticipants,
            onSet: (v: string | null) => updateSummary({ totalParticipantsOverride: v }),
          },
          {
            label: 'Total Volunteer Hours',
            override: report.annualSummary.totalVolunteerHoursOverride,
            autoVal: autoHours,
            onSet: (v: string | null) => updateSummary({ totalVolunteerHoursOverride: v }),
          },
          {
            label: 'Sustainable Development Goals Met',
            override: report.annualSummary.sdgsMetOverride,
            autoVal: autoSdgs,
            onSet: (v: string | null) => updateSummary({ sdgsMetOverride: v }),
          },
        ].map((item) => (
          <div className="field" key={item.label}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <label>
                {item.label}{' '}
                <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 11.5 }}>
                  ({item.override !== null ? 'Overridden' : 'Auto-filled'})
                </span>
              </label>
              {item.override !== null && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => item.onSet(null)}
                >
                  <RotateCcw size={12} /> Use Auto
                </button>
              )}
            </div>
            <input
              className="input"
              value={item.override ?? item.autoVal}
              onChange={(e) => item.onSet(e.target.value)}
            />
          </div>
        ))}

        <div className="field">
          <div className="field-label-row">
            <label>Overall Description (Short Paragraph)</label>
            <WordCount text={report.annualSummary.shortDescription} />
          </div>
          <RichTextEditor
            readOnly={isLocked}
            minHeight={104}
            placeholder={
              hasRichContent(report.projectDescription)
                ? `Defaults to first 400 chars of Project Description if left blank...`
                : 'Enter a concise summary paragraph for the annual report...'
            }
            value={report.annualSummary.shortDescription}
            onChange={(val) => updateSummary({ shortDescription: val })}
          />
        </div>
      </div>
    );
  }

  return null;
};

export const FormSections = React.memo(FormSectionsInner);

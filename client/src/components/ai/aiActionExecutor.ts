import {
  type CurrencyCode,
  type DesignConfig,
  type DropdownOption,
  type ReportData,
  type TemplateMetadata,
} from '../../../../shared/types';
import type { AiActionCall } from '../../../../shared/aiTypes';
import { canonicalizeRichValue, smartPlainTextToHtml } from '../../../../shared/richText';
import {
  LOCKABLE_SECTION_LABELS,
  getActiveSectionLock,
  isFullReportLocked,
} from '../../../../shared/collab';

export type AiSectionId =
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

export interface ExecutedAiAction {
  id: string;
  tool: string;
  ok: boolean;
  label: string;
  detail: string;
  mutatedReport: boolean;
}

export interface AiActionContext {
  activeReport: ReportData;
  reports: ReportData[];
  metadata: TemplateMetadata | null;
  updateActiveReport: (updater: (prev: ReportData) => ReportData) => void;
  handleUpdateDesign: (next: DesignConfig) => void;
  handleResetDesign: () => void;
  selectSection: (secId: AiSectionId) => void;
  setAppMode: (mode: 'data' | 'design') => void;
  setFocusMode: (focus: boolean) => void;
  setTheme: (pref: 'light' | 'dark' | 'system') => void;
  switchToReport: (rep: ReportData) => Promise<void>;
  createNewReport: (initial?: Partial<ReportData>) => Promise<ReportData | null>;
  duplicateCurrentReport: () => Promise<void>;
  exportDocx: (skipAudit?: boolean) => void;
  exportPdf: () => void;
  exportJson: () => void;
  runAutoFix: () => void;
  openModal: (
    modal: 'reports' | 'import_docx' | 'directory' | 'audit' | 'shortcuts' | 'guide' | 'load_sample'
  ) => void;
}

function uid(prefix: string, idx: number): string {
  return `${prefix}_ai_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
}

function cleanNum(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/,/g, '');
  const m = s.match(/[+-]?\d+(?:\.\d+)?/);
  return m ? m[0] : '';
}

function matchOption(raw: string, options: DropdownOption[] | undefined): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!options || options.length === 0) return trimmed;
  const lower = trimmed.toLowerCase();

  for (const o of options) {
    if (o.value === trimmed || o.displayText === trimmed) return o.value;
  }
  for (const o of options) {
    if (o.value.toLowerCase() === lower || o.displayText.toLowerCase() === lower) return o.value;
  }
  const codeMatch = trimmed.match(/\b(\d{1,2}\.[a-z0-9]+)\b/i);
  if (codeMatch) {
    const escapedCode = codeMatch[1].replace('.', '\\.');
    const exactCodeRe = new RegExp(`(?:^|\\s)${escapedCode}(?:$|[:\\s\\-.])`, 'i');
    const byCode = options.find((o) => exactCodeRe.test(o.value));
    if (byCode) return byCode.value;
  }
  const partial = options.filter(
    (o) => o.value.toLowerCase().includes(lower) || lower.includes(o.value.toLowerCase())
  );
  if (partial.length === 1) return partial[0].value;
  return trimmed;
}

function normalizeNarrativeInput(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/<\/?(?:p|strong|em|u|s|ul|ol|li|h3|h4|blockquote|br|span)\b/i.test(s)) {
    return canonicalizeRichValue(s);
  }
  // If the AI produced Markdown (**bold**, - bullets, 1. lists), upgrade cleanly to semantic rich HTML
  if (/(\*\*[^*]+\*\*|^\s*[-•*]\s+|^\s*\d+[.)]\s+|^\s*#{1,4}\s+)/m.test(s)) {
    return canonicalizeRichValue(smartPlainTextToHtml(s));
  }
  return s;
}

const VALID_CURRENCIES = new Set<CurrencyCode>(['LKR', 'USD', 'AUD', 'GBP', 'EUR', 'INR']);

export async function executeAiAction(
  call: AiActionCall,
  ctx: AiActionContext
): Promise<ExecutedAiAction> {
  const args = call.arguments || {};

  try {
    switch (call.name) {
      case 'update_report_fields': {
        const fullLock = isFullReportLocked(ctx.activeReport);
        if (fullLock) {
          return {
            id: call.id,
            tool: call.name,
            ok: false,
            label: 'Skipped — Report is Approved & Locked',
            detail: `Locked by ${fullLock.lockedBy}. Unlock report first to let AI edit fields.`,
            mutatedReport: false,
          };
        }
        const touched: string[] = [];
        let sdgCount = 0;

        ctx.updateActiveReport((prev) => {
          const next: ReportData = {
            ...prev,
            sdgSelections: { ...prev.sdgSelections },
            rotaryFocusAreas: [...prev.rotaryFocusAreas] as [string, string, string],
            annualSummary: { ...prev.annualSummary },
          };

          const setPlain = (argKey: string, fieldKey: keyof ReportData, label: string) => {
            if (typeof args[argKey] === 'string') {
              (next as unknown as Record<string, unknown>)[fieldKey] = (args[argKey] as string).trim();
              touched.push(label);
            }
          };

          const setRich = (argKey: string, fieldKey: keyof ReportData, label: string) => {
            if (typeof args[argKey] === 'string') {
              (next as unknown as Record<string, unknown>)[fieldKey] = normalizeNarrativeInput(args[argKey]);
              touched.push(label);
            }
          };

          setPlain('projectName', 'projectName', 'Project Name');
          if (typeof args.projectName === 'string' && args.projectName.trim()) {
            next.title = args.projectName.trim();
          }
          if (typeof args.projectType === 'string') {
            next.projectType = matchOption(args.projectType, ctx.metadata?.projectTypes);
            touched.push('Project Type');
          }
          setPlain('clubs', 'clubs', 'Clubs');
          setPlain('projectDate', 'projectDate', 'Project Date');
          setPlain('projectInitiatedDate', 'projectInitiatedDate', 'Initiated Date');
          setPlain('venue', 'venue', 'Venue');

          if (typeof args.avenue === 'string') {
            next.avenue = matchOption(args.avenue, ctx.metadata?.avenues);
            touched.push('Avenue');
          }
          if (typeof args.secondaryAvenue === 'string') {
            next.secondaryAvenue = matchOption(args.secondaryAvenue, ctx.metadata?.secondaryAvenues);
            touched.push('Secondary Avenue');
          }
          if (typeof args.currency === 'string' && VALID_CURRENCIES.has(args.currency as CurrencyCode)) {
            next.currency = args.currency as CurrencyCode;
            touched.push('Currency');
          }

          setRich('projectDescription', 'projectDescription', 'Project Description');
          setRich('focusArea1', 'focusArea1', 'Focus Area 1');
          setRich('focusArea2', 'focusArea2', 'Focus Area 2');
          setRich('focusArea3', 'focusArea3', 'Focus Area 3');
          setRich('overallGoalsAndTakeaways', 'overallGoalsAndTakeaways', 'Goals & Takeaways');
          setRich('objective1', 'objective1', 'Objective 1');
          setRich('objective2', 'objective2', 'Objective 2');
          setRich('objective3', 'objective3', 'Objective 3');
          setRich('howObjective1Met', 'howObjective1Met', 'How Objective 1 Met');
          setRich('howObjective2Met', 'howObjective2Met', 'How Objective 2 Met');
          setRich('howObjective3Met', 'howObjective3Met', 'How Objective 3 Met');
          setRich('otherGoals', 'otherGoals', 'Other Goals');
          setRich('projectPlanning', 'projectPlanning', 'Project Planning');
          setRich('shortTermOutcomes', 'shortTermOutcomes', 'Short-Term Outcomes');
          setRich('longTermOutcomes', 'longTermOutcomes', 'Long-Term Outcomes');
          setRich('scopeForImprovement', 'scopeForImprovement', 'Scope for Improvement');

          if (typeof args.rotaryFocusArea1 === 'string') {
            next.rotaryFocusAreas[0] = matchOption(args.rotaryFocusArea1, ctx.metadata?.rotaryFocusAreas);
            touched.push('Rotary Focus 1');
          }
          if (typeof args.rotaryFocusArea2 === 'string') {
            next.rotaryFocusAreas[1] = matchOption(args.rotaryFocusArea2, ctx.metadata?.rotaryFocusAreas);
            touched.push('Rotary Focus 2');
          }
          if (typeof args.rotaryFocusArea3 === 'string') {
            next.rotaryFocusAreas[2] = matchOption(args.rotaryFocusArea3, ctx.metadata?.rotaryFocusAreas);
            touched.push('Rotary Focus 3');
          }

          if (Array.isArray(args.sdgUpdates)) {
            for (const item of args.sdgUpdates as Array<{ sdgNumber?: number; subGoal?: string }>) {
              const num = Number(item?.sdgNumber);
              if (!Number.isInteger(num) || num < 1 || num > 17) continue;
              const rawSub = String(item?.subGoal ?? '').trim();
              if (!rawSub) {
                delete next.sdgSelections[num];
              } else {
                const sdgMeta = ctx.metadata?.sdgs.find((s) => s.number === num);
                next.sdgSelections[num] = matchOption(rawSub, sdgMeta?.options);
                sdgCount++;
              }
            }
            if (args.sdgUpdates.length > 0) touched.push(`SDGs (${sdgCount || args.sdgUpdates.length})`);
          }

          if (typeof args.annualSummaryShortDescription === 'string') {
            next.annualSummary.shortDescription = normalizeNarrativeInput(args.annualSummaryShortDescription);
            touched.push('Annual Summary');
          }

          return next;
        });

        const uniqueTouched = Array.from(new Set(touched));
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: `Updated ${uniqueTouched.length} report field(s)`,
          detail: uniqueTouched.join(', ') || 'No changes',
          mutatedReport: uniqueTouched.length > 0,
        };
      }

      case 'update_committee_and_attendance': {
        const secLock = getActiveSectionLock(ctx.activeReport, 'sec03');
        if (secLock) {
          return {
            id: call.id,
            tool: call.name,
            ok: false,
            label: `Skipped — ${LOCKABLE_SECTION_LABELS.sec03} is locked`,
            detail: `Locked by ${secLock.entry.lockedBy}. Unlock section to allow AI edits.`,
            mutatedReport: false,
          };
        }
        const mode = args.mode === 'replace' ? 'replace' : 'merge';
        const parts: string[] = [];

        ctx.updateActiveReport((prev) => {
          const next: ReportData = {
            ...prev,
            chairs: [...prev.chairs] as [string, string, string],
          };

          if (typeof args.chair1 === 'string') {
            next.chairs[0] = args.chair1.trim();
            parts.push('Chair 1');
          }
          if (typeof args.chair2 === 'string') {
            next.chairs[1] = args.chair2.trim();
            parts.push('Chair 2');
          }
          if (typeof args.chair3 === 'string') {
            next.chairs[2] = args.chair3.trim();
            parts.push('Chair 3');
          }

          if (Array.isArray(args.committee) && args.committee.length > 0) {
            const incoming = (args.committee as Array<{ name?: string; role?: string; volunteerHours?: string }>)
              .filter((m) => m && String(m.name ?? '').trim())
              .map((m, idx) => ({
                id: uid('c', idx),
                name: String(m.name ?? '').trim(),
                role: String(m.role ?? '').trim(),
                volunteerHours: cleanNum(m.volunteerHours),
              }));
            if (incoming.length > 0) {
              const existing = prev.committee.filter((m) => m.name.trim() || m.role.trim() || m.volunteerHours.trim());
              next.committee = mode === 'replace' ? incoming : [...existing, ...incoming];
              parts.push(`${incoming.length} committee member(s)`);
            }
          }

          if (Array.isArray(args.rotaractAttendance) && args.rotaractAttendance.length > 0) {
            const incoming = (args.rotaractAttendance as Array<{ clubName?: string; count?: string }>)
              .filter((r) => r && String(r.clubName ?? '').trim())
              .map((r, idx) => ({
                id: uid('ra', idx),
                clubName: String(r.clubName ?? '').trim(),
                count: cleanNum(r.count),
              }));
            if (incoming.length > 0) {
              const existing = prev.rotaractAttendance.filter((r) => r.clubName.trim() && r.count.trim());
              next.rotaractAttendance = mode === 'replace' ? incoming : [...existing, ...incoming];
              parts.push(`${incoming.length} Rotaract club(s)`);
            }
          }

          if (args.dscAttendance !== undefined) {
            next.dscAttendance = cleanNum(args.dscAttendance);
            parts.push('DSC attendance');
          }

          if (Array.isArray(args.otherAttendance) && args.otherAttendance.length > 0) {
            const incoming = (args.otherAttendance as Array<{ clubName?: string; count?: string }>)
              .filter((o) => o && String(o.clubName ?? '').trim())
              .map((o, idx) => ({
                id: uid('oa', idx),
                clubName: String(o.clubName ?? '').trim(),
                count: cleanNum(o.count),
              }));
            if (incoming.length > 0) {
              const existing = prev.otherAttendance.filter((o) => o.clubName.trim() || o.count.trim());
              next.otherAttendance = mode === 'replace' ? incoming : [...existing, ...incoming];
              parts.push(`${incoming.length} other attendance row(s)`);
            }
          }

          return next;
        });

        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Updated Committee & Attendance',
          detail: parts.join(', ') || 'Updated Section 03',
          mutatedReport: parts.length > 0,
        };
      }

      case 'update_finance': {
        const secLock = getActiveSectionLock(ctx.activeReport, 'sec04');
        if (secLock) {
          return {
            id: call.id,
            tool: call.name,
            ok: false,
            label: `Skipped — ${LOCKABLE_SECTION_LABELS.sec04} is locked`,
            detail: `Locked by ${secLock.entry.lockedBy}. Unlock Finance to allow AI edits.`,
            mutatedReport: false,
          };
        }
        const mode = args.mode === 'replace' ? 'replace' : 'merge';
        const parts: string[] = [];

        ctx.updateActiveReport((prev) => {
          const next = { ...prev };
          if (typeof args.currency === 'string' && VALID_CURRENCIES.has(args.currency as CurrencyCode)) {
            next.currency = args.currency as CurrencyCode;
            parts.push(`Currency ${next.currency}`);
          }
          if (Array.isArray(args.incomes) && args.incomes.length > 0) {
            const incoming = (args.incomes as Array<{ what?: string; date?: string; amount?: string }>)
              .filter((i) => i && (String(i.what ?? '').trim() || String(i.amount ?? '').trim()))
              .map((i, idx) => ({
                id: uid('inc', idx),
                what: String(i.what ?? '').trim(),
                date: String(i.date ?? '').trim(),
                amount: cleanNum(i.amount),
              }));
            if (incoming.length > 0) {
              const existing = prev.incomes.filter((i) => i.what.trim() || i.amount.trim());
              next.incomes = mode === 'replace' ? incoming : [...existing, ...incoming];
              parts.push(`${incoming.length} income(s)`);
            }
          }
          if (Array.isArray(args.expenses) && args.expenses.length > 0) {
            const incoming = (args.expenses as Array<{ what?: string; date?: string; amount?: string }>)
              .filter((e) => e && (String(e.what ?? '').trim() || String(e.amount ?? '').trim()))
              .map((e, idx) => ({
                id: uid('exp', idx),
                what: String(e.what ?? '').trim(),
                date: String(e.date ?? '').trim(),
                amount: cleanNum(e.amount),
              }));
            if (incoming.length > 0) {
              const existing = prev.expenses.filter((e) => e.what.trim() || e.amount.trim());
              next.expenses = mode === 'replace' ? incoming : [...existing, ...incoming];
              parts.push(`${incoming.length} expense(s)`);
            }
          }
          return next;
        });

        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Updated Finance',
          detail: parts.join(', ') || 'Updated Section 04',
          mutatedReport: parts.length > 0,
        };
      }

      case 'update_pr_and_stakeholders': {
        const fullLock = isFullReportLocked(ctx.activeReport);
        if (fullLock) {
          return {
            id: call.id,
            tool: call.name,
            ok: false,
            label: 'Skipped — Report is Approved & Locked',
            detail: `Locked by ${fullLock.lockedBy}.`,
            mutatedReport: false,
          };
        }
        const mode = args.mode === 'replace' ? 'replace' : 'merge';
        const parts: string[] = [];

        ctx.updateActiveReport((prev) => {
          const next = { ...prev };
          if (Array.isArray(args.prPlanTimeline) && args.prPlanTimeline.length > 0) {
            const clean = (args.prPlanTimeline as unknown[])
              .map((x) => String(x ?? '').trim())
              .filter(Boolean);
            if (clean.length > 0) {
              next.prPlanTimeline =
                mode === 'replace' ? clean : [...prev.prPlanTimeline.filter((x) => x.trim()), ...clean];
              parts.push(`${clean.length} PR timeline step(s)`);
            }
          }
          if (Array.isArray(args.prLinks) && args.prLinks.length > 0) {
            const incoming = (args.prLinks as Array<{ url?: string; phase?: string; paid?: string }>)
              .filter((l) => l && String(l.url ?? '').trim())
              .map((l, idx) => ({
                id: uid('pr', idx),
                url: String(l.url ?? '').trim(),
                phase: matchOption(String(l.phase ?? ''), ctx.metadata?.prPhases),
                paid: matchOption(String(l.paid ?? ''), ctx.metadata?.prPaidOptions),
              }));
            if (incoming.length > 0) {
              const existing = prev.prLinks.filter((l) => l.url.trim());
              next.prLinks = mode === 'replace' ? incoming : [...existing, ...incoming];
              parts.push(`${incoming.length} PR link(s)`);
            }
          }
          if (Array.isArray(args.beneficiaries) && args.beneficiaries.length > 0) {
            const clean = (args.beneficiaries as unknown[]).map((x) => String(x ?? '').trim()).filter(Boolean);
            if (clean.length > 0) {
              const existing = prev.beneficiaries.filter((x) => x.trim());
              next.beneficiaries = mode === 'replace' ? clean : Array.from(new Set([...existing, ...clean]));
              parts.push(`${clean.length} beneficiary group(s)`);
            }
          }
          if (Array.isArray(args.partners) && args.partners.length > 0) {
            const clean = (args.partners as unknown[]).map((x) => String(x ?? '').trim()).filter(Boolean);
            if (clean.length > 0) {
              const existing = prev.partners.filter((x) => x.trim());
              next.partners = mode === 'replace' ? clean : Array.from(new Set([...existing, ...clean]));
              parts.push(`${clean.length} partner(s)`);
            }
          }
          return next;
        });

        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Updated PR & Stakeholders',
          detail: parts.join(', ') || 'Updated Sections 05–06',
          mutatedReport: parts.length > 0,
        };
      }

      case 'switch_report': {
        const targetId = typeof args.reportId === 'string' ? args.reportId.trim() : '';
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const found =
          ctx.reports.find((r) => r.id === targetId) ||
          ctx.reports.find(
            (r) =>
              query &&
              ((r.projectName || '').toLowerCase().includes(query) ||
                (r.title || '').toLowerCase().includes(query))
          );

        if (!found) {
          return {
            id: call.id,
            tool: call.name,
            ok: false,
            label: 'Report not found',
            detail: `No saved report matched "${args.query || args.reportId}".`,
            mutatedReport: false,
          };
        }

        await ctx.switchToReport(found);
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: `Switched to "${found.projectName || found.title}"`,
          detail: `Opened report (${found.photos.length} photo(s))`,
          mutatedReport: false,
        };
      }

      case 'create_new_report': {
        const init: Partial<ReportData> = {};
        if (typeof args.projectName === 'string' && args.projectName.trim()) {
          init.projectName = args.projectName.trim();
          init.title = args.projectName.trim();
        }
        if (typeof args.projectType === 'string') {
          init.projectType = matchOption(args.projectType, ctx.metadata?.projectTypes);
        }
        if (typeof args.avenue === 'string') {
          init.avenue = matchOption(args.avenue, ctx.metadata?.avenues);
        }
        if (typeof args.projectDate === 'string') init.projectDate = args.projectDate.trim();
        if (typeof args.venue === 'string') init.venue = args.venue.trim();
        if (typeof args.clubs === 'string') init.clubs = args.clubs.trim();

        const created = await ctx.createNewReport(init);
        return {
          id: call.id,
          tool: call.name,
          ok: Boolean(created),
          label: created ? `Created "${created.projectName || created.title}"` : 'Could not create report',
          detail: created ? 'Switched to new report' : 'Creation cancelled or failed',
          mutatedReport: false,
        };
      }

      case 'duplicate_current_report': {
        await ctx.duplicateCurrentReport();
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Duplicated current report',
          detail: 'Opened new copy',
          mutatedReport: false,
        };
      }

      case 'navigate_workspace': {
        const actions: string[] = [];
        if (typeof args.section === 'string') {
          ctx.selectSection(args.section as AiSectionId);
          actions.push(`Section ${args.section}`);
        }
        if (args.appMode === 'data' || args.appMode === 'design') {
          if (args.appMode === 'design') ctx.setFocusMode(false);
          ctx.setAppMode(args.appMode);
          actions.push(args.appMode === 'design' ? 'Design Mode' : 'Data Entry');
        }
        if (typeof args.focusMode === 'boolean') {
          if (args.focusMode) ctx.setAppMode('data');
          ctx.setFocusMode(args.focusMode);
          actions.push(args.focusMode ? 'Focus Mode ON' : 'Focus Mode OFF');
        }
        if (args.theme === 'light' || args.theme === 'dark' || args.theme === 'system') {
          ctx.setTheme(args.theme);
          actions.push(`Theme: ${args.theme}`);
        }
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Workspace updated',
          detail: actions.join(' · ') || 'Navigated',
          mutatedReport: false,
        };
      }

      case 'export_report': {
        const fmt = args.format;
        if (fmt === 'docx') {
          ctx.exportDocx(Boolean(args.skipAudit));
          return {
            id: call.id,
            tool: call.name,
            ok: true,
            label: 'Triggered Word (.docx) Export',
            detail: args.skipAudit ? 'Downloading DOCX directly' : 'Starting export flow',
            mutatedReport: false,
          };
        }
        if (fmt === 'pdf') {
          ctx.exportPdf();
          return {
            id: call.id,
            tool: call.name,
            ok: true,
            label: 'Opened Print / Save as PDF',
            detail: 'Browser print dialog triggered',
            mutatedReport: false,
          };
        }
        if (fmt === 'json') {
          ctx.exportJson();
          return {
            id: call.id,
            tool: call.name,
            ok: true,
            label: 'Downloaded JSON Backup',
            detail: 'Report exported as .json',
            mutatedReport: false,
          };
        }
        return {
          id: call.id,
          tool: call.name,
          ok: false,
          label: 'Unknown export format',
          detail: String(fmt),
          mutatedReport: false,
        };
      }

      case 'run_audit_and_autofix': {
        const parts: string[] = [];
        if (args.autoFix) {
          ctx.runAutoFix();
          parts.push('Applied safe URL & spacing auto-fixes');
        }
        if (args.openModal) {
          ctx.openModal('audit');
          parts.push('Opened Smart Audit dialog');
        }
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Ran Smart Pre-Submission Audit',
          detail: parts.join(' · ') || 'Audit checked',
          mutatedReport: Boolean(args.autoFix),
        };
      }

      case 'open_app_modal': {
        const modal = args.modal as
          | 'reports'
          | 'import_docx'
          | 'directory'
          | 'audit'
          | 'shortcuts'
          | 'guide'
          | 'load_sample';
        ctx.openModal(modal);
        const names: Record<string, string> = {
          reports: 'Saved Reports Manager',
          import_docx: 'Import Word (.docx) Modal',
          directory: 'Club Directory',
          audit: 'Smart Pre-Submission Audit',
          shortcuts: 'Keyboard Shortcuts',
          guide: 'Interactive Guide',
          load_sample: 'Sample Practice Report',
        };
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: `Opened ${names[modal] || modal}`,
          detail: 'Done',
          mutatedReport: false,
        };
      }

      case 'update_design_style': {
        const desLock = getActiveSectionLock(ctx.activeReport, 'design');
        if (desLock) {
          return {
            id: call.id,
            tool: call.name,
            ok: false,
            label: 'Skipped — Design Mode is locked',
            detail: `Locked by ${desLock.entry.lockedBy}.`,
            mutatedReport: false,
          };
        }
        if (args.resetToOriginal) {
          ctx.handleResetDesign();
          return {
            id: call.id,
            tool: call.name,
            ok: true,
            label: 'Reset Design to Original Template',
            detail: 'Restored official template styling',
            mutatedReport: true,
          };
        }
        const next: DesignConfig = { ...ctx.activeReport.design, enabled: true };
        const changes: string[] = [];
        if (typeof args.headerBannerTitle === 'string') {
          next.headerBannerTitle = args.headerBannerTitle.trim();
          changes.push('Banner title');
        }
        if (typeof args.headerBannerColor === 'string') {
          next.headerBannerColor = args.headerBannerColor.trim();
          changes.push('Banner color');
        }
        if (typeof args.headingColor === 'string') {
          next.headingColor = args.headingColor.trim();
          changes.push('Heading color');
        }
        if (typeof args.tableHeaderColor === 'string') {
          next.tableHeaderColor = args.tableHeaderColor.trim();
          changes.push('Table color');
        }
        if (typeof args.bodyFont === 'string') {
          next.bodyFont = args.bodyFont.trim();
          changes.push(`Font ${next.bodyFont}`);
        }
        ctx.handleUpdateDesign(next);
        return {
          id: call.id,
          tool: call.name,
          ok: true,
          label: 'Updated Document Design',
          detail: changes.join(', ') || 'Design updated',
          mutatedReport: true,
        };
      }

      default:
        return {
          id: call.id,
          tool: call.name,
          ok: false,
          label: `Unknown action: ${call.name}`,
          detail: 'Skipped',
          mutatedReport: false,
        };
    }
  } catch (err) {
    return {
      id: call.id,
      tool: call.name,
      ok: false,
      label: `Action failed (${call.name})`,
      detail: (err as Error).message,
      mutatedReport: false,
    };
  }
}

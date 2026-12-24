import {
  computeReportTotals,
  type LockableSectionKey,
  type ReportData,
  type SectionLockEntry,
} from './types.js';
import { richTextToPlainText } from './richText.js';

export const LOCKABLE_SECTION_LABELS: Record<LockableSectionKey, string> = {
  cover: 'Cover Page',
  sec01: '01 Initial',
  sec02: '02 Description',
  sec03: '03 Committee & Attendance',
  sec04: '04 Finance',
  sec05: '05 Planning & PR',
  sec06: '06 Stakeholders',
  sec07: '07 Outcomes & Scope',
  sec08: '08 Photographs',
  summary: 'Annual Report Summary',
  design: 'Design Mode',
};

export function isFullReportLocked(report: ReportData | null | undefined): SectionLockEntry | null {
  return report?.locks?.reportLocked ?? null;
}

export function getActiveSectionLock(
  report: ReportData | null | undefined,
  section: LockableSectionKey
): { entry: SectionLockEntry; scope: 'report' | 'section' } | null {
  if (!report?.locks) return null;
  if (report.locks.reportLocked) {
    return { entry: report.locks.reportLocked, scope: 'report' };
  }
  const secLock = report.locks.sections?.[section];
  if (secLock) {
    return { entry: secLock, scope: 'section' };
  }
  return null;
}

export function getLockedSectionKeys(report: ReportData | null | undefined): LockableSectionKey[] {
  if (!report?.locks?.sections) return [];
  return (Object.keys(report.locks.sections) as LockableSectionKey[]).filter(
    (k) => Boolean(report.locks?.sections?.[k])
  );
}

/**
 * Reverts any field mutations targeting sections that are currently locked on `prev`.
 * Allows lock-metadata updates themselves (`next.locks`) so locking/unlocking always works!
 */
export function enforceReportLocks(prev: ReportData, next: ReportData): {
  safeReport: ReportData;
  blockedSections: LockableSectionKey[];
} {
  const blocked: LockableSectionKey[] = [];

  // Full report lock: allow ONLY lock changes (unlocking) and sync metadata
  if (prev.locks?.reportLocked && next.locks?.reportLocked) {
    return {
      safeReport: {
        ...prev,
        version: next.version,
        updatedAt: next.updatedAt,
        updatedBy: next.updatedBy,
        locks: next.locks,
      },
      blockedSections: ['cover'],
    };
  }

  const secs = prev.locks?.sections;
  if (!secs || Object.keys(secs).length === 0) {
    return { safeReport: next, blockedSections: [] };
  }

  const out: ReportData = { ...next };

  const revertKeys = <K extends keyof ReportData>(
    sec: LockableSectionKey,
    keys: K[]
  ) => {
    if (!secs[sec]) return;
    let touched = false;
    for (const k of keys) {
      if (JSON.stringify(prev[k]) !== JSON.stringify(next[k])) {
        (out as unknown as Record<string, unknown>)[k as string] = prev[k];
        touched = true;
      }
    }
    if (touched) blocked.push(sec);
  };

  revertKeys('cover', ['title']);
  revertKeys('sec01', [
    'projectName',
    'projectType',
    'clubs',
    'projectDate',
    'projectInitiatedDate',
    'venue',
    'avenue',
    'secondaryAvenue',
  ]);
  // If cover is locked, also protect projectName
  if (secs.cover && !secs.sec01 && prev.projectName !== next.projectName) {
    out.projectName = prev.projectName;
    if (!blocked.includes('cover')) blocked.push('cover');
  }
  revertKeys('sec02', [
    'projectDescription',
    'focusArea1',
    'focusArea2',
    'focusArea3',
    'overallGoalsAndTakeaways',
    'objective1',
    'objective2',
    'objective3',
    'howObjective1Met',
    'howObjective2Met',
    'howObjective3Met',
    'sdgSelections',
    'rotaryFocusAreas',
    'otherGoals',
  ]);
  revertKeys('sec03', [
    'chairs',
    'committee',
    'rotaractAttendance',
    'dscAttendance',
    'otherAttendance',
  ]);
  revertKeys('sec04', ['currency', 'incomes', 'expenses']);
  revertKeys('sec05', ['projectPlanning', 'prPlanTimeline', 'prLinks']);
  revertKeys('sec06', ['beneficiaries', 'partners']);
  revertKeys('sec07', ['shortTermOutcomes', 'longTermOutcomes', 'scopeForImprovement']);
  revertKeys('sec08', ['photoLayoutMode', 'photoPreset', 'photos']);
  revertKeys('summary', ['annualSummary']);
  revertKeys('design', ['design']);

  return { safeReport: out, blockedSections: blocked };
}

export interface ReportDiffItem {
  section: string;
  field: string;
  kind: 'changed' | 'added' | 'removed';
  beforePreview: string;
  afterPreview: string;
}

function clipPreview(raw: string, max = 110): string {
  const clean = richTextToPlainText(raw).replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Computes a clean, readable field-by-field diff between two versions of a report
 * for the Version History ("Time Machine") modal.
 */
export function computeReportDiff(before: ReportData, after: ReportData): ReportDiffItem[] {
  const diffs: ReportDiffItem[] = [];

  const cmpText = (section: string, field: string, a: string, b: string) => {
    const ca = richTextToPlainText(a || '').trim();
    const cb = richTextToPlainText(b || '').trim();
    if (ca === cb) return;
    diffs.push({
      section,
      field,
      kind: !ca ? 'added' : !cb ? 'removed' : 'changed',
      beforePreview: clipPreview(a || ''),
      afterPreview: clipPreview(b || ''),
    });
  };

  cmpText('01 Initial', 'Project Name', before.projectName, after.projectName);
  cmpText('01 Initial', 'Project Type', before.projectType, after.projectType);
  cmpText('01 Initial', 'Clubs', before.clubs, after.clubs);
  cmpText('01 Initial', 'Project Date', before.projectDate, after.projectDate);
  cmpText('01 Initial', 'Initiated Date', before.projectInitiatedDate, after.projectInitiatedDate);
  cmpText('01 Initial', 'Venue', before.venue, after.venue);
  cmpText('01 Initial', 'Avenue', before.avenue, after.avenue);
  cmpText('01 Initial', 'Secondary Avenue', before.secondaryAvenue, after.secondaryAvenue);

  cmpText('02 Description', 'Project Description', before.projectDescription, after.projectDescription);
  cmpText('02 Description', 'Focus Area 1', before.focusArea1, after.focusArea1);
  cmpText('02 Description', 'Focus Area 2', before.focusArea2, after.focusArea2);
  cmpText('02 Description', 'Focus Area 3', before.focusArea3, after.focusArea3);
  cmpText('02 Description', 'Goals & Takeaways', before.overallGoalsAndTakeaways, after.overallGoalsAndTakeaways);
  cmpText('02 Description', 'Objective 1', before.objective1, after.objective1);
  cmpText('02 Description', 'How Objective 1 Met', before.howObjective1Met, after.howObjective1Met);
  cmpText('02 Description', 'Objective 2', before.objective2, after.objective2);
  cmpText('02 Description', 'How Objective 2 Met', before.howObjective2Met, after.howObjective2Met);
  cmpText('02 Description', 'Objective 3', before.objective3, after.objective3);
  cmpText('02 Description', 'How Objective 3 Met', before.howObjective3Met, after.howObjective3Met);
  cmpText('02 Description', 'Other Goals', before.otherGoals, after.otherGoals);

  const bTot = computeReportTotals(before);
  const aTot = computeReportTotals(after);

  if (bTot.sdgsMetSummary !== aTot.sdgsMetSummary) {
    diffs.push({
      section: '02 Description',
      field: 'SDGs Selected',
      kind: 'changed',
      beforePreview: bTot.sdgsMetSummary || '(none)',
      afterPreview: aTot.sdgsMetSummary || '(none)',
    });
  }
  if (JSON.stringify(before.rotaryFocusAreas) !== JSON.stringify(after.rotaryFocusAreas)) {
    diffs.push({
      section: '02 Description',
      field: 'Rotary Focus Areas',
      kind: 'changed',
      beforePreview: before.rotaryFocusAreas.filter(Boolean).join(', ') || '(none)',
      afterPreview: after.rotaryFocusAreas.filter(Boolean).join(', ') || '(none)',
    });
  }

  if (JSON.stringify(before.chairs) !== JSON.stringify(after.chairs)) {
    diffs.push({
      section: '03 Committee',
      field: 'Project Chairs',
      kind: 'changed',
      beforePreview: before.chairs.filter(Boolean).join(', ') || '(none)',
      afterPreview: after.chairs.filter(Boolean).join(', ') || '(none)',
    });
  }
  if (JSON.stringify(before.committee) !== JSON.stringify(after.committee)) {
    const bCount = before.committee.filter((m) => m.name.trim()).length;
    const aCount = after.committee.filter((m) => m.name.trim()).length;
    diffs.push({
      section: '03 Committee',
      field: 'Committee Table',
      kind: 'changed',
      beforePreview: `${bCount} member(s), ${bTot.totalVolunteerHours} hrs`,
      afterPreview: `${aCount} member(s), ${aTot.totalVolunteerHours} hrs`,
    });
  }
  if (
    JSON.stringify(before.rotaractAttendance) !== JSON.stringify(after.rotaractAttendance) ||
    before.dscAttendance !== after.dscAttendance ||
    JSON.stringify(before.otherAttendance) !== JSON.stringify(after.otherAttendance)
  ) {
    diffs.push({
      section: '03 Attendance',
      field: 'Project Attendance',
      kind: 'changed',
      beforePreview: `${bTot.totalParticipants} total participant(s)`,
      afterPreview: `${aTot.totalParticipants} total participant(s)`,
    });
  }

  if (
    before.currency !== after.currency ||
    JSON.stringify(before.incomes) !== JSON.stringify(after.incomes) ||
    JSON.stringify(before.expenses) !== JSON.stringify(after.expenses)
  ) {
    diffs.push({
      section: '04 Finance',
      field: 'Incomes & Expenses',
      kind: 'changed',
      beforePreview: `${before.currency} +${bTot.totalIncome.toFixed(0)} / -${bTot.totalExpense.toFixed(0)} (Net ${bTot.netBalance.toFixed(0)})`,
      afterPreview: `${after.currency} +${aTot.totalIncome.toFixed(0)} / -${aTot.totalExpense.toFixed(0)} (Net ${aTot.netBalance.toFixed(0)})`,
    });
  }

  cmpText('05 Planning & PR', 'Project Planning', before.projectPlanning, after.projectPlanning);
  if (JSON.stringify(before.prPlanTimeline) !== JSON.stringify(after.prPlanTimeline)) {
    diffs.push({
      section: '05 Planning & PR',
      field: 'PR Timeline',
      kind: 'changed',
      beforePreview: `${before.prPlanTimeline.filter(Boolean).length} step(s)`,
      afterPreview: `${after.prPlanTimeline.filter(Boolean).length} step(s)`,
    });
  }
  if (JSON.stringify(before.prLinks) !== JSON.stringify(after.prLinks)) {
    diffs.push({
      section: '05 Planning & PR',
      field: 'PR Links',
      kind: 'changed',
      beforePreview: `${before.prLinks.filter((l) => l.url.trim()).length} link(s)`,
      afterPreview: `${after.prLinks.filter((l) => l.url.trim()).length} link(s)`,
    });
  }

  if (JSON.stringify(before.beneficiaries) !== JSON.stringify(after.beneficiaries)) {
    diffs.push({
      section: '06 Stakeholders',
      field: 'Beneficiaries',
      kind: 'changed',
      beforePreview: before.beneficiaries.filter(Boolean).join(', ') || '(none)',
      afterPreview: after.beneficiaries.filter(Boolean).join(', ') || '(none)',
    });
  }
  if (JSON.stringify(before.partners) !== JSON.stringify(after.partners)) {
    diffs.push({
      section: '06 Stakeholders',
      field: 'Partners',
      kind: 'changed',
      beforePreview: before.partners.filter(Boolean).join(', ') || '(none)',
      afterPreview: after.partners.filter(Boolean).join(', ') || '(none)',
    });
  }

  cmpText('07 Outcomes', 'Short-Term Outcomes', before.shortTermOutcomes, after.shortTermOutcomes);
  cmpText('07 Outcomes', 'Long-Term Outcomes', before.longTermOutcomes, after.longTermOutcomes);
  cmpText('07 Outcomes', 'Scope for Improvement', before.scopeForImprovement, after.scopeForImprovement);

  if (before.photos.length !== after.photos.length || before.photoLayoutMode !== after.photoLayoutMode) {
    diffs.push({
      section: '08 Photographs',
      field: 'Photos & Layout',
      kind: 'changed',
      beforePreview: `${before.photos.length} photo(s) (${before.photoLayoutMode})`,
      afterPreview: `${after.photos.length} photo(s) (${after.photoLayoutMode})`,
    });
  }

  cmpText(
    'Annual Summary',
    'Overall Description',
    before.annualSummary.shortDescription,
    after.annualSummary.shortDescription
  );

  if (JSON.stringify(before.design) !== JSON.stringify(after.design)) {
    diffs.push({
      section: 'Design Mode',
      field: 'Visual Styling & Layout',
      kind: 'changed',
      beforePreview: before.design.enabled ? 'Custom styling active' : 'Original template',
      afterPreview: after.design.enabled ? 'Custom styling active' : 'Original template',
    });
  }

  return diffs;
}

export interface ReportSearchMatch {
  reportId: string;
  reportName: string;
  sectionId: Exclude<LockableSectionKey, 'design'>;
  fieldLabel: string;
  snippet: string;
}

/**
 * Full-text search across every field of a report for the Global Command Palette (⌘K).
 */
export function searchInsideReport(report: ReportData, rawQuery: string): ReportSearchMatch | null {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return null;

  const candidates: Array<{
    sectionId: Exclude<LockableSectionKey, 'design'>;
    fieldLabel: string;
    text: string;
  }> = [
    { sectionId: 'sec01', fieldLabel: 'Project Name', text: report.projectName },
    { sectionId: 'sec01', fieldLabel: 'Venue', text: report.venue },
    { sectionId: 'sec01', fieldLabel: 'Clubs', text: report.clubs },
    { sectionId: 'sec01', fieldLabel: 'Avenue', text: `${report.avenue} ${report.secondaryAvenue}` },
    { sectionId: 'sec02', fieldLabel: 'Description', text: richTextToPlainText(report.projectDescription) },
    {
      sectionId: 'sec02',
      fieldLabel: 'Objectives',
      text: richTextToPlainText(`${report.objective1} ${report.objective2} ${report.objective3}`),
    },
    { sectionId: 'sec03', fieldLabel: 'Chairs', text: report.chairs.join(', ') },
    {
      sectionId: 'sec03',
      fieldLabel: 'Committee',
      text: report.committee.map((c) => `${c.name} ${c.role}`).join(', '),
    },
    {
      sectionId: 'sec04',
      fieldLabel: 'Finance',
      text: [...report.incomes, ...report.expenses].map((f) => `${f.what} ${f.amount}`).join(', '),
    },
    { sectionId: 'sec05', fieldLabel: 'Planning & PR', text: richTextToPlainText(report.projectPlanning) },
    {
      sectionId: 'sec06',
      fieldLabel: 'Stakeholders',
      text: [...report.beneficiaries, ...report.partners].join(', '),
    },
    {
      sectionId: 'sec07',
      fieldLabel: 'Outcomes',
      text: richTextToPlainText(`${report.shortTermOutcomes} ${report.longTermOutcomes} ${report.scopeForImprovement}`),
    },
    {
      sectionId: 'summary',
      fieldLabel: 'Annual Summary',
      text: richTextToPlainText(report.annualSummary.shortDescription),
    },
  ];

  for (const c of candidates) {
    const clean = c.text.replace(/\s+/g, ' ').trim();
    const idx = clean.toLowerCase().indexOf(q);
    if (idx >= 0) {
      const start = Math.max(0, idx - 26);
      const end = Math.min(clean.length, idx + q.length + 46);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < clean.length ? '…' : '';
      return {
        reportId: report.id,
        reportName: report.projectName || report.title || 'Untitled Report',
        sectionId: c.sectionId,
        fieldLabel: c.fieldLabel,
        snippet: `${prefix}${clean.slice(start, end)}${suffix}`,
      };
    }
  }
  return null;
}

import {
  computeReportTotals,
  parseNumericValue,
  type AuditIssue,
  type AuditSummary,
  type ClubDirectory,
  type DirectoryMember,
  type DirectoryPartner,
  type ReportData,
} from './types.js';
import { hasRichContent, richTextToPlainText } from './richText.js';

export function countWords(text: string | undefined | null): number {
  const plain = richTextToPlainText(text).trim();
  if (!plain) return 0;
  return plain.split(/\s+/).length;
}

export function detectPrPlatform(url: string): string | null {
  const u = (url || '').trim().toLowerCase();
  if (!u) return null;
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'Instagram';
  if (u.includes('tiktok.com')) return 'TikTok';
  if (u.includes('facebook.com') || u.includes('fb.com') || u.includes('fb.watch')) return 'Facebook';
  if (u.includes('linkedin.com')) return 'LinkedIn';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'YouTube';
  if (u.includes('x.com') || u.includes('twitter.com')) return 'X / Twitter';
  return null;
}

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.trim())) return false;
  const d = new Date(s.trim());
  return !Number.isNaN(d.getTime());
}

/**
 * Runs a two-tier Smart Pre-Submission Audit:
 * - Mandatory (*) template fields
 * - Quality & Logic checks (date chronology, objective pairing, 0-hour committee, duplicates, PR URLs, finance gaps)
 * - Gentle readiness tips (0 photos, blank annual summary description)
 */
export function runPreSubmissionAudit(report: ReportData): AuditSummary {
  const issues: AuditIssue[] = [];
  let idx = 1;
  const push = (item: Omit<AuditIssue, 'id'>) => {
    issues.push({ id: `aud_${idx++}`, ...item });
  };

  let totalCheckpoints = 0;
  let completedCheckpoints = 0;

  const checkMandatory = (
    sectionId: AuditIssue['sectionId'],
    sectionLabel: string,
    field: string,
    ok: boolean,
    message?: string,
    subSectionId?: string
  ) => {
    totalCheckpoints++;
    if (ok) {
      completedCheckpoints++;
    } else {
      push({
        severity: 'mandatory',
        sectionId,
        subSectionId,
        sectionLabel,
        field,
        message: message || `${field} is mandatory.`,
      });
    }
  };

  // --- 1. Mandatory (*) fields ---
  checkMandatory('sec01', '01 Initial', 'Project Name', Boolean(report.projectName.trim()));
  checkMandatory('sec01', '01 Initial', 'Project Type', Boolean(report.projectType.trim()));
  checkMandatory('sec01', '01 Initial', 'Clubs', Boolean(report.clubs.trim()));
  checkMandatory('sec01', '01 Initial', 'Project Date', Boolean(report.projectDate.trim()));
  checkMandatory('sec01', '01 Initial', 'Project Initiated Date', Boolean(report.projectInitiatedDate.trim()));
  checkMandatory('sec01', '01 Initial', 'Venue', Boolean(report.venue.trim()));
  checkMandatory('sec01', '01 Initial', 'Avenue', Boolean(report.avenue.trim()));

  checkMandatory('sec02', '02 Description', 'Project Description', hasRichContent(report.projectDescription), undefined, 'sec02-desc');
  checkMandatory('sec02', '02 Description', 'Focus Area 1', hasRichContent(report.focusArea1), undefined, 'sec02-desc');
  checkMandatory(
    'sec02',
    '02 Description',
    'Overall Goals and Takeaways',
    hasRichContent(report.overallGoalsAndTakeaways),
    undefined,
    'sec02-desc'
  );
  checkMandatory('sec02', '02 Description', 'Objective 1', hasRichContent(report.objective1), undefined, 'sec02-obj');
  checkMandatory('sec02', '02 Description', 'How Objective 1 was met', hasRichContent(report.howObjective1Met), undefined, 'sec02-obj');

  const hasSdg = Object.values(report.sdgSelections).some((v) => v && v.trim() !== '');
  checkMandatory(
    'sec02',
    '02 Description',
    'Sustainable Development Goals',
    hasSdg,
    'Select at least one SDG sub-goal.',
    'sec02-sdg'
  );

  const hasRotary = report.rotaryFocusAreas.some((v) => v && v.trim() !== '');
  checkMandatory(
    'sec02',
    '02 Description',
    'Rotary Focus Areas',
    hasRotary,
    'Select at least one Rotary Focus Area.',
    'sec02-rotary'
  );

  checkMandatory('sec03', '03 Committee & Attendance', 'Project Chair 01', Boolean(report.chairs[0]?.trim()), undefined, 'sec03-chairs');
  checkMandatory(
    'sec03',
    '03 Committee & Attendance',
    'Project Committee',
    report.committee.some((m) => m.name.trim().length > 0),
    'Add at least one committee member.',
    'sec03-committee'
  );
  checkMandatory(
    'sec03',
    '03 Committee & Attendance',
    'Project Attendance',
    report.rotaractAttendance.some((r) => r.clubName.trim() && r.count.trim()),
    'Enter attendance for at least one Rotaract club.',
    'sec03-rotaract'
  );

  checkMandatory(
    'sec04',
    '04 Finance',
    'Incomes',
    report.incomes.some((i) => i.what.trim() || i.amount.trim()),
    'Add at least one income entry (or N/A / 0).',
    'sec04-incomes'
  );
  checkMandatory(
    'sec04',
    '04 Finance',
    'Expenses',
    report.expenses.some((e) => e.what.trim() || e.amount.trim()),
    'Add at least one expense entry (or N/A / 0).',
    'sec04-expenses'
  );

  checkMandatory('sec05', '05 Planning & PR', 'Project Planning', hasRichContent(report.projectPlanning), undefined, 'sec05-plan');
  checkMandatory(
    'sec05',
    '05 Planning & PR',
    'Public Relations Plan',
    report.prPlanTimeline.some((p) => p.trim().length > 0),
    'Add at least one PR timeline item.',
    'sec05-timeline'
  );
  checkMandatory(
    'sec05',
    '05 Planning & PR',
    'Public Relations Links',
    report.prLinks.some((l) => l.url.trim().length > 0),
    'Add at least one PR link.',
    'sec05-links'
  );

  // Bonus completion checkpoints (non-mandatory, adds final polish to % meter)
  const optionalChecks = [
    report.beneficiaries.some((b) => b.trim().length > 0),
    hasRichContent(report.shortTermOutcomes),
    report.photos.length > 0,
  ];
  totalCheckpoints += optionalChecks.length;
  completedCheckpoints += optionalChecks.filter(Boolean).length;

  // --- 2. Smart Quality & Logic Checks ---

  // 2a. Date chronology: Initiated Date must not be AFTER Project Date
  if (isValidIsoDate(report.projectDate) && isValidIsoDate(report.projectInitiatedDate)) {
    if (report.projectInitiatedDate.trim() > report.projectDate.trim()) {
      push({
        severity: 'warning',
        sectionId: 'sec01',
        sectionLabel: '01 Initial',
        field: 'Dates',
        message: `Project Initiated Date (${report.projectInitiatedDate}) is after Project Date (${report.projectDate}).`,
      });
    }
  }

  // 2b. Unpaired Objectives & How-Met (Objectives 2 & 3)
  if (hasRichContent(report.objective2) !== hasRichContent(report.howObjective2Met)) {
    push({
      severity: 'warning',
      sectionId: 'sec02',
      subSectionId: 'sec02-obj',
      sectionLabel: '02 Description',
      field: 'Objective 2',
      message: hasRichContent(report.objective2)
        ? 'Objective 2 is filled, but "How Objective 2 was met" is blank.'
        : '"How Objective 2 was met" is filled, but Objective 2 is blank.',
    });
  }
  if (hasRichContent(report.objective3) !== hasRichContent(report.howObjective3Met)) {
    push({
      severity: 'warning',
      sectionId: 'sec02',
      subSectionId: 'sec02-obj',
      sectionLabel: '02 Description',
      field: 'Objective 3',
      message: hasRichContent(report.objective3)
        ? 'Objective 3 is filled, but "How Objective 3 was met" is blank.'
        : '"How Objective 3 was met" is filled, but Objective 3 is blank.',
    });
  }

  // 2c. Committee role/hours/duplicate checks
  const seenCommittee = new Set<string>();
  const duplicateCommittee = new Set<string>();
  let zeroHourCount = 0;
  let missingRoleCount = 0;

  for (const m of report.committee) {
    const nm = m.name.trim();
    if (!nm) continue;
    const key = nm.toLowerCase();
    if (seenCommittee.has(key)) duplicateCommittee.add(nm);
    seenCommittee.add(key);

    if (!m.role.trim()) missingRoleCount++;
    if (parseNumericValue(m.volunteerHours) <= 0) zeroHourCount++;
  }

  if (duplicateCommittee.size > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec03',
      subSectionId: 'sec03-committee',
      sectionLabel: '03 Committee & Attendance',
      field: 'Project Committee',
      message: `Duplicate committee member(s): ${Array.from(duplicateCommittee).join(', ')}.`,
    });
  }
  if (missingRoleCount > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec03',
      subSectionId: 'sec03-committee',
      sectionLabel: '03 Committee & Attendance',
      field: 'Project Committee',
      message: `${missingRoleCount} committee member(s) are missing a Job Role.`,
    });
  }
  if (zeroHourCount > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec03',
      subSectionId: 'sec03-committee',
      sectionLabel: '03 Committee & Attendance',
      field: 'Volunteer Hours',
      message: `${zeroHourCount} listed committee member(s) have 0 or blank volunteer hours.`,
    });
  }

  // 2d. Attendance sanity
  const totals = computeReportTotals(report);
  if (seenCommittee.size > 0 && totals.totalParticipants === 0) {
    push({
      severity: 'warning',
      sectionId: 'sec03',
      subSectionId: 'sec03-rotaract',
      sectionLabel: '03 Committee & Attendance',
      field: 'Project Attendance',
      message: 'Committee members are listed, but total attendance is currently 0.',
    });
  }
  const missingClubCount = report.rotaractAttendance.filter(
    (r) => r.clubName.trim() && !r.count.trim()
  ).length;
  if (missingClubCount > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec03',
      subSectionId: 'sec03-rotaract',
      sectionLabel: '03 Committee & Attendance',
      field: 'Rotaract Attendance',
      message: `${missingClubCount} Rotaract club row(s) have a club name but no attendance count.`,
    });
  }

  // 2e. Finance incomplete rows & net deficit
  const badIncomes = report.incomes.filter(
    (i) => (i.what.trim() && !i.amount.trim()) || (!i.what.trim() && i.amount.trim())
  ).length;
  if (badIncomes > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec04',
      subSectionId: 'sec04-incomes',
      sectionLabel: '04 Finance',
      field: 'Incomes',
      message: `${badIncomes} income row(s) are missing either a description or an amount.`,
    });
  }
  const badExpenses = report.expenses.filter(
    (e) => (e.what.trim() && !e.amount.trim()) || (!e.what.trim() && e.amount.trim())
  ).length;
  if (badExpenses > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec04',
      subSectionId: 'sec04-expenses',
      sectionLabel: '04 Finance',
      field: 'Expenses',
      message: `${badExpenses} expense row(s) are missing either a description or an amount.`,
    });
  }
  if (totals.totalExpense > totals.totalIncome && totals.totalExpense > 0) {
    push({
      severity: 'info',
      sectionId: 'sec04',
      subSectionId: 'sec04-expenses',
      sectionLabel: '04 Finance',
      field: 'Net Balance',
      message: `Expenses exceed income by ${report.currency} ${(totals.totalExpense - totals.totalIncome).toLocaleString('en-US', { minimumFractionDigits: 2 })}. Confirm this deficit is expected.`,
    });
  }

  // 2f. PR Links URL protocol & dropdown checks
  let missingProtocolCount = 0;
  let missingPrMetaCount = 0;
  for (const link of report.prLinks) {
    const u = link.url.trim();
    if (!u) continue;
    if (!/^https?:\/\//i.test(u)) {
      missingProtocolCount++;
    }
    if (!link.phase.trim() || !link.paid.trim()) {
      missingPrMetaCount++;
    }
  }
  if (missingProtocolCount > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec05',
      subSectionId: 'sec05-links',
      sectionLabel: '05 Planning & PR',
      field: 'Public Relations Links',
      message: `${missingProtocolCount} PR link URL(s) are missing "https://" (can be auto-fixed).`,
      autoFixable: true,
    });
  }
  if (missingPrMetaCount > 0) {
    push({
      severity: 'warning',
      sectionId: 'sec05',
      subSectionId: 'sec05-links',
      sectionLabel: '05 Planning & PR',
      field: 'Public Relations Links',
      message: `${missingPrMetaCount} PR link(s) are missing Pre/During/Post phase or Paid (YES/NO) selection.`,
    });
  }

  // 2g. Gentle readiness tips
  if (report.photos.length === 0) {
    push({
      severity: 'info',
      sectionId: 'sec08',
      sectionLabel: '08 Photographs',
      field: 'Photographs',
      message: 'No event photographs attached yet in Section 08.',
    });
  }
  if (!report.annualSummary.shortDescription.trim() && report.projectDescription.trim().length > 400) {
    push({
      severity: 'info',
      sectionId: 'summary',
      sectionLabel: 'Annual Report Summary',
      field: 'Short Description',
      message:
        'Annual Summary short description is blank — export will truncate your Project Description at 400 characters unless you write a dedicated summary.',
    });
  }

  // Check if there's any leading/trailing messy whitespace on titles or URLs
  const hasUntrimmed =
    report.projectName !== report.projectName.trim() ||
    report.venue !== report.venue.trim() ||
    report.prLinks.some((l) => l.url !== l.url.trim());
  if (hasUntrimmed) {
    push({
      severity: 'info',
      sectionId: 'sec01',
      sectionLabel: '01 Initial',
      field: 'Whitespace',
      message: 'Extra leading or trailing spaces detected in titles or URLs (can be auto-fixed).',
      autoFixable: true,
    });
  }

  const mandatoryMissing = issues.filter((i) => i.severity === 'mandatory').length;
  const qualityWarnings = issues.filter((i) => i.severity === 'warning').length;
  const tipsCount = issues.filter((i) => i.severity === 'info').length;
  const completionPct =
    totalCheckpoints > 0 ? Math.round((completedCheckpoints / totalCheckpoints) * 100) : 0;

  return {
    issues,
    mandatoryMissing,
    qualityWarnings,
    tipsCount,
    completionPct,
  };
}

/**
 * Safely fixes mechanical formatting issues without altering user meaning:
 * - Prefixes missing "https://" on PR link URLs that look like domains/paths
 * - Trims accidental leading/trailing whitespace on key single-line fields & URLs
 */
export function applySafeAutoFixes(report: ReportData): { report: ReportData; fixedCount: number } {
  let fixedCount = 0;
  const trimField = (val: string) => {
    const t = val.trim();
    if (t !== val) fixedCount++;
    return t;
  };

  const nextPrLinks = report.prLinks.map((l) => {
    let url = l.url.trim();
    if (url !== l.url) fixedCount++;
    if (url && !/^https?:\/\//i.test(url) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(url)) {
      url = `https://${url}`;
      fixedCount++;
    }
    return { ...l, url };
  });

  const nextReport: ReportData = {
    ...report,
    projectName: trimField(report.projectName),
    projectType: trimField(report.projectType),
    clubs: trimField(report.clubs),
    venue: trimField(report.venue),
    chairs: [
      trimField(report.chairs[0]),
      trimField(report.chairs[1]),
      trimField(report.chairs[2]),
    ],
    committee: report.committee.map((m) => ({
      ...m,
      name: trimField(m.name),
      role: trimField(m.role),
    })),
    prLinks: nextPrLinks,
  };

  return { report: nextReport, fixedCount };
}

/**
 * Automatically learns real names, clubs, partners, and beneficiaries from saved reports into ClubDirectory,
 * ignoring single-character/number-only placeholders and any entries explicitly deleted by the user.
 */
function isRealDirectoryEntry(val: string): boolean {
  const t = val.trim();
  if (t.length < 2) return false;
  // Must contain at least two letters (skips numeric test fillers like "1", "11", "123")
  const letters = t.match(/\p{L}/gu);
  return (letters?.length ?? 0) >= 2;
}

export function mergeReportsIntoDirectory(
  current: ClubDirectory,
  reports: ReportData[]
): { directory: ClubDirectory; changed: boolean } {
  const ignored = new Set((current.ignoredKeys ?? []).map((k) => k.toLowerCase()));
  const memberMap = new Map<string, DirectoryMember>(
    current.members.map((m) => [m.name.toLowerCase(), { ...m }])
  );
  const clubSet = new Map<string, string>(
    current.rotaractClubs.map((c) => [c.toLowerCase(), c])
  );
  const partnerMap = new Map<string, DirectoryPartner>(
    current.partners.map((p) => [`${p.kind}:${p.name.toLowerCase()}`, { ...p }])
  );

  let changed = false;
  let seq = 1;

  const maybeAddMember = (rawName: string, rawRole: string) => {
    const name = rawName.trim();
    if (!isRealDirectoryEntry(name)) return;
    const key = name.toLowerCase();
    if (ignored.has(`member:${key}`)) return;
    const role = rawRole.trim();
    const existing = memberMap.get(key);
    if (!existing) {
      memberMap.set(key, {
        id: `auto_m_${Date.now().toString(36)}_${seq++}`,
        name,
        defaultRole: isRealDirectoryEntry(role) ? role : '',
      });
      changed = true;
    } else if (!existing.defaultRole && isRealDirectoryEntry(role)) {
      existing.defaultRole = role;
      changed = true;
    }
  };

  const maybeAddClub = (rawClub: string) => {
    const club = rawClub.trim();
    if (!isRealDirectoryEntry(club)) return;
    const key = club.toLowerCase();
    if (ignored.has(`club:${key}`)) return;
    if (!clubSet.has(key)) {
      clubSet.set(key, club);
      changed = true;
    }
  };

  const maybeAddPartner = (rawName: string, kind: 'partner' | 'beneficiary') => {
    const name = rawName.trim();
    if (!isRealDirectoryEntry(name)) return;
    const key = `${kind}:${name.toLowerCase()}`;
    if (ignored.has(key)) return;
    if (!partnerMap.has(key)) {
      partnerMap.set(key, {
        id: `auto_p_${Date.now().toString(36)}_${seq++}`,
        name,
        kind,
      });
      changed = true;
    }
  };

  for (const rep of reports) {
    for (const ch of rep.chairs) maybeAddMember(ch, 'Project Chair');
    for (const cm of rep.committee) maybeAddMember(cm.name, cm.role);

    // Split comma-separated Section 01 clubs too
    if (rep.clubs) {
      for (const part of rep.clubs.split(',')) maybeAddClub(part);
    }
    for (const ra of rep.rotaractAttendance) maybeAddClub(ra.clubName);
    for (const b of rep.beneficiaries) maybeAddPartner(b, 'beneficiary');
    for (const pt of rep.partners) maybeAddPartner(pt, 'partner');
  }

  if (!changed) {
    return { directory: current, changed: false };
  }

  return {
    directory: {
      members: Array.from(memberMap.values()),
      rotaractClubs: Array.from(clubSet.values()),
      partners: Array.from(partnerMap.values()),
      ignoredKeys: current.ignoredKeys ?? [],
    },
    changed: true,
  };
}

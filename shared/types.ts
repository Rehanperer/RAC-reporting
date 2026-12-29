export type CurrencyCode = 'LKR' | 'USD' | 'AUD' | 'GBP' | 'EUR' | 'INR';

export interface DropdownOption {
  displayText: string;
  value: string;
}

export interface SdgMetadata {
  number: number; // 1..17
  label: string; // e.g. "SDG 1"
  mainGoal: string; // e.g. "No Poverty"
  sdtId: string;
  options: DropdownOption[];
}

export interface TemplateMetadata {
  projectTypes: DropdownOption[];
  avenues: DropdownOption[];
  secondaryAvenues: DropdownOption[];
  sdgs: SdgMetadata[];
  rotaryFocusAreas: DropdownOption[];
  prPhases: DropdownOption[];
  prPaidOptions: DropdownOption[];
  media: {
    coverLogoDataUrl: string;
    headerStarsDataUrl: string;
    headerLogoDataUrl: string;
  };
  capabilities: {
    libreOfficeAvailable: boolean;
    pdftoppmAvailable: boolean;
  };
}

export interface CommitteeMember {
  id: string;
  name: string;
  role: string;
  volunteerHours: string; // string in form so user can type freely; parsed numerically for totals
}

export interface AttendanceEntry {
  id: string;
  clubName: string;
  count: string;
}

export interface FinanceEntry {
  id: string;
  what: string;
  date: string;
  amount: string;
}

export interface PrLinkEntry {
  id: string;
  url: string;
  phase: string; // Pre PR | PR During Event | Post PR | ''
  paid: string; // YES | NO | ''
}

export type PhotoGroup = 'pre' | 'during' | 'post';
export type PhotoPreset = 1 | 2 | 4 | 6;
export type PhotoLayoutMode = 'preset' | 'free';

export interface PhotoCrop {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  width: number; // 0..1 normalized
  height: number; // 0..1 normalized
}

export interface PhotoFreeLayout {
  pageIndex: number; // 0-based photo page
  xIn: number; // inches from left margin (0..6.5)
  yIn: number; // inches from top margin (0..9.0)
  widthIn: number; // inches
  heightIn: number; // inches
  zIndex: number;
}

export interface PhotoItem {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string; // processed/compressed JPEG or PNG data URL for preview & export
  naturalWidth: number;
  naturalHeight: number;
  group: PhotoGroup;
  caption: string;
  rotation: number; // 0 | 90 | 180 | 270
  crop?: PhotoCrop;
  lockAspectRatio: boolean;
  freeLayout?: PhotoFreeLayout;
}

export interface AnnualSummaryData {
  keepInstructions: boolean; // default true
  chairsOverride: string | null;
  totalParticipantsOverride: string | null;
  totalVolunteerHoursOverride: string | null;
  sdgsMetOverride: string | null;
  shortDescription: string;
}

export interface DesignGraphicOverride {
  visible: boolean;
  offsetXIn: number; // delta in inches from original position
  offsetYIn: number;
  scale: number; // 1.0 = original size
  zOrder?: 'front' | 'back' | 'default';
  replacementDataUrl?: string | null;
}

export type DesignPageKey =
  | 'cover'
  | 'sec01'
  | 'sec02'
  | 'sec03'
  | 'sec04'
  | 'sec05'
  | 'sec06'
  | 'sec07'
  | 'sec08'
  | 'summary'
  | 'header';

export interface DesignAddedTextBox {
  id: string;
  page: DesignPageKey;
  text: string;
  xIn: number;
  yIn: number;
  widthIn: number;
  heightIn: number;
  fontFamily: string;
  fontSizePt: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: 'left' | 'center' | 'right';
  colorHex: string;
  borderColorHex: string;
  borderWidthPt?: number;
  fillColorHex?: string;
  zOrder?: 'front' | 'back';
}

export interface DesignAddedImage {
  id: string;
  page: DesignPageKey;
  dataUrl: string;
  fileName: string;
  naturalWidth?: number;
  naturalHeight?: number;
  xIn: number;
  yIn: number;
  widthIn: number;
  heightIn: number;
  lockAspectRatio?: boolean;
  zOrder?: 'front' | 'back';
}

export interface DesignCustomBlock {
  id: string;
  page: Exclude<DesignPageKey, 'header'>;
  text: string;
  fontFamily: string;
  fontSizePt: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  colorHex: string;
  align?: 'left' | 'center' | 'right';
}

export type PageBreakKey =
  | 'sec02'
  | 'sdgs'
  | 'rotary'
  | 'sec03'
  | 'attendance'
  | 'sec04'
  | 'sec05'
  | 'prPlan'
  | 'sec06'
  | 'sec07'
  | 'sec08'
  | 'summary';

export const DEFAULT_SECTION_PAGE_BREAKS: Record<PageBreakKey, boolean> = {
  sec02: true,
  sdgs: false,
  rotary: false,
  sec03: true,
  attendance: false,
  sec04: true,
  sec05: true,
  prPlan: false,
  sec06: true,
  sec07: true,
  sec08: true,
  summary: true,
};

export interface DesignConfig {
  enabled: boolean; // true only when user modified design from original template
  coverLogo: DesignGraphicOverride;
  headerLogo: DesignGraphicOverride;
  headerStars: DesignGraphicOverride;
  coverTitleText?: string; // default "Project Report"
  coverTitleSizePt?: number; // default 72
  coverTitleColor?: string; // default "#000000"
  coverTitleFont?: string; // default ""
  coverDividerVisible?: boolean; // default true
  coverDividerColor?: string; // default "#5B9BD5"
  pageBorderVisible?: boolean; // default true
  pageBorderColor?: string; // default "#000000"
  headerBannerTitle: string; // default "PROJECT REPORT"
  headerBannerColor: string; // default "#1B365D"
  headingColor: string; // default "#7030A0"
  headingSizePt?: number; // default 16
  headingAlign?: 'left' | 'center' | 'right';
  tableHeaderColor: string; // default "#7030A0"
  bodyFont: string; // default "" (keep template)
  headingFont: string; // default "" (keep template)
  marginTopIn: number; // default 1.0
  marginBottomIn: number; // default 1.0
  marginLeftIn: number; // default 1.0
  marginRightIn: number; // default 1.0
  boxMinHeightIn?: number; // default 0.75 (compact boxes prevent unwanted extra pages)
  sectionPageBreaks?: Partial<Record<PageBreakKey, boolean>>;
  removeTemplateInstructions?: boolean; // default true (clean export without template hints)
  headingOverrides: Record<string, string>; // key -> custom heading text
  addedTextBoxes: DesignAddedTextBox[];
  addedImages: DesignAddedImage[];
  customBlocks?: DesignCustomBlock[];
}

export interface ReportData {
  id: string;
  title: string; // internal report name in sidebar
  updatedAt: string;
  createdAt: string;
  version?: number; // optimistic concurrency version when synced to Neon
  updatedBy?: string; // member display name who last saved this report
  currency: CurrencyCode;

  // Cover & 01 Initial
  projectName: string;
  projectType: string;
  clubs: string;
  projectDate: string;
  projectInitiatedDate: string;
  venue: string;
  avenue: string;
  secondaryAvenue: string;

  // 02 Description
  projectDescription: string;
  focusArea1: string;
  focusArea2: string;
  focusArea3: string;
  overallGoalsAndTakeaways: string;
  objective1: string;
  objective2: string;
  objective3: string;
  howObjective1Met: string;
  howObjective2Met: string;
  howObjective3Met: string;
  sdgSelections: Record<number, string>; // 1..17 -> selected sub-goal value or ''
  rotaryFocusAreas: [string, string, string];
  otherGoals: string;

  // 03 Committee & Attendance
  chairs: [string, string, string];
  committee: CommitteeMember[];
  rotaractAttendance: AttendanceEntry[];
  dscAttendance: string;
  otherAttendance: AttendanceEntry[];

  // 04 Finance
  incomes: FinanceEntry[];
  expenses: FinanceEntry[];

  // 05 Planning
  projectPlanning: string;
  prPlanTimeline: string[];
  prLinks: PrLinkEntry[];

  // 06 Stakeholders
  beneficiaries: string[];
  partners: string[];

  // 07 Outcomes & Scope
  shortTermOutcomes: string;
  longTermOutcomes: string;
  scopeForImprovement: string;

  // 08 Photographs
  photoLayoutMode: PhotoLayoutMode;
  photoPreset: PhotoPreset;
  photos: PhotoItem[];

  // Annual Report Summary
  annualSummary: AnnualSummaryData;

  // Design Mode overrides
  design: DesignConfig;

  // Section & Approval Locks (Secretary / Treasurer governance)
  locks?: ReportLocks;
}

export type LockableSectionKey =
  | 'cover'
  | 'sec01'
  | 'sec02'
  | 'sec03'
  | 'sec04'
  | 'sec05'
  | 'sec06'
  | 'sec07'
  | 'sec08'
  | 'summary'
  | 'design';

export interface SectionLockEntry {
  lockedBy: string;
  lockedAt: string;
  role?: string;
  note?: string;
}

export interface ReportLocks {
  reportLocked?: SectionLockEntry | null;
  sections?: Partial<Record<LockableSectionKey, SectionLockEntry>>;
}

export type ReportSnapshotTrigger =
  | 'manual'
  | 'before_ai'
  | 'before_export'
  | 'before_bulk_import'
  | 'before_restore'
  | 'auto';

export interface ReportSnapshotMeta {
  id: string;
  reportId: string;
  version: number;
  label: string;
  triggerType: ReportSnapshotTrigger;
  createdBy: string;
  createdAt: string;
}

export interface ReportSnapshotRecord extends ReportSnapshotMeta {
  data: ReportData;
}

export interface ActivityLogEntry {
  id: string;
  reportId: string | null;
  reportTitle: string;
  actorName: string;
  action:
    | 'report_created'
    | 'report_saved'
    | 'report_imported'
    | 'report_exported'
    | 'report_deleted'
    | 'snapshot_created'
    | 'snapshot_restored'
    | 'section_locked'
    | 'section_unlocked'
    | 'report_locked'
    | 'report_unlocked'
    | 'bulk_imported'
    | 'bulk_imported'
    | 'ai_updated'
    | 'share_link_created'
    | 'share_link_rotated'
    | 'share_link_revoked'
    | 'comment_added'
    | 'comment_resolved';
  summary: string;
  createdAt: string;
}

export interface ReportCommentReply {
  id: string;
  authorName: string;
  body: string;
  mentions: string[];
  createdAt: string;
}

export interface ReportCommentThread {
  id: string;
  reportId: string;
  sectionKey: LockableSectionKey;
  fieldLabel: string;
  authorName: string;
  body: string;
  mentions: string[];
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  replies: ReportCommentReply[];
  createdAt: string;
  updatedAt: string;
}

export interface SdgAutoMapSuggestion {
  sdgNumber: number;
  sdgLabel: string;
  mainGoal: string;
  subGoalValue: string;
  reason: string;
  confidence: 'high' | 'medium';
}

export interface RotaryFocusSuggestion {
  value: string;
  reason: string;
}

export interface SdgAutoMapResult {
  sdgs: SdgAutoMapSuggestion[];
  rotaryFocusAreas: RotaryFocusSuggestion[];
  summaryNote: string;
  source: 'groq' | 'heuristic';
}

export interface ShareLinkMeta {
  reportId: string;
  token?: string;
  hideFinance: boolean;
  viewCount: number;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  lastAccessedAt: string | null;
}

export interface PublicReportPreview {
  title: string;
  projectName: string;
  projectType: string;
  clubs: string;
  projectDate: string;
  projectInitiatedDate: string;
  venue: string;
  avenue: string;
  secondaryAvenue: string;
  currency: ReportData['currency'];
  hideFinance: boolean;
  projectDescription: string;
  focusArea1: string;
  focusArea2: string;
  focusArea3: string;
  overallGoalsAndTakeaways: string;
  objective1: string;
  objective2: string;
  objective3: string;
  howObjective1Met: string;
  howObjective2Met: string;
  howObjective3Met: string;
  sdgSelections: Record<number, string>;
  rotaryFocusAreas: [string, string, string];
  otherGoals: string;
  chairs: [string, string, string];
  committee: CommitteeMember[];
  rotaractAttendance: AttendanceEntry[];
  dscAttendance: string;
  otherAttendance: AttendanceEntry[];
  incomes: FinanceEntry[];
  expenses: FinanceEntry[];
  projectPlanning: string;
  prPlanTimeline: string[];
  prLinks: PrLinkEntry[];
  beneficiaries: string[];
  partners: string[];
  shortTermOutcomes: string;
  longTermOutcomes: string;
  scopeForImprovement: string;
  photoLayoutMode: PhotoLayoutMode;
  photoPreset: PhotoPreset;
  photos: PhotoItem[];
  annualSummary: AnnualSummaryData;
  design: DesignConfig;
  updatedAt: string;
}

export interface LocalCursorPayload {
  x: number; // 0..1 normalized inside anchor (or content surface if no anchor)
  y: number; // 0..1 normalized inside anchor (or content surface if no anchor)
  scope: 'editor' | 'design';
  anchor?: string | null; // e.g., "card:0" in editor or "page:sec02" in design mode
  clickTs?: number;
  moved?: boolean;
}

export interface CollaboratorPresence {
  sessionId: string;
  memberName: string;
  activeSection: string;
  updatedAt: string;
  isSelf?: boolean;
  cursorX?: number | null;
  cursorY?: number | null;
  cursorScope?: 'editor' | 'design' | null;
  cursorAnchor?: string | null;
  cursorClickTs?: number | null;
  cursorMovedAt?: string | null;
}

export interface SavedTemplatePreset {
  id: string;
  name: string;
  createdAt: string;
  createdBy?: string;
  design: DesignConfig;
}

export interface ReportTotals {
  rotaractParticipants: number;
  dscParticipants: number;
  otherParticipants: number;
  totalParticipants: number;
  totalVolunteerHours: number;
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  sdgsMetCount: number;
  sdgsMetSummary: string;
}

export interface ValidationWarning {
  section: string;
  field: string;
  message: string;
}

export interface DirectoryMember {
  id: string;
  name: string;
  defaultRole: string;
}

export interface DirectoryPartner {
  id: string;
  name: string;
  kind: 'partner' | 'beneficiary';
}

export interface ClubDirectory {
  members: DirectoryMember[];
  rotaractClubs: string[];
  partners: DirectoryPartner[];
  /** Lowercased keys of entries explicitly deleted by the user so auto-sync won't re-add them */
  ignoredKeys?: string[];
}

export function createDefaultClubDirectory(): ClubDirectory {
  return {
    members: [],
    rotaractClubs: ['Rotaract Club of Edith Cowan University'],
    partners: [],
    ignoredKeys: [],
  };
}

export type AuditSeverity = 'mandatory' | 'warning' | 'info';

export interface AuditIssue {
  id: string;
  severity: AuditSeverity;
  sectionId:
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
  subSectionId?: string;
  sectionLabel: string;
  field: string;
  message: string;
  autoFixable?: boolean;
}

export interface AuditSummary {
  issues: AuditIssue[];
  mandatoryMissing: number;
  qualityWarnings: number;
  tipsCount: number;
  completionPct: number;
}

export function createDefaultDesignConfig(): DesignConfig {
  return {
    enabled: false,
    coverLogo: { visible: true, offsetXIn: 0, offsetYIn: 0, scale: 1, zOrder: 'default', replacementDataUrl: null },
    headerLogo: { visible: true, offsetXIn: 0, offsetYIn: 0, scale: 1, zOrder: 'default', replacementDataUrl: null },
    headerStars: { visible: true, offsetXIn: 0, offsetYIn: 0, scale: 1, zOrder: 'default', replacementDataUrl: null },
    coverTitleText: 'Project Report',
    coverTitleSizePt: 72,
    coverTitleColor: '#000000',
    coverTitleFont: '',
    coverDividerVisible: true,
    coverDividerColor: '#5B9BD5',
    pageBorderVisible: true,
    pageBorderColor: '#000000',
    headerBannerTitle: 'PROJECT REPORT',
    headerBannerColor: '#1B365D',
    headingColor: '#7030A0',
    headingSizePt: 16,
    headingAlign: 'left',
    tableHeaderColor: '#7030A0',
    bodyFont: '',
    headingFont: '',
    marginTopIn: 1.0,
    marginBottomIn: 1.0,
    marginLeftIn: 1.0,
    marginRightIn: 1.0,
    boxMinHeightIn: 0.75,
    sectionPageBreaks: { ...DEFAULT_SECTION_PAGE_BREAKS },
    removeTemplateInstructions: true,
    headingOverrides: {},
    addedTextBoxes: [],
    addedImages: [],
    customBlocks: [],
  };
}

export function createEmptyReport(id: string, title = 'Untitled Project Report'): ReportData {
  const now = new Date().toISOString();
  return {
    id,
    title,
    createdAt: now,
    updatedAt: now,
    currency: 'LKR',
    projectName: '',
    projectType: 'Club Project',
    clubs: '',
    projectDate: '',
    projectInitiatedDate: '',
    venue: '',
    avenue: 'International Service',
    secondaryAvenue: 'No Secondary Avenue',
    projectDescription: '',
    focusArea1: '',
    focusArea2: '',
    focusArea3: '',
    overallGoalsAndTakeaways: '',
    objective1: '',
    objective2: '',
    objective3: '',
    howObjective1Met: '',
    howObjective2Met: '',
    howObjective3Met: '',
    sdgSelections: {},
    rotaryFocusAreas: ['', '', ''],
    otherGoals: '',
    chairs: ['', '', ''],
    committee: [{ id: 'c1', name: '', role: '', volunteerHours: '' }],
    rotaractAttendance: [
      { id: 'ra1', clubName: 'Rotaract Club of Edith Cowan University', count: '' },
    ],
    dscAttendance: '',
    otherAttendance: [{ id: 'oa1', clubName: '', count: '' }],
    incomes: [{ id: 'inc1', what: '', date: '', amount: '' }],
    expenses: [{ id: 'exp1', what: '', date: '', amount: '' }],
    projectPlanning: '',
    prPlanTimeline: [
      'Coming Soon Post',
      'Introduction Post',
      'Project Specification Post (Date/Venue/Time)',
      'Countdown Posts',
      'Happening Today Post',
      'Post-Event Evaluation',
    ],
    prLinks: [{ id: 'pr1', url: '', phase: '', paid: '' }],
    beneficiaries: [''],
    partners: [''],
    shortTermOutcomes: '',
    longTermOutcomes: '',
    scopeForImprovement: '',
    photoLayoutMode: 'preset',
    photoPreset: 2,
    photos: [],
    annualSummary: {
      keepInstructions: false,
      chairsOverride: null,
      totalParticipantsOverride: null,
      totalVolunteerHoursOverride: null,
      sdgsMetOverride: null,
      shortDescription: '',
    },
    design: createDefaultDesignConfig(),
  };
}

export function parseNumericValue(raw: string | undefined | null): number {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/,/g, '').replace(/[^0-9.-]/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function computeReportTotals(report: ReportData): ReportTotals {
  const rotaractParticipants = report.rotaractAttendance.reduce(
    (sum, r) => sum + Math.max(0, Math.round(parseNumericValue(r.count))),
    0
  );
  const dscParticipants = Math.max(0, Math.round(parseNumericValue(report.dscAttendance)));
  const otherParticipants = report.otherAttendance.reduce(
    (sum, r) => sum + Math.max(0, Math.round(parseNumericValue(r.count))),
    0
  );
  const totalParticipants = rotaractParticipants + dscParticipants + otherParticipants;
  const totalVolunteerHours = report.committee.reduce(
    (sum, m) => sum + Math.max(0, parseNumericValue(m.volunteerHours)),
    0
  );
  const totalIncome = report.incomes.reduce(
    (sum, i) => sum + Math.max(0, parseNumericValue(i.amount)),
    0
  );
  const totalExpense = report.expenses.reduce(
    (sum, e) => sum + Math.max(0, parseNumericValue(e.amount)),
    0
  );

  const selectedSdgs = Object.entries(report.sdgSelections)
    .filter(([, val]) => val && val.trim() !== '')
    .sort((a, b) => Number(a[0]) - Number(b[0]));

  const sdgsMetSummary = selectedSdgs
    .map(([num, val]) => `SDG ${num} (${val})`)
    .join('; ');

  return {
    rotaractParticipants,
    dscParticipants,
    otherParticipants,
    totalParticipants,
    totalVolunteerHours: Math.round(totalVolunteerHours * 100) / 100,
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalExpense: Math.round(totalExpense * 100) / 100,
    netBalance: Math.round((totalIncome - totalExpense) * 100) / 100,
    sdgsMetCount: selectedSdgs.length,
    sdgsMetSummary,
  };
}

export function validateReport(report: ReportData): ValidationWarning[] {
  const warnings: ValidationWarning[] = [];
  const req = (section: string, field: string, val: string | undefined) => {
    if (!val || !val.trim()) {
      warnings.push({ section, field, message: `${field} is mandatory.` });
    }
  };

  req('01 Initial', 'Project Name', report.projectName);
  req('01 Initial', 'Project Type', report.projectType);
  req('01 Initial', 'Clubs', report.clubs);
  req('01 Initial', 'Project Date', report.projectDate);
  req('01 Initial', 'Project Initiated Date', report.projectInitiatedDate);
  req('01 Initial', 'Venue', report.venue);
  req('01 Initial', 'Avenue', report.avenue);

  req('02 Description', 'Project Description', report.projectDescription);
  req('02 Description', 'Focus Area 1', report.focusArea1);
  req('02 Description', 'Overall Goals and Takeaways', report.overallGoalsAndTakeaways);
  req('02 Description', 'Objective 1', report.objective1);
  req('02 Description', 'How Objective 1 was met', report.howObjective1Met);

  const hasSdg = Object.values(report.sdgSelections).some((v) => v && v.trim() !== '');
  if (!hasSdg) {
    warnings.push({ section: '02 Description', field: 'Sustainable Development Goals', message: 'Select at least one SDG sub-goal.' });
  }
  const hasRotary = report.rotaryFocusAreas.some((v) => v && v.trim() !== '');
  if (!hasRotary) {
    warnings.push({ section: '02 Description', field: 'Rotary Focus Areas', message: 'Select at least one Rotary Focus Area.' });
  }

  req('03 Committee & Attendance', 'Project Chair 01', report.chairs[0]);
  if (!report.committee.some((m) => m.name.trim())) {
    warnings.push({ section: '03 Committee & Attendance', field: 'Project Committee', message: 'Add at least one committee member.' });
  }
  if (!report.rotaractAttendance.some((r) => r.clubName.trim() && r.count.trim())) {
    warnings.push({ section: '03 Committee & Attendance', field: 'Project Attendance', message: 'Enter attendance for at least one club.' });
  }

  if (!report.incomes.some((i) => i.what.trim() || i.amount.trim())) {
    warnings.push({ section: '04 Finance', field: 'Incomes', message: 'Enter at least one income entry (or N/A / 0).' });
  }
  if (!report.expenses.some((e) => e.what.trim() || e.amount.trim())) {
    warnings.push({ section: '04 Finance', field: 'Expenses', message: 'Enter at least one expense entry (or N/A / 0).' });
  }

  req('05 Planning', 'Project Planning', report.projectPlanning);
  if (!report.prPlanTimeline.some((p) => p.trim())) {
    warnings.push({ section: '05 Planning', field: 'Public Relations Plan', message: 'Add at least one PR timeline item.' });
  }
  if (!report.prLinks.some((l) => l.url.trim())) {
    warnings.push({ section: '05 Planning', field: 'Public Relations Links', message: 'Add at least one PR link.' });
  }

  return warnings;
}

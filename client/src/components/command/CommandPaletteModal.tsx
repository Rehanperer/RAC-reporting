import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  FileText,
  Columns2,
  CornerDownLeft,
  Sparkles,
  FileSpreadsheet,
  History,
  Activity,
  Lock,
  Unlock,
  ShieldCheck,
  LayoutGrid,
  Download,
  Printer,
  FileJson,
  FilePlus2,
  FileUp,
  Copy,
  Users,
  Palette,
  Maximize2,
  Sun,
  Moon,
  Monitor,
  RefreshCw,
  HelpCircle,
  Keyboard,
  Wand2,
  StickyNote,
  Grid2x2,
  RotateCcw,
  BookmarkPlus,
  Hash,
  X,
} from 'lucide-react';
import type {
  AuditSummary,
  LockableSectionKey,
  ReportData,
} from '../../../../shared/types';
import {
  LOCKABLE_SECTION_LABELS,
  getActiveSectionLock,
  isFullReportLocked,
  searchInsideReport,
} from '../../../../shared/collab';
import type { BulkTableTarget } from '../../../../shared/bulkImport';
import { WORKSPACE_PRESETS, type WindowKind, type WorkspacePresetId } from '../multitask/windowTypes';
import type { SectionId } from '../form/FormSections';
import type { ThemePreference } from '../../state/useTheme';

export interface CommandSectionDef {
  id: SectionId;
  label: string;
  subItems?: Array<{ id: string; label: string }>;
}

interface CommandPaletteModalProps {
  open: boolean;
  reports: ReportData[];
  activeReport: ReportData;
  activeSection: SectionId;
  sections: CommandSectionDef[];
  audit: AuditSummary;
  appMode: 'data' | 'design';
  focusMode: boolean;
  isCloudMode: boolean;
  theme: ThemePreference;
  onClose: () => void;
  onSwitchReport: (report: ReportData, jumpSection?: SectionId) => void;
  onOpenReportInSplit: (reportId: string, jumpSection?: SectionId) => void;
  onSelectSection: (secId: SectionId, subId?: string) => void;
  onOpenBulkImport: (target: BulkTableTarget) => void;
  onOpenHistory: (tab: 'history' | 'activity') => void;
  onSaveCheckpoint: () => void;
  onToggleSectionLock: (section: LockableSectionKey) => void;
  onToggleFullReportLock: () => void;
  onRunAiWorkflow: (prompt: string) => void;
  onApplyPreset: (preset: WorkspacePresetId) => void;
  onToggleSplitView: () => void;
  onOpenFloatingWindow: (kind: WindowKind) => void;
  onTileWindows: () => void;
  onResetLayout: () => void;
  onExportDocx: () => void;
  onPrintPdf: () => void;
  onExportJson: () => void;
  onOpenAudit: () => void;
  onAutoFix: () => void;
  onNewReport: () => void;
  onDuplicateReport: () => void;
  onImportDocx: () => void;
  onOpenDirectory: () => void;
  onToggleDesignMode: () => void;
  onToggleFocusMode: () => void;
  onSetTheme: (pref: ThemePreference) => void;
  onSyncCloud: () => void;
  onOpenShortcuts: () => void;
  onOpenGuide: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  keywords: string;
  icon: React.ReactNode;
  badge?: string;
  badgeTone?: 'accent' | 'warn' | 'lock' | 'ok';
  shortcut?: string;
  canSplit?: boolean;
  onExecute: () => void;
  onShiftExecute?: () => void;
}

const AI_COMMAND_WORKFLOWS: Array<{ id: string; title: string; subtitle: string; prompt: string }> = [
  {
    id: 'interview',
    title: 'AI: Start Guided Report Interview',
    subtitle: 'Answer 2–3 quick questions and let Copilot draft the full report',
    prompt:
      'Start a Guided Report Interview for my current project! Ask me my preferred writing style and 2–3 short questions at a time to gather everything you need, then write and fill all narrative sections, objectives, SDGs, outcomes, and the Annual Report Summary professionally.',
  },
  {
    id: 'sdgs',
    title: 'AI: Auto-Pick Official SDGs & Rotary Focus',
    subtitle: 'Match exact template SDG sub-goals and Rotary Focus Areas in Section 02',
    prompt:
      'Analyze my current project report and automatically select the most accurate UN Sustainable Development Goal sub-goals (exact official template strings) and 1–3 Rotary Focus Areas directly in Section 02. Explain briefly why each one fits.',
  },
  {
    id: 'polish',
    title: 'AI: Polish & Enrich All Narrative Writing',
    subtitle: 'Upgrade prose with District 3220 citation quality and rich formatting',
    prompt:
      'Review and rewrite all my filled narrative sections (Description, Focus Areas, Goals & Takeaways, SMART Objectives & How Met, Project Planning, Outcomes, Scope for Improvement) in my selected writing style—making them descriptive, District 3220 citation-ready, and richly formatted with bold highlights and structured lists. Update them directly in the report.',
  },
  {
    id: 'summary',
    title: 'AI: Write Annual Report Summary',
    subtitle: 'Draft a crisp publication-ready summary paragraph using live totals',
    prompt:
      'Write a crisp, impactful Annual Report Summary paragraph (75–120 words) highlighting our project outcomes, total participants, volunteer hours, and SDGs met, and fill it directly into the Annual Report Summary section.',
  },
  {
    id: 'audit',
    title: 'AI: District Citation Audit',
    subtitle: 'Score weak areas, missing evidence, and alignment gaps',
    prompt:
      'Perform a thorough Rotaract District Citation Audit on my current report. Identify weak, vague, or missing areas, check objective-to-outcome alignment, highlight any missing mandatory items, and offer concrete improvements I can apply.',
  },
  {
    id: 'pr',
    title: 'AI: Generate PR Plan & Social Captions',
    subtitle: 'Create Pre/During/Post PR timeline and ready-to-post captions',
    prompt:
      'Generate a complete Pre/During/Post PR Plan & Content Timeline for Section 05 and update it in the report, plus write 3 ready-to-post Instagram/LinkedIn captions (Teaser, Event Day, Thank You Recap) in chat.',
  },
  {
    id: 'notes',
    title: 'AI: Parse Rough Notes / WhatsApp Dump',
    subtitle: 'Turn raw meeting notes into structured report sections & tables',
    prompt:
      'I want to paste rough meeting notes / WhatsApp messages about my project. Ask me to paste them now, and once I do, automatically extract and fill every matching section, committee list, attendance, finance items, and outcomes.',
  },
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  reports,
  activeReport,
  activeSection,
  sections,
  audit,
  appMode,
  focusMode,
  isCloudMode,
  theme,
  onClose,
  onSwitchReport,
  onOpenReportInSplit,
  onSelectSection,
  onOpenBulkImport,
  onOpenHistory,
  onSaveCheckpoint,
  onToggleSectionLock,
  onToggleFullReportLock,
  onRunAiWorkflow,
  onApplyPreset,
  onToggleSplitView,
  onOpenFloatingWindow,
  onTileWindows,
  onResetLayout,
  onExportDocx,
  onPrintPdf,
  onExportJson,
  onOpenAudit,
  onAutoFix,
  onNewReport,
  onDuplicateReport,
  onImportDocx,
  onOpenDirectory,
  onToggleDesignMode,
  onToggleFocusMode,
  onSetTheme,
  onSyncCloud,
  onOpenShortcuts,
  onOpenGuide,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const activeLockKey: LockableSectionKey = appMode === 'design' ? 'design' : activeSection;
  const activeSecLock = getActiveSectionLock(activeReport, activeLockKey);
  const fullReportLock = isFullReportLocked(activeReport);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    // 1. Saved Reports + Full-Text Search inside every report
    reports.forEach((rep) => {
      const repName = rep.projectName || rep.title || 'Untitled Report';
      const repLocked = Boolean(isFullReportLocked(rep));
      const isCurrent = rep.id === activeReport.id;
      const contentMatch = q.length >= 2 ? searchInsideReport(rep, q) : null;
      const nameHit = !q || repName.toLowerCase().includes(q) || (rep.avenue || '').toLowerCase().includes(q);

      if (!nameHit && !contentMatch) return;

      list.push({
        id: `rep:${rep.id}`,
        group: contentMatch && !nameHit ? 'Matches Inside Reports' : 'Saved Reports',
        title: repName,
        subtitle: contentMatch
          ? `${contentMatch.fieldLabel}: "${contentMatch.snippet}"`
          : `${rep.avenue || 'General'} · ${rep.projectDate || 'No date'} · ${rep.photos.length} photo(s)`,
        keywords: `${repName} ${rep.avenue} ${rep.venue} ${rep.clubs} switch report open split`,
        icon: repLocked ? <Lock size={14} style={{ color: 'var(--warning)' }} /> : <FileText size={14} />,
        badge: isCurrent ? 'Active' : repLocked ? 'Approved' : undefined,
        badgeTone: repLocked ? 'lock' : 'ok',
        canSplit: true,
        onExecute: () => {
          onClose();
          onSwitchReport(rep, contentMatch?.sectionId);
        },
        onShiftExecute: () => {
          onClose();
          onOpenReportInSplit(rep.id, contentMatch?.sectionId);
        },
      });
    });

    // 2. Sections & Subsections
    sections.forEach((sec) => {
      const secIssues = audit.issues.filter(
        (i) => i.sectionId === sec.id && (i.severity === 'mandatory' || i.severity === 'warning')
      );
      const secLocked = Boolean(getActiveSectionLock(activeReport, sec.id));
      list.push({
        id: `sec:${sec.id}`,
        group: 'Jump to Section',
        title: sec.label,
        subtitle: secLocked ? 'Locked (Read-only)' : `Jump to ${sec.label} in editor`,
        keywords: `section goto jump ${sec.label} ${sec.id}`,
        icon: secLocked ? <Lock size={14} style={{ color: 'var(--warning)' }} /> : <Hash size={14} />,
        badge: secLocked ? 'Locked' : secIssues.length > 0 ? `${secIssues.length}` : undefined,
        badgeTone: secLocked ? 'lock' : secIssues.length > 0 ? 'warn' : undefined,
        onExecute: () => {
          onClose();
          onSelectSection(sec.id);
        },
      });

      sec.subItems?.forEach((sub) => {
        list.push({
          id: `sub:${sec.id}:${sub.id}`,
          group: 'Jump to Section',
          title: `${sec.label} → ${sub.label}`,
          subtitle: 'Scroll directly to card',
          keywords: `subsection ${sec.label} ${sub.label}`,
          icon: <Hash size={13} style={{ opacity: 0.7 }} />,
          onExecute: () => {
            onClose();
            onSelectSection(sec.id, sub.id);
          },
        });
      });
    });

    // 3. Governance, Version History & Activity Trail
    list.push(
      {
        id: 'gov:history',
        group: 'History, Locks & Audit Trail',
        title: 'Open Version History (Time Machine)',
        subtitle: 'Compare field-by-field diffs & restore any previous checkpoint',
        keywords: 'version history snapshots time machine restore diff backup undo',
        icon: <History size={14} style={{ color: 'var(--accent)' }} />,
        shortcut: 'Alt+H',
        onExecute: () => {
          onClose();
          onOpenHistory('history');
        },
      },
      {
        id: 'gov:checkpoint',
        group: 'History, Locks & Audit Trail',
        title: 'Save Named Checkpoint Snapshot Now',
        subtitle: 'Create an instant restore point in Version History',
        keywords: 'save snapshot checkpoint backup version freeze',
        icon: <BookmarkPlus size={14} style={{ color: 'var(--success)' }} />,
        onExecute: () => {
          onClose();
          onSaveCheckpoint();
        },
      },
      {
        id: 'gov:activity',
        group: 'History, Locks & Audit Trail',
        title: 'Open Activity Audit Trail',
        subtitle: 'See who edited, locked, imported, or exported reports',
        keywords: 'activity log audit trail timeline secretary treasurer history',
        icon: <Activity size={14} style={{ color: 'var(--accent)' }} />,
        onExecute: () => {
          onClose();
          onOpenHistory('activity');
        },
      },
      {
        id: 'gov:lock-sec',
        group: 'History, Locks & Audit Trail',
        title:
          activeSecLock?.scope === 'section'
            ? `Unlock ${LOCKABLE_SECTION_LABELS[activeLockKey]}`
            : `Lock ${LOCKABLE_SECTION_LABELS[activeLockKey]}`,
        subtitle:
          activeSecLock?.scope === 'section'
            ? `Currently locked by ${activeSecLock.entry.lockedBy}`
            : 'Prevent accidental edits to this section (Treasurer / Secretary control)',
        keywords: 'lock unlock freeze protect section treasurer secretary',
        icon:
          activeSecLock?.scope === 'section' ? (
            <Unlock size={14} style={{ color: 'var(--success)' }} />
          ) : (
            <Lock size={14} style={{ color: 'var(--warning)' }} />
          ),
        onExecute: () => {
          onClose();
          onToggleSectionLock(activeLockKey);
        },
      },
      {
        id: 'gov:lock-report',
        group: 'History, Locks & Audit Trail',
        title: fullReportLock ? 'Unlock Approved Report' : 'Approve & Lock Entire Report',
        subtitle: fullReportLock
          ? `Approved & locked by ${fullReportLock.lockedBy} — click to unlock`
          : 'Make entire report read-only for final archival (export & print remain available)',
        keywords: 'approve lock report final freeze secretary unlock',
        icon: fullReportLock ? (
          <Unlock size={14} style={{ color: 'var(--success)' }} />
        ) : (
          <ShieldCheck size={14} style={{ color: 'var(--warning)' }} />
        ),
        badge: fullReportLock ? 'Locked' : undefined,
        badgeTone: 'lock',
        onExecute: () => {
          onClose();
          onToggleFullReportLock();
        },
      }
    );

    // 4. Smart Excel / Google Sheets Bulk Importer
    const bulkActions: Array<{ target: BulkTableTarget; title: string; subtitle: string; kw: string }> = [
      { target: 'committee', title: 'Bulk Paste Committee Members (Excel / Sheets)', subtitle: 'Import Name, Job Role & Volunteer Hours from spreadsheet', kw: 'excel sheets csv paste committee members volunteers' },
      { target: 'incomes', title: 'Bulk Paste Finance Incomes (Excel / Sheets)', subtitle: 'Import What, Date & Amount with automatic currency cleanup', kw: 'excel sheets csv paste finance incomes money treasurer' },
      { target: 'expenses', title: 'Bulk Paste Finance Expenses (Excel / Sheets)', subtitle: 'Import What, Date & Amount with automatic date & LKR cleanup', kw: 'excel sheets csv paste finance expenses receipts treasurer' },
      { target: 'rotaractAttendance', title: 'Bulk Paste Rotaract Club Attendance', subtitle: 'Paste club names & participant counts from Google Forms/Sheets', kw: 'excel sheets csv paste rotaract attendance clubs' },
      { target: 'otherAttendance', title: 'Bulk Paste Other Attendance', subtitle: 'Paste Rotary, Interact, guest or partner attendance counts', kw: 'excel sheets csv paste other attendance guests' },
      { target: 'prLinks', title: 'Bulk Paste PR Links (Instagram / TikTok / FB)', subtitle: 'Paste URLs, Pre/During/Post phase & Paid YES/NO columns', kw: 'excel sheets csv paste pr links social media urls' },
    ];
    bulkActions.forEach((b) => {
      list.push({
        id: `bulk:${b.target}`,
        group: 'Smart Excel / Sheets Bulk Paste',
        title: b.title,
        subtitle: b.subtitle,
        keywords: b.kw,
        icon: <FileSpreadsheet size={14} style={{ color: 'var(--success)' }} />,
        onExecute: () => {
          onClose();
          onOpenBulkImport(b.target);
        },
      });
    });

    // 5. AI Copilot Workflows
    AI_COMMAND_WORKFLOWS.forEach((wf) => {
      list.push({
        id: `ai:${wf.id}`,
        group: 'AI Copilot Workflows',
        title: wf.title,
        subtitle: wf.subtitle,
        keywords: `ai copilot groq write ${wf.title} ${wf.subtitle}`,
        icon: <Sparkles size={14} style={{ color: '#a855f7' }} />,
        onExecute: () => {
          onClose();
          onRunAiWorkflow(wf.prompt);
        },
      });
    });

    // 6. Multitasking & Layouts
    list.push(
      {
        id: 'mt:split',
        group: 'Multitasking & Layouts',
        title: 'Toggle Side-by-Side Split View',
        subtitle: 'Compare or edit two reports or sections simultaneously',
        keywords: 'split view dual screen multitasking compare',
        icon: <Columns2 size={14} />,
        shortcut: 'Alt+S',
        onExecute: () => {
          onClose();
          onToggleSplitView();
        },
      },
      {
        id: 'mt:notes',
        group: 'Multitasking & Layouts',
        title: 'Open Scratchpad & Meeting Notes Window',
        subtitle: 'Floating notes pad with 1-click Send to AI Copilot',
        keywords: 'notes scratchpad whatsapp floating window',
        icon: <StickyNote size={14} />,
        shortcut: 'Alt+N',
        onExecute: () => {
          onClose();
          onOpenFloatingWindow('scratchpad');
        },
      },
      {
        id: 'mt:tile',
        group: 'Multitasking & Layouts',
        title: 'Tile Open Floating Windows',
        subtitle: 'Auto-arrange floating windows into a clean non-overlapping grid',
        keywords: 'tile arrange windows multitasking',
        icon: <Grid2x2 size={14} />,
        onExecute: () => {
          onClose();
          onTileWindows();
        },
      },
      {
        id: 'mt:reset',
        group: 'Multitasking & Layouts',
        title: 'Reset Workspace Layout',
        subtitle: 'Restore default Classic Studio split',
        keywords: 'reset layout workspace default',
        icon: <RotateCcw size={14} />,
        onExecute: () => {
          onClose();
          onResetLayout();
        },
      }
    );

    WORKSPACE_PRESETS.forEach((p) => {
      list.push({
        id: `preset:${p.id}`,
        group: 'Multitasking & Layouts',
        title: `Layout Preset: ${p.name}`,
        subtitle: p.description,
        keywords: `layout preset multitasking ${p.name} ${p.description}`,
        icon: <LayoutGrid size={14} />,
        onExecute: () => {
          onClose();
          onApplyPreset(p.id);
        },
      });
    });

    // 7. File, Export & Studio Actions
    list.push(
      {
        id: 'act:export-docx',
        group: 'Export & Studio Actions',
        title: 'Export Word Document (.docx)',
        subtitle: 'Generate official template-mutated Word report',
        keywords: 'export download word docx file save',
        icon: <Download size={14} style={{ color: 'var(--accent)' }} />,
        shortcut: '⌘E',
        onExecute: () => {
          onClose();
          onExportDocx();
        },
      },
      {
        id: 'act:print-pdf',
        group: 'Export & Studio Actions',
        title: 'Print / Save as PDF',
        subtitle: 'Open clean print-ready PDF dialog',
        keywords: 'print pdf save export',
        icon: <Printer size={14} />,
        shortcut: '⌘P',
        onExecute: () => {
          onClose();
          onPrintPdf();
        },
      },
      {
        id: 'act:export-json',
        group: 'Export & Studio Actions',
        title: 'Download JSON Backup',
        subtitle: 'Save structured report data to your computer',
        keywords: 'json backup export data',
        icon: <FileJson size={14} />,
        onExecute: () => {
          onClose();
          onExportJson();
        },
      },
      {
        id: 'act:audit',
        group: 'Export & Studio Actions',
        title: 'Open Smart Pre-Submission Audit',
        subtitle: `${audit.completionPct}% complete · ${audit.mandatoryMissing} mandatory missing`,
        keywords: 'audit check readiness missing mandatory validate',
        icon: <ShieldCheck size={14} style={{ color: 'var(--accent)' }} />,
        onExecute: () => {
          onClose();
          onOpenAudit();
        },
      },
      {
        id: 'act:autofix',
        group: 'Export & Studio Actions',
        title: 'Auto-Fix URLs & Extra Spacing',
        subtitle: 'Safely add https:// prefixes and trim double spaces',
        keywords: 'autofix fix urls spacing clean',
        icon: <Wand2 size={14} />,
        onExecute: () => {
          onClose();
          onAutoFix();
        },
      },
      {
        id: 'act:new',
        group: 'Export & Studio Actions',
        title: 'Create New Blank Report',
        subtitle: 'Start a fresh report from the official Rotaract template',
        keywords: 'new blank create report project',
        icon: <FilePlus2 size={14} />,
        onExecute: () => {
          onClose();
          onNewReport();
        },
      },
      {
        id: 'act:dup',
        group: 'Export & Studio Actions',
        title: 'Duplicate Current Report',
        subtitle: 'Clone this report as a starting point for a recurring project',
        keywords: 'duplicate clone copy report',
        icon: <Copy size={14} />,
        onExecute: () => {
          onClose();
          onDuplicateReport();
        },
      },
      {
        id: 'act:import-docx',
        group: 'Export & Studio Actions',
        title: 'Import Existing Word Report (.docx)',
        subtitle: 'Parse text, tables, SDGs & photos from an existing DOCX',
        keywords: 'import docx word upload existing report',
        icon: <FileUp size={14} />,
        onExecute: () => {
          onClose();
          onImportDocx();
        },
      },
      {
        id: 'act:directory',
        group: 'Export & Studio Actions',
        title: 'Open Club Directory & Frequent Partners',
        subtitle: 'Manage reusable members, clubs, partners & beneficiaries',
        keywords: 'directory members clubs partners beneficiaries',
        icon: <Users size={14} />,
        shortcut: 'Alt+D',
        onExecute: () => {
          onClose();
          onOpenDirectory();
        },
      },
      {
        id: 'act:design',
        group: 'Export & Studio Actions',
        title: appMode === 'design' ? 'Switch to Data Entry Mode' : 'Switch to Design Mode',
        subtitle: 'Directly edit visual layout, logos, margins, colors & page breaks',
        keywords: 'design mode data entry layout style visual',
        icon: <Palette size={14} />,
        shortcut: 'Alt+M',
        onExecute: () => {
          onClose();
          onToggleDesignMode();
        },
      },
      {
        id: 'act:focus',
        group: 'Export & Studio Actions',
        title: focusMode ? 'Exit Focus / Zen Mode' : 'Enter Focus / Zen Writing Mode',
        subtitle: 'Distraction-free full-width form writing',
        keywords: 'focus zen writing distraction free mode',
        icon: <Maximize2 size={14} />,
        shortcut: '⌘\\',
        onExecute: () => {
          onClose();
          onToggleFocusMode();
        },
      },
      {
        id: 'act:theme-dark',
        group: 'Appearance & Help',
        title: 'Theme: Dark Mode',
        subtitle: theme === 'dark' ? 'Currently active' : 'Switch interface to dark theme',
        keywords: 'theme dark mode appearance night',
        icon: <Moon size={14} />,
        onExecute: () => {
          onClose();
          onSetTheme('dark');
        },
      },
      {
        id: 'act:theme-light',
        group: 'Appearance & Help',
        title: 'Theme: Light Mode',
        subtitle: theme === 'light' ? 'Currently active' : 'Switch interface to light theme',
        keywords: 'theme light mode appearance day',
        icon: <Sun size={14} />,
        onExecute: () => {
          onClose();
          onSetTheme('light');
        },
      },
      {
        id: 'act:theme-sys',
        group: 'Appearance & Help',
        title: 'Theme: Match System Preference',
        subtitle: theme === 'system' ? 'Currently active' : 'Follow OS light/dark setting automatically',
        keywords: 'theme system auto appearance',
        icon: <Monitor size={14} />,
        onExecute: () => {
          onClose();
          onSetTheme('system');
        },
      },
      {
        id: 'act:shortcuts',
        group: 'Appearance & Help',
        title: 'View All Keyboard Shortcuts',
        subtitle: 'Open full keyboard shortcut cheat-sheet',
        keywords: 'keyboard shortcuts hotkeys keys help',
        icon: <Keyboard size={14} />,
        shortcut: '⌘/',
        onExecute: () => {
          onClose();
          onOpenShortcuts();
        },
      },
      {
        id: 'act:guide',
        group: 'Appearance & Help',
        title: 'Open Interactive Guide & Walkthrough',
        subtitle: 'Guided tour of Rotaract Report Studio',
        keywords: 'guide onboarding tour help walkthrough',
        icon: <HelpCircle size={14} />,
        onExecute: () => {
          onClose();
          onOpenGuide();
        },
      }
    );

    if (isCloudMode) {
      list.push({
        id: 'act:sync',
        group: 'Export & Studio Actions',
        title: 'Sync Latest Club Reports from Cloud',
        subtitle: 'Pull newest changes from Neon Shared Workspace',
        keywords: 'sync cloud refresh pull neon teammates',
        icon: <RefreshCw size={14} />,
        onExecute: () => {
          onClose();
          onSyncCloud();
        },
      });
    }

    if (!q) {
      // Curated quick landing list when search bar is empty
      const priorityGroups = new Set([
        'Saved Reports',
        'History, Locks & Audit Trail',
        'Smart Excel / Sheets Bulk Paste',
        'AI Copilot Workflows',
        'Multitasking & Layouts',
        'Export & Studio Actions',
      ]);
      return list.filter((item) => priorityGroups.has(item.group)).slice(0, 32);
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = list
      .map((item) => {
        const hay = `${item.title} ${item.subtitle || ''} ${item.keywords} ${item.group}`.toLowerCase();
        const allMatch = tokens.every((t) => hay.includes(t));
        if (!allMatch) return null;
        let score = 0;
        if (item.title.toLowerCase().startsWith(q)) score += 100;
        else if (item.title.toLowerCase().includes(q)) score += 50;
        if (item.group === 'Matches Inside Reports') score += 45;
        if (item.group === 'Saved Reports') score += 35;
        return { item, score };
      })
      .filter((x): x is { item: PaletteItem; score: number } => Boolean(x))
      .sort((a, b) => b.score - a.score);

    return scored.slice(0, 28).map((s) => s.item);
  }, [
    query,
    reports,
    activeReport,
    sections,
    audit,
    activeLockKey,
    activeSecLock,
    fullReportLock,
    appMode,
    focusMode,
    isCloudMode,
    theme,
    onClose,
    onSwitchReport,
    onOpenReportInSplit,
    onSelectSection,
    onOpenBulkImport,
    onOpenHistory,
    onSaveCheckpoint,
    onToggleSectionLock,
    onToggleFullReportLock,
    onRunAiWorkflow,
    onApplyPreset,
    onToggleSplitView,
    onOpenFloatingWindow,
    onTileWindows,
    onResetLayout,
    onExportDocx,
    onPrintPdf,
    onExportJson,
    onOpenAudit,
    onAutoFix,
    onNewReport,
    onDuplicateReport,
    onImportDocx,
    onOpenDirectory,
    onToggleDesignMode,
    onToggleFocusMode,
    onSetTheme,
    onSyncCloud,
    onOpenShortcuts,
    onOpenGuide,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const container = listRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-cmd-idx="${selectedIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx, open]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (items.length === 0 ? 0 : (i - 1 + items.length) % items.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const current = items[selectedIdx];
      if (!current) return;
      if (e.shiftKey && current.onShiftExecute) {
        current.onShiftExecute();
      } else {
        current.onExecute();
      }
    }
  };

  let lastGroup = '';

  return (
    <div className="modal-backdrop cmd-backdrop" onClick={onClose}>
      <div
        className="cmd-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Global Command Palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="cmd-search-bar">
          <Search size={17} className="cmd-search-icon" />
          <input
            ref={inputRef}
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search reports, text inside reports, sections, AI workflows, bulk paste, locks, layouts..."
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="pane-icon-btn"
              onClick={() => setQuery('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
          <kbd className="cmd-kbd">Esc</kbd>
        </div>

        <div className="cmd-results" ref={listRef}>
          {items.length === 0 ? (
            <div className="cmd-empty">
              <Search size={22} style={{ opacity: 0.4, marginBottom: 8 }} />
              <div style={{ fontWeight: 600 }}>No matching reports or commands</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                Try searching for a venue, member name, "excel", "history", "lock", "sdg", or "split".
              </div>
            </div>
          ) : (
            items.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const isSelected = idx === selectedIdx;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && <div className="cmd-group-label">{item.group}</div>}
                  <div
                    data-cmd-idx={idx}
                    className={`cmd-item${isSelected ? ' active' : ''}`}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => item.onExecute()}
                  >
                    <span className="cmd-item-icon">{item.icon}</span>
                    <div className="cmd-item-text">
                      <div className="cmd-item-title">
                        <span>{item.title}</span>
                        {item.badge && (
                          <span className={`cmd-badge ${item.badgeTone || 'accent'}`}>
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && <div className="cmd-item-sub">{item.subtitle}</div>}
                    </div>
                    <div className="cmd-item-right">
                      {item.canSplit && item.onShiftExecute && (
                        <button
                          type="button"
                          className="cmd-split-btn"
                          title="Open in Side-by-Side Split View (Shift + Enter)"
                          onClick={(e) => {
                            e.stopPropagation();
                            item.onShiftExecute?.();
                          }}
                        >
                          <Columns2 size={12} />
                          <span>Split</span>
                        </button>
                      )}
                      {item.shortcut && <kbd className="cmd-kbd">{item.shortcut}</kbd>}
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="cmd-footer">
          <span>
            <kbd className="cmd-kbd">↑↓</kbd> Navigate
          </span>
          <span>
            <kbd className="cmd-kbd">
              <CornerDownLeft size={10} />
            </kbd>{' '}
            Run / Open
          </span>
          <span>
            <kbd className="cmd-kbd">Shift + ↵</kbd> Open Report in Split View
          </span>
          <span style={{ marginLeft: 'auto', opacity: 0.75 }}>
            {reports.length} report{reports.length === 1 ? '' : 's'} indexed
          </span>
        </div>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  Sparkles,
  ArrowRight,
  ArrowLeft,
  X,
  CheckCircle2,
  Compass,
  BookOpen,
  FileText,
  Palette,
  Camera,
  ShieldCheck,
  Download,
  Users,
  Keyboard,
  FileSpreadsheet,
  Columns2,
  Search,
  History,
  Lock,
  Play,
} from 'lucide-react';
import type { SectionId } from '../form/FormSections';
import { SHORTCUT_GROUPS } from './KeyboardShortcutsModal';

export type TourTryAction =
  | 'import_docx'
  | 'bulk_paste'
  | 'directory'
  | 'ai'
  | 'split'
  | 'command_palette'
  | 'history'
  | 'audit';

export type TourCategory = 'write' | 'power' | 'collab';

export interface TourStep {
  id: string;
  category: TourCategory;
  targetSelector: string;
  fallbackSelector?: string;
  mobileTargetSelector?: string;
  title: string;
  badge: string;
  description: string;
  tip: string;
  icon: React.ReactNode;
  tryAction?: {
    action: TourTryAction;
    label: string;
  };
  prepare?: {
    appMode?: 'data' | 'design';
    section?: SectionId;
    focusMode?: boolean;
    needSidebar?: boolean;
    needPreview?: boolean;
    needInspector?: boolean;
  };
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'workspace',
    category: 'write',
    targetSelector: '[data-tour="btn-new-project"]',
    fallbackSelector: '[data-tour="report-switcher"]',
    mobileTargetSelector: '.mobile-project-pill',
    title: 'Create, Switch & Import Word (.docx) Reports',
    badge: '1 of 12 · Workspace',
    description:
      'Start a blank report, load a sample report, or import an existing finished Word (.docx) report—extracting all text, tables, SDGs, and photos automatically. Everything autosaves and syncs to your Shared Club Workspace.',
    tip: 'Click the project title pill beside "+ New" to switch, duplicate, or manage all club reports.',
    icon: <FileText size={16} />,
    tryAction: { action: 'import_docx', label: 'Try Importing a .docx Report' },
    prepare: { appMode: 'data', section: 'sec01', focusMode: false, needSidebar: true, needPreview: true },
  },
  {
    id: 'sidebar',
    category: 'write',
    targetSelector: '[data-tour="sidebar-nav"]',
    mobileTargetSelector: '.mobile-section-strip',
    title: 'Sections, Sub-Sections & Lock / Issue Badges',
    badge: '2 of 12 · Navigation',
    description:
      'Every section of the official Rotaract template lives here. Expand sections like 02 Description, 03 Committee, or 04 Finance to jump straight to any sub-part without scrolling.',
    tip: 'Green ✓ means ready, amber numbers highlight items to review, and a lock icon shows Treasurer/Secretary-locked sections.',
    icon: <Compass size={16} />,
    prepare: { appMode: 'data', section: 'sec02', focusMode: false, needSidebar: true },
  },
  {
    id: 'rich-editor',
    category: 'write',
    targetSelector: '[data-tour="editor-pane"]',
    mobileTargetSelector: '.editor-pane',
    title: 'Rich Text Toolbar & Smart Paste',
    badge: '3 of 12 · Writing',
    description:
      'Format descriptions, objectives, and plans with bold, italic, headings, bullet/numbered lists, colors, quotes, and links—or paste directly from Microsoft Word, Google Docs, or ChatGPT with formatting preserved.',
    tip: 'Full Sinhala, Tamil, RTL, and emoji support is built in. Template hints stay visible while typing and are stripped automatically on DOCX export.',
    icon: <BookOpen size={16} />,
    prepare: { appMode: 'data', section: 'sec02', focusMode: false, needSidebar: true },
  },
  {
    id: 'bulk-import',
    category: 'write',
    targetSelector: '[data-tour="btn-bulk-paste"]',
    fallbackSelector: '[data-tour="editor-pane"]',
    mobileTargetSelector: '[data-tour="btn-bulk-paste"]',
    title: 'Smart Excel / Google Sheets Bulk Paste',
    badge: '4 of 12 · Bulk Import',
    description:
      'Never type 30 committee members, attendance counts, or treasurer expenses by hand! Click "Paste Excel / Sheets" on any table to paste directly from Excel, Google Sheets, or Google Forms—or upload CSV/TSV.',
    tip: 'Automatically maps columns, cleans "LKR 15,000.00" amounts, normalizes dates, fixes bare PR URLs, and auto-fills member roles from your Club Directory.',
    icon: <FileSpreadsheet size={16} />,
    tryAction: { action: 'bulk_paste', label: 'Try Smart Excel / Sheets Paste' },
    prepare: { appMode: 'data', section: 'sec03', focusMode: false, needSidebar: true },
  },
  {
    id: 'directory',
    category: 'write',
    targetSelector: '[data-tour="btn-directory"]',
    mobileTargetSelector: '.mobile-topbar-actions',
    title: 'Auto-Learning Club Directory',
    badge: '5 of 12 · Directory',
    description:
      'Stop retyping the same member names, roles, Rotaract clubs, beneficiaries, and partners. Your Club Directory automatically learns from every saved report and surfaces 1-click "+ Name" chips and autocomplete.',
    tip: 'Works hand-in-hand with Bulk Paste to auto-fill missing roles whenever you paste a volunteer name.',
    icon: <Users size={16} />,
    tryAction: { action: 'directory', label: 'Open Club Directory' },
    prepare: { appMode: 'data', section: 'sec03', focusMode: false },
  },
  {
    id: 'ai-copilot',
    category: 'power',
    targetSelector: '[data-tour="btn-ai-copilot"]',
    mobileTargetSelector: '.mobile-tab-btn.ai',
    title: 'Rotaract AI Copilot (Interview, Write & Automate)',
    badge: '6 of 12 · AI Copilot',
    description:
      'Click AI (or press Alt + I) to start a Guided Report Interview, auto-pick exact official UN SDG sub-goals & Rotary Focus Areas, polish prose in 4 writing styles, parse rough WhatsApp notes, or run a District Citation Audit.',
    tip: 'Every AI edit automatically creates a Version History backup AND gives you an instant 1-click Undo button.',
    icon: <Sparkles size={16} />,
    tryAction: { action: 'ai', label: 'Open AI Copilot' },
    prepare: { appMode: 'data', section: 'sec02', focusMode: false },
  },
  {
    id: 'multitasking',
    category: 'power',
    targetSelector: '[data-tour="multitask-controls"]',
    fallbackSelector: '.workspace-tabbar',
    mobileTargetSelector: '.mobile-bottom-nav',
    title: 'Multi-Report Tabs, Split View & Floating Windows',
    badge: '7 of 12 · Multitasking',
    description:
      'Keep multiple reports open as tabs, drag any tab to the left or right edge to compare side-by-side in Split View, pop out 8-way resizable Floating Windows, jot meeting notes in Scratchpad, or switch 5 Layout Presets.',
    tip: 'Inside Scratchpad Notes, click "Send to AI Copilot" to turn raw WhatsApp updates straight into filled report sections.',
    icon: <Columns2 size={16} />,
    tryAction: { action: 'split', label: 'Toggle Side-by-Side Split View' },
    prepare: { appMode: 'data', section: 'sec02', focusMode: false, needPreview: true },
  },
  {
    id: 'command-palette',
    category: 'power',
    targetSelector: '[data-tour="btn-cmd-palette"]',
    fallbackSelector: '.workspace-tabbar',
    mobileTargetSelector: '.mobile-topbar-actions',
    title: 'Global Command Palette (⌘/Ctrl + K)',
    badge: '8 of 12 · Spotlight Search',
    description:
      'Press ⌘/Ctrl + K anytime to search full text inside every saved report (venues, members, expenses, partners), jump to any subsection, launch AI workflows, bulk paste tables, toggle locks, or switch themes.',
    tip: 'Press Enter on a report to jump directly to the matched section—or Shift + Enter to open it side-by-side in Split View!',
    icon: <Search size={16} />,
    tryAction: { action: 'command_palette', label: 'Try Opening ⌘K Palette' },
    prepare: { appMode: 'data', section: 'sec01', focusMode: false },
  },
  {
    id: 'collab-locks',
    category: 'collab',
    targetSelector: '[data-tour="btn-history"]',
    fallbackSelector: '[data-tour="lock-controls"]',
    mobileTargetSelector: '.mobile-topbar-actions',
    title: 'Version History, Section Locks & Live Presence',
    badge: '9 of 12 · Governance',
    description:
      'Open History (Alt + H) to save named checkpoints, compare field-by-field diffs, restore earlier versions, and inspect the Activity Audit Trail. Lock verified sections (like Finance) or Approve & Lock the entire report.',
    tip: 'When teammates edit the same cloud report, live presence avatars show which section they are in and warn you before conflicts happen.',
    icon: <History size={16} />,
    tryAction: { action: 'history', label: 'Open Version History & Activity' },
    prepare: { appMode: 'data', section: 'sec04', focusMode: false, needSidebar: true },
  },
  {
    id: 'photos',
    category: 'collab',
    targetSelector: '[data-tour="editor-pane"]',
    mobileTargetSelector: '.editor-pane',
    title: 'Section 08: Event Photos & Free Page Canvas',
    badge: '10 of 12 · Photographs',
    description:
      'Drag & drop multiple JPG, PNG, WEBP, or iPhone HEIC photos. Orientation & compression happen automatically, and you can crop, rotate, caption, group (Pre/During/Post), pick 1/2/4/6 grids, or freely drag & snap on a page canvas.',
    tip: 'Photos stay cleanly inside Word page margins and sync across club devices via Vercel Blob.',
    icon: <Camera size={16} />,
    prepare: { appMode: 'data', section: 'sec08', focusMode: false, needSidebar: true },
  },
  {
    id: 'design-mode',
    category: 'collab',
    targetSelector: '[data-tour="design-mode-btn"]',
    mobileTargetSelector: '.mobile-bottom-nav',
    title: 'Word-Like Design Mode & Page Break Controls',
    badge: '11 of 12 · Visual Editor',
    description:
      'Switch to Design Mode to edit right on the white page, move or resize logos, insert text boxes or images, or click the blue Page Break / Merge pills between sections so nothing spills onto stray blank pages.',
    tip: 'Supports full Undo/Redo (⌘/Ctrl+Z), named club templates, and 1-click Reset back to the untouched official template.',
    icon: <Palette size={16} />,
    prepare: { appMode: 'design', section: 'sec01', focusMode: false, needInspector: true },
  },
  {
    id: 'audit-export',
    category: 'collab',
    targetSelector: '[data-tour="btn-export"]',
    fallbackSelector: '[data-tour="btn-readiness"]',
    mobileTargetSelector: '.mobile-tab-btn.export',
    title: 'Smart Pre-Submission Audit & Exact DOCX / PDF',
    badge: '12 of 12 · Export',
    description:
      'Click the readiness % pill for a Smart Audit (missing mandatory fields, duplicate committee names, date mistakes & 1-click URL auto-fix). Export DOCX mutates a fresh copy of the official template with zero clipping—or save as PDF.',
    tip: 'Reopen this guide anytime from ⋯ → Interactive Guide & Tour, or press ⌘/Ctrl + / for all keyboard shortcuts.',
    icon: <Download size={16} />,
    tryAction: { action: 'audit', label: 'Run Smart Audit Now' },
    prepare: { appMode: 'data', section: 'sec01', focusMode: false, needSidebar: true, needPreview: true },
  },
];

const GUIDE_CATEGORIES: Array<{ id: TourCategory; title: string; subtitle: string }> = [
  { id: 'write', title: 'Write, Import & Structure', subtitle: 'Steps 1–5 · Fast data entry & Excel/DOCX import' },
  { id: 'power', title: 'AI Copilot, Multitasking & Search', subtitle: 'Steps 6–8 · Automate writing & work side-by-side' },
  { id: 'collab', title: 'Collaborate, Design & Export', subtitle: 'Steps 9–12 · Locks, history, photos & clean DOCX' },
];

interface OnboardingWelcomeModalProps {
  memberName?: string;
  isCloudMode: boolean;
  onStartTour: () => void;
  onLoadSampleAndTour: () => void;
  onDismiss: () => void;
}

export const OnboardingWelcomeModal: React.FC<OnboardingWelcomeModalProps> = ({
  memberName,
  isCloudMode,
  onStartTour,
  onLoadSampleAndTour,
  onDismiss,
}) => {
  return (
    <div className="modal-backdrop" style={{ zIndex: 170 }} onClick={onDismiss}>
      <div className="modal-card onboarding-welcome-card" style={{ overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="onboarding-hero">
          <div className="onboarding-hero-icon">
            <Sparkles size={22} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, letterSpacing: '-0.01em' }}>
              Welcome{memberName ? `, ${memberName}` : ''} to Rotaract Report Studio
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {isCloudMode
                ? 'Connected to the Shared Club Workspace — live teammate presence, cloud autosave, and instant sync.'
                : 'Author official Rotaract reports fast with AI Copilot, Excel bulk paste, multitasking, and exact template DOCX export.'}
            </p>
          </div>
        </div>

        <div className="onboarding-feature-grid">
          <div className="onboarding-feature-pill">
            <FileSpreadsheet size={15} style={{ color: 'var(--success)', flexShrink: 0 }} />
            <div>
              <strong>Rich Text &amp; Excel Bulk Paste</strong>
              <span>Paste formatted docs or bulk Excel / Google Sheets tables in seconds</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <Sparkles size={15} style={{ color: '#a855f7', flexShrink: 0 }} />
            <div>
              <strong>Rotaract AI Copilot</strong>
              <span>Guided interviews, auto-picked UN SDGs, prose polish &amp; 1-click Undo</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <Columns2 size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div>
              <strong>Multitasking &amp; ⌘K Search</strong>
              <span>Multi-report tabs, drag-to-snap Split View, floating windows &amp; global search</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <Lock size={15} style={{ color: 'var(--warning)', flexShrink: 0 }} />
            <div>
              <strong>Version History &amp; Section Locks</strong>
              <span>Time-machine diffs, live presence, Activity Trail &amp; Treasurer/Secretary locks</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <Palette size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div>
              <strong>Word-Like Design Mode</strong>
              <span>Edit on-page, move logos, insert blocks &amp; control page breaks</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <ShieldCheck size={15} style={{ color: 'var(--success)', flexShrink: 0 }} />
            <div>
              <strong>Import &amp; Exact Template DOCX</strong>
              <span>Import existing .docx, run Smart Audit &amp; export untouched template</span>
            </div>
          </div>
        </div>

        <div className="onboarding-welcome-actions">
          <button type="button" className="btn btn-primary" style={{ flex: 1, padding: '9px 14px' }} onClick={onStartTour}>
            <Compass size={15} /> Start Interactive Tour ({TOUR_STEPS.length} Steps)
          </button>
          <button type="button" className="btn" style={{ flex: 1, padding: '9px 14px' }} onClick={onLoadSampleAndTour}>
            <Sparkles size={15} /> Load Sample Report &amp; Tour
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingBottom: 8, flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Reopen anytime via <strong>⋯ → Interactive Guide</strong> or press <code>⌘K</code>.
          </span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: 'transparent', borderColor: 'transparent', color: 'var(--text-secondary)' }}
            onClick={onDismiss}
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
};

interface InteractiveTourOverlayProps {
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onComplete: () => void;
  onTryAction?: (action: TourTryAction) => void;
  onLoadSample?: () => void;
  hasSampleLoaded?: boolean;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const InteractiveTourOverlay: React.FC<InteractiveTourOverlayProps> = ({
  stepIndex,
  onStepChange,
  onComplete,
  onTryAction,
  onLoadSample,
  hasSampleLoaded,
}) => {
  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [vw, setVw] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [vh, setVh] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 800));

  const measureTarget = useCallback(() => {
    const curW = window.innerWidth;
    const curH = window.innerHeight;
    setVw(curW);
    setVh(curH);

    const selectors =
      curW <= 768
        ? [step.mobileTargetSelector, step.targetSelector, step.fallbackSelector]
        : [step.targetSelector, step.fallbackSelector];

    let foundEl: HTMLElement | null = null;
    for (const sel of selectors) {
      if (!sel) continue;
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 8 && rect.height >= 8) {
          foundEl = el;
          break;
        }
      }
    }

    if (!foundEl) {
      setTargetRect(null);
      return;
    }
    const r = foundEl.getBoundingClientRect();
    const pad = 6;
    const top = Math.max(4, r.top - pad);
    const left = Math.max(4, r.left - pad);
    const right = Math.min(curW - 4, r.right + pad);
    const bottom = Math.min(curH - 4, r.bottom + pad);
    setTargetRect({
      top,
      left,
      width: Math.max(24, right - left),
      height: Math.max(24, bottom - top),
    });
  }, [step.fallbackSelector, step.mobileTargetSelector, step.targetSelector]);

  useLayoutEffect(() => {
    measureTarget();
    const raf = window.requestAnimationFrame(measureTarget);
    const timer = window.setTimeout(measureTarget, 160);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [measureTarget, stepIndex]);

  // Keyboard navigation for tour: ArrowRight, ArrowLeft, Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onComplete();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (stepIndex < TOUR_STEPS.length - 1) onStepChange(stepIndex + 1);
        else onComplete();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (stepIndex > 0) onStepChange(stepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepIndex, onStepChange, onComplete]);

  // Smart card placement so the tour card NEVER clips off-screen at any window width!
  const cardW = Math.min(404, vw - 24);
  const cardEstH = 318;
  const gap = 14;

  let cardStyle: React.CSSProperties;
  if (!targetRect) {
    cardStyle = {
      width: cardW,
      left: Math.max(12, Math.round((vw - cardW) / 2)),
      top: Math.max(12, Math.round((vh - cardEstH) / 2)),
    };
  } else {
    const spaceBelow = vh - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = vw - (targetRect.left + targetRect.width);
    const spaceLeft = targetRect.left;

    let left = Math.round(targetRect.left + targetRect.width / 2 - cardW / 2);
    let top = Math.round(targetRect.top + targetRect.height + gap);

    if (targetRect.width > vw * 0.45 && targetRect.height > vh * 0.45) {
      if (spaceRight >= cardW + gap + 12) {
        left = targetRect.left + targetRect.width + gap;
        top = Math.max(66, Math.min(vh - cardEstH - 16, targetRect.top + 24));
      } else if (spaceLeft >= cardW + gap + 12) {
        left = targetRect.left - cardW - gap;
        top = Math.max(66, Math.min(vh - cardEstH - 16, targetRect.top + 24));
      } else {
        left = Math.round((vw - cardW) / 2);
        top = Math.max(16, vh - cardEstH - 22);
      }
    } else if (spaceBelow >= cardEstH + gap + 12) {
      top = targetRect.top + targetRect.height + gap;
    } else if (spaceAbove >= cardEstH + gap + 12) {
      top = targetRect.top - cardEstH - gap;
    } else if (spaceRight >= cardW + gap + 12) {
      left = targetRect.left + targetRect.width + gap;
      top = Math.max(16, Math.min(vh - cardEstH - 16, targetRect.top));
    } else if (spaceLeft >= cardW + gap + 12) {
      left = targetRect.left - cardW - gap;
      top = Math.max(16, Math.min(vh - cardEstH - 16, targetRect.top));
    } else {
      left = Math.round((vw - cardW) / 2);
      top = Math.max(16, vh - cardEstH - 16);
    }

    left = Math.max(12, Math.min(vw - cardW - 12, left));
    top = Math.max(12, Math.min(vh - cardEstH - 12, top));
    cardStyle = { width: cardW, left, top };
  }

  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <div className="tour-layer" role="dialog" aria-modal="true" aria-label={`Interactive Tour: ${step.title}`}>
      {!targetRect ? (
        <div className="tour-scrim" onClick={onComplete} />
      ) : (
        <>
          <div className="tour-click-shield" onClick={onComplete} />
          <div
            className="tour-spotlight"
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
            }}
          />
        </>
      )}

      <div className="tour-card" style={cardStyle} onClick={(e) => e.stopPropagation()}>
        <div className="tour-card-top">
          <span className="tour-step-badge">
            {step.icon}
            {step.badge}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={onComplete}
            title="Exit tour (Esc)"
            aria-label="Exit interactive tour"
          >
            <X size={13} />
          </button>
        </div>

        <h3 className="tour-card-title">{step.title}</h3>
        <p className="tour-card-desc">{step.description}</p>

        <div className="tour-tip-box">
          <strong>Pro tip:</strong> {step.tip}
        </div>

        <div className="tour-quick-actions">
          {step.tryAction && onTryAction && (
            <button
              type="button"
              className="btn btn-sm tour-try-btn"
              onClick={() => onTryAction(step.tryAction!.action)}
            >
              <Play size={12} />
              <span>{step.tryAction.label}</span>
            </button>
          )}

          {stepIndex === 0 && onLoadSample && !hasSampleLoaded && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={onLoadSample}
            >
              <Sparkles size={13} /> Load Sample Report
            </button>
          )}
        </div>

        <div className="tour-card-footer">
          <div className="tour-dots" role="tablist" aria-label="Tour progress">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                className={`tour-dot ${idx === stepIndex ? 'active' : idx < stepIndex ? 'done' : ''}`}
                onClick={() => onStepChange(idx)}
                title={`${idx + 1}. ${s.title}`}
                aria-label={`Go to step ${idx + 1}: ${s.title}`}
              />
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={stepIndex === 0}
              onClick={() => onStepChange(stepIndex - 1)}
            >
              <ArrowLeft size={13} /> Back
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => (isLast ? onComplete() : onStepChange(stepIndex + 1))}
            >
              {isLast ? (
                <>
                  <CheckCircle2 size={13} /> Finish
                </>
              ) : (
                <>
                  Next <ArrowRight size={13} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface HelpGuideModalProps {
  onStartTourAt: (stepIndex: number) => void;
  onLoadSampleReport: () => void;
  onClose: () => void;
}

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({
  onStartTourAt,
  onLoadSampleReport,
  onClose,
}) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Compass size={16} style={{ color: 'var(--accent)' }} />
            <strong>Interactive Guide &amp; Studio Walkthrough</strong>
          </div>
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: '1 1 210px' }}
              onClick={() => {
                onClose();
                onStartTourAt(0);
              }}
            >
              <Compass size={14} /> Replay Full {TOUR_STEPS.length}-Step Interactive Tour
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: '1 1 210px' }}
              onClick={() => {
                onClose();
                onLoadSampleReport();
              }}
            >
              <Sparkles size={14} /> Load Sample Practice Report
            </button>
          </div>

          {GUIDE_CATEGORIES.map((cat) => {
            const catSteps = TOUR_STEPS.map((st, idx) => ({ st, idx })).filter(
              ({ st }) => st.category === cat.id
            );
            return (
              <div key={cat.id} className="guide-category-block">
                <div className="guide-category-label">
                  <span>{cat.title}</span>
                  <small>{cat.subtitle}</small>
                </div>
                <div className="guide-topic-grid">
                  {catSteps.map(({ st, idx }) => (
                    <button
                      key={st.id}
                      type="button"
                      className="guide-topic-btn"
                      onClick={() => {
                        onClose();
                        onStartTourAt(idx);
                      }}
                    >
                      <span className="guide-topic-icon">{st.icon}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ display: 'block', fontSize: 12.5 }}>{st.title}</strong>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Step {idx + 1}</span>
                      </span>
                      <ArrowRight size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
              <Keyboard size={14} style={{ color: 'var(--accent)' }} /> Power Shortcuts (press <code>⌘/Ctrl + /</code> for full list)
            </div>
            <div className="guide-shortcuts-grid">
              {SHORTCUT_GROUPS.flatMap((g) => g.items)
                .slice(0, 14)
                .map((sc) => (
                  <div key={sc.keys}>
                    <code>{sc.keys}</code> {sc.label}
                  </div>
                ))}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

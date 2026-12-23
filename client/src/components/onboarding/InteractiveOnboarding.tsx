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
  Eye,
  Keyboard,
} from 'lucide-react';
import type { SectionId } from '../form/FormSections';

export interface TourStep {
  id: string;
  targetSelector: string;
  title: string;
  badge: string;
  description: string;
  tip: string;
  icon: React.ReactNode;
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
    targetSelector: '[data-tour="report-switcher"]',
    title: 'Shared Club Reports & Autosave',
    badge: '1 of 9 · Workspace',
    description:
      'Switch between all club reports, create new ones, duplicate past events, or import/export JSON backups here. Everything autosaves as you type—you can close the tab anytime and pick up right where you left off.',
    tip: 'In Cloud Mode, every report shows who last edited it so chairs and secretaries stay in sync.',
    icon: <FileText size={16} />,
    prepare: { appMode: 'data', section: 'sec01', focusMode: false, needSidebar: true, needPreview: true },
  },
  {
    id: 'sidebar',
    targetSelector: '[data-tour="sidebar-nav"]',
    title: 'Sections, Sub-Sections & Issue Dots',
    badge: '2 of 9 · Navigation',
    description:
      'Every section of the official Rotaract template lives here. Expand sections like 02 Description, 03 Committee, or 04 Finance to jump directly to any sub-part.',
    tip: 'Green ✓ means a section is ready. Amber numbers and yellow dots highlight missing mandatory fields or quality checks.',
    icon: <Compass size={16} />,
    prepare: { appMode: 'data', section: 'sec02', focusMode: false, needSidebar: true },
  },
  {
    id: 'editor',
    targetSelector: '[data-tour="editor-pane"]',
    title: 'Smart Forms, Auto-Totals & Clean Hints',
    badge: '3 of 9 · Data Entry',
    description:
      'Fill in fields, SDGs (1–17), committee rosters, attendance, and finances. Tables grow automatically with repeated Word headers, totals calculate live, and Sinhala, Tamil, RTL, and emoji are fully supported.',
    tip: 'Helpful template instructions stay visible while you type, then are stripped automatically when exporting your clean DOCX.',
    icon: <BookOpen size={16} />,
    prepare: { appMode: 'data', section: 'sec03', focusMode: false, needSidebar: true },
  },
  {
    id: 'preview',
    targetSelector: '[data-tour="preview-pane"]',
    title: 'Instant Live & Accurate DOCX Preview',
    badge: '4 of 9 · Live Preview',
    description:
      'Watch your report take shape beside the form as you type. Switch to "Accurate DOCX" to inspect the real generated Word file, click "Fit" to auto-scale to any window width, or drag the vertical divider to resize.',
    tip: 'Use the top-left and top-right panel icons anytime to collapse the sidebar or preview on smaller laptop screens.',
    icon: <Eye size={16} />,
    prepare: { appMode: 'data', section: 'sec03', focusMode: false, needPreview: true },
  },
  {
    id: 'directory',
    targetSelector: '[data-tour="btn-directory"]',
    title: 'Auto-Learning Club Directory',
    badge: '5 of 9 · Time Saver',
    description:
      'Stop retyping the same member names, roles, Rotaract clubs, and partners! Your Club Directory automatically learns from every saved report and surfaces 1-click "+ Name" quick-add chips and autocomplete.',
    tip: 'You can also bulk-paste your entire club roster (Name, Role per line) inside Directory.',
    icon: <Users size={16} />,
    prepare: { appMode: 'data', section: 'sec03', focusMode: false },
  },
  {
    id: 'photos',
    targetSelector: '[data-tour="editor-pane"]',
    title: 'Section 08: Event Photos & Free Canvas',
    badge: '6 of 9 · Photographs',
    description:
      'Drag & drop multiple JPG, PNG, WEBP, or iPhone HEIC photos. Orientation and compression happen automatically, and you can crop, rotate, caption, group (Pre/During/Post), or freely drag & snap photos on a page canvas.',
    tip: 'Photos never overflow page margins in Word and sync across club devices via Vercel Blob.',
    icon: <Camera size={16} />,
    prepare: { appMode: 'data', section: 'sec08', focusMode: false, needSidebar: true },
  },
  {
    id: 'design-mode',
    targetSelector: '[data-tour="design-mode-btn"]',
    title: 'Word-Like Design Mode & Page Breaks',
    badge: '7 of 9 · Visual Editor',
    description:
      'Switch to Design Mode whenever you want to edit text right on the white page, move/resize logos, insert extra text boxes or images, or click the blue Page Break / Merge pills between sections to prevent awkward extra pages.',
    tip: 'Every edit supports Undo/Redo (⌘/Ctrl+Z), named club templates, and 1-click "Reset" back to the untouched official template.',
    icon: <Palette size={16} />,
    prepare: { appMode: 'design', section: 'sec01', focusMode: false, needInspector: true },
  },
  {
    id: 'audit-focus',
    targetSelector: '[data-tour="btn-readiness"]',
    title: 'Smart Pre-Submission Audit & Focus Mode',
    badge: '8 of 9 · Quality Check',
    description:
      'Click the readiness % pill anytime to run a Smart Audit. It catches missing mandatory fields, duplicate committee names, date mistakes, and broken PR URLs—with a 1-click "Auto-Fix URLs & Spacing" button.',
    tip: 'Writing a long description? Click "Focus" (or press ⌘/Ctrl + \\) for a distraction-free writing canvas.',
    icon: <ShieldCheck size={16} />,
    prepare: { appMode: 'data', section: 'sec01', focusMode: false, needSidebar: true, needPreview: true },
  },
  {
    id: 'export',
    targetSelector: '[data-tour="btn-export"]',
    title: 'Export Exact Template DOCX or PDF',
    badge: '9 of 9 · Final Output',
    description:
      'Click Export DOCX to mutate a fresh copy of the official Rotaract Word template—preserving logos, borders, real Word dropdowns, and letting long text flow cleanly across pages with zero clipping. Use PDF for instant print/save-as-PDF.',
    tip: 'Need a refresher later? Click the "? Guide" button in the top bar anytime to replay this tour or load a practice report.',
    icon: <Download size={16} />,
    prepare: { appMode: 'data', section: 'sec01', focusMode: false },
  },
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
      <div className="modal-card onboarding-welcome-card" onClick={(e) => e.stopPropagation()}>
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
                ? 'Connected to the Shared Club Workspace — everything autosaves & syncs for your team.'
                : 'Author official Rotaract reports fast with live preview, Design Mode, and exact template DOCX export.'}
            </p>
          </div>
        </div>

        <div className="onboarding-feature-grid">
          <div className="onboarding-feature-pill">
            <BookOpen size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div>
              <strong>Guided Sections</strong>
              <span>Auto-totals, SDGs, Club Directory chips &amp; live preview</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <Palette size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div>
              <strong>Word-Like Design Mode</strong>
              <span>Edit on-page, move logos &amp; split/merge page breaks</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <ShieldCheck size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div>
              <strong>Smart Pre-Submission Audit</strong>
              <span>Catch missing fields, duplicates &amp; auto-fix URLs</span>
            </div>
          </div>
          <div className="onboarding-feature-pill">
            <Download size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div>
              <strong>Exact Template DOCX</strong>
              <span>Mutates the official template with zero text clipping</span>
            </div>
          </div>
        </div>

        <div className="onboarding-welcome-actions">
          <button type="button" className="btn btn-primary" style={{ flex: 1, padding: '9px 14px' }} onClick={onStartTour}>
            <Compass size={15} /> Start 90-Second Interactive Tour
          </button>
          <button type="button" className="btn" style={{ flex: 1, padding: '9px 14px' }} onClick={onLoadSampleAndTour}>
            <Sparkles size={15} /> Load Sample Report &amp; Tour
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            You can reopen this guide anytime from the <strong>? Guide</strong> button in the top bar.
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
  onLoadSample,
  hasSampleLoaded,
}) => {
  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [vw, setVw] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [vh, setVh] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 800));

  const measureTarget = useCallback(() => {
    setVw(window.innerWidth);
    setVh(window.innerHeight);
    const el = document.querySelector(step.targetSelector) as HTMLElement | null;
    if (!el) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) {
      setTargetRect(null);
      return;
    }
    const pad = 6;
    const top = Math.max(4, r.top - pad);
    const left = Math.max(4, r.left - pad);
    const right = Math.min(window.innerWidth - 4, r.right + pad);
    const bottom = Math.min(window.innerHeight - 4, r.bottom + pad);
    setTargetRect({
      top,
      left,
      width: Math.max(24, right - left),
      height: Math.max(24, bottom - top),
    });
  }, [step.targetSelector]);

  useLayoutEffect(() => {
    measureTarget();
    const raf = window.requestAnimationFrame(measureTarget);
    const timer = window.setTimeout(measureTarget, 140);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [measureTarget, stepIndex]);

  // Keyboard navigation for tour: ArrowRight/Enter, ArrowLeft, Escape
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
  const cardW = Math.min(390, vw - 24);
  const cardEstH = 278;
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
      // Large pane highlighted (editor or preview): float card cleanly in the opposite side or bottom-center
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

    // Final strict viewport clamping
    left = Math.max(12, Math.min(vw - cardW - 12, left));
    top = Math.max(12, Math.min(vh - cardEstH - 12, top));
    cardStyle = { width: cardW, left, top };
  }

  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <div className="tour-layer" role="dialog" aria-modal="true" aria-label={`Interactive Tour: ${step.title}`}>
      {/* Dimmed backdrop when no target rect exists; otherwise spotlight cutout shadow provides dimming */}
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

        {stepIndex === 0 && onLoadSample && !hasSampleLoaded && (
          <button
            type="button"
            className="btn btn-sm"
            style={{ width: '100%', marginTop: 10 }}
            onClick={onLoadSample}
          >
            <Sparkles size={13} /> Load a Practice Sample Report to Follow Along
          </button>
        )}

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
      <div className="modal-card" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Compass size={16} style={{ color: 'var(--accent)' }} />
            <strong>Interactive Guide &amp; Quick Start</strong>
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
              style={{ flex: '1 1 200px' }}
              onClick={() => {
                onClose();
                onStartTourAt(0);
              }}
            >
              <Compass size={14} /> Replay Full 9-Step Interactive Tour
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: '1 1 200px' }}
              onClick={() => {
                onClose();
                onLoadSampleReport();
              }}
            >
              <Sparkles size={14} /> Load Sample Practice Report
            </button>
          </div>

          <div style={{ fontSize: 11.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 8 }}>
            Jump to a Topic Walkthrough
          </div>
          <div className="guide-topic-grid">
            {TOUR_STEPS.map((st, idx) => (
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

          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
              <Keyboard size={14} style={{ color: 'var(--accent)' }} /> Keyboard Shortcuts
            </div>
            <div className="guide-shortcuts-grid">
              <div><code>⌘ / Ctrl + S</code> Save / Sync now</div>
              <div><code>⌘ / Ctrl + E</code> Audit &amp; Export DOCX</div>
              <div><code>⌘ / Ctrl + P</code> Print / Save as PDF</div>
              <div><code>⌘ / Ctrl + \</code> Toggle Focus Mode</div>
              <div><code>⌘ / Ctrl + Z</code> Undo in Design Mode</div>
              <div><code>← / → / Esc</code> Navigate or exit tour</div>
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

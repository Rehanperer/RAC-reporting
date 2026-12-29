import React, { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  Users,
  Clock,
  Globe,
  Camera,
  ArrowRight,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import type { AuditSummary, ReportTotals } from '../../../../shared/types';
import type { SectionId } from '../form/FormSections';
import { CelebrationBurst } from './MotionEffects';
import { RollingNumber, useEdgeGlow } from './MotionPrimitives';

interface ReportProgressCardProps {
  audit: AuditSummary;
  totals: ReportTotals;
  photosCount: number;
  onOpenAudit: () => void;
  onJumpToSection: (secId: SectionId, subId?: string) => void;
}

const MILESTONE_CHECKPOINTS = [
  { pct: 25, label: 'Setup' },
  { pct: 50, label: 'Body' },
  { pct: 75, label: 'PR & Outcomes' },
  { pct: 100, label: 'Ready' },
];

/**
 * Interactive visual progress card in the left sidebar:
 * - Animated gradient progress bar with milestone pips & shimmer
 * - 1-click jump to the next incomplete mandatory/warning item
 * - Live animated mini stat pills (Participants, Hours, SDGs, Photos)
 */
export const ReportProgressCard: React.FC<ReportProgressCardProps> = React.memo(
  ({ audit, totals, photosCount, onOpenAudit, onJumpToSection }) => {
    const pct = Math.max(0, Math.min(100, audit.completionPct));
    const isComplete = pct === 100 && audit.mandatoryMissing === 0 && audit.qualityWarnings === 0;
    const issuesTotal = audit.mandatoryMissing + audit.qualityWarnings;

    // Trigger lightweight CSS celebration burst once when crossing into 100%
    const prevCompleteRef = useRef<boolean>(isComplete);
    const [burstKey, setBurstKey] = useState<number>(0);
    const edgeGlow = useEdgeGlow<HTMLDivElement>();

    useEffect(() => {
      if (isComplete && !prevCompleteRef.current) {
        setBurstKey((k) => k + 1);
      }
      prevCompleteRef.current = isComplete;
    }, [isComplete]);

    const nextIssue =
      audit.issues.find((i) => i.severity === 'mandatory') ??
      audit.issues.find((i) => i.severity === 'warning') ??
      null;

    const barTone = isComplete
      ? 'complete'
      : pct >= 70
        ? 'high'
        : pct >= 35
          ? 'mid'
          : 'start';

    return (
      <div
        ref={edgeGlow.ref}
        className={`rp-card ${barTone}`}
        data-arc-target="rp-progress"
        onPointerEnter={edgeGlow.onPointerEnter}
        onPointerMove={edgeGlow.onPointerMove}
        onPointerLeave={edgeGlow.onPointerLeave}
      >
        {burstKey > 0 && <CelebrationBurst triggerKey={burstKey} />}

        <div className="rp-top-row">
          <button
            type="button"
            className="rp-title-btn"
            data-tour="btn-readiness"
            onClick={onOpenAudit}
            title="Open Smart Pre-Submission Audit (Alt + A)"
          >
            {isComplete ? (
              <CheckCircle2 size={14} style={{ color: 'var(--success)', flexShrink: 0 }} />
            ) : (
              <ShieldCheck size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            )}
            <span>Report Progress</span>
          </button>

          <button
            type="button"
            className={`rp-pct-pill ${barTone}`}
            onClick={onOpenAudit}
            title="View Audit checklist"
          >
            {isComplete && <Sparkles size={11} />}
            <RollingNumber value={pct} suffix="%" />
          </button>
        </div>

        {/* Cool Gradient Shimmer Progress Track with 4 Milestone Pips */}
        <div
          className="rp-track-wrap"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Report completion ${pct}%`}
          onClick={onOpenAudit}
          title="Click to inspect Smart Pre-Submission Audit"
        >
          <div className="rp-track">
            <div className={`rp-fill ${barTone}`} style={{ width: `${Math.max(pct, 4)}%` }}>
              <span className="rp-shimmer" />
            </div>
          </div>
          <div className="rp-milestones" aria-hidden="true">
            {MILESTONE_CHECKPOINTS.map((m) => (
              <span
                key={m.pct}
                className={`rp-pip${pct >= m.pct ? ' reached' : ''}`}
                style={{ left: `${m.pct}%` }}
                title={`${m.label} (${m.pct}%)`}
              />
            ))}
          </div>
        </div>

        {/* Actionable Status Row: Jump to Next Missing OR Ready Indicator */}
        <div className="rp-action-row">
          {nextIssue ? (
            <button
              type="button"
              className="rp-next-btn"
              onClick={() => onJumpToSection(nextIssue.sectionId, nextIssue.subSectionId)}
              title={`${nextIssue.sectionLabel}: ${nextIssue.field}`}
            >
              <span className="rp-next-label">
                Next: <strong>{nextIssue.field}</strong>
              </span>
              <ArrowRight size={12} style={{ flexShrink: 0 }} />
            </button>
          ) : (
            <button
              type="button"
              className="rp-ready-pill"
              onClick={onOpenAudit}
            >
              <CheckCircle2 size={12} />
              <span>{issuesTotal === 0 ? 'All checks passed' : `${issuesTotal} check(s)`}</span>
            </button>
          )}
        </div>

        {/* Compact Live Reporting Stat Pills (Odometer Digits + Arc Path Landing Targets) */}
        <div className="rp-stats-grid" aria-label="Live report metrics">
          <div className="rp-stat" data-arc-target="rp-participants" title="Total Participants">
            <Users size={11.5} className="rp-stat-ico blue" />
            <RollingNumber value={totals.totalParticipants} className="rp-stat-num" />
          </div>
          <div className="rp-stat" data-arc-target="rp-hours" title="Total Volunteer Hours">
            <Clock size={11.5} className="rp-stat-ico violet" />
            <RollingNumber value={totals.totalVolunteerHours} suffix="h" className="rp-stat-num" />
          </div>
          <div className="rp-stat" data-arc-target="rp-sdgs" title="SDGs Selected">
            <Globe size={11.5} className="rp-stat-ico rose" />
            <RollingNumber value={totals.sdgsMetCount} className="rp-stat-num" />
          </div>
          <div className="rp-stat" data-arc-target="rp-photos" title="Photographs Added">
            <Camera size={11.5} className="rp-stat-ico emerald" />
            <RollingNumber value={photosCount} className="rp-stat-num" />
          </div>
        </div>
      </div>
    );
  }
);

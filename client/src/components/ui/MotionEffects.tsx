import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

export interface RocketLaunchState {
  phase: 'launching' | 'landed';
  fileName: string;
}

const CONFETTI_PARTICLES: Array<{
  dx: string;
  dy: string;
  rot: string;
  color: string;
  delay: string;
  shape: 'dot' | 'rect';
}> = [
  { dx: '-58px', dy: '-44px', rot: '-40deg', color: '#2b83f6', delay: '0ms', shape: 'rect' },
  { dx: '-34px', dy: '-62px', rot: '25deg', color: '#8b5cf6', delay: '20ms', shape: 'dot' },
  { dx: '-8px', dy: '-68px', rot: '-20deg', color: '#d41367', delay: '10ms', shape: 'rect' },
  { dx: '22px', dy: '-64px', rot: '50deg', color: '#10b981', delay: '30ms', shape: 'dot' },
  { dx: '50px', dy: '-48px', rot: '80deg', color: '#f59e0b', delay: '15ms', shape: 'rect' },
  { dx: '68px', dy: '-18px', rot: '110deg', color: '#38bdf8', delay: '40ms', shape: 'dot' },
  { dx: '-68px', dy: '-12px', rot: '-70deg', color: '#f472b6', delay: '25ms', shape: 'dot' },
  { dx: '-46px', dy: '26px', rot: '-110deg', color: '#10b981', delay: '35ms', shape: 'rect' },
  { dx: '48px', dy: '28px', rot: '130deg', color: '#8b5cf6', delay: '30ms', shape: 'rect' },
  { dx: '16px', dy: '42px', rot: '45deg', color: '#2b83f6', delay: '45ms', shape: 'dot' },
  { dx: '-18px', dy: '38px', rot: '-55deg', color: '#f59e0b', delay: '40ms', shape: 'dot' },
  { dx: '0px', dy: '-48px', rot: '15deg', color: '#fbbf24', delay: '50ms', shape: 'rect' },
];

/**
 * Zero-idle-CPU GPU celebration sparkle burst. Auto-unmounts cleanly after 1.05s.
 */
export const CelebrationBurst: React.FC<{ triggerKey: number }> = ({ triggerKey }) => {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const t = window.setTimeout(() => setVisible(false), 1050);
    return () => window.clearTimeout(t);
  }, [triggerKey]);

  if (!visible) return null;

  return (
    <div className="celebration-burst" aria-hidden="true">
      {CONFETTI_PARTICLES.map((p, idx) => (
        <span
          key={`${triggerKey}-${idx}`}
          className={`celebration-particle ${p.shape}`}
          style={
            {
              '--dx': p.dx,
              '--dy': p.dy,
              '--rot': p.rot,
              background: p.color,
              animationDelay: p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

/**
 * Celebratory GPU-accelerated Rocket Launch overlay shown while generating & downloading a DOCX.
 */
export const ExportRocketOverlay: React.FC<{ state: RocketLaunchState | null }> = ({ state }) => {
  if (!state) return null;

  return (
    <div className="rocket-overlay" aria-live="polite">
      <div className={`rocket-stage ${state.phase}`}>
        {/* Twinkling starfield */}
        <span className="rocket-star s1" />
        <span className="rocket-star s2" />
        <span className="rocket-star s3" />
        <span className="rocket-star s4" />
        <span className="rocket-star s5" />
        <span className="rocket-star s6" />

        {state.phase === 'landed' && <CelebrationBurst triggerKey={1} />}

        {/* Flying SVG Rocket */}
        <div className={`rocket-ship ${state.phase}`}>
          <svg width="68" height="68" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <path
              className="rocket-flame-outer"
              d="M22 42 C14 48 10 56 8 58 C10 56 18 52 24 44 Z"
              fill="#d41367"
            />
            <path
              className="rocket-flame-inner"
              d="M23 41 C17 45 14 50 13 52 C15 51 20 47 24 42 Z"
              fill="#fef08a"
            />
            <path d="M22 32 L13 38 L19 42 L26 38 Z" fill="#7c3aed" />
            <path d="M32 42 L26 51 L22 45 L26 38 Z" fill="#1d4ed8" />
            <path
              d="M52 12 C42 13 32 20 23 31 L33 41 C44 32 51 22 52 12 Z"
              fill="#f8fafc"
              stroke="#2b83f6"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d="M52 12 C47 13 43 15 39 18 L46 25 C49 21 51 17 52 12 Z"
              fill="#2b83f6"
            />
            <circle cx="37" cy="27" r="4.5" fill="#0d0d0d" stroke="#a78bfa" strokeWidth="2" />
          </svg>
        </div>

        {/* Status Pill */}
        <div className={`rocket-pill ${state.phase}`}>
          {state.phase === 'launching' ? (
            <>
              <span className="rocket-dot-pulse" />
              <span>Generating <strong>{state.fileName}</strong>…</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={15} style={{ color: 'var(--success)', flexShrink: 0 }} />
              <span>Downloaded <strong>{state.fileName}</strong></span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Slim reporting-gradient shimmer bar pinned to the top edge during cloud sync or DOCX export.
 */
export const TopActivityBar: React.FC<{ active: boolean }> = ({ active }) => {
  if (!active) return null;
  return (
    <div className="top-activity-bar" role="progressbar" aria-label="Syncing">
      <div className="top-activity-bar-fill" />
    </div>
  );
};

/**
 * Reporting-themed animated flipping-page document loader used on boot and lazy-chunk suspense.
 * Pure CSS GPU transforms — zero JS timers or layout thrashing.
 */
export const WorkspaceLoader: React.FC<{ label: string; compact?: boolean }> = ({
  label,
  compact = false,
}) => (
  <div className={`workspace-loader${compact ? ' compact' : ''}`}>
    <div className="report-page-loader" aria-hidden="true">
      <div className="rpl-sheet rpl-back" />
      <div className="rpl-sheet rpl-mid">
        <span className="rpl-line l1" />
        <span className="rpl-line l2" />
        <span className="rpl-line l3" />
      </div>
      <div className="rpl-sheet rpl-front">
        <span className="rpl-header-bar" />
        <span className="rpl-line l1" />
        <span className="rpl-line l2" />
        <span className="rpl-line l3 short" />
      </div>
      <span className="rpl-sparkle sp1" />
      <span className="rpl-sparkle sp2" />
    </div>
    <div className="workspace-loader-label">{label}</div>
  </div>
);

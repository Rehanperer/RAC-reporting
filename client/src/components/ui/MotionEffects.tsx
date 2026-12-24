import React from 'react';
import { CheckCircle2 } from 'lucide-react';

export interface RocketLaunchState {
  phase: 'launching' | 'landed';
  fileName: string;
}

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

        {/* Flying SVG Rocket */}
        <div className={`rocket-ship ${state.phase}`}>
          <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            {/* Exhaust flame */}
            <path
              className="rocket-flame-outer"
              d="M22 42 C14 48 10 56 8 58 C10 56 18 52 24 44 Z"
              fill="#60a5fa"
            />
            <path
              className="rocket-flame-inner"
              d="M23 41 C17 45 14 50 13 52 C15 51 20 47 24 42 Z"
              fill="#fef08a"
            />
            {/* Rocket fins */}
            <path d="M22 32 L13 38 L19 42 L26 38 Z" fill="#1d4ed8" />
            <path d="M32 42 L26 51 L22 45 L26 38 Z" fill="#1d4ed8" />
            {/* Rocket body */}
            <path
              d="M52 12 C42 13 32 20 23 31 L33 41 C44 32 51 22 52 12 Z"
              fill="#f8fafc"
              stroke="#2b83f6"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* Nose tip */}
            <path
              d="M52 12 C47 13 43 15 39 18 L46 25 C49 21 51 17 52 12 Z"
              fill="#2b83f6"
            />
            {/* Porthole window */}
            <circle cx="37" cy="27" r="4.5" fill="#0d0d0d" stroke="#60a5fa" strokeWidth="2" />
          </svg>
        </div>

        {/* Status Pill */}
        <div className={`rocket-pill ${state.phase}`}>
          {state.phase === 'launching' ? (
            <>
              <span className="rocket-dot-pulse" />
              <span>Building &amp; launching <strong>{state.fileName}</strong>…</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={15} style={{ color: 'var(--success)', flexShrink: 0 }} />
              <span>Launched! <strong>{state.fileName}</strong> downloaded</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Slim electric-blue shimmer bar pinned to the top edge during cloud sync or DOCX export.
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
 * Animated orbit loader used on initial page refresh, workspace boot, and lazy-chunk suspense.
 */
export const WorkspaceLoader: React.FC<{ label: string; compact?: boolean }> = ({
  label,
  compact = false,
}) => (
  <div className={`workspace-loader${compact ? ' compact' : ''}`}>
    <div className="loader-orbit" aria-hidden="true">
      <span className="loader-orbit-ring" />
      <span className="loader-orbit-core" />
    </div>
    <div className="workspace-loader-label">{label}</div>
  </div>
);

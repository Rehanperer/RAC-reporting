import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

// ============================================================================
// 1. EDGE GLOW HOOK (rAF-throttled, cached DOMRect, zero layout thrashing)
// ============================================================================
export function useEdgeGlow<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const rafRef = useRef<number>(0);

  const onPointerEnter = useCallback(() => {
    if (ref.current) {
      rectRef.current = ref.current.getBoundingClientRect();
    }
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent<T>) => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    if (!rectRef.current) rectRef.current = ref.current.getBoundingClientRect();
    const x = e.clientX - rectRef.current.left;
    const y = e.clientY - rectRef.current.top;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      ref.current?.style.setProperty('--mx', `${x.toFixed(1)}px`);
      ref.current?.style.setProperty('--my', `${y.toFixed(1)}px`);
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rectRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return { ref, onPointerEnter, onPointerMove, onPointerLeave };
}

/**
 * Delegated card edge-glow updater for container panes (tracks hovered `.card` with 1 single listener).
 */
export function useDelegatedCardEdgeGlow() {
  const activeCardRef = useRef<HTMLElement | null>(null);
  const activeRectRef = useRef<DOMRect | null>(null);
  const rafRef = useRef<number>(0);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return;
    const card = (e.target as HTMLElement | null)?.closest<HTMLElement>('.card');
    if (!card) {
      activeCardRef.current = null;
      activeRectRef.current = null;
      return;
    }
    if (activeCardRef.current !== card) {
      activeCardRef.current = card;
      activeRectRef.current = card.getBoundingClientRect();
    }
    const rect = activeRectRef.current;
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      card.style.setProperty('--mx', `${x.toFixed(1)}px`);
      card.style.setProperty('--my', `${y.toFixed(1)}px`);
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    activeCardRef.current = null;
    activeRectRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return { onPointerMove, onPointerLeave };
}

// ============================================================================
// 2. ARC PATH FLYER (Global lightweight bus for curved parabolic badge flights)
// ============================================================================
export interface ArcFlightEvent {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  peakY: number;
  label: string;
  color: string;
}

type ArcListener = (ev: ArcFlightEvent) => void;
const arcListeners = new Set<ArcListener>();

export function launchArcBadge(params: {
  fromEl?: HTMLElement | null;
  fromPoint?: { x: number; y: number };
  toSelector: string;
  label: string;
  color?: string;
}): void {
  if (typeof window === 'undefined' || arcListeners.size === 0) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const targetEl = document.querySelector<HTMLElement>(params.toSelector);
  if (!targetEl) return;
  const targetRect = targetEl.getBoundingClientRect();
  if (targetRect.width === 0 && targetRect.height === 0) return;

  let startX = window.innerWidth * 0.5;
  let startY = window.innerHeight * 0.5;
  if (params.fromPoint) {
    startX = params.fromPoint.x;
    startY = params.fromPoint.y;
  } else if (params.fromEl) {
    const r = params.fromEl.getBoundingClientRect();
    startX = r.left + r.width / 2;
    startY = r.top + r.height / 2;
  }

  const endX = targetRect.left + targetRect.width / 2;
  const endY = targetRect.top + targetRect.height / 2;
  const peakY = Math.min(-55, -Math.min(130, Math.abs(endX - startX) * 0.28 + 45));

  const ev: ArcFlightEvent = {
    id: `arc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    startX,
    startY,
    endX,
    endY,
    peakY,
    label: params.label,
    color: params.color || '#8b5cf6',
  };
  for (const fn of arcListeners) fn(ev);
}

export const ArcFlightOverlay: React.FC = () => {
  const [flights, setFlights] = useState<ArcFlightEvent[]>([]);

  useEffect(() => {
    const onFlight: ArcListener = (ev) => {
      setFlights((prev) => [...prev.slice(-5), ev]);
    };
    arcListeners.add(onFlight);
    return () => {
      arcListeners.delete(onFlight);
    };
  }, []);

  if (flights.length === 0) return null;

  return (
    <div className="arc-flight-layer" aria-hidden="true">
      {flights.map((f) => {
        const dx = f.endX - f.startX;
        const dy = f.endY - f.startY;
        return (
          <div
            key={f.id}
            className="arc-flight-x"
            style={
              {
                left: f.startX,
                top: f.startY,
                '--dx': `${dx.toFixed(1)}px`,
              } as React.CSSProperties
            }
            onAnimationEnd={() =>
              setFlights((prev) => prev.filter((item) => item.id !== f.id))
            }
          >
            <div
              className="arc-flight-y"
              style={
                {
                  '--dy': `${dy.toFixed(1)}px`,
                  '--arc-peak': `${f.peakY.toFixed(1)}px`,
                } as React.CSSProperties
              }
            >
              <span className="arc-flight-pill" style={{ background: f.color }}>
                {f.label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ============================================================================
// 3. TEXT MORPH & ROLLING NUMERIC ODOMETER
// ============================================================================
interface TextMorphProps {
  text: string;
  className?: string;
}

/**
 * Smooth blur-dissolve vertical text morph for live status pills and CTA labels
 * without shifting surrounding topbar/button layout.
 */
export const TextMorph: React.FC<TextMorphProps> = React.memo(({ text, className = '' }) => {
  const [current, setCurrent] = useState(text);
  const [exiting, setExiting] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (text === current) return;
    setExiting(current);
    setCurrent(text);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setExiting(null), 240);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [text, current]);

  return (
    <span className={`text-morph-stack ${className}`}>
      {exiting !== null && (
        <span key={`exit-${exiting}`} className="text-morph-item is-exit" aria-hidden="true">
          {exiting}
        </span>
      )}
      <span key={`enter-${current}`} className="text-morph-item is-enter">
        {current}
      </span>
    </span>
  );
});

interface RollingNumberProps {
  value: number | string;
  suffix?: string;
  className?: string;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * Compositor-only vertical odometer digit reel (100% translate3d, tabular-nums, zero layout reflow).
 */
export const RollingNumber: React.FC<RollingNumberProps> = React.memo(
  ({ value, suffix = '', className = '' }) => {
    const str = String(value);
    return (
      <span className={`odometer ${className}`} aria-label={`${str}${suffix}`}>
        {str.split('').map((ch, idx) => {
          const code = ch.charCodeAt(0) - 48;
          if (code >= 0 && code <= 9) {
            return (
              <span key={`d-${str.length - idx}`} className="odometer-slot" aria-hidden="true">
                <span
                  className="odometer-strip"
                  style={{ '--digit': code } as React.CSSProperties}
                >
                  {DIGITS.map((d) => (
                    <span key={d}>{d}</span>
                  ))}
                </span>
              </span>
            );
          }
          return (
            <span key={`c-${idx}`} className="odometer-char" aria-hidden="true">
              {ch}
            </span>
          );
        })}
        {suffix && (
          <span className="odometer-char" aria-hidden="true">
            {suffix}
          </span>
        )}
      </span>
    );
  }
);

// ============================================================================
// 4. RING TO CHECKBOX (Hollow circle morphing into rounded-square + SVG tick)
// ============================================================================
interface RingCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export const RingCheckbox: React.FC<RingCheckboxProps> = React.memo(
  ({ checked, onChange, disabled = false, ariaLabel, className = '' }) => (
    <span className={`ring-cb-root${disabled ? ' disabled' : ''} ${className}`}>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="ring-cb-visual" aria-hidden="true">
        <svg viewBox="0 0 20 20" className="ring-cb-svg">
          <path d="M5.2 10.4l3.1 3.1 6.5-6.8" pathLength={1} className="ring-cb-tick" />
        </svg>
      </span>
    </span>
  )
);

// ============================================================================
// 5. ICON TO SEARCH BAR (Clip-path pill expansion, zero sibling reflow)
// ============================================================================
interface IconToSearchBarProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  expandedWidth?: number;
  align?: 'left' | 'right';
}

export const IconToSearchBar: React.FC<IconToSearchBarProps> = ({
  value,
  onChange,
  placeholder = 'Search...',
  ariaLabel = 'Search',
  expandedWidth = 232,
  align = 'left',
}) => {
  const [open, setOpen] = useState(() => Boolean(value));
  const shellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isOpen = open || Boolean(value);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (shellRef.current && !shellRef.current.contains(e.target as Node) && !value) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [isOpen, value]);

  const handleOpen = () => {
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div
      ref={shellRef}
      className={`icon-search-shell align-${align}`}
      data-open={isOpen ? 'true' : 'false'}
      style={{ '--search-w': `${expandedWidth}px` } as React.CSSProperties}
    >
      <div className="icon-search-pill">
        <button
          type="button"
          className="icon-search-trigger"
          onClick={handleOpen}
          title={placeholder}
          aria-label={ariaLabel}
          aria-expanded={isOpen}
        >
          <Search size={14} />
        </button>
        <input
          ref={inputRef}
          type="text"
          className="icon-search-input"
          placeholder={placeholder}
          aria-label={ariaLabel}
          value={value}
          tabIndex={isOpen ? 0 : -1}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (value) {
                onChange('');
              } else {
                setOpen(false);
                inputRef.current?.blur();
              }
            }
          }}
        />
        {isOpen && (
          <button
            type="button"
            className="icon-search-clear"
            onClick={() => {
              if (value) {
                onChange('');
                inputRef.current?.focus();
              } else {
                setOpen(false);
              }
            }}
            aria-label={value ? 'Clear search' : 'Close search'}
            title={value ? 'Clear' : 'Close'}
          >
            <X size={12.5} />
          </button>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 6. BONUS: SLIDING SEGMENTED INDICATOR PILL (ResizeObserver measured, 60fps)
// ============================================================================
interface SlidingSegmentedProps {
  activeKey: string;
  className?: string;
  role?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}

export const SlidingSegmented: React.FC<SlidingSegmentedProps> = ({
  activeKey,
  className = '',
  role,
  ariaLabel,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLElement>('button.active');
    if (!activeBtn) return;
    setIndicator({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [activeKey, measure, children]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={containerRef}
      className={`segmented segmented-sliding ${className}`}
      role={role}
      aria-label={ariaLabel}
    >
      {indicator.ready && (
        <span
          className="segmented-thumb"
          aria-hidden="true"
          style={{
            width: indicator.width,
            transform: `translate3d(${indicator.left}px, 0, 0)`,
          }}
        />
      )}
      {children}
    </div>
  );
};

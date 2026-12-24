import { useEffect, useState } from 'react';

export interface ViewportMode {
  isMobile: boolean;
  isTablet: boolean;
}

function readViewportMode(): ViewportMode {
  if (typeof window === 'undefined') {
    return { isMobile: false, isTablet: false };
  }
  const w = window.innerWidth;
  return {
    isMobile: w <= 768,
    isTablet: w > 768 && w <= 1024,
  };
}

/**
 * Tracks mobile (<=768px) and tablet (769–1024px) breakpoints via matchMedia
 * so desktop renders zero extra resize churn and phones switch cleanly into Mobile Studio chrome.
 */
export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(readViewportMode);

  useEffect(() => {
    const mqMobile = window.matchMedia('(max-width: 768px)');
    const mqTablet = window.matchMedia('(min-width: 769px) and (max-width: 1024px)');

    const update = () => {
      setMode((prev) => {
        const nextMobile = mqMobile.matches;
        const nextTablet = mqTablet.matches;
        if (prev.isMobile === nextMobile && prev.isTablet === nextTablet) return prev;
        return { isMobile: nextMobile, isTablet: nextTablet };
      });
    };

    mqMobile.addEventListener('change', update);
    mqTablet.addEventListener('change', update);
    return () => {
      mqMobile.removeEventListener('change', update);
      mqTablet.removeEventListener('change', update);
    };
  }, []);

  return mode;
}

/**
 * Detects when an iOS/Android soft keyboard is open so the mobile bottom tab bar
 * collapses out of the way and gives the writer maximum vertical room.
 */
export function useVirtualKeyboardOpen(enabled: boolean): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setKeyboardOpen(false);
      return;
    }

    let focusEditable = false;

    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || el.isContentEditable) return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'button', 'submit', 'file', 'color', 'range'].includes(type);
      }
      return false;
    };

    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        const shrinkRatio = vv.height / window.innerHeight;
        setKeyboardOpen(shrinkRatio < 0.78 || (focusEditable && shrinkRatio < 0.92));
      } else {
        setKeyboardOpen(focusEditable);
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isEditableElement(e.target)) {
        focusEditable = true;
        // Let iOS/Android finish focusing before checking viewport shrink
        window.setTimeout(syncViewport, 120);
      }
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        focusEditable = isEditableElement(document.activeElement);
        syncViewport();
      }, 100);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.visualViewport?.addEventListener('resize', syncViewport);

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, [enabled]);

  return keyboardOpen;
}

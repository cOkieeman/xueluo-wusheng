import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Preserves exact scrollTop across `display: none` tab switches without
 * triggering any scroll animation or jump-to-top reset in Chromium / Electron / WebView.
 */
export function usePreserveScroll(ref: RefObject<HTMLElement | null>, active: boolean) {
  const savedTopRef = useRef(0);
  const wasActiveRef = useRef(active);

  const recordScroll = () => {
    const el = ref.current;
    if (!el || !active) return;
    savedTopRef.current = el.scrollTop;
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (active && !wasActiveRef.current && el) {
      el.scrollTop = savedTopRef.current;
    }
    wasActiveRef.current = active;
  }, [active, ref]);

  return { recordScroll };
}

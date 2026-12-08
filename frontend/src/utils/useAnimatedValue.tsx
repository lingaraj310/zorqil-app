import React, { useEffect, useRef, useState } from "react";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** Returns steady progress (1) so charts render immediately without mount replay delays. */
export function useEaseProgress(_triggerKey?: string | number, _durationMs = 850): number {
  return 1;
}

/** Smoothly counts from 0 on initial mount (or previous value on updates) to exact target. */
export function useAnimatedNumber(target: number, durationMs = 850, decimals = 0): number {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [display, setDisplay] = useState<number>(() =>
    prefersReducedMotion() ? safeTarget : 0
  );
  const currentRef = useRef<number>(prefersReducedMotion() ? safeTarget : 0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    const from = currentRef.current;
    if (from === safeTarget) {
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const factor = Math.pow(10, decimals);

    const tick = (now: number) => {
      const raw = Math.min(1, (now - start) / durationMs);
      if (raw >= 1) {
        currentRef.current = safeTarget;
        setDisplay(safeTarget);
        return;
      }
      const eased = easeOutCubic(raw);
      const next = Math.round((from + (safeTarget - from) * eased) * factor) / factor;
      currentRef.current = next;
      setDisplay(next);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs, decimals]);

  return display;
}

export const AnimatedNumber: React.FC<{
  value: number;
  decimals?: number;
  durationMs?: number;
  format?: (val: number) => string;
}> = ({ value, decimals = 0, durationMs = 850, format }) => {
  const animated = useAnimatedNumber(value, durationMs, decimals);
  if (format) {
    return <>{format(animated)}</>;
  }
  return <>{decimals > 0 ? animated.toFixed(decimals) : Math.round(animated)}</>;
};


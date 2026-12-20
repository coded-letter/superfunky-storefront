/** Bounded, anonymous browser timings; never affect requests when the API is unavailable. */
export function timingStart(): number | null {
  return typeof window !== "undefined" && typeof globalThis.performance?.now === "function"
    ? globalThis.performance.now()
    : null;
}

export function recordTiming(name: string, start: number | null): void {
  if (start === null) return;
  try {
    const performance = globalThis.performance;
    if (typeof performance?.measure !== "function" || typeof performance.now !== "function") return;
    performance.clearMeasures?.(name);
    performance.measure(name, { start, end: performance.now() });
  } catch {
    // Older Performance implementations may not support numeric measure options.
  }
}

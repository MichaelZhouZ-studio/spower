/**
 * Easing vocabulary (v0.3.0 Step 1). Only these names are legal in
 * `step.actions[].easing` — `spctl validate` rejects anything else (no-downgrade).
 * `cubic-bezier(a, b, c, d)` is parsed from the string form.
 */

import type { EasingFn } from "./tween";

export const EASING_NAMES = [
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
] as const;

export type EasingName = (typeof EASING_NAMES)[number] | `cubic-bezier(${string})`;

const NAMED: Record<string, EasingFn> = {
  linear: (t) => t,
  ease: (t) => cubicBezier(0.25, 0.1, 0.25, 1)(t),
  "ease-in": (t) => t * t,
  "ease-out": (t) => t * (2 - t),
  "ease-in-out": (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
};

/** Standard CSS cubic-bezier solver (numerically stable Newton iterations). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    // bisection fallback
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 20; i++) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

export function isLegalEasing(name: unknown): name is string {
  if (typeof name !== "string") return false;
  if ((EASING_NAMES as readonly string[]).includes(name)) return true;
  const m = /^cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)$/.exec(name);
  if (!m) return false;
  return m.slice(1).every((n) => Number.isFinite(parseFloat(n)));
}

export function getEasing(name: string | undefined): EasingFn {
  if (typeof name === "string") {
    const m = /^cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)$/.exec(name);
    if (m) {
      const [x1, y1, x2, y2] = m.slice(1).map(parseFloat);
      return cubicBezier(x1, y1, x2, y2);
    }
    if (NAMED[name]) return NAMED[name];
  }
  return NAMED.ease;
}

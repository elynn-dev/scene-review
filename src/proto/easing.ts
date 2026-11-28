// Figma prototype transitions → Motion (motion.dev) transition options.
import type { Transition } from '../figma/data';

// Figma's easing presets (cubic bezier)
const BEZIER: Record<string, [number, number, number, number]> = {
  LINEAR: [0, 0, 1, 1],
  EASE_IN: [0.42, 0, 1, 1],
  EASE_OUT: [0, 0, 0.58, 1],
  EASE_IN_AND_OUT: [0.42, 0, 0.58, 1],
  EASE_IN_BACK: [0.3, -0.05, 0.7, -0.5],
  EASE_OUT_BACK: [0.45, 1.45, 0.8, 1],
  EASE_IN_AND_OUT_BACK: [0.7, -0.4, 0.4, 1.4],
};
// Figma's spring presets [mass, stiffness, damping]. The plugin API gives no numbers for them; these are
// Figma's published values. Check: SLOW (1, 80, 20) settles (to 0.1%) in ln(1000)/5.53 = 1.25 s, the duration
// the file's SLOW transitions export.
const SPRING: Record<string, [number, number, number]> = {
  GENTLE: [1, 100, 15],
  QUICK: [1, 300, 20],
  BOUNCY: [1, 600, 15],
  SLOW: [1, 80, 20],
};

export type Tr = { type: string; duration: number; easing: string; direction: string | null; spring: [number, number, number] | null; bezier: [number, number, number, number] | null };

export function tr(t: Transition): Tr {
  if (!t) return { type: 'INSTANT', duration: 0, easing: 'LINEAR', direction: null, spring: null, bezier: null };
  const [type, duration, easing, direction, , spring, bezier] = t;
  const e = easing || 'EASE_OUT';
  return {
    type, duration, easing: e, direction,
    spring: e === 'CUSTOM_SPRING' && spring ? spring as [number, number, number] : SPRING[e] || null,
    bezier: e === 'CUSTOM_CUBIC_BEZIER' && bezier ? bezier as [number, number, number, number] : BEZIER[e] || null,
  };
}

/** Motion transition for a Figma transition: physical springs as springs, presets as their bezier curves. */
export function motionOpts(t: Tr): Record<string, unknown> {
  if (t.spring) {
    const [mass, stiffness, damping] = t.spring;
    // rest thresholds small enough that the spring runs its whole course, like Figma's
    return { type: 'spring', mass, stiffness, damping, restDelta: 0.001, restSpeed: 0.001 };
  }
  return { duration: t.duration, ease: t.bezier || BEZIER.EASE_OUT };
}

/** Sample a Figma transition's progress curve (0..1) at time s, for things driven frame by frame. */
export function curve(t: Tr): (s: number) => number {
  if (t.spring) {
    const [m, k, c] = t.spring;
    // exact solution of m x'' + c x' + k (x - 1) = 0, x(0) = 0, x'(0) = 0
    const w0 = Math.sqrt(k / m), z = c / (2 * Math.sqrt(k * m));
    if (z < 1) { const wd = w0 * Math.sqrt(1 - z * z); return s => 1 - Math.exp(-z * w0 * s) * (Math.cos(wd * s) + (z * w0 / wd) * Math.sin(wd * s)); }
    if (z === 1) return s => 1 - Math.exp(-w0 * s) * (1 + w0 * s);
    const r1 = -w0 * (z - Math.sqrt(z * z - 1)), r2 = -w0 * (z + Math.sqrt(z * z - 1));
    return s => 1 - (r2 * Math.exp(r1 * s) - r1 * Math.exp(r2 * s)) / (r2 - r1);
  }
  const [x1, y1, x2, y2] = t.bezier || BEZIER.EASE_OUT, d = t.duration || 0.0001;
  const bx = (u: number) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
  const by = (u: number) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
  return s => {
    const x = Math.min(1, Math.max(0, s / d));
    let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (bx(mid) < x) lo = mid; else hi = mid; }
    return by((lo + hi) / 2);
  };
}

/** How long a transition runs (s). Springs run until they settle (0.1%), as Figma measures them. */
export function lengthOf(t: Tr): number {
  if (!t.spring) return t.duration;
  const f = curve(t);
  for (let s = 0.05; s < 10; s += 0.005) { let ok = true; for (let q = s; q < s + 0.3; q += 0.02) if (Math.abs(1 - f(q)) > 0.001) { ok = false; break; } if (ok) return s; }
  return t.duration;
}

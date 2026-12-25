// Figma paints → CSS (fills, strokes, gradients with their transforms, images, effects, blend modes).
import type { FNode, Paint } from './data';
import { IMAGES } from './data';

export const px = (v: number) => `${Math.round(v * 100) / 100}px`;
export const BLEND: Record<string, string> = { LINEAR_DODGE: 'plus-lighter', LINEAR_BURN: 'multiply', PLUS_DARKER: 'multiply' };
export const blendCss = (b: string) => BLEND[b] || b.toLowerCase().replace(/_/g, '-');

function inv(t: number[][]) {
  const [[a, b, c], [d, e, f]] = t; const det = a * e - b * d || 1e-9;
  return [[e / det, -b / det, (b * f - c * e) / det], [-d / det, a / det, (c * d - a * f) / det]];
}
const ap = (m: number[][], x: number, y: number) => [m[0][0] * x + m[0][1] * y + m[0][2], m[1][0] * x + m[1][1] * y + m[1][2]];
export function rgbaOf(c: string): number[] {
  const h = c.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1);
}
const rgba = (v: number[]) => `rgba(${Math.round(v[0])},${Math.round(v[1])},${Math.round(v[2])},${+v[3].toFixed(4)})`;

/** A Figma gradient paint as a CSS gradient for a w×h box. */
export function gradient(p: Paint, w: number, h: number): string {
  const m = inv(p.t!);
  const stops = (map: (s: number) => string) => p.s!.map(([c, pos]) => `${rgba(rgbaOf(c))} ${map(pos)}`).join(', ');
  if (p.g === 'linear') {
    let [sx, sy] = ap(m, 0, 0.5), [ex, ey] = ap(m, 1, 0.5);
    sx *= w; ex *= w; sy *= h; ey *= h;
    const dx = ex - sx, dy = ey - sy, len = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dx, -dy); const ux = dx / len, uy = dy / len;
    const L = Math.abs(w * Math.sin(ang)) + Math.abs(h * Math.cos(ang)) || 1;
    const t0 = ((sx - w / 2) * ux + (sy - h / 2) * uy) / L + 0.5;
    const t1 = ((ex - w / 2) * ux + (ey - h / 2) * uy) / L + 0.5;
    return `linear-gradient(${(ang * 180 / Math.PI).toFixed(2)}deg, ${stops(s => ((t0 + s * (t1 - t0)) * 100).toFixed(2) + '%')})`;
  }
  const [cx, cy] = ap(m, 0.5, 0.5);
  if (p.g === 'radial' || p.g === 'diamond') {
    const [rx1, ry1] = ap(m, 1, 0.5), [rx2, ry2] = ap(m, 0.5, 1);
    const rx = Math.hypot((rx1 - cx) * w, (ry1 - cy) * h), ry = Math.hypot((rx2 - cx) * w, (ry2 - cy) * h);
    return `radial-gradient(${px(rx)} ${px(ry)} at ${px(cx * w)} ${px(cy * h)}, ${stops(s => (s * 100).toFixed(2) + '%')})`;
  }
  // angular: Figma wraps round, past the last stop it blends back into the first
  const [ax, ay] = ap(m, 1, 0.5);
  const ang = Math.atan2((ax - cx) * w, -(ay - cy) * h) * 180 / Math.PI;
  const st = p.s!, f = st[0], l = st[st.length - 1], gap = (1 - l[1]) + f[1];
  const A = rgbaOf(l[0]), B = rgbaOf(f[0]), k = gap > 0 ? (1 - l[1]) / gap : 0;
  const edge = rgba(A.map((a, i) => a + (B[i] - a) * k));
  const list = [`${edge} 0deg`, ...st.map(([c, pos]) => `${rgba(rgbaOf(c))} ${(pos * 360).toFixed(2)}deg`), `${edge} 360deg`];
  return `conic-gradient(from ${ang.toFixed(2)}deg at ${px(cx * w)} ${px(cy * h)}, ${list.join(', ')})`;
}

/** Interpolate two paints of the same kind (Figma smart animate interpolates gradient handles and colours). */
export function mixPaint(a: Paint, b: Paint, k: number, w = 1, h = 1): Paint {
  if (a.c && b.c) { const A = rgbaOf(a.c), B = rgbaOf(b.c); return { c: hexOf(A.map((v, i) => v + (B[i] - v) * k)) }; }
  if (a.g && b.g && a.g === b.g && a.s!.length === b.s!.length) {
    // the gradient's handles turn (and stretch) round its centre: each handle vector interpolates its angle
    // (the short way round) and its length, the centre moves in a straight line, so a light running round a
    // border turns at an even speed
    const ia = inv(a.t!), ib = inv(b.t!);
    // (in the box's pixels, w × h, so the turn is even on screen for a box that isn't square)
    const vec = (m: number[][], col: number) => [m[0][col] * w, m[1][col] * h];
    const turn = (u: number[], w: number[]) => {
      const a0 = Math.atan2(u[1], u[0]); let d = Math.atan2(w[1], w[0]) - a0;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const ang = a0 + d * k, len = Math.hypot(u[0], u[1]) + (Math.hypot(w[0], w[1]) - Math.hypot(u[0], u[1])) * k;
      return [Math.cos(ang) * len, Math.sin(ang) * len];
    };
    const c0 = ap(ia, 0.5, 0.5), c1 = ap(ib, 0.5, 0.5), c = [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k];
    const u = turn(vec(ia, 0), vec(ib, 0)), v = turn(vec(ia, 1), vec(ib, 1));
    // handle frame: p = u * x + v * y + origin, with the centre (0.5, 0.5) at c
    const U = [u[0] / w, u[1] / h], V = [v[0] / w, v[1] / h];
    const im = [[U[0], V[0], c[0] - 0.5 * U[0] - 0.5 * V[0]], [U[1], V[1], c[1] - 0.5 * U[1] - 0.5 * V[1]]];
    const s = a.s!.map(([col, pos], i) => { const A = rgbaOf(col), B = rgbaOf(b.s![i][0]); return [hexOf(A.map((x, j) => x + (B[j] - x) * k)), pos + (b.s![i][1] - pos) * k] as [string, number]; });
    return { ...a, t: inv(im), s };
  }
  // the same photo cropped differently (the camera's 1x and 2x): the photo grows and moves evenly from one crop to the other
  if (a.img && a.img === b.img && a.ct && b.ct) {
    const axis = (i: 0 | 1) => { const s0 = 1 / a.ct![i][i], s1 = 1 / b.ct![i][i], o0 = a.ct![i][2] * s0, o1 = b.ct![i][2] * s1; const s = s0 + (s1 - s0) * k, o = o0 + (o1 - o0) * k; return [1 / s, o / s]; };
    const [x, ox] = axis(0), [y, oy] = axis(1);
    return { ...b, ct: [[x, 0, ox], [0, y, oy]] };
  }
  return k < 0.5 ? a : b;
}
function hexOf(v: number[]) {
  return '#' + v.slice(0, 3).map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('') + Math.max(0, Math.min(255, Math.round(v[3] * 255))).toString(16).padStart(2, '0');
}

export type BgLayer = { image: string; size: string; pos: string; repeat: string; blend?: string; opacity?: number; filter?: string };
/** Figma fills (bottom first) as CSS background layers (top first). */
export function bgLayers(paints: Paint[] | undefined, w: number, h: number): BgLayer[] {
  const out: BgLayer[] = [];
  for (const p of paints || []) {
    if (p.c) out.push({ image: `linear-gradient(${rgba(rgbaOf(p.c))}, ${rgba(rgbaOf(p.c))})`, size: '100% 100%', pos: '0 0', repeat: 'no-repeat', blend: p.b });
    else if (p.g) out.push({ image: gradient(p, w, h), size: '100% 100%', pos: '0 0', repeat: 'no-repeat', blend: p.b });
    else if (p.img) {
      const u = IMAGES[p.img]; if (!u) continue;
      const crop = p.m === 'CROP' ? p.ct : null;
      out.push({
        image: `url("${u}")`,
        size: crop ? `${px(w / crop[0][0])} ${px(h / crop[1][1])}` : p.m === 'FIT' ? 'contain' : p.m === 'TILE' ? (p.ts ? px(p.ts) : 'auto') : 'cover',
        pos: p.m === 'TILE' ? '0 0' : crop ? `${px(-crop[0][2] * w / crop[0][0])} ${px(-crop[1][2] * h / crop[1][1])}` : 'center',
        repeat: p.m === 'TILE' ? 'repeat' : 'no-repeat', blend: p.b, opacity: p.o, filter: p.fi ? imageFilter(p.fi) : undefined,
      });
    }
  }
  return out.reverse();
}
function imageFilter(fi: Record<string, number>) {
  const f: string[] = [];
  if (fi.exposure) f.push(`brightness(${(2 ** fi.exposure).toFixed(3)})`);
  if (fi.contrast) f.push(`contrast(${(1 + fi.contrast).toFixed(3)})`);
  if (fi.saturation) f.push(`saturate(${Math.max(0, 1 + fi.saturation).toFixed(3)})`);
  return f.join(' ');
}

export function radius(n: FNode, grow = 0): string | undefined {
  if (!n.r) return undefined;
  if (n.r === 9999) return '50%';
  const r = Array.isArray(n.r) ? n.r : [n.r, n.r, n.r, n.r];
  return r.map(v => px(Math.max(0, v + grow))).join(' ');
}

/** Drop / inner shadows, layer blur and background blur. */
export function effectStyles(n: FNode, isText: boolean): { boxShadow?: string; textShadow?: string; filter?: string; backdrop?: string } {
  if (!n.fx) return {};
  const sh: string[] = [], filt: string[] = [];
  let backdrop: string | undefined;
  for (const e of n.fx) {
    const [type, ...v] = e as [string, ...number[]];
    if (type === 'D' || type === 'I') sh.push(`${type === 'I' ? 'inset ' : ''}${px(v[0])} ${px(v[1])} ${px(v[2])} ${isText ? '' : px(v[3]) + ' '}${v[4]}`);
    else if (type === 'L') filt.push(`blur(${px(v[0] / 2)})`);
    else if (type === 'B') backdrop = `blur(${px(v[0] / 2)})`;
    else if (type === 'G' && !n.fx.some(x => x[0] === 'B')) backdrop = `blur(${px(v[0] / 2)})`; // glass: its blur
  }
  // Figma: a background blur only shows through a fill, the layer's own or that of a layer in it
  if (!isText && !n.f && !n.k?.some(c => c.f && !c.hid)) backdrop = undefined;
  return { [isText ? 'textShadow' : 'boxShadow']: sh.length ? sh.join(', ') : undefined, filter: filt.length ? filt.join(' ') : undefined, backdrop };
}

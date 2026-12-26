// The Figma design data (src/data/design.json, built by figma/build.mjs from the file's own export).
import design from '../data/design.json';
import images from '../data/images.json';

export type Paint = {
  c?: string; v?: string;                         // solid colour (+ variable name)
  g?: 'linear' | 'radial' | 'angular' | 'diamond'; t?: number[][]; s?: [string, number][]; // gradient
  img?: string; m?: string; o?: number; ts?: number; ct?: number[][]; fi?: Record<string, number>;     // image
  b?: string;                                     // blend mode
};
// [type, duration s, easing, direction, matchLayers, spring [mass, stiffness, damping], bezier [x1,y1,x2,y2]]
export type Transition = [string, number, string | null, string | null, boolean, number[] | null, number[] | null] | null;
// [trigger, timeout s, action/navigation, destination, transition]
export type Reaction = [string, number, string, string | { set: string; props: Record<string, string> } | null, Transition, ...unknown[]];
export type Seg = { ts?: string; ff: string; fw: string; fz: number; lh: number | string; ls?: number | string; fl?: Paint[]; td?: string; tc?: string; c?: string };
export type FNode = {
  n?: string; t: string; id?: string;
  x: number; y: number; w: number; h: number;
  hid?: 1; op?: number; bl?: string; rot?: number; lw?: number; lh?: number;
  abs?: 1; sh?: 'F' | 'H' | 'L'; sv?: 'F' | 'H' | 'L';
  rx?: Reaction[];
  comp?: string; props?: Record<string, string>; ref?: 1; stub?: 1;
  f?: Paint[]; st?: Paint[]; sw?: number | number[]; sa?: string; dash?: number[];
  r?: number | number[]; fx?: (string | number)[][]; clip?: 1;
  c?: string; al?: string; va?: string; ar?: string; tr?: number; /** at most this many lines, then … */ clamp?: number; seg?: Seg[];
  lm?: 'H' | 'V'; gap?: number | 'B'; pad?: number[]; ma?: string; ca?: string; wrap?: 1; cgap?: number;
  svg?: string; rb?: number[]; mask?: string;
  local?: 1; // rotated instance drawn from its component: its layers are in its own axes
  sk?: number; // Figma scale factor of an instance (Scale tool): its component scaled, effects and strokes included
  flip?: 'H' | 'V'; // mirrored relative to its parent
  fix?: number; // frame: how many of its last layers stay put while it scrolls
  ov?: [string, { type: string; color?: { r: number; g: number; b: number; a: number } } | null, string]; // frame used as an overlay
  scrollH?: number; // frame taller than the phone: its full height
  k?: FNode[];
};
type SetData = { id: string; defs: Record<string, string[] | string>; v: FNode[] };

const D = design as unknown as { sets: Record<string, SetData>; comps: Record<string, FNode>; screens: Record<string, FNode>; cons: Record<string, Record<string, string>> };
export const SCREENS = D.screens;
export const SETS = D.sets;
export const COMPS = D.comps;
export const IMAGES = images as Record<string, string>;

/** The variant of a component set that matches the most of `props` (Figma picks the exact one). */
export function variant(set: string, props: Record<string, string> = {}): FNode | null {
  const s = SETS[set];
  if (!s) return null;
  let best: FNode | null = null, score = -1;
  for (const v of s.v) {
    let sc = 0;
    for (const [k, val] of Object.entries(props)) if (v.props?.[k] === val) sc++;
    if (sc > score) { score = sc; best = v; }
  }
  return best;
}

/** The component (variant or standalone) an instance shows. */
export function main(comp: string, props?: Record<string, string>): FNode | null {
  if (SETS[comp]) return variant(comp, props);
  return COMPS[comp] || null;
}

/**
 * A component's layers at another size, following each layer's Figma constraints
 * (M left/top, X right/bottom, C centre, S stretch, K scale; unlisted = left/top).
 * Auto-layout children are placed by their layout, not constraints.
 */
export function fit(m: FNode, comp: string, W: number, H: number): FNode {
  const cons = D.cons[comp] || {};
  const dw = W - m.w, dh = H - m.h, sx = W / (m.w || 1), sy = H / (m.h || 1);
  if (Math.abs(dw) < 0.01 && Math.abs(dh) < 0.01) return m;
  const one = (c: string, x: number, w: number, d: number, k: number): [number, number] =>
    c === 'X' ? [x + d, w] : c === 'C' ? [x + d / 2, w] : c === 'S' ? [x, w + d] : c === 'K' ? [x * k, w * k] : [x, w];
  // groups have no constraints of their own: a group whose layers all scale, scales
  const consOf = (c: FNode, p: string): string => c.t === 'GROUP' && c.k?.length
    ? (c.k.every(g => consOf(g, p + '/' + g.n) === 'KK') ? 'KK' : 'MM') : (cons[p] || 'MM');
  const kids = (parent: FNode, path: string, pdw: number, pdh: number, psx: number, psy: number): FNode[] | undefined =>
    parent.k?.map(c => {
      const p = path + '/' + c.n;
      if (parent.lm && !c.abs) {
        // auto layout places it; a child that fills the parent's cross axis takes the parent's new inner size
        const pad = parent.pad || [0, 0, 0, 0], row = parent.lm === 'H';
        const pw = parent === m ? W : parent.w + pdw, ph = parent === m ? H : parent.h + pdh;
        // its box moves with the parent's alignment (centred: half the change, end: all of it)
        const dw = pw - parent.w, dh = ph - parent.h;
        const by = (a: string | undefined, d: number) => a === 'C' ? d / 2 : a === 'X' ? d : 0;
        const out: FNode = { ...c, x: c.x + by(row ? parent.ma : parent.ca, dw), y: c.y + by(row ? parent.ca : parent.ma, dh) };
        if (row && c.sv === 'L') { out.y = c.y; out.h = ph - pad[0] - pad[2]; }
        if (!row && c.sh === 'L') { out.x = c.x; out.w = pw - pad[1] - pad[3]; }
        return out;
      }
      const cc = consOf(c, p);
      const [x, w] = one(cc[0], c.x, c.w, pdw, psx), [y, h] = one(cc[1], c.y, c.h, pdh, psy);
      const out: FNode = { ...c, x, y, w, h };
      if (c.rot) { out.lw = (c.lw || c.w) * (w / (c.w || 1)); out.lh = (c.lh || c.h) * (h / (c.h || 1)); }
      // a drawing's bounds follow its size (what sticks out, its stroke, stays)
      if (c.svg && c.rb) out.rb = [c.rb[0], c.rb[1], c.rb[2] + w - c.w, c.rb[3] + h - c.h];
      if (c.k && c.t !== 'INSTANCE') out.k = kids(c, p, w - c.w, h - c.h, w / (c.w || 1), h / (c.h || 1));
      return out;
    });
  return { ...m, w: W, h: H, k: kids(m, '', dw, dh, sx, sy) };
}

/** A layer tree scaled as by Figma's Scale tool (K): sizes, positions, radii, strokes, effects and text. */
export function scaleTree(n: FNode, k: number): FNode {
  const m = (v: number) => v * k;
  const out: FNode = { ...n, x: m(n.x), y: m(n.y), w: m(n.w), h: m(n.h) };
  if (n.lw !== undefined) out.lw = m(n.lw);
  if (n.lh !== undefined) out.lh = m(n.lh);
  if (n.r !== undefined && n.r !== 9999) out.r = Array.isArray(n.r) ? n.r.map(m) : m(n.r);
  if (n.sw !== undefined) out.sw = Array.isArray(n.sw) ? n.sw.map(m) : m(n.sw);
  if (n.pad) out.pad = n.pad.map(m);
  if (typeof n.gap === 'number') out.gap = m(n.gap);
  if (n.cgap !== undefined) out.cgap = m(n.cgap);
  if (n.rb) out.rb = n.rb.map(m);
  if (n.fx) out.fx = n.fx.map(e => e.map((v, i) => (i > 0 && typeof v === 'number' ? m(v) : v)));
  if (n.seg) out.seg = n.seg.map(g => ({ ...g, fz: m(g.fz), lh: typeof g.lh === 'number' ? m(g.lh) : g.lh, ls: typeof g.ls === 'number' ? m(g.ls) : g.ls }));
  if (n.k) out.k = n.k.map(c => scaleTree(c, k));
  return out;
}

/** Was this instance resized with Figma's Scale tool? (its exported layers are its component's, scaled) */
function scaledBy(n: FNode, m0: FNode): number | null {
  if (n.ref || !n.k?.length || !m0.k?.length) return null;
  const k = n.w / (m0.w || 1);
  if (Math.abs(k - 1) < 0.01 || Math.abs(n.h / (m0.h || 1) - k) > 0.01) return null;
  const c = n.k.find(x => !x.hid && x.w > 0), mc = c && m0.k.find(x => x.n === c.n);
  return c && mc && mc.w > 0 && Math.abs(c.w / mc.w - k) < 0.02 ? k : null;
}

/**
 * An instance's overrides on its component (text and visibility), by layer path: Figma keeps them when the
 * instance changes variant (a button keeps its label and its shown icon through its hover / loop states).
 */
type Overrides = Map<string, Partial<FNode>>;
function overridesOf(n: FNode, base: FNode, path = '', out: Overrides = new Map()): Overrides {
  const seen: Record<string, number> = {};
  for (const c of n.k || []) {
    const i = seen[c.n || ''] = (seen[c.n || ''] || 0) + 1;
    let b = (base.k || []).filter(x => x.n === c.n)[i - 1];
    if (!b) continue;
    // the component shows a plain reference where this one has layers (an icon recoloured in a variant):
    // compare with what that reference draws
    if (b.ref && !c.ref && b.comp) { const mb = main(b.comp, b.props); if (mb) b = { ...mb, n: b.n, hid: b.hid, x: b.x, y: b.y, w: b.w, h: b.h }; }
    const p = `${path}/${c.n}#${i}`, o: Partial<FNode> = {};
    // links the frame puts on a layer inside the instance (the nav's Practice) stay through its hover / pressed states
    const links = (c.rx || []).filter(r => r[2] !== 'CHANGE_TO' && !(b.rx || []).some(x => JSON.stringify(x) === JSON.stringify(r)));
    if (links.length) (o as Record<string, unknown>).__links = links;
    // a nested instance set to another variant here (a choice's own icon): it stays that one through the states
    if (c.t === 'INSTANCE' && c.comp && c.comp === b.comp) {
      const set = Object.entries(c.props || {}).filter(([k, v]) => b.props?.[k] !== v);
      if (set.length) (o as Record<string, unknown>).__swap = { to: c, set: Object.fromEntries(set), was: b.props || {} };
    }
    // a nested instance exported as a plain reference (no overrides) has no layer data to compare: only its
    // visibility can differ
    if (c.ref) { if (!!c.hid !== !!b.hid) o.hid = c.hid; if (Object.keys(o).length) out.set(p, o); continue; }
    if (c.t === 'TEXT' && c.c !== b.c) { o.c = c.c; if (c.seg?.length !== b.seg?.length) o.seg = c.seg; }
    if (!!c.hid !== !!b.hid) o.hid = c.hid;
    Object.assign(o, layoutOverrides(c, b));
    // paint / opacity overrides: kept only where the new variant has the same value as the old one (Figma's rule:
    // an override survives a variant change unless the variants themselves differ there, e.g. a light loop)
    const paints: Partial<FNode> = {};
    for (const k of PAINT_KEYS) if (JSON.stringify(c[k]) !== JSON.stringify(b[k])) (paints as Record<string, unknown>)[k] = c[k];
    const tf = (x: FNode) => x.t === 'TEXT' ? (x.seg || []).map(g => g.fl) : undefined;
    if (c.t === 'TEXT' && JSON.stringify(tf(c)) !== JSON.stringify(tf(b))) (paints as Record<string, unknown>).__textFill = tf(c);
    if (Object.keys(paints).length) (o as Record<string, unknown>).__paint = { val: paints, base: Object.fromEntries(Object.keys(paints).map(k => [k, k === '__textFill' ? tf(b) : (b as Record<string, unknown>)[k]])) };
    if (Object.keys(o).length) out.set(p, o);
    if (c.k && b.k && !('__swap' in o)) overridesOf(c, b, p, out); // (another variant has other layers)
  }
  return out;
}
// layout overrides an instance keeps through its variants (paints change with the variant, e.g. a light loop)
const LAYOUT_KEYS = ['pad', 'gap', 'ma', 'ca', 'r', 'sw'] as const;
const PAINT_KEYS = ['f', 'st', 'op', 'fx', 'svg'] as const;
function layoutOverrides(c: FNode, b: FNode): Partial<FNode> {
  const o: Partial<FNode> = {};
  for (const k of LAYOUT_KEYS) if (JSON.stringify(c[k]) !== JSON.stringify(b[k])) (o as Record<string, unknown>)[k] = c[k];
  return o;
}
function withOverrides(n: FNode, ov: Overrides, path = ''): FNode {
  if (!ov.size || !n.k) return n;
  const seen: Record<string, number> = {};
  return { ...n, k: n.k.map(c => {
    const i = seen[c.n || ''] = (seen[c.n || ''] || 0) + 1;
    const p = `${path}/${c.n}#${i}`, ov0 = ov.get(p);
    const { __paint: pt, __links: links, __swap: swap, ...o0 } = (ov0 || {}) as Partial<FNode> & { __links?: Reaction[]; __swap?: { to: FNode; set: Record<string, string>; was: Record<string, string> }; __paint?: { val: Record<string, unknown>; base: Record<string, unknown> } };
    const o = ov0 ? o0 as Partial<FNode> : undefined;
    let r: FNode = o ? { ...c, ...o } : c;
    if (links) r = { ...r, rx: [...links, ...(r.rx || [])] };
    // (Figma's rule, as for paints: only where the new state doesn't set that property itself)
    if (swap && c.comp === swap.to.comp) {
      const set = Object.fromEntries(Object.entries(swap.set).filter(([k]) => c.props?.[k] === swap.was[k]));
      const props = { ...c.props, ...set }, same = Object.entries(props).every(([k, v]) => swap.to.props?.[k] === v);
      const k = same && !swap.to.ref ? swap.to.k : main(c.comp!, props)?.k;
      if (Object.keys(set).length && k) { const { ref: _r, ...rest } = r; r = { ...rest, props, k } as FNode; }
    }
    if (pt) for (const [k, v] of Object.entries(pt.val)) {
      if (k === '__textFill') {
        const fills = v as FNode['seg'] extends (infer G)[] | undefined ? G extends { fl?: infer F } ? F[] : never : never;
        if (r.seg && JSON.stringify(c.seg?.map(g => g.fl)) === JSON.stringify(pt.base[k])) r = { ...r, seg: r.seg.map((g, j) => ({ ...g, fl: fills[Math.min(j, fills.length - 1)] })) };
      } else if (JSON.stringify((c as Record<string, unknown>)[k]) === JSON.stringify(pt.base[k])) r = { ...r, [k]: v };
    }
    if (o && 'hid' in o && !o.hid) { const { hid: _h, ...rest } = r; r = rest as FNode; }
    if (o?.c !== undefined && r.seg && r.seg.length > 1 && !o.seg) r = { ...r, seg: [r.seg[0]] };
    // a plain reference with overrides inside it: draw its component's layers, with those overrides
    if (r.ref && r.comp && [...ov.keys()].some(key => key.startsWith(p + '/'))) {
      const mr = main(r.comp, r.props);
      if (mr?.k) { const { ref: _r, ...rest } = r; r = { ...rest, k: mr.k } as FNode; }
    }
    return withOverrides(r, ov, p);
  }) };
}

/**
 * The node an instance draws: its own exported layers when it has overrides, otherwise its component's.
 * Position, opacity and reactions are the instance's own (they belong to the frame it sits in).
 * Size: the instance's own, unless its variant changes to one of another size (then the new variant's, as Figma).
 */
export function resolveInstance(n: FNode, props?: Record<string, string>): FNode {
  if (!n.ref && !props) return n;
  const m0 = n.comp ? main(n.comp, n.props) : null;
  const m = n.comp ? main(n.comp, props || n.props) : null;
  if (!m || !m0) return n;
  const sameSize = Math.abs(m.w - m0.w) < 0.01 && Math.abs(m.h - m0.h) < 0.01;
  const k = sameSize ? scaledBy(n, m0) : null;
  const W = sameSize ? (n.lw ?? n.w) : m.w, H = sameSize ? (n.lh ?? n.h) : m.h;
  // an instance scaled in the file (Figma's scale factor) keeps that scale in every variant, then its constraints
  // fit it to its own size; otherwise only its constraints apply
  let f = n.sk ? fit(scaleTree({ ...m, x: 0, y: 0 }, n.sk), n.comp!, W, H)
    : k ? scaleTree({ ...m, x: 0, y: 0 }, k) : fit(m, n.comp!, W, H);
  if (!n.ref && props) f = { ...withOverrides(f, overridesOf(n, m0)), ...layoutOverrides(n, m0) };
  return { ...f, n: n.n, x: n.x, y: n.y, w: n.rot ? n.w : W, h: n.rot ? n.h : H, lw: n.rot ? W : undefined, lh: n.rot ? H : undefined, rot: n.rot,
    // opacity: the instance's own if it overrides its component's, else the (new) variant's
    sh: n.sh, sv: n.sv, abs: n.abs, op: n.op !== undefined && n.op !== m0.op ? n.op : m.op, comp: n.comp, props: m.props, rx: n.rx, t: 'INSTANCE', hid: n.hid, local: n.rot ? 1 : undefined, flip: n.flip, sk: n.sk };
}

/** Find a layer by name (depth first), with its position relative to `root`. */
export function findLayer(root: FNode, name: string, ox = 0, oy = 0): { node: FNode; x: number; y: number; parent: FNode } | null {
  for (const c of root.k || []) {
    const x = ox + c.x, y = oy + c.y;
    if (c.n === name) return { node: c, x, y, parent: root };
    const r = findLayer(c, name, x, y);
    if (r) return r;
  }
  return null;
}

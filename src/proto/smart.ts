// Figma "Smart animate" for React-rendered Figma layers.
// Layers are matched by their path of layer names (data-layer). Each matched layer interpolates its own
// position, size, opacity and paints (a parent changing size does not stretch its children); layers only in
// the new state fade in, layers only in the old state fade out where they were.
// One Motion animation (0 → 1, with the Figma transition's easing or spring) drives every layer, so they all
// move on the same curve, as in Figma.
import { animate } from 'motion';
import type { Paint } from '../figma/data';
import { bgLayers, mixPaint } from '../figma/paint';
import { motionOpts, type Tr } from './easing';

export let stageScale = 1;
export const setStageScale = (s: number) => { stageScale = s; };

export type FigEl = HTMLElement & { __fig?: { f?: Paint[]; st?: Paint[]; w: number; h: number; text?: boolean; svg?: boolean } };
type Box = { el: FigEl; x: number; y: number; w: number; h: number; o: number; /** opacity its parents give it */ po: number; /** its parents' mirroring */ m: Mirror; txt?: string; f?: Paint[]; st?: Paint[]; copy?: HTMLElement };
export type Snapshot = Map<string, Box> & { root?: { w: number; h: number; f?: Paint[]; st?: Paint[] } };

function walkLayers(root: HTMLElement, fn: (key: string, el: FigEl) => void) {
  const go = (el: Element, path: string) => {
    const seen: Record<string, number> = {};
    for (const c of Array.from(el.children) as FigEl[]) {
      if (c.classList.contains('f-ghost') || c.dataset?.hid) continue;
      const name = c.dataset?.layer;
      if (!name) { go(c, path); continue; }
      const i = seen[name] = (seen[name] || 0) + 1;
      const p = `${path}/${name}#${i}`;
      fn(p, c); go(c, p);
    }
  };
  go(root, '');
}
type Mirror = [number, number];
const NO_MIRROR: Mirror = [1, 1];
const ownMirror = (el: HTMLElement): Mirror => { const m = /scale\((-?1), (-?1)\)/.exec(el.style?.transform || ''); return m ? [+m[1], +m[2]] : NO_MIRROR; };
/** The mirroring (±1 across, ±1 down) a layer's parents give it: inside a mirrored parent, `left` counts from the right. */
function mirrorIn(el: HTMLElement | null, seen: Map<HTMLElement, Mirror>): Mirror {
  if (!el) return NO_MIRROR;
  let m = seen.get(el);
  if (!m) { const a = ownMirror(el), b = mirrorIn(el.parentElement, seen); seen.set(el, m = [a[0] * b[0], a[1] * b[1]]); }
  return m;
}
const parentKeyOf = (k: string) => k.slice(0, k.lastIndexOf('/'));

/** Every layer's box (relative to `root`, design px), opacity, text and paints. */
export function snapshot(root: HTMLElement): Snapshot {
  const base = root.getBoundingClientRect(), s = stageScale, map: Snapshot = new Map(), mirrors = new Map<HTMLElement, Mirror>();
  walkLayers(root, (k, el) => {
    const r = el.getBoundingClientRect();
    const fig = el.__fig, up = map.get(parentKeyOf(k));
    map.set(k, { el, po: up ? up.o * up.po : 1, m: mirrorIn(el.parentElement, mirrors), x: (r.left - base.left) / s, y: (r.top - base.top) / s, w: r.width / s, h: r.height / s, o: +getComputedStyle(el).opacity,
      txt: fig?.text ? el.textContent || '' : undefined, f: fig?.f, st: fig?.st,
      // text as it reads now: if its words change, React rewrites this element before the old words fade out
      copy: fig?.text ? el.cloneNode(true) as HTMLElement : undefined });
  });
  map.root = { w: base.width / s, h: base.height / s, f: (root as FigEl).__fig?.f, st: (root as FigEl).__fig?.st };
  return map;
}

const running = new Map<HTMLElement, () => void>();
/** Is a transition moving this element (one running on it or on a parent)? */
export function busy(el: HTMLElement) {
  for (const r of running.keys()) if (r.contains(el)) return true;
  return false;
}
/** Stop the animation running on `el` itself (its layers go back to their own styles), if any. */
export function stopOwn(el: HTMLElement) { running.get(el)?.(); }
/** Stop the animations running inside `el` (a new transition on a parent takes over from where they are). */
export function stopInside(el: HTMLElement) {
  for (const [r, stop] of [...running]) if (el.contains(r)) stop();
}

const sameJSON = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type Prepared = {
  /** put every layer at progress q (0 = old state, 1 = new state; a spring may overshoot) */
  apply: (q: number) => void;
  /** the layers go back to their own (React) styles */
  end: () => void;
  /** resolves when ended (also when a newer transition stops this one) */
  ended: Promise<void>;
  /** the animation currently driving it, stopped if the transition is stopped */
  drive: (c: { stop: () => void } | null) => void;
};

/**
 * Smart animate from the `old` snapshot to what `root` shows now, as a function of progress, so either a
 * Figma transition (smartAnimate) or the viewer's finger (a drag between two frames) can drive it.
 */
export function prepareSmart(root: HTMLElement, old: Snapshot, opts: { animateRoot?: boolean; nested?: boolean } = {}): Prepared {
  // a frame transition takes over the layers' own animations; a component's own change (nested = true) runs
  // alongside the animations of the components inside it, as in Figma
  if (!opts.nested) stopInside(root); else running.get(root)?.();
  const now = snapshot(root), s = stageScale;
  // only the properties a transition sets are put back afterwards (other animations may own the rest)
  const frozen: [HTMLElement, string, string][] = [];
  const freeze = (el: HTMLElement, props: string[]) => { for (const p of props) frozen.push([el, p, el.style.getPropertyValue(p)]); };
  const LAYOUT = ['position', 'left', 'top', 'width', 'height', 'margin', 'flex', 'min-width', 'min-height', 'right', 'bottom', 'align-self', 'transform', 'transform-origin'];

  // 1. freeze the new layout: every layer absolutely positioned at its new box, inside its DOM parent
  const writes: [FigEl, number, number, number, number][] = [], mirrors = new Map<HTMLElement, Mirror>();
  walkLayers(root, (_k, el) => {
    const r = el.getBoundingClientRect(), pr = el.parentElement!.getBoundingClientRect(), m = mirrorIn(el.parentElement, mirrors);
    writes.push([el, (m[0] < 0 ? pr.right - r.right : r.left - pr.left) / s, (m[1] < 0 ? pr.bottom - r.bottom : r.top - pr.top) / s, r.width / s, r.height / s]);
  });
  for (const [el, x, y, w, h] of writes) {
    freeze(el, LAYOUT);
    const keepRot = /rotate|scale\(-|, -/.test(el.style.transform); // rotations and mirroring stay
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', margin: '0', flex: 'none', minWidth: '0', minHeight: '0', right: 'auto', bottom: 'auto', alignSelf: 'auto' });
    if (!keepRot) el.style.transform = 'none';
  }
  for (const c of new Set(writes.map(w => w[0].parentElement!))) if (getComputedStyle(c).position === 'static') { freeze(c, ['position']); c.style.position = 'relative'; }

  type Rect = { x: number; y: number; w: number; h: number };
  const sizeOf = (snap: Snapshot) => ({ w: snap.root?.w || 0, h: snap.root?.h || 0 });
  // a box in its parent's own axes
  const within = (b: Rect, p: Rect, m: Mirror) => ({ x: m[0] < 0 ? p.x + p.w - b.x - b.w : b.x - p.x, y: m[1] < 0 ? p.y + p.h - b.y - b.h : b.y - p.y });
  const relOld = (k: string, o: Box) => {
    const po = old.get(parentKeyOf(k)), pn = now.get(parentKeyOf(k));
    const ref = po && pn ? po : (pn || { x: 0, y: 0, ...sizeOf(old) });
    return within(o, ref, now.get(k)!.m);
  };
  const relNow = (k: string, n: Box) => within(n, now.get(parentKeyOf(k)) || { x: 0, y: 0, ...sizeOf(now) }, n.m);

  // 2. what each layer does, as functions of the progress k (0 → 1, a spring may overshoot)
  const steps: ((k: number) => void)[] = [];
  // fills and strokes interpolate (colours, gradient handles); gradient sizes follow the box as it animates
  const paintsOf = (el: FigEl, f0?: Paint[], f1?: Paint[], s0?: Paint[], s1?: Paint[]) => {
    const one = (from: Paint[] | undefined, to: Paint[] | undefined, target: HTMLElement | null, border: boolean) => {
      if (!target || !from || !to || sameJSON(from, to) || from.length !== to.length) return;
      if (!border && to.some((p, i) => p.ct && from[i].img === p.img && !sameJSON(p.ct, from[i].ct))) {
        // a photo whose crop changes zooms: its size and place move too, each fill on the element that draws it
        const els = [...el.querySelectorAll(':scope > .f-fill')] as HTMLElement[];
        els.forEach(e => freeze(e, ['background-image', 'background-size', 'background-position']));
        steps.push(q => {
          const w = target.offsetWidth, h = target.offsetHeight;
          const L = bgLayers(from.map((p, i) => mixPaint(p, to[i], Math.min(1, Math.max(0, q)), w, h)), w, h);
          const draw = (e: HTMLElement, l: typeof L) => { e.style.backgroundImage = l.map(x => x.image).join(', '); e.style.backgroundSize = l.map(x => x.size).join(', '); e.style.backgroundPosition = l.map(x => x.pos).join(', '); };
          if (els.length > 1) L.slice().reverse().forEach((l, i) => els[i] && draw(els[i], [l])); else draw(target, L);
        });
      } else if (border) {
        freeze(target, ['border-color']);
        steps.push(q => { const c = mixPaint(from[0], to[0], Math.min(1, Math.max(0, q))).c; if (c) target.style.borderColor = c; });
      } else {
        freeze(target, ['background-image']);
        steps.push(q => {
          const w = target.offsetWidth, h = target.offsetHeight;
          const mixed = from.map((p, i) => mixPaint(p, to[i], Math.min(1, Math.max(0, q)), w, h));
          target.style.backgroundImage = bgLayers(mixed, w, h).map(l => l.image).join(', ');
        });
      }
    };
    one(f0, f1, el.querySelector(':scope > .f-fill'), false);
    const stroke = el.querySelector(':scope > .f-stroke') as HTMLElement | null;
    one(s0, s1, stroke, !!stroke && !stroke.classList.contains('f-grad') && !!s1?.[0]?.c);
  };
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  const fades: [HTMLElement, number, number][] = [];
  const textGhosts: [Box, Box][] = [];
  for (const [k, n] of now) {
    const o = old.get(k), el = n.el;
    if (!o) {
      const pk = parentKeyOf(k);
      if (pk && !old.get(pk) && now.has(pk)) continue; // the outermost new layer fades in
      fades.push([el, 0, n.o]); continue;
    }
    const a = relOld(k, o), b = relNow(k, n);
    if (o.txt !== undefined && n.txt !== undefined && o.txt !== n.txt) {
      // text whose words change cross-fades (Figma doesn't stretch text into other words): the old words
      // fade out and the new ones fade in, both travelling from the old place to the new one
      textGhosts.push([o, n]); fades.push([el, 0, n.o]);
      if (Math.abs(a.x - b.x) > .3 || Math.abs(a.y - b.y) > .3) steps.push(q => { el.style.left = lerp(a.x, b.x, q) + 'px'; el.style.top = lerp(a.y, b.y, q) + 'px'; });
      continue;
    }
    const moved = Math.abs(a.x - b.x) > .3 || Math.abs(a.y - b.y) > .3;
    const resized = Math.abs(o.w - n.w) > .3 || Math.abs(o.h - n.h) > .3;
    if (Math.abs(o.o - n.o) > .005) fades.push([el, o.o, n.o]);
    if (moved) steps.push(q => { el.style.left = lerp(a.x, b.x, q) + 'px'; el.style.top = lerp(a.y, b.y, q) + 'px'; });
    if (resized) {
      const fig = el.__fig;
      if (fig?.svg || (fig?.text && Math.abs(o.h - n.h) > .5)) {
        // a drawing / text whose size changes is scaled (Figma interpolates the size, glyphs included)
        el.style.transformOrigin = '0 0';
        const sx = fig.text ? o.h / n.h : o.w / n.w, sy = o.h / n.h;
        steps.push(q => { el.style.transform = `scale(${lerp(sx, 1, q)}, ${lerp(sy, 1, q)})`; });
      } else steps.push(q => { el.style.width = Math.max(0, lerp(o.w, n.w, q)) + 'px'; el.style.height = Math.max(0, lerp(o.h, n.h, q)) + 'px'; });
    }
    paintsOf(el, o.f, n.f, o.st, n.st);
  }
  // the root's own paints too (an instance's border light, its fill)
  paintsOf(root as FigEl, old.root?.f, now.root?.f, old.root?.st, now.root?.st);
  for (const [el, a, b] of fades) { freeze(el, ['opacity']); steps.push(q => { el.style.opacity = String(Math.min(1, Math.max(0, lerp(a, b, q)))); }); }

  // 3. layers only in the old state (React removed them) fade out where they were
  const ghosts = document.createElement('div');
  ghosts.className = 'f-ghost';
  ghosts.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;overflow:visible;z-index:0';
  // (they are drawn outside their parents, so they carry the parents' opacity: a line inside a message that isn't
  // shown yet stays unseen)
  const addGhost = (o: Box, to?: Box, po1 = to ? to.po : o.po) => {
    // already unseen (the options of a question that was just answered): there is nothing to fade out, even when the
    // parent it was hidden with comes back with other contents
    if (o.o * o.po < .01) return;
    const g = (o.copy || o.el).cloneNode(true) as HTMLElement;
    Object.assign(g.style, { position: 'absolute', left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px', margin: '0', transform: 'none', flex: 'none', opacity: String(o.o * o.po) });
    ghosts.append(g);
    steps.push(q => {
      g.style.opacity = String(Math.max(0, o.o * lerp(o.po, po1, Math.min(1, q)) * (1 - Math.min(1, q))));
      if (to) { g.style.left = lerp(o.x, to.x, q) + 'px'; g.style.top = lerp(o.y, to.y, q) + 'px'; }
    });
  };
  textGhosts.forEach(([o, n]) => addGhost(o, n));
  for (const [k, o] of old) {
    if (now.has(k)) continue;
    const pk = parentKeyOf(k);
    if (pk && !now.has(pk) && old.has(pk)) continue; // the outermost old layer only
    const pn = now.get(pk);
    addGhost(o, undefined, pn ? pn.o * pn.po : o.po);
  }
  if (ghosts.children.length) root.append(ghosts);

  // 4. the root itself: its layers are pinned, so it keeps its size explicitly (a hugging box would collapse);
  // an instance changing size animates it
  if (old.root && now.root) {
    freeze(root, ['width', 'height']);
    const ow = opts.animateRoot ? old.root.w : now.root.w, oh = opts.animateRoot ? old.root.h : now.root.h, nw = now.root.w, nh = now.root.h;
    root.style.width = nw + 'px'; root.style.height = nh + 'px';
    if (Math.abs(ow - nw) > .3 || Math.abs(oh - nh) > .3) steps.push(q => { root.style.width = lerp(ow, nw, q) + 'px'; root.style.height = lerp(oh, nh, q) + 'px'; });
  }

  const apply = (q: number) => { for (const f of steps) f(q); };
  apply(0);
  let done = false, ctl: { stop: () => void } | null = null, resolve = () => {};
  const ended = new Promise<void>(r => { resolve = r; });
  const end = () => {
    if (done) return; done = true;
    ctl?.stop();
    running.delete(root);
    ghosts.remove();
    for (const [el, p, v] of frozen.reverse()) el.style.setProperty(p, v);
    resolve();
  };
  // stopped by a newer transition: the new one snapshots from wherever the layers are
  running.set(root, end);
  return { apply, end, ended, drive: c => { ctl = c; } };
}

/**
 * Animate `root` (already showing the new state) from the `old` snapshot with Figma transition `t`.
 * Resolves when the transition is over and the layers are back to their own (React) styles.
 */
const runningTr = new Map<HTMLElement, { t: Tr; start: number }>();
/**
 * The rest of the Smart animate running on `el` itself, if any. A change that lands while it runs (a nav item's
 * hover while the bar is still opening) goes on from where the layers are with the time that is left, instead of
 * jumping: Figma doesn't let one state cut another off half way.
 */
export function remainingOf(el: HTMLElement): Tr | null {
  const r = runningTr.get(el);
  if (!r || !running.has(el)) return null;
  if (r.t.spring) return r.t;
  const left = r.t.duration - (performance.now() - r.start) / 1000;
  return left > 0.03 ? { ...r.t, duration: left } : null;
}
export function smartAnimate(root: HTMLElement, old: Snapshot, t: Tr, opts: { animateRoot?: boolean; nested?: boolean } = {}): Promise<void> {
  const p = prepareSmart(root, old, opts);
  const mine = { t, start: performance.now() };
  runningTr.set(root, mine);
  p.ended.then(() => { if (runningTr.get(root) === mine) runningTr.delete(root); });
  const ctl = animate(0, 1, { ...motionOpts(t), onUpdate: p.apply } as never);
  p.drive(ctl);
  ctl.then(() => { p.apply(1); p.end(); });
  return p.ended;
}

/** Figma "Dissolve": the new state fades in over the old one (old layers cloned as they were). */
export function dissolve(root: HTMLElement, oldClone: HTMLElement | null, t: Tr): Promise<void> {
  stopInside(root);
  if (!oldClone || !t.duration) return Promise.resolve();
  const holder = document.createElement('div');
  holder.className = 'f-ghost';
  holder.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
  holder.append(...Array.from(oldClone.childNodes));
  root.append(holder);
  const kids = (Array.from(root.children) as HTMLElement[]).filter(c => c !== holder);
  const saved = kids.map(k => k.style.opacity);
  return new Promise(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; running.delete(root); holder.remove(); kids.forEach((k, i) => { k.style.opacity = saved[i]; }); resolve(); };
    const ctl = animate(0, 1, { ...motionOpts(t), onUpdate: (q: number) => { const c = Math.min(1, Math.max(0, q)); holder.style.opacity = String(1 - c); kids.forEach((k, i) => { k.style.opacity = String((saved[i] === '' ? 1 : +saved[i]) * c); }); } } as never);
    running.set(root, () => { ctl.stop(); finish(); });
    ctl.then(finish);
  });
}

// Plays the Figma prototype from a starting frame: the frames' own links (reactions exported per layer) with
// their triggers and transitions — Smart animate, Dissolve, Move in / out, Push, Instant — and the Figma
// durations, easings and springs.
// The current frame is ONE rendered tree: going to the next frame re-renders it with the next frame's data,
// so layers with the same name path stay the same elements and Smart animate moves them (the review panel
// is one element through review-8 → 9 → 10 → 11).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { animate } from 'motion';
import type { FNode, Reaction, Transition } from '../figma/data';
import { SCREENS } from '../figma/data';
import { FlowContext, Layer, type FlowApi } from '../figma/Node';
import { dissolve, prepareSmart, smartAnimate, snapshot, stageScale, stopInside, type Prepared } from './smart';
import { motionOpts, tr } from './easing';
import { log } from './log';

// layers some frames were exported without (stubs) because they are the same in every home frame
const SHARED_FROM = 'savingWord-1';
function withShared(f: FNode): FNode {
  const src = SCREENS[SHARED_FROM];
  const k = (f.k || []).map(c => {
    if (!c.stub) return c;
    const s = src?.k?.find(x => x.n === c.n && !x.stub);
    return s ? { ...s, x: c.x, y: c.y } : c;
  });
  return { ...f, k };
}

// where Move in starts / Move out goes, as a fraction of the frame
const SLIDE: Record<string, [number, number]> = { TOP: [0, 1], BOTTOM: [0, -1], LEFT: [1, 0], RIGHT: [-1, 0] };

export type FlowProps = {
  start: string;
  startTransition?: Transition;
  /** drawn inside the frame, under its layers (the galaxy) */
  underlay?: (frame: string, root: () => HTMLElement | null) => ReactNode;
  /** a link to a frame this build doesn't have yet */
  onMissing?: (dest: string) => void;
  onFrame?: (name: string) => void;
  /**
   * A frame the viewer can drag to (dir 1 = drag down / scroll in, -1 = drag up / scroll out), with the transition
   * that finishes it. The drag moves the Smart animate between the two frames; let go past halfway, it finishes
   * there, otherwise it goes back.
   */
  dragTo?: (frame: string, dir: 1 | -1) => { dest: string; t: Transition } | null;
  /** a link for a layer that has none in Figma: (frame, layer name) → reaction */
  extraLink?: (frame: string, layer: string) => Reaction | null;
};
const DRAG_PX = 330; // drag distance (design px) for the whole way

export function Flow({ start, underlay, onMissing, onFrame, dragTo, extraLink }: FlowProps) {
  const [name, setName] = useState(start);
  const rootRef = useRef<HTMLElement | null>(null);
  const holder = useRef<HTMLDivElement | null>(null);
  const gen = useRef(0);
  const busy = useRef(false);
  const frame = useMemo(() => withShared(SCREENS[name]), [name]);

  const go = useCallback(async (dest: string, t: Transition) => {
    if (!SCREENS[dest]) { onMissing?.(dest); return; }
    const my = ++gen.current;
    const T = tr(t);
    log('go', { dest, tr: t });
    const root = rootRef.current, box = holder.current;
    busy.current = true;
    if (root) stopInside(root);
    if (!root || !box || T.type === 'INSTANT' || !T.duration) {
      flushSync(() => setName(dest));
    } else if (T.type === 'SMART_ANIMATE') {
      const snap = snapshot(root);
      flushSync(() => setName(dest));
      await smartAnimate(rootRef.current!, snap, T);
    } else if (T.type === 'DISSOLVE') {
      const clone = root.cloneNode(true) as HTMLElement;
      flushSync(() => setName(dest));
      await dissolve(rootRef.current!, clone, T);
    } else {
      // Move in / Push / Slide in: the next frame moves over the old one; Move out / Slide out: the old one leaves
      const old = root.cloneNode(true) as HTMLElement;
      old.style.position = 'absolute'; old.style.left = '0'; old.style.top = '0'; old.style.pointerEvents = 'none';
      const [fx, fy] = SLIDE[T.direction || 'LEFT'] || [1, 0];
      const W = root.offsetWidth, H = root.offsetHeight;
      const leaving = T.type === 'MOVE_OUT' || T.type === 'SLIDE_OUT';
      if (leaving) box.append(old); else box.prepend(old);
      flushSync(() => setName(dest));
      const nr = rootRef.current!;
      const target = leaving ? old : nr;
      const from = leaving ? [0, 0] : [fx * W, fy * H], to = leaving ? [-fx * W, -fy * H] : [0, 0];
      target.style.transform = `translate(${from[0]}px, ${from[1]}px)`;
      const push = T.type === 'PUSH';
      await new Promise<void>(res => {
        const ctl = animate(0, 1, { ...motionOpts(T), onUpdate: (q: number) => {
          target.style.transform = `translate(${from[0] + (to[0] - from[0]) * q}px, ${from[1] + (to[1] - from[1]) * q}px)`;
          if (push) old.style.transform = `translate(${-fx * W * q}px, ${-fy * H * q}px)`;
        } } as never);
        ctl.then(() => res());
      });
      old.remove(); nr.style.transform = '';
    }
    log('arrived', { dest });
    if (my === gen.current) busy.current = false;
  }, [onMissing]);

  const api = useMemo<FlowApi>(() => ({
    frame: name,
    extra: extraLink ? (layer: string) => extraLink(name, layer) : undefined,
    act: (r: Reaction) => {
      if (busy.current) return;
      const [, , nav, dest, t] = r;
      if ((nav === 'NAVIGATE' || nav === 'SWAP' || nav === 'OVERLAY') && typeof dest === 'string') go(dest, t);
    },
  }), [go, name, extraLink]);

  // frame-level "After delay" links: the delay counts from the end of the transition into the frame
  useEffect(() => {
    onFrame?.(name);
    const timed = (frame.rx || []).filter(r => r[0] === 'AFTER_TIMEOUT' && typeof r[3] === 'string');
    if (!timed.length) return;
    const my = gen.current;
    let id = 0;
    const wait = () => { if (my !== gen.current) return; if (busy.current) { id = window.setTimeout(wait, 16); return; } id = window.setTimeout(() => { if (my === gen.current) go(timed[0][3] as string, timed[0][4]); }, Math.max(1, timed[0][1] * 1000)); };
    id = window.setTimeout(wait, 0);
    return () => clearTimeout(id);
  }, [name, frame, go, onFrame]);

  // ---- dragging between frames ----
  const scrub = useRef<{ from: string; t: Transition; prep: Prepared; q: number; dir: 1 | -1 } | null>(null);
  const begin = (dir: 1 | -1) => {
    const link = dragTo?.(name, dir), root = rootRef.current;
    if (!link || !root || busy.current || !SCREENS[link.dest]) return false;
    ++gen.current; busy.current = true;
    log('drag', { from: name, dest: link.dest });
    stopInside(root);
    const snap = snapshot(root);
    const from = name;
    flushSync(() => setName(link.dest));
    scrub.current = { from, t: link.t, prep: prepareSmart(rootRef.current!, snap), q: 0, dir };
    return true;
  };
  const to = (q: number) => { const sc = scrub.current; if (!sc) return; sc.q = Math.min(1, Math.max(0, q)); sc.prep.apply(sc.q); };
  const release = () => {
    const sc = scrub.current; if (!sc) return;
    scrub.current = null;
    const commit = sc.q > 0.5, my = gen.current;
    log('release', { commit, q: +sc.q.toFixed(2), tr: sc.t });
    const ctl = animate(sc.q, commit ? 1 : 0, { ...motionOpts(tr(sc.t)), onUpdate: sc.prep.apply } as never);
    sc.prep.drive(ctl);
    ctl.then(() => {
      sc.prep.apply(commit ? 1 : 0); sc.prep.end();
      if (!commit) flushSync(() => setName(sc.from)); // back where it started (it looks the same at 0)
      log('arrived', { dest: commit ? name : sc.from });
      if (my === gen.current) busy.current = false;
    });
  };
  const ptr = useRef<{ y: number; id: number } | null>(null), dragged = useRef(false);
  const handlers = dragTo ? {
    onPointerDown: (e: React.PointerEvent) => { if (!busy.current) { ptr.current = { y: e.clientY, id: e.pointerId }; dragged.current = false; } },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const p = ptr.current; if (!p) return;
      const dy = (e.clientY - p.y) / stageScale;
      if (!scrub.current) {
        if (Math.abs(dy) < 6) return;
        dragged.current = true;
        if (!begin(dy > 0 ? 1 : -1)) { ptr.current = null; return; }
        try { e.currentTarget.setPointerCapture(p.id); } catch { /* pointer already gone */ }
      }
      to(dy * scrub.current!.dir / DRAG_PX);
    },
    // the click that follows a drag's release is not a tap; any later click is
    onPointerUp: () => { ptr.current = null; release(); setTimeout(() => { dragged.current = false; }, 0); },
    onPointerCancel: () => { ptr.current = null; release(); dragged.current = false; },
    // a drag is not a tap on the layer it started on
    onClickCapture: (e: React.MouseEvent) => { if (dragged.current) { e.stopPropagation(); dragged.current = false; } },
    onWheel: (e: React.WheelEvent) => {
      if (!scrub.current && !begin(e.deltaY < 0 ? 1 : -1)) return;
      const sc = scrub.current!;
      to(sc.q - e.deltaY * sc.dir / 800);
      clearTimeout(wheelT.current); wheelT.current = window.setTimeout(release, 120);
    },
  } : {};
  const wheelT = useRef(0);

  const getRoot = useCallback(() => rootRef.current, []);
  return (
    <FlowContext.Provider value={api}>
      <div ref={holder} className="flow" style={{ position: 'absolute', inset: 0, touchAction: dragTo ? 'none' : undefined }} {...handlers}>
        <Layer key="frame" n={frame} parent={null} root elRef={rootRef} underlay={underlay?.(name, getRoot)} />
      </div>
    </FlowContext.Provider>
  );
}

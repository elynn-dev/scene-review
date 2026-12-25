// Plays the Figma prototype from a starting frame: the frames' own links (reactions exported per layer) with
// their triggers and transitions — Smart animate, Dissolve, Move in / out, Push, Instant — and the Figma
// durations, easings and springs.
// The current frame is ONE rendered tree: going to the next frame re-renders it with the next frame's data,
// so layers with the same name path stay the same elements and Smart animate moves them (the review panel
// is one element through review-8 → 9 → 10 → 11).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

const PHONE_H = 852;
/** A frame taller than the phone is shown at phone height and scrolls; fixed layers set to the bottom stay at the bottom. */
function phoneFrame(f: FNode): FNode {
  if (f.h <= PHONE_H) return f;
  const cut = (f.k || []).length - (f.fix || 0);
  return { ...f, h: PHONE_H, scrollH: f.h, k: f.k!.map((c, i) => i >= cut && c.y + c.h >= f.h - 1 ? { ...c, y: c.y - (f.h - PHONE_H) } : c) };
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
  /** changes a frame before it is shown (the viewer's own choices: which word, which scene) */
  patch?: (frame: string, f: FNode) => FNode;
  /** every tap on a link, before it plays: may send it somewhere else */
  route?: (frame: string, layer: string, r: Reaction) => Reaction;
  /** a frame was just put on the screen (its own transition, if any, is set up but hasn't moved yet) */
  onShown?: (root: HTMLElement | null, name: string) => void;
  /** redraws canvases so a frame can be copied with them */
  beforeCopy?: () => void;
  /** a link for a layer that has none in Figma: (frame, layer name) → reaction */
  extraLink?: (frame: string, layer: string, comp?: string) => Reaction | null;
  /** Layers whose tap also counts while the screen is changing (other taps wait until it has); a second tap on the same one doesn't. */
  always?: (frame: string, layer: string) => boolean;
};
// an overlay's background (Figma: "Add background behind overlay")
const popColor = (f: FNode) => { const c = f.ov?.[1]?.color; return c ? `rgba(${[c.r, c.g, c.b].map(x => Math.round(x * 255)).join(',')},${c.a})` : undefined; };
const toTop = (root: HTMLElement | null) => { const s = root?.querySelector('.f-scroll'); if (s) s.scrollTop = 0; }; // a new frame starts at its top
const DRAG_PX = 330; // drag distance (design px) for the whole way

export function Flow({ start, underlay, onMissing, onFrame, dragTo, extraLink, always, patch, route, beforeCopy, onShown }: FlowProps) {
  // v counts the frames shown: going to the frame that is already there shows it again (with new choices)
  const [{ name, overlay, v }, setView] = useState<{ name: string; overlay: string | null; v: number }>({ name: start, overlay: null, v: 0 });
  const setName = (n: string) => setView(s => ({ name: n, overlay: null, v: s.v + 1 }));
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const holder = useRef<HTMLDivElement | null>(null);
  const gen = useRef(0);
  const busy = useRef(false);
  const by = useRef(''); // the layer whose tap started the change under way ('' = it went by itself)
  const frame = useMemo(() => { const f = withShared(SCREENS[name]); return phoneFrame(patch ? patch(name, f) : f); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, v, patch]);

  /** The frame as it looks now, as a still copy: canvases and scroll position included (put it in the page first). */
  const copyFrame = useCallback((root: HTMLElement) => {
    const c = root.cloneNode(true) as HTMLElement;
    const from = root.querySelectorAll('canvas'), to = c.querySelectorAll('canvas');
    if (from.length) beforeCopy?.();
    from.forEach((cv, i) => { try { to[i].getContext('2d')?.drawImage(cv, 0, 0); } catch { /* nothing drawn yet */ } });
    const top = root.querySelector('.f-scroll')?.scrollTop || 0;
    return { el: c, placed: () => { const s = c.querySelector('.f-scroll'); if (s) s.scrollTop = top; } };
  }, [beforeCopy]);

  const go = useCallback(async (dest: string, t: Transition, nav = 'NAVIGATE') => {
    if (!SCREENS[dest]) { onMissing?.(dest); return; }
    const my = ++gen.current;
    const T = tr(t);
    log('go', { dest, nav, tr: t });
    const root = rootRef.current, box = holder.current;
    busy.current = true;
    const pop = overlayRef.current;
    if (nav === 'OVERLAY' || (nav === 'SWAP' && pop)) {
      // a pop-up opens over the frame, which stays as it is; one pop-up can also turn into the next (Smart animate)
      const was = pop?.firstElementChild as HTMLElement | null | undefined;
      if (was) stopInside(was);
      const snap = was && T.type === 'SMART_ANIMATE' && T.duration ? snapshot(was) : null;
      flushSync(() => setView(s => ({ ...s, overlay: dest, v: s.v })));
      const el = overlayRef.current;
      if (el && snap) await smartAnimate(el.firstElementChild as HTMLElement, snap, T);
      else if (el && !pop && T.type === 'MOVE_IN' && T.duration) {
        const [fx, fy] = SLIDE[T.direction || 'LEFT'] || [1, 0], W = el.offsetWidth, H = el.offsetHeight;
        const place = (q: number) => { el.style.transform = `translate(${fx * W * (1 - q)}px, ${fy * H * (1 - q)}px)`; };
        place(0);
        await animate(0, 1, { ...motionOpts(T), onUpdate: place } as never);
        el.style.transform = '';
      } else if (el && !pop && T.type !== 'INSTANT' && T.duration) await animate(el, { opacity: [0, 1] }, motionOpts(T) as never);
      log('arrived', { dest });
      if (my === gen.current) busy.current = false;
      return;
    }
    if (pop && box && T.type !== 'DISSOLVE') {
      // leaving from a pop-up closes it: it fades while the frame under it goes to the next one
      if (T.type !== 'INSTANT' && T.duration) {
        const ghost = pop.cloneNode(true) as HTMLElement;
        ghost.style.pointerEvents = 'none'; ghost.style.zIndex = '2';
        box.append(ghost);
        animate(1, 0, { ...motionOpts(T), onUpdate: (q: number) => { ghost.style.opacity = String(Math.max(0, q)); } } as never).then(() => ghost.remove());
      }
    }
    if (root) stopInside(root);
    if (!root || !box || T.type === 'INSTANT' || !T.duration) {
      flushSync(() => setName(dest));
      toTop(rootRef.current);
    } else if (T.type === 'SMART_ANIMATE') {
      const snap = snapshot(root);
      flushSync(() => setName(dest));
      toTop(rootRef.current);
      await smartAnimate(rootRef.current!, snap, T);
    } else if (T.type === 'DISSOLVE' && pop) {
      // the frame and the pop-up on it dissolve as one picture (what the next frame has in the same place stays as it is)
      const { el: old, placed } = copyFrame(root);
      const over = pop.cloneNode(true) as HTMLElement;
      const both = document.createElement('div');
      both.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;';
      both.append(old, over); box.append(both); placed();
      flushSync(() => setName(dest));
      toTop(rootRef.current);
      await animate(1, 0, { ...motionOpts(T), onUpdate: (q: number) => { both.style.opacity = String(Math.max(0, q)); } } as never);
      both.remove();
    } else if (T.type === 'DISSOLVE') {
      const clone = copyFrame(root).el;
      flushSync(() => setName(dest));
      toTop(rootRef.current);
      await dissolve(rootRef.current!, clone, T);
    } else {
      // Move in / Push / Slide in: the next frame moves over the old one; Move out / Slide out: the old one leaves
      const { el: old, placed } = copyFrame(root);
      old.style.position = 'absolute'; old.style.left = '0'; old.style.top = '0'; old.style.pointerEvents = 'none';
      const [fx, fy] = SLIDE[T.direction || 'LEFT'] || [1, 0];
      const W = root.offsetWidth, H = root.offsetHeight;
      const leaving = T.type === 'MOVE_OUT' || T.type === 'SLIDE_OUT';
      if (leaving) box.append(old); else box.prepend(old);
      placed();
      flushSync(() => setName(dest));
      const nr = rootRef.current!;
      toTop(nr);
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
  }, [onMissing, copyFrame]);

  const api = useMemo<FlowApi>(() => ({
    frame: name,
    extra: extraLink ? (layer: string, comp?: string) => extraLink(name, layer, comp) : undefined,
    act: (r0: Reaction, el?: HTMLElement) => {
      const on = el?.dataset.layer || '';
      if (busy.current && !(always?.(name, on) && by.current !== on)) return;
      by.current = on;
      const [, wait, nav, dest, t] = route ? route(name, el?.dataset.layer || '', r0) : r0;
      // a tap that is shown before it opens something (a word in TODAY's list)
      if (wait && el && typeof dest === 'string') {
        busy.current = true; el.dataset.picked = '1';
        window.setTimeout(() => {
          busy.current = false;
          if (el.isConnected) go(dest, t, 'NAVIGATE');
          window.setTimeout(() => { delete el.dataset.picked; }, 600);
        }, wait * 1000);
        return;
      }
      if ((nav === 'NAVIGATE' || nav === 'SWAP' || nav === 'OVERLAY') && typeof dest === 'string') go(dest, t, nav);
      else if (nav === 'CLOSE') setView(s => ({ ...s, overlay: null }));
    },
  }), [go, name, extraLink, always, route]);
  // a pop-up's own layers: their component states start fresh when it opens, the frame under it keeps its own
  const popApi = useMemo<FlowApi>(() => ({ ...api, frame: overlay || '', extra: undefined }), [api, overlay]);
  const pop = overlay ? SCREENS[overlay] : null;

  // frame-level "After delay" links: the delay counts from the end of the transition into the frame
  useEffect(() => {
    onFrame?.(overlay || name);
    const timed = ((pop || frame).rx || []).filter(r => r[0] === 'AFTER_TIMEOUT' && typeof r[3] === 'string');
    if (!timed.length) return;
    const my = gen.current;
    let id = 0;
    const wait = () => { if (my !== gen.current) return; if (busy.current) { id = window.setTimeout(wait, 16); return; } id = window.setTimeout(() => { if (my !== gen.current) return; by.current = ''; go(timed[0][3] as string, timed[0][4], timed[0][2]); }, Math.max(1, timed[0][1] * 1000)); };
    id = window.setTimeout(wait, 0);
    return () => clearTimeout(id);
  }, [name, overlay, frame, go, onFrame]);

  // frame-level "Mouse up" links: letting go anywhere (a word was pressed)
  useLayoutEffect(() => {
    const up = (frame.rx || []).find(r => r[0] === 'MOUSE_UP' && typeof r[3] === 'string');
    if (!up) return;
    const let_go = () => { by.current = ''; go(up[3] as string, up[4], up[2]); };
    addEventListener('pointerup', let_go, { once: true }); addEventListener('pointercancel', let_go, { once: true });
    return () => { removeEventListener('pointerup', let_go); removeEventListener('pointercancel', let_go); };
  }, [frame, go]);

  // (after the Smart animate has measured the new frame, before it is painted)
  useLayoutEffect(() => { queueMicrotask(() => onShown?.(rootRef.current, name)); }, [name, v, onShown]);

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
  const ptr = useRef<{ y: number; id: number; top?: number } | null>(null), dragged = useRef(false);
  const handlers = dragTo ? {
    onPointerDown: (e: React.PointerEvent) => { if (!busy.current) { ptr.current = { y: e.clientY, id: e.pointerId }; dragged.current = false; } },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const p = ptr.current; if (!p) return;
      const dy = (e.clientY - p.y) / stageScale;
      if (!scrub.current) {
        if (Math.abs(dy) < 6) return;
        dragged.current = true;
        // a tall frame scrolls: by touch on its own, with the mouse by dragging it (as in Figma's player)
        const sc = rootRef.current?.querySelector('.f-scroll');
        if (sc) { if (e.pointerType === 'mouse') { p.top ??= sc.scrollTop; sc.scrollTop = p.top - dy; } return; }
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
      <div ref={holder} className="flow" style={{ position: 'absolute', inset: 0, touchAction: dragTo && !frame.scrollH ? 'none' : undefined }} {...handlers}>
        <Layer key="frame" n={frame} parent={null} root elRef={rootRef} underlay={underlay?.(name, getRoot)} />
        {pop && (
          <FlowContext.Provider value={popApi}>
            <div ref={overlayRef} key="pop" className="flow-pop" style={{ background: popColor(pop) }}>
              <Layer n={pop} parent={null} root />
            </div>
          </FlowContext.Provider>
        )}
      </div>
    </FlowContext.Provider>
  );
}

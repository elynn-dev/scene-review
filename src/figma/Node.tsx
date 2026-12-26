// Renders exported Figma nodes as DOM: auto layout → flexbox, absolute children, fills / strokes / effects /
// blend modes, text segments, vectors (Figma's own SVG exports), masks, and component instances.
// Every layer is a <div data-layer="name">, keyed by its name, so the same layer stays the same element
// when a frame or a variant changes (that is what Smart animate matches).
//
// Component instances keep their own variant state and play the component's interactions from the Figma
// data: CHANGE_TO reactions (After delay loops, While hovering, While pressing, On click) change the
// instance they target; prototype links (NAVIGATE / OVERLAY / BACK) go to the flow (FlowContext).
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { FNode, Reaction, Seg } from './data';
import { main, resolveInstance, SETS, variant } from './data';
import { bgLayers, blendCss, effectStyles, px, radius, rgbaOf } from './paint';
import { busy, dissolve, remainingOf, smartAnimate, stopOwn, snapshot, type FigEl } from '../proto/smart';
import { tr } from '../proto/easing';
import { log } from '../proto/log';

// ---------- contexts ----------
export type FlowApi = {
  act: (r: Reaction, el?: HTMLElement) => void;
  frame: string;
  /** links the flow adds to a layer that has none in Figma (agreed with the designer) */
  extra?: (layer: string, comp?: string) => Reaction | null;
};
export const FlowContext = createContext<FlowApi | null>(null);
type InstApi = { comp: string; props: Record<string, string>; change: (to: Record<string, string>, t: Reaction[4]) => Promise<void>; parent: InstApi | null };
const InstContext = createContext<InstApi | null>(null);
// mirroring applied by flipped parents ([x, y] = ±1): a rotated layer's exported rotation is absolute (it already
// includes its parents' flips), so it undoes their mirroring before it turns
const FlipContext = createContext<[number, number]>([1, 1]);

const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;
const isLink = (r: Reaction) => ['NAVIGATE', 'OVERLAY', 'SWAP', 'BACK', 'CLOSE'].includes(r[2]);
const isChange = (r: Reaction) => r[2] === 'CHANGE_TO' && !!r[3] && typeof r[3] === 'object';

// ---------- layout ----------
const JUST: Record<string, string> = { M: 'flex-start', C: 'center', X: 'flex-end', S: 'space-between' };
const ALIGN: Record<string, string> = { M: 'flex-start', C: 'center', X: 'flex-end', B: 'baseline' };

function placeStyle(n: FNode, parent: FNode | null, root: boolean): CSSProperties {
  const st: CSSProperties = {};
  if (root || !parent) { st.position = 'relative'; st.width = px(n.w); st.height = px(n.h); return st; }
  // in a rotated layer exported with its contents, the contents' boxes are page-axis: placed absolutely
  const auto = !!parent.lm && !(parent.rot && !parent.local);
  if (!auto || n.abs) {
    st.position = 'absolute'; st.left = px(n.x); st.top = px(n.y);
    const textW = n.t === 'TEXT' && n.ar === 'W';
    if (!textW || n.al === 'C') st.width = px(n.w);
    else if (n.al === 'R') { st.left = 'auto'; st.right = px((parent.w || 0) - n.x - n.w); }
    if (!(n.t === 'TEXT' && n.ar !== 'N')) st.height = px(n.h);
    return st;
  }
  st.position = 'relative'; st.flexShrink = 0;
  // a rotated layer in auto layout takes the space of its rotated box
  if (n.rot) { st.width = px(n.w); st.height = px(n.h); return st; }
  const row = parent.lm === 'H';
  const pad = parent.pad || [0, 0, 0, 0];
  const innerW = parent.w - pad[1] - pad[3], innerH = parent.h - pad[0] - pad[2];
  const sMain = row ? n.sh : n.sv, sCross = row ? n.sv : n.sh;
  const isTextAuto = n.t === 'TEXT' && n.ar === 'W';
  const noFlowKids = n.t !== 'TEXT' && !n.svg && !(n.k || []).some(c => !c.abs && !c.hid);
  const siblings = (parent.k || []).filter(c => !c.abs && !c.hid);
  const mainSize = row ? n.w : n.h, crossSize = row ? n.h : n.w;
  if (sMain === 'L' && siblings.length >= 1) { st.flex = '1 1 0'; st[row ? 'minWidth' : 'minHeight'] = 0; }
  else if ((sMain !== 'H' || noFlowKids) && !isTextAuto) st[row ? 'width' : 'height'] = px(mainSize);
  if (sCross === 'L' && Math.abs(crossSize - (row ? innerH : innerW)) < 0.6) st.alignSelf = 'stretch';
  else if ((sCross !== 'H' || noFlowKids) && !isTextAuto) st[row ? 'height' : 'width'] = px(crossSize);
  if (n.t === 'TEXT' && n.ar === 'H' && !row && sCross !== 'H' && st.alignSelf !== 'stretch') st.width = px(n.w);
  // a child placed off the parent's cross alignment (Figma keeps per-child positions only via alignment)
  if (st.alignSelf !== 'stretch') {
    const pos = row ? n.y : n.x, size = crossSize, start = row ? pad[0] : pad[3];
    const end = row ? parent.h - pad[2] : parent.w - pad[1];
    const expected = parent.ca === 'C' ? (start + end - size) / 2 : parent.ca === 'X' ? end - size : start;
    if (Math.abs(pos - expected) > 1.5) {
      if (Math.abs(pos + size - end) < 1.5) st.alignSelf = 'flex-end';
      else if (Math.abs(pos - (start + end - size) / 2) < 1.5) st.alignSelf = 'center';
      else if (Math.abs(pos - start) < 1.5) st.alignSelf = 'flex-start';
    }
  }
  return st;
}
function layoutStyle(n: FNode): CSSProperties {
  if (!n.lm) return {};
  const st: CSSProperties = { display: 'flex', flexDirection: n.lm === 'H' ? 'row' : 'column', boxSizing: 'border-box' };
  if (n.gap === 'B') st.justifyContent = (n.k || []).filter(c => !c.abs && !c.hid).length === 1 ? 'center' : 'space-between'; // (Figma centres a lone layer)
  else { st.gap = px(n.gap || 0); st.justifyContent = JUST[n.ma || 'M'] || 'flex-start'; }
  st.alignItems = ALIGN[n.ca || 'M'] || 'flex-start';
  if (n.pad) st.padding = n.pad.map(px).join(' ');
  if (n.wrap) { st.flexWrap = 'wrap'; st.rowGap = px(n.cgap || 0); }
  return st;
}

// ---------- text ----------
const WEIGHT: Record<string, number> = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Medium: 500, SemiBold: 600, Semibold: 600, Bold: 700, ExtraBold: 800, Black: 900 };
const FAMILY: Record<string, string> = { 'SF Pro': '"SF Pro", "SF Pro Text", -apple-system, BlinkMacSystemFont, system-ui, sans-serif' };
function segStyle(g: Seg): CSSProperties {
  const italic = /Italic/.test(g.fw);
  const st: CSSProperties = {
    fontFamily: FAMILY[g.ff] || `"${g.ff}"`,
    fontWeight: WEIGHT[g.fw.replace(/Italic|\s/g, '') || 'Regular'] || 400,
    fontStyle: italic ? 'italic' : 'normal',
    fontSize: px(g.fz),
    lineHeight: g.lh === 'A' ? 'normal' : typeof g.lh === 'string' ? g.lh : px(g.lh),
  };
  if (g.ls) st.letterSpacing = typeof g.ls === 'string' ? `${parseFloat(g.ls) / 100}em` : px(g.ls);
  if (g.tc === 'UPPER') st.textTransform = 'uppercase';
  if (g.tc === 'LOWER') st.textTransform = 'lowercase';
  if (g.td === 'UNDERLINE') st.textDecoration = 'underline';
  const f = (g.fl || [])[0];
  if (f?.c) { const v = rgbaOf(f.c); st.color = `rgba(${v[0]},${v[1]},${v[2]},${v[3]})`; }
  return st;
}

/** The text block's own line (its shortest run's font and line height): without it the browser's default line
 *  height for the block's font sets a taller line than Figma's (a 15px label line drawn 18.5px tall). Taller
 *  runs make only the lines they are on taller. */
function lineOf(segs: Seg[]): CSSProperties {
  if (!segs.length) return {};
  const num = (g: Seg) => typeof g.lh === 'number' ? g.lh : typeof g.lh === 'string' && g.lh.endsWith('%') ? parseFloat(g.lh) / 100 * g.fz : g.fz * 1.2;
  const g = segs.reduce((a, b) => (num(b) < num(a) ? b : a));
  const st = segStyle(g);
  return { fontFamily: st.fontFamily, fontSize: st.fontSize, fontWeight: st.fontWeight, fontStyle: st.fontStyle, lineHeight: st.lineHeight };
}

// ---------- reactions on a layer ----------
function useReactions(n: FNode, el: React.RefObject<FigEl | null>, inst: InstApi | null, isFrame = false) {
  const flow = useContext(FlowContext);
  const rx = n.rx || [];
  const targetOf = (set: string) => { for (let i: InstApi | null = inst; i; i = i.parent) if (i.comp === set) return i; return null; };
  // After delay: change the instance (counted from when this state is shown)
  const timerKey = JSON.stringify(rx.filter(r => r[0] === 'AFTER_TIMEOUT' && isChange(r))) + '|' + JSON.stringify(inst?.props);
  useEffect(() => {
    const timed = rx.filter(r => r[0] === 'AFTER_TIMEOUT' && isChange(r));
    if (!timed.length) return;
    const r = timed[0];
    const target = targetOf((r[3] as { set: string }).set);
    if (!target) return;
    let id = 0, alive = true;
    const go = () => target.change((r[3] as { props: Record<string, string> }).props, r[4]);
    // Figma counts the delay from the end of the transition into this state
    const whenIdle = (fn: () => void) => { if (!alive) return; if (el.current && busy(el.current)) id = window.setTimeout(() => whenIdle(fn), 30); else fn(); };
    // (checked on the next tick: the transition that brought this state starts right after the render)
    id = window.setTimeout(() => whenIdle(() => { log('wait', { comp: target.comp, delay: r[1] }); id = window.setTimeout(() => whenIdle(go), Math.max(1, r[1] * 1000)); }), 0);
    return () => { alive = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerKey]);

  const handlers: Record<string, (e: React.SyntheticEvent) => void> = {};
  const hover = rx.find(r => r[0] === 'ON_HOVER' && isChange(r));
  const press = rx.find(r => r[0] === 'ON_PRESS' && isChange(r));
  const click = rx.find(r => r[0] === 'ON_CLICK' && isChange(r));
  type Back = { t: InstApi; props: Record<string, string>; tr: Reaction[4] } | null;
  const back = useRef<Back>(null), pressBack = useRef<Back>(null);
  // a new frame sets its components' states itself: what was hovered before it is forgotten
  const inFrame = useRef(flow?.frame);
  if (inFrame.current !== flow?.frame) { inFrame.current = flow?.frame; back.current = pressBack.current = null; }
  const whileOn = (r: Reaction, ref: React.MutableRefObject<Back>) => () => {
    const t = targetOf((r[3] as { set: string }).set); if (!t) return;
    ref.current = { t, props: { ...t.props }, tr: r[4] };
    t.change((r[3] as { props: Record<string, string> }).props, r[4]);
  };
  const whileOff = (ref: React.MutableRefObject<Back>) => () => { const b = ref.current; ref.current = null; if (b) b.t.change(b.props, b.tr); };
  // "while hovering / pressing": leaving / releasing goes back to the state it came from, even when the state it
  // changed to has no link of its own (an item's hover state in the nav, a button's pressed state)
  if (hover) handlers.onMouseEnter = whileOn(hover, back);
  if (hover || back.current) handlers.onMouseLeave = whileOff(back);
  if (press) handlers.onPointerDown = whileOn(press, pressBack);
  if (press || pressBack.current) { handlers.onPointerUp = whileOff(pressBack); handlers.onPointerLeave = whileOff(pressBack); }
  const links = rx.filter(r => isLink(r) && r[3]);
  const clickLink = links.find(r => r[0] === 'ON_CLICK') || (!click && n.n ? flow?.extra?.(n.n, n.comp) || undefined : undefined);
  if (click || clickLink) handlers.onClick = (e) => {
    e.stopPropagation();
    if (clickLink) { flow?.act(clickLink, el.current || undefined); return; }
    if (click) { const t = targetOf((click[3] as { set: string }).set); t?.change((click[3] as { props: Record<string, string> }).props, click[4]); }
  };
  // a link that plays as soon as the layer is pressed (a word on the page)
  const pressLink = links.find(r => r[0] === 'ON_PRESS');
  if (pressLink) { const own = handlers.onPointerDown; handlers.onPointerDown = (e) => { own?.(e); flow?.act(pressLink, el.current || undefined); }; }
  const dragLink = isFrame ? undefined : links.find(r => r[0] === 'ON_DRAG'); // a frame's drag: the flow follows the finger
  if (dragLink) {
    let start: [number, number] | null = null;
    handlers.onPointerDown = (e) => { const p = e as React.PointerEvent; start = [p.clientX, p.clientY]; };
    handlers.onPointerMove = (e) => { const p = e as React.PointerEvent; if (start && Math.hypot(p.clientX - start[0], p.clientY - start[1]) > 12) { start = null; flow?.act(dragLink, el.current || undefined); } };
    handlers.onPointerUp = () => { start = null; };
  }
  return { handlers, interactive: !!(click || clickLink || hover || press || pressLink) };
}

// ---------- layers ----------
type LayerProps = {
  n: FNode; parent: FNode | null; root?: boolean; underlay?: ReactNode; style?: CSSProperties; elRef?: React.MutableRefObject<HTMLElement | null>;
  /** this layer as its component shows it (inside an instance): what a nested instance without overrides draws */
  base?: FNode | null;
};

/** The child of `base` that corresponds to `c` (same name, same position among same-named siblings). */
function counterpart(base: FNode | null | undefined, c: FNode, kids: FNode[], i: number): FNode | null {
  if (!base?.k) return null;
  const same = kids.slice(0, i).filter(x => x.n === c.n).length;
  return base.k.filter(x => x.n === c.n)[same] || null;
}
/**
 * A nested instance without overrides of its own shows what its parent component shows (colours, scale,
 * its own overrides there), not its main component as is. Its place, size and visibility are its own.
 */
function asInParent(c: FNode, cp: FNode | null): FNode {
  if (!c.ref || !cp || cp.ref || cp.comp !== c.comp || JSON.stringify(cp.props || {}) !== JSON.stringify(c.props || cp.props || {})) return c;
  return { ...cp, n: c.n, x: c.x, y: c.y, w: c.w, h: c.h, rot: c.rot, lw: c.lw, lh: c.lh, sh: c.sh, sv: c.sv, abs: c.abs, op: c.op ?? cp.op, hid: c.hid, rx: c.rx || cp.rx, flip: c.flip, sk: c.sk ?? cp.sk };
}

/** One Figma layer. Instances go through <Instance> (they own their variant state). */
export function Layer(p: LayerProps) {
  if (p.n.t === 'INSTANCE' && p.n.comp && !p.n.stub) return <Instance {...p} n={asInParent(p.n, p.base || null)} />;
  return <Shape {...p} />;
}

const keyed = (kids: FNode[]) => { const seen: Record<string, number> = {}; return kids.map(c => { const nm = c.n || c.t; const i = seen[nm] = (seen[nm] || 0) + 1; return [`${nm}#${i}`, c] as const; }); };

function Shape({ n, parent, root, underlay, style, elRef, base }: LayerProps) {
  const inst = useContext(InstContext);
  const pf = useContext(FlipContext);
  const ref = useRef<FigEl | null>(null);
  const { handlers, interactive } = useReactions(n, ref, inst, !!root);
  // own mirroring, or (a rotated layer) undo the parents' mirroring; what its layers inherit
  const mine: [number, number] = n.rot ? [pf[0], pf[1]] : n.flip === 'H' ? [-1, 1] : n.flip === 'V' ? [1, -1] : [1, 1];
  const kidsFlip: [number, number] = n.rot ? [1, 1] : [pf[0] * mine[0], pf[1] * mine[1]];
  const mirror = mine[0] < 0 || mine[1] < 0 ? `scale(${mine[0]}, ${mine[1]})` : undefined;
  const turnable = !!n.rot && !n.svg && (n.local || !(n.k && n.k.length));
  const w = turnable ? (n.lw ?? n.w) : n.w, h = turnable ? (n.lh ?? n.h) : n.h;

  const st: CSSProperties = { ...placeStyle(n, parent, !!root), ...style };
  if (mirror) st.transform = mirror;
  if (n.hid) st.display = 'none';
  if (n.op !== undefined && n.op < 1) st.opacity = n.op;
  // the branching icons are white drawings on black, blended with Screen in Figma. Inside a blurred, see-through card
  // the browser has no backdrop to blend with (a dark square shows), so the black is made transparent instead: for
  // grey pictures that is the same as Screen
  if (n.bl === 'SCREEN' && n.n?.startsWith('branchingIcon')) st.filter = 'url(#black-to-clear)';
  else if (n.bl) st.mixBlendMode = blendCss(n.bl) as CSSProperties['mixBlendMode'];
  // rotated layer: its box is its page-axis bounds. Drawn in its own axes inside the box when it is a leaf or
  // an instance drawn from its component (local); a rotated layer exported with its contents keeps the box
  // unrotated (its contents carry their own rotation and page-axis boxes).
  const turn = !!n.rot && !n.svg && (n.local || !(n.k && n.k.length));
  if (n.rot && !n.svg) { st.width = px(n.w); st.height = px(n.h); }
  const r = radius(n);
  if (n.clip) st.overflow = 'clip';
  const fx = effectStyles(n, n.t === 'TEXT');

  // keep the paints on the element for Smart animate (colours / gradient handles interpolate)
  useLayoutEffect(() => {
    if (ref.current) ref.current.__fig = { f: n.f, st: n.st, w, h, text: n.t === 'TEXT', svg: !!n.svg };
    if (elRef) elRef.current = ref.current;
  });

  const common = { ref, 'data-layer': root ? undefined : (n.n || n.t), 'data-hid': n.hid ? 1 : undefined, 'data-link': interactive || undefined, 'data-inst': n.t === 'INSTANCE' && n.comp ? n.comp : undefined, ...handlers } as Record<string, unknown>;
  if (n.stub) return <div {...common} className="f" style={st} />;

  if (n.svg) {
    const rb = n.rb || [0, 0, n.w, n.h];
    // the exported SVG already contains the layer's rotation; it fills the layer's page-axis box
    return (
      <div {...common} className="f f-svg" style={st}>
        <img alt="" draggable={false} src={asset(`svg/${n.svg}.svg`)} style={{ position: 'absolute', left: px(rb[0]), top: px(rb[1]), width: px(rb[2]), height: px(rb[3]) }} />
      </div>
    );
  }

  // inner box in the layer's own axes (rotation)
  const inner: CSSProperties = turn ? { position: 'absolute', left: px((n.w - w) / 2), top: px((n.h - h) / 2), width: px(w), height: px(h), transform: `rotate(${-n.rot!}deg)` } : {};
  const rot = turn;

  if (n.t === 'TEXT') {
    const segs = n.seg || [];
    const box: CSSProperties = {
      display: 'flex', flexDirection: 'column',
      textAlign: ({ L: 'left', C: 'center', R: 'right', J: 'justify' } as Record<string, CSSProperties['textAlign']>)[n.al || 'L'],
      justifyContent: ({ T: 'flex-start', C: 'center', B: 'flex-end' } as Record<string, string>)[n.va || 'T'],
      alignItems: n.al === 'C' ? 'center' : undefined,
      whiteSpace: n.ar === 'W' ? 'pre' : 'pre-wrap',
      textShadow: fx.textShadow, filter: fx.filter,
    };
    if (n.hid) box.display = 'none';
    return (
      <div {...common} className="f f-text" style={{ ...st, ...box }}>
        <div className="f-tx" style={{ ...lineOf(segs), ...(n.tr ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {}), ...(n.clamp ? { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: n.clamp, overflow: 'hidden' } : {}) }}>
          {segs.length <= 1 ? <span style={segs[0] && segStyle(segs[0])}>{n.c}</span> : segs.map((g, i) => <span key={i} style={segStyle(g)}>{g.c}</span>)}
        </div>
      </div>
    );
  }

  // fills: their own layer (inset 0) so blend modes and Smart animate can work on them
  const L = bgLayers(n.f, w, h);
  const blendFill = L.some(l => l.blend || l.opacity !== undefined || l.filter);
  const fillEls: ReactNode[] = [];
  if (L.length && !blendFill) fillEls.push(<div key="fill" className="f-fill" style={{ backgroundImage: L.map(l => l.image).join(', '), backgroundSize: L.map(l => l.size).join(', '), backgroundPosition: L.map(l => l.pos).join(', '), backgroundRepeat: L.map(l => l.repeat).join(', '), borderRadius: r }} />);
  else L.slice().reverse().forEach((l, i) => fillEls.push(<div key={'fill' + i} className="f-fill" style={{ backgroundImage: l.image, backgroundSize: l.size, backgroundPosition: l.pos, backgroundRepeat: l.repeat, mixBlendMode: l.blend ? blendCss(l.blend) as CSSProperties['mixBlendMode'] : undefined, opacity: l.opacity, filter: l.filter, borderRadius: r }} />));

  // stroke: inside / centre / outside of the box
  let strokeEl: ReactNode = null;
  if (n.st) {
    const sw = Array.isArray(n.sw) ? n.sw : [n.sw || 0, n.sw || 0, n.sw || 0, n.sw || 0];
    const out = n.sa === 'O' ? 1 : n.sa === 'C' ? 0.5 : 0;
    const ss: CSSProperties = { inset: `${-sw[0] * out}px ${-sw[1] * out}px ${-sw[2] * out}px ${-sw[3] * out}px`, borderRadius: radius(n, sw[0] * out) };
    const p0 = n.st[0];
    let grad = false;
    if (p0.c && n.st.length === 1) {
      const v = rgbaOf(p0.c);
      Object.assign(ss, { borderStyle: n.dash ? 'dashed' : 'solid', borderWidth: sw.map(px).join(' '), borderColor: `rgba(${v[0]},${v[1]},${v[2]},${v[3]})` });
    } else {
      grad = true;
      const SL = bgLayers(n.st, w + 2 * sw[1] * out, h + 2 * sw[0] * out);
      Object.assign(ss, { padding: sw.map(px).join(' '), backgroundImage: SL.map(l => l.image).join(', ') });
    }
    if (p0.b) ss.mixBlendMode = blendCss(p0.b) as CSSProperties['mixBlendMode'];
    strokeEl = <div key="stroke" className={'f-stroke' + (grad ? ' f-grad' : '')} style={ss} />;
  }

  const kids: ReactNode[] = [];
  let masked: { svg?: string; live?: ReactNode; c: FNode } | null = null;
  const maskedKids: ReactNode[] = [];
  // what this layer's children are in its component (an instance: its variant; inside one: the counterpart)
  const kidsBase = n.comp && n.t === 'INSTANCE' ? main(n.comp, n.props) : base;
  const all = n.k || [];
  for (const [i, [key, c]] of keyed(all).entries()) {
    if (c.mask && c.svg) { masked = { svg: c.svg, c }; continue; }
    // a mask made of live layers (e.g. light strips that light up on hover): drawn from them every frame
    if (c.mask && c.k) { masked = { c, live: <Layer key={key} n={{ ...c, mask: undefined }} parent={n} base={counterpart(kidsBase, c, all, i)} /> }; continue; }
    const el = <Layer key={key} n={c} parent={n} base={counterpart(kidsBase, c, all, i)} />;
    (masked ? maskedKids : kids).push(el);
  }
  if (masked?.live) {
    kids.push(<LiveMask key="mask" layer={masked.live} box={masked.c}>{maskedKids}</LiveMask>);
  } else if (masked) {
    const c = masked.c, rb = c.rb || [0, 0, c.w, c.h], u = `url(${asset(`svg/${masked.svg}.svg`)})`;
    const ms: CSSProperties = { maskImage: u, WebkitMaskImage: u, maskPosition: `${px(c.x + rb[0])} ${px(c.y + rb[1])}`, WebkitMaskPosition: `${px(c.x + rb[0])} ${px(c.y + rb[1])}`, maskSize: `${px(rb[2])} ${px(rb[3])}`, WebkitMaskSize: `${px(rb[2])} ${px(rb[3])}`, maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' };
    kids.push(<div key="mask" className="f-mask" style={ms}>{maskedKids}</div>);
  }

  // a frame taller than the phone scrolls; its last `fix` layers stay put, over the scrolling ones
  if (root && n.scrollH) {
    const cut = kids.length - (n.fix || 0);
    kids.splice(0, cut, <div key="scroll" className="f-scroll"><div style={{ position: 'relative', height: px(n.scrollH), overflow: 'clip' }}>{kids.slice(0, cut)}</div></div>);
  }

  // a layer that clips its contents doesn't clip its own outside stroke: the contents get a clipping box of their own
  const clipIn = !!n.clip && !!n.st && n.sa !== 'I' && !rot && !root;
  const layers = <FlipContext.Provider value={kidsFlip}>{kids}</FlipContext.Provider>;
  const body = (
    <>
      {fillEls}
      {underlay}
      {clipIn ? <div className="f-clip" style={{ ...layoutStyle(n), borderRadius: r }}>{layers}</div> : layers}
      {strokeEl}
    </>
  );
  const own: CSSProperties = { borderRadius: r, boxShadow: fx.boxShadow, filter: fx.filter || st.filter, backdropFilter: fx.backdrop, WebkitBackdropFilter: fx.backdrop, ...(clipIn ? { overflow: 'visible' } : layoutStyle(n)) };
  if (n.hid) own.display = 'none'; // hidden in Figma: not drawn and not in its auto layout
  if (rot) return <div {...common} className="f" style={st}><div className="f-rot" style={{ ...inner, ...own, overflow: n.clip ? 'clip' : undefined }}>{body}</div></div>;
  return <div {...common} className="f" style={{ ...st, ...own }}>{body}</div>;
}

// ---------- instances ----------
function Instance(p: LayerProps) {
  const n = p.n;
  const parentInst = useContext(InstContext);
  const ref = useRef<HTMLElement | null>(null);
  // the frame (or parent variant) sets the instance's props; its own interactions change them from there
  // a new frame starts every component in the state the frame gives it (Figma resets interaction states)
  const flow = useContext(FlowContext);
  const ext = JSON.stringify(n.props || {}) + '|' + (flow?.frame || '');
  const [state, setState] = useState<{ ext: string; props: Record<string, string> | null }>({ ext, props: null });
  let cur = state.props;
  if (state.ext !== ext) { cur = null; setState({ ext, props: null }); }

  const node = useMemo(() => {
    const r = resolveInstance(n, cur || undefined);
    // reactions: the current variant's own, plus the ones the instance adds (prototype links set on it in the frame)
    const base = n.comp && SETS[n.comp] ? variant(n.comp, n.props)?.rx || [] : main(n.comp!, n.props)?.rx || [];
    const own = (n.rx || []).filter(x => !base.some(b => JSON.stringify(b) === JSON.stringify(x)));
    const now = cur ? (main(n.comp!, cur)?.rx || []) : base;
    return { ...r, rx: [...own, ...now] };
  }, [n, cur]);

  const propsNow = node.props || n.props || {};
  // the state now (a change started earlier, e.g. on hover, may finish after newer ones)
  const current = useRef(propsNow);
  current.current = propsNow;
  const change = useCallback(async (to: Record<string, string>, t: Reaction[4]) => {
    const el = ref.current;
    const next = { ...current.current, ...to };
    if (JSON.stringify(next) === JSON.stringify(current.current)) return;
    current.current = next;
    let T = tr(t);
    // an instant change while this component is still animating carries on from where it is, in the time left
    if (el && (T.type === 'INSTANT' || !T.duration)) { const rest = remainingOf(el); if (rest) T = rest; }
    log('change', { comp: n.comp, layer: n.n, to: next, tr: t });
    if (!el || T.type === 'INSTANT' || !T.duration) { if (el) stopOwn(el); setState(s => ({ ...s, props: next })); return; }
    if (T.type === 'DISSOLVE') {
      const clone = el.cloneNode(true) as HTMLElement;
      flushSync(() => setState(s => ({ ...s, props: next })));
      await dissolve(el, clone, T);
      return;
    }
    const snap = snapshot(el); // where the layers are now (half way through a running animation, maybe)
    // stop that animation before the new state is drawn: it would put its saved styles back over the new ones
    stopOwn(el);
    flushSync(() => setState(s => ({ ...s, props: next })));
    await smartAnimate(el, snap, T, { animateRoot: true, nested: true });
  }, []);

  const api = useMemo<InstApi>(() => ({ comp: n.comp!, props: propsNow, change, parent: parentInst }), [n.comp, propsNow, change, parentInst]);
  return (
    <InstContext.Provider value={api}>
      <Shape {...p} n={node} elRef={ref} />
    </InstContext.Provider>
  );
}


// ---------- live masks ----------
/**
 * A mask whose layers change (Figma: a group used as a mask, here light strips with their own hover states).
 * The mask's layers are rendered as real (invisible) layers, so their states and Smart animate work as usual;
 * every frame they are drawn to a canvas (shape, opacity, blur, the mask rectangle's clip) that masks the content.
 * Hover reaches the strip under the pointer even where other layers of the component lie on top of it.
 */
function LiveMask({ layer, box, children }: { layer: ReactNode; box: FNode; children: ReactNode }) {
  const layers = useRef<HTMLDivElement | null>(null), content = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const lay = layers.current, out = content.current;
    if (!lay || !out) return;
    const canvas = document.createElement('canvas'), R = 3; // px per design px
    canvas.width = Math.ceil(box.w * R); canvas.height = Math.ceil(box.h * R);
    const ctx = canvas.getContext('2d')!;
    let last = '', raf = 0, hovered: Element | null = null;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const base = lay.getBoundingClientRect(), k = base.width / (box.w || 1);
      if (!k) return;
      const shapes: string[] = [], ops: [DOMRect, number, string, string][] = [];
      let clip: [DOMRect, number] | null = null;
      for (const el of Array.from(lay.querySelectorAll('[data-layer]')) as HTMLElement[]) {
        if (el.children.length && el.querySelector('[data-layer]')) continue; // leaves only
        const r = el.getBoundingClientRect();
        let o = 1; for (let e: HTMLElement | null = el; e && e !== lay; e = e.parentElement) o *= +getComputedStyle(e).opacity;
        const cs = getComputedStyle(el);
        if (el.dataset.layer === 'mask') { clip = [r, parseFloat(cs.borderTopLeftRadius) || 0]; continue; }
        ops.push([r, o, cs.borderTopLeftRadius, cs.filter]);
        shapes.push(`${r.x.toFixed(1)},${r.y.toFixed(1)},${o.toFixed(3)}`);
      }
      const sig = shapes.join('|') + base.x + base.y;
      if (sig === last) return;
      last = sig;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(R / k, 0, 0, R / k, -base.x * R / k, -base.y * R / k);
      ctx.save();
      if (clip) { const [r, rad] = clip; ctx.beginPath(); ctx.roundRect(r.x, r.y, r.width, r.height, rad * k); ctx.clip(); }
      for (const [r, o, rad, filter] of ops) {
        if (o <= 0.001) continue;
        ctx.globalAlpha = o;
        const blur = /blur\(([\d.]+)px\)/.exec(filter);
        ctx.filter = blur ? `blur(${(+blur[1] * k).toFixed(2)}px)` : 'none';
        ctx.fillStyle = '#fff'; ctx.beginPath();
        if (rad.includes('%')) ctx.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, Math.PI * 2);
        else ctx.rect(r.x, r.y, r.width, r.height);
        ctx.fill();
      }
      ctx.restore();
      const url = `url(${canvas.toDataURL()})`;
      out.style.maskImage = url; out.style.setProperty('-webkit-mask-image', url);
    };
    raf = requestAnimationFrame(draw);
    // hover goes to the strip under the pointer (other layers of the component may lie on top)
    // the component the mask belongs to (the whole button), not just the masked group
    const host = (lay.parentElement?.closest('[data-inst]') as HTMLElement | null) || lay.parentElement!;
    const fire = (el: Element | null, type: 'mouseover' | 'mouseout', other: Element | null) => el?.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: other }));
    const move = (e: PointerEvent) => {
      let hit: Element | null = null;
      for (const el of Array.from(lay.querySelectorAll(':scope [data-link]'))) { const r = el.getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) hit = el; }
      if (hit === hovered) return;
      fire(hovered, 'mouseout', hit); fire(hit, 'mouseover', hovered); hovered = hit;
    };
    const leave = () => { fire(hovered, 'mouseout', null); hovered = null; };
    host.addEventListener('pointermove', move); host.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(raf); host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave); };
  }, [box.w, box.h]);
  return (
    <>
      <div ref={layers} className="f-masklayers" style={{ position: 'absolute', left: 0, top: 0, width: px(box.w), height: px(box.h), opacity: 0, pointerEvents: 'none' }}>{layer}</div>
      <div ref={content} className="f-mask" style={{ maskSize: '100% 100%', WebkitMaskSize: '100% 100%', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' }}>{children}</div>
    </>
  );
}

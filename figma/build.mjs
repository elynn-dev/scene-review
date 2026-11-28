// Turns the raw Figma exports (figma/raw/*.json, from figma/export.js via figma/extract.mjs) into the app's data:
//   src/data/design.json   { sets: {name: {defs, v: [variant nodes]}}, comps: {name: node}, screens: {name: node},
//                            cons: {component: {'/layer/path': constraints}} (H+V: M min, X max, C centre, S stretch, K scale) }
//   public/svg/<key>.svg   every vector Figma exported
//   public/img/<hash>.*    image fills (copied from the vanilla prototype's downloads, by Figma image hash)
//   node figma/build.mjs
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.dirname(HERE);
const VANILLA = path.join(path.dirname(ROOT), 'prototype'); // read only (images already downloaded there)
// in the order the exports were made (figma/raw/_order.json): newer exports replace older data
const order = JSON.parse(fs.readFileSync(path.join(HERE, 'raw', '_order.json'), 'utf8'));
const raw = order.filter(t => fs.existsSync(path.join(HERE, 'raw', t + '.json'))).map(t => JSON.parse(fs.readFileSync(path.join(HERE, 'raw', t + '.json'), 'utf8')));

const sets = {}, comps = {}, screens = {}, svg = {}, images = new Set(), cons = {};
for (const d of raw) {
  for (const [name, s] of Object.entries(d.sets || {})) {
    if (!sets[name]) sets[name] = { id: s.id, defs: s.defs, v: [] };
    for (const v of s.v) { const i = sets[name].v.findIndex(x => x.id === v.id); if (i >= 0) sets[name].v[i] = v; else sets[name].v.push(v); }
  }
  for (const [name, c] of Object.entries(d.comps || {})) {
    // icon-only exports (compC): the whole component is one drawing
    comps[name] = c.t ? c : { n: name, t: 'COMPONENT', x: 0, y: 0, w: c.w, h: c.h, svg: c.svg, id: c.id };
  }
  for (const [name, f] of Object.entries(d.screens || {})) {
    // a newer export replaces the frame; parts it left out (stubs) keep the older export's copy
    screens[name] = screens[name] ? fillStubs(f, screens[name]) : f;
  }
  Object.assign(svg, d.svg || {});
  Object.assign(cons, d.cons || {});
  (d.images || []).forEach(h => images.add(h));
}
function fillStubs(n, old) {
  if (n.stub) return old && !old.stub && old.n === n.n ? { ...old, x: n.x, y: n.y, w: n.w, h: n.h, op: n.op, hid: n.hid, abs: n.abs, sh: n.sh, sv: n.sv } : n;
  if (!n.k) return n;
  const seen = {};
  return { ...n, k: n.k.map(c => { const i = seen[c.n] = (seen[c.n] || 0) + 1; return fillStubs(c, (old?.k || []).filter(x => x.n === c.n)[i - 1]); }) };
}
function countStubs(n) { return (n.stub ? 1 : 0) + (n.k || []).reduce((a, c) => a + countStubs(c), 0); }

// The play button's light mask (component `button`: group "lights" set as mask = 22 light strips, instances of
// "Ellipse 1092", inside a rounded mask rectangle). Figma can't export a mask group as SVG, so it is drawn here
// from its layers, in its resting state: every strip at its own opacity (0 until hovered, see figma/raw/buttonMask).
const bm = raw.find(d => d.__export === 'buttonMask');
if (bm) {
  const r = bm.rect;
  const blur = 44 / 2; // the strips' layer blur (Ellipse 1092: 44)
  svg.buttonLights = `<svg width="${r.w}" height="${r.h}" viewBox="0 0 ${r.w} ${r.h}" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="c"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${r.r}"/></clipPath><filter id="b" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="${blur / 2}"/></filter></defs><g clip-path="url(#c)" fill="#fff" filter="url(#b)">${bm.lights.map(e => `<ellipse cx="${e.x + e.w / 2}" cy="${e.y + e.h / 2}" rx="${e.w / 2}" ry="${e.h / 2}" opacity="${e.op}"/>`).join('')}</g></svg>`;
}

// (The TODAY panel's Review button is the button40px component in the panel component itself now.)

// The play button in every frame is the `button` component: frame instances override only their opacity and
// links (kept here), and some frames still hold an old detached copy (a frame named "button"), replaced the same way.
for (const f of Object.values(screens)) {
  const swap = (parent) => {
    if (!parent?.k) return;
    parent.k = parent.k.map(c => {
      if (c.n !== 'button' || (c.t !== 'FRAME' && c.comp !== 'button')) return c;
      const state = c.props?.state || ((c.op ?? 1) === 0 ? 'no action' : 'default');
      return { n: 'button', t: 'INSTANCE', comp: 'button', props: { state }, ref: 1, x: c.x, y: c.y, w: c.w, h: c.h, op: c.op, rx: c.rx, abs: c.abs, sh: c.sh, sv: c.sv };
    });
  };
  swap(f); swap(f.k?.find(c => c.n === 'zoomInOut'));
}

// Flipped (mirrored) layers, from figma/raw/flips: [frame or "set{variant props}", layer path, 'H' | 'V'].
// A variant's own root flip is carried by its instances (the frames list them), so only layers inside count.
const flipList = raw.filter(d => d.flips).flatMap(d => d.flips);
const rootFlips = new Map(); // variant roots that are themselves mirrored: their layers' boxes are mirrored
if (flipList.length) {
  const flipsRaw = { flips: flipList };
  const at = (root, path) => { let n = root; for (const name of path.split('/').filter(Boolean)) { n = (n.k || []).find(c => c.n === name); if (!n) return null; } return n; };
  for (const [label, path, axis] of flipsRaw.flips) {
    if (axis.length > 1) continue;
    const m = /^(.*?)(\{.*\})?$/.exec(label);
    let root = null;
    if (m[2]) { const props = JSON.parse(m[2]); root = sets[m[1]]?.v.find(v => JSON.stringify(v.props) === JSON.stringify(props)); if (!path) { if (root) rootFlips.set(root, axis); continue; } }
    else root = screens[label] || comps[label];
    const n = root && at(root, path);
    if (n) n.flip = axis;
  }
}

// Inside a mirrored layer, Figma's boxes are page-axis; the renderer mirrors the layer itself, so its contents get
// their boxes in the layer's own axes (mirrored back within each parent). A layer mirrored again inside undoes it.
{
  const mirror = (n, fx, fy) => {
    for (const c of n.k || []) {
      if (fx) c.x = n.w - c.x - c.w;
      if (fy) c.y = n.h - c.y - c.h;
      const cx = fx !== (c.flip === 'H'), cy = fy !== (c.flip === 'V');
      if (!c.ref) mirror(c, cx, cy);
    }
  };
  const start = (n, fx = false, fy = false) => { // find mirrored layers from the top
    const ax = fx !== (n.flip === 'H'), ay = fy !== (n.flip === 'V');
    if (ax || ay) { if (!n.ref) mirror(n, ax, ay); return; }
    for (const c of n.k || []) start(c);
  };
  for (const f of Object.values(screens)) start(f);
  for (const [name, s] of Object.entries(sets)) for (const v of s.v) {
    const a = rootFlips.get(v);
    if (a) mirror(v, a === 'H', a === 'V'); else for (const c of v.k || []) start(c);
  }
  for (const c of Object.values(comps)) start(c);
}

// the play button's mask rectangle: its corner radius (figma/raw/buttonMask; the mask layer exports without it)
{
  const r = raw.find(d => d.__export === 'buttonMask')?.rect?.r;
  const visit = n => { if (n.n === 'mask' && n.mask && r) n.r = r; (n.k || []).forEach(visit); };
  if (r) for (const v of sets.button?.v || []) visit(v);
}

// Every node, with the component it sits in and its path inside that component
function walk(n, fn, ctx = null, rel = '') {
  fn(n, ctx, rel);
  const inst = n.comp ? n.comp : null;
  for (const c of n.k || []) {
    if (inst) walk(c, fn, inst, c.n);
    else walk(c, fn, ctx, ctx ? rel + '/' + c.n : '');
  }
}
const allRoots = () => [
  ...Object.entries(sets).flatMap(([name, s]) => s.v.map(v => [name, v])),
  ...Object.entries(comps).map(([name, c]) => [name, c]),
  ...Object.values(screens).map(f => [null, f]),
];
// vectors inside hidden layers can't be exported by Figma; the same layer is exported where it is visible
// (another variant of the component, or another frame): use that drawing.
const known = new Map();
for (const [root, r] of allRoots()) walk(r, (n, ctx, rel) => { if (n.svg && (ctx || root)) known.set((ctx || root) + '|' + rel, { svg: n.svg, rb: n.rb }); }, root, '');
let filled = 0, mask = 0;
for (const [root, r] of allRoots()) walk(r, (n, ctx, rel) => {
  if (n.mask && !n.svg && !n.k && (n.n === 'lights' || n.n === 'lightsGroup') && svg.buttonLights) { n.svg = 'buttonLights'; mask++; return; }
  const vec = ['VECTOR', 'LINE', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'REGULAR_POLYGON'].includes(n.t) || (n.t === 'GROUP' && !n.k);
  if (!vec || n.svg) return;
  const k = known.get((ctx || root) + '|' + rel);
  if (k) { n.svg = k.svg; if (k.rb && !n.rb) n.rb = scaleRb(k, n); filled++; }
}, root, '');
// Icon colours a component sets on a hidden icon (figma/raw/btnIcon: [set, variant props, layer path, colour]):
// the icon's drawing (filled in above from where it is visible) gets that stroke colour
for (const [set, props, lpath, colour] of raw.filter(d => d.strokes).flatMap(d => d.strokes)) {
  const v = sets[set]?.v.find(x => JSON.stringify(x.props) === JSON.stringify(props));
  let n = v; for (const name of lpath.split('/').filter(Boolean)) n = n && (n.k || []).find(c => c.n === name);
  if (!n?.svg || !svg[n.svg]) continue;
  const key = n.svg + '-' + colour.slice(1);
  svg[key] = svg[n.svg].replace(/stroke="#[0-9a-fA-F]{6}"/g, `stroke="${colour}"`);
  n.svg = key;
}
function scaleRb() { return undefined; } // render bounds differ by size; the drawing is scaled to the layer box

// broken exports (e.g. a zero-size vector gives "-inf" sizes) are dropped
for (const [k, s] of Object.entries(svg)) if (/-inf|nan/.test(s)) delete svg[k];
for (const [, r] of allRoots()) walk(r, n => { if (n.svg && !svg[n.svg]) delete n.svg; });

fs.mkdirSync(path.join(ROOT, 'src/data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'src/data/design.json'), JSON.stringify({ sets, comps, screens, cons }));
fs.mkdirSync(path.join(ROOT, 'public/svg'), { recursive: true });
for (const [k, s] of Object.entries(svg)) fs.writeFileSync(path.join(ROOT, 'public/svg', k + '.svg'), s);

// images: the vanilla prototype already downloaded these Figma image fills
const man = JSON.parse(fs.readFileSync(path.join(VANILLA, 'data/images.json'), 'utf8'));
const imgOut = {}, missing = [];
fs.mkdirSync(path.join(ROOT, 'public/img'), { recursive: true });
for (const h of images) {
  const src = man[h] && path.join(VANILLA, man[h]);
  if (!src || !fs.existsSync(src)) { missing.push(h); continue; }
  const file = h + path.extname(src);
  fs.copyFileSync(src, path.join(ROOT, 'public/img', file));
  imgOut[h] = 'img/' + file;
}
fs.writeFileSync(path.join(ROOT, 'src/data/images.json'), JSON.stringify(imgOut, null, 1));

console.log({ sets: Object.keys(sets).length, comps: Object.keys(comps).length, screens: Object.keys(screens).sort(), svg: Object.keys(svg).length, filledVectors: filled, masks: mask, images: Object.keys(imgOut).length, missingImages: missing });

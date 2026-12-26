// Turns the raw Figma exports (figma/raw/*.json, from figma/export.js via figma/extract.mjs) into the app's data:
//   src/data/design.json   { sets: {name: {defs, v: [variant nodes]}}, comps: {name: node}, screens: {name: node},
//                            cons: {component: {'/layer/path': constraints}} (H+V: M min, X max, C centre, S stretch, K scale) }
//   public/svg/<key>.svg   every vector Figma exported
//   public/img/<hash>.*    image fills (copied from the vanilla prototype's downloads, by Figma image hash)
//   node figma/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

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

// chipBig names its text layer "textContainer" in the default variant and "enthusiasticContainer" in hover / action:
// one name, so an instance's own words stay when its state changes (as they do in the file).
{
  const visit = (n, inChip) => { if (inChip && n.n === 'enthusiasticContainer') n.n = 'textContainer'; (n.k || []).forEach(c => visit(c, n.comp === 'chipBig' || (inChip && n.t !== 'INSTANCE'))); };
  for (const f of Object.values(screens)) visit(f);
  for (const [name, s] of Object.entries(sets)) for (const v of s.v) (v.k || []).forEach(c => visit(c, name === 'chipBig'));
}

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

// savingWord-10 / 11: their Definition field's words are set through the component's text property, which the export
// missed (it listed no override): the same field as savingWord-9's, shown (read from the file: same place, opacity 1).
{
  const field = f => { const w = n => n.n === 'section-2' ? n : (n.k || []).map(w).find(Boolean); return w(f)?.k.find(c => c.n === 'form'); };
  const from = screens['savingWord-9'] && field(screens['savingWord-9']);
  for (const s of ['savingWord-10', 'savingWord-11']) {
    const to = screens[s] && field(screens[s]);
    if (from?.k && to?.ref) { const { x, y } = to; delete to.ref; Object.assign(to, JSON.parse(JSON.stringify(from)), { x, y }); to.k[0].k[0].op = undefined; }
  }
}

// Flipped (mirrored) layers, from figma/raw/flips: [frame or "set{variant props}", layer path, 'H' | 'V'].
// A variant's own root flip is carried by its instances (the frames list them), so only layers inside count.
const flipList = raw.filter(d => d.flips).flatMap(d => d.flips);
const rootFlips = new Map(); // variant roots that are themselves mirrored: their layers' boxes are mirrored
if (flipList.length) {
  const flipsRaw = { flips: flipList };
  // layers can share a path (four cards in a list): the first entry for a path is its first layer, and so on
  const at = (root, path) => path.split('/').filter(Boolean).reduce((ns, name) => ns.flatMap(n => (n.k || []).filter(c => c.n === name)), [root]);
  const nth = new Map();
  for (const [label, path, axis] of flipsRaw.flips) {
    if (axis.length > 1) continue;
    const m = /^(.*?)(\{.*\})?$/.exec(label);
    let root = null;
    if (m[2]) { const props = JSON.parse(m[2]); root = sets[m[1]]?.v.find(v => JSON.stringify(v.props) === JSON.stringify(props)); if (!path) { if (root) rootFlips.set(root, axis); continue; } }
    else root = screens[label] || comps[label];
    if (!root) continue;
    const key = label + path, i = nth.get(key) || 0, all = at(root, path);
    nth.set(key, i + 1);
    if (all.length) all[i % all.length].flip = axis; // (listed again by a newer export: the newer one counts)
  }
}

// A component that itself lies turned on the page (slider: 180°, practice background: 90°) has its layers' boxes
// measured as they lie, so an instance turned the same way isn't turned again.
{
  const turned = new Map(); // component (set) name → its own rotation
  const drop = n => { delete n.rot; delete n.lw; delete n.lh; };
  for (const [name, c] of Object.entries(comps)) if (c.rot) { turned.set(name, c.rot); drop(c); }
  for (const [name, s] of Object.entries(sets)) for (const v of s.v) if (v.rot) { turned.set(name, v.rot); drop(v); }
  // A mirrored component reads as turned 180° (slider): inside it, "180°" is just the mirroring its instances already
  // carry, and a layer without it (the progress bar's gradient) lies the other way round from its parent.
  const inMirrored = n => { for (const c of n.k || []) { if (Math.abs(c.rot || 0) === 180) { drop(c); inMirrored(c); } else if (!c.rot && !c.flip && !c.k && !c.comp && !c.svg) c.flip = 'H'; } };
  for (const c of Object.values(comps)) if (c.flip) inMirrored(c);
  for (const s of Object.values(sets)) for (const v of s.v) if (rootFlips.has(v)) inMirrored(v);
  const visit = n => { if (n.comp && n.rot && turned.get(n.comp) !== undefined && Math.abs(turned.get(n.comp)) === Math.abs(n.rot)) drop(n);
    if (n.comp && n.flip && Math.abs(turned.get(n.comp) || 0) === 180) inMirrored(n); // an instance's own copy of its layers
    (n.k || []).forEach(visit); };
  if (turned.size) console.log('turned components:', [...turned]);
  for (const r of [...Object.values(screens), ...Object.values(comps), ...Object.values(sets).flatMap(s => s.v)]) visit(r);
}

// The "You" message's fill and stroke are white in Overlay mode over the dark practice screen, on a layer that also
// blurs what is behind it. In a browser such a layer can't blend with what it blurs, so the same colours are written
// as plain white: overlay lightens a backdrop of brightness b by a × b, plain white at a' by a' × (1 - b).
{
  const b = 0.21, k = b / (1 - b); // the practice screen behind the message
  const plain = ps => ps?.map(p => p.b === 'OVERLAY' && p.s?.every(([c]) => c.startsWith('#ffffff')) ? { ...p, b: undefined, s: p.s.map(([c, x]) => ['#ffffff' + Math.round(parseInt(c.slice(7) || 'ff', 16) * k).toString(16).padStart(2, '0'), x]) } : p);
  const visit = n => { if (n.comp === 'dialogue') { n.f = plain(n.f); n.st = plain(n.st); } (n.k || []).forEach(visit); };
  for (const f of Object.values(screens)) visit(f);
  if (comps.dialogue) { comps.dialogue.f = plain(comps.dialogue.f); comps.dialogue.st = plain(comps.dialogue.st); }
}

// A tiled fill's tile width in px (figma/raw/tiles; newer exports carry it as `ts`)
{
  const tiles = Object.assign({}, ...raw.map(d => d.tiles || {}));
  const visit = n => { for (const p of n.f || []) if (p.m === 'TILE' && !p.ts && tiles[p.img]) p.ts = tiles[p.img]; (n.k || []).forEach(visit); };
  for (const r of [...Object.values(screens), ...Object.values(comps), ...Object.values(sets).flatMap(s => s.v)]) visit(r);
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
// (a drawing made at the same size first: the same icon is drawn with other proportions where it is scaled)
const known = new Map();
const size = n => `|${Math.round(n.w)}x${Math.round(n.h)}`;
for (const [root, r] of allRoots()) walk(r, (n, ctx, rel) => { if (n.svg && (ctx || root)) { const key = (ctx || root) + '|' + rel, v = { svg: n.svg, rb: n.rb }; known.set(key, v); if (!known.has(key + size(n))) known.set(key + size(n), v); } }, root, '');
let filled = 0, mask = 0;
for (const [root, r] of allRoots()) walk(r, (n, ctx, rel) => {
  if (n.mask && !n.svg && !n.k && (n.n === 'lights' || n.n === 'lightsGroup') && svg.buttonLights) { n.svg = 'buttonLights'; mask++; return; }
  const vec = ['VECTOR', 'LINE', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'REGULAR_POLYGON'].includes(n.t) || (n.t === 'GROUP' && !n.k);
  if (!vec || n.svg) return;
  const key = (ctx || root) + '|' + rel, k = known.get(key + size(n)) || known.get(key);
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

// Two icon components whose lines stick out of their own box: the export has no render bounds for them (Figma clips
// them to a component's box), so the drawing was squeezed into the box and the icon grew when its hover state (drawn
// at full size) came. Where the drawing starts: the first ring's centre in it, less that centre in the box.
for (const [name, x, y] of [['doubleCircle', -0.52, -0.52], ['lineGraph', -0.56, -0.56]]) {
  const c = comps[name], m = c?.svg && !c.rb && /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg[c.svg]);
  if (m) c.rb = [x, y, +m[1], +m[2]];
}

// the nav's home icon: the resting one is exported as one drawing, its hover state as two rings. As rings in both, the
// rings stay the same layers (as one drawing it was swapped for them, which made it blink)
{
  const rings = sets['.mainNavItem']?.v.find(v => v.props.state === 'hover' && v.props.menu === 'home')?.k?.[0]?.k;
  const c = comps.doubleCircle;
  if (rings && c?.svg) {
    const color = /stroke="(#[0-9A-Fa-f]{6})"/.exec(svg[c.svg])[1].toLowerCase();
    c.k = rings.map(r => ({ ...r, st: [{ c: color, v: 'icon/default' }] })); delete c.svg; delete c.rb;
  }
}

// Headers: the back button is the arrowLeft component (the file's header component was changed from the chevron to it;
// frames exported before that still carry the chevron). The chevron stays in links like "‹ Books".
{
  const visit = (n, inHeader) => {
    if (inHeader && n.n === 'back' && n.comp === 'chevronLeft') { n.comp = 'arrowLeft'; n.ref = 1; delete n.k; delete n.svg; delete n.clip; }
    (n.k || []).forEach(c => visit(c, inHeader || n.comp === 'overlayHeader'));
  };
  if (comps.arrowLeft) { for (const f of Object.values(screens)) visit(f, false); if (comps.overlayHeader) visit(comps.overlayHeader, true); }
}

// The round arrow buttons (word cards): in the file ← is drawn with a 1.84 px line and → with 1 px. Both are the
// button's own → here (10 px, 1 px line), mirrored for ← (asked for by the designer). Being the same layer as in the
// button's states, ← also stays when the button is hovered.
{
  const own = sets.button48px?.v.find(v => v.props.state === 'default')?.k.find(c => c.n === 'arrowRight');
  const right = own?.k[0].svg;
  if (right && svg[right]) {
    const left = right + '-left';
    svg[left] = svg[right].replace(/<path /, '<path transform="matrix(-1 0 0 1 11 0)" ');
    for (const v of sets.button48px.v) for (const c of v.k) if (c.n === 'arrowRight' && c.k?.[0].svg === right) c.k[0].rb = [-0.5, -0.5, 11, 11];
    const visit = n => {
      if (n.comp === 'button48px') n.k = n.k?.map(c => c.comp !== 'arrowLight' ? c
        : { ...JSON.parse(JSON.stringify(own)), hid: c.hid, x: c.x, y: c.y, k: [{ ...own.k[0], svg: left, rb: [-0.5, -0.5, 11, 11] }] });
      (n.k || []).forEach(visit);
    };
    Object.values(screens).forEach(visit);
    for (const s of Object.values(sets)) s.v.forEach(visit);
  }
}

// The review star (asked for by the designer: softer). In the file it swaps between two pictures and its light jumps;
// here it stays one picture that breathes between the two's brightness (src/app.css), so its swap links go. The light
// on its ring goes round at one even speed instead of stopping at each of its four places.
{
  const visit = n => {
    if (n.rx) {
      n.rx = n.rx.filter(r => !(r[0] === 'AFTER_TIMEOUT' && r[3]?.set === 'reviewSparkle'))
        .map(r => r[0] === 'AFTER_TIMEOUT' && r[3]?.set === 'panel' && r[3].props?.state === 'sparkle' ? [r[0], 0, r[2], r[3], ['SMART_ANIMATE', 1.2, 'LINEAR', null, false, null, null]] : r);
      if (!n.rx.length) delete n.rx;
    }
    (n.k || []).forEach(visit);
  };
  Object.values(screens).forEach(visit); Object.values(comps).forEach(visit);
  for (const x of Object.values(sets)) x.v.forEach(visit);
}

// The library's word card (asked for by the designer: long words ran into their meaning). Word and meaning are placed by
// hand in the file: here they are an auto layout row (src/screens/words.ts sets its gap), the meaning two lines at most.
// Its hover and action states call the text group by another name than the resting one: with one name the card keeps
// its own word through them.
{
  const row = n => {
    if (n.n === 'textContainer' && n.k?.length === 2 && n.k.every(c => c.t === 'TEXT') && n.k[1].x === 82)
      Object.assign(n, { lm: 'H', gap: 82 - n.k[0].w, ma: 'M', ca: 'M', k: [{ ...n.k[0], sh: 'H', sv: 'H' }, { ...n.k[1], sh: 'L', sv: 'H', clamp: 2 }] });
    (n.k || []).forEach(row);
  };
  const visit = n => { if (n.comp === 'horizontalCard' && n.props?.use === 'card') row(n); else (n.k || []).forEach(visit); };
  Object.values(screens).forEach(visit);
  for (const v of sets.horizontalCard?.v || []) if (v.props.use === 'card') { row(v); for (const c of v.k) if (c.n === 'textGroup') c.n = 'container'; }
}

// pictures in figma/img are small copies of the layer as Figma draws it (the report's blurred background): already
// cropped and coloured
{
  const visit = n => { n.f = n.f?.map(p => p.img && fs.existsSync(path.join(HERE, 'img', p.img + '.jpg')) ? { ...p, m: 'FILL', ct: undefined, fi: undefined } : p); (n.k || []).forEach(visit); };
  Object.values(screens).forEach(visit);
}

// broken exports (e.g. a zero-size vector gives "-inf" sizes) are dropped
for (const [k, s] of Object.entries(svg)) if (/-inf|nan/.test(s)) delete svg[k];
for (const [, r] of allRoots()) walk(r, n => { if (n.svg && !svg[n.svg]) delete n.svg; });

// Figma rounds an exported drawing's size up to whole pixels (a 1.13 × 9.58 line comes in a 2 × 10 drawing): drawn at
// that size it keeps its scale; squeezed into the layer's exact box it would shrink
for (const [, r] of allRoots()) walk(r, n => {
  const m = n.svg && n.rb && /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg[n.svg]);
  if (!m) return;
  const [vw, vh] = [+m[1], +m[2]], up = (v, b) => v - b >= 0 && v - b < 1;
  if (up(vw, n.rb[2]) && up(vh, n.rb[3])) n.rb = [n.rb[0], n.rb[1], vw, vh];
});

fs.mkdirSync(path.join(ROOT, 'src/data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'src/data/design.json'), JSON.stringify({ sets, comps, screens, cons }));
fs.mkdirSync(path.join(ROOT, 'public/svg'), { recursive: true });
for (const [k, s] of Object.entries(svg)) fs.writeFileSync(path.join(ROOT, 'public/svg', k + '.svg'), s);

// images: the vanilla prototype already downloaded these Figma image fills
const man = JSON.parse(fs.readFileSync(path.join(VANILLA, 'data/images.json'), 'utf8'));
const imgOut = {}, missing = [];
fs.mkdirSync(path.join(ROOT, 'public/img'), { recursive: true });
for (const h of images) {
  const own = path.join(HERE, 'img', h + '.jpg');
  const src = fs.existsSync(own) ? own : man[h] && path.join(VANILLA, man[h]);
  if (!src || !fs.existsSync(src)) { missing.push(h); continue; }
  const file = h + path.extname(src);
  fs.copyFileSync(src, path.join(ROOT, 'public/img', file));
  // the captured page is only shown as a thumbnail (33 and 49 px wide): shrunk from 1746 px on the fly it turns to specks
  if (h.startsWith('5753e9e7')) try { execFileSync('sips', ['-Z', '300', path.join(ROOT, 'public/img', file)], { stdio: 'ignore' }); } catch { /* not on a Mac: the full picture */ }
  imgOut[h] = 'img/' + file;
}
fs.writeFileSync(path.join(ROOT, 'src/data/images.json'), JSON.stringify(imgOut, null, 1));

console.log({ sets: Object.keys(sets).length, comps: Object.keys(comps).length, screens: Object.keys(screens).sort(), svg: Object.keys(svg).length, filledVectors: filled, masks: mask, images: Object.keys(imgOut).length, missingImages: missing });

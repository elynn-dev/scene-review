// Figma → prototype data exporter. Run through the Figma MCP `use_figma` tool (Plugin API), with
// the JOB line at the top replaced per call. The result is tagged with "__export" so
// figma/build.mjs can pick it out of the session log and write src/data + public/svg.
//
// JOB = { part (0, then 1, 2… while part * 62000 < len), tag, screens: [frame id…], sets: [component (set) id…],
//         follow: also export every component used, have: [component ids already in design.json, skipped] }
// The result is compressed (64 KB limit per reply); figma/extract.mjs unpacks it.
//
// Node format (compact keys):
//   n name, t type, x/y/w/h (relative to parent box), hid hidden, op opacity, bl blend, rot rotation (deg),
//   abs absolute in auto layout, sh/sv sizing H/V (F fixed, H hug, L fill), rx reactions,
//   comp component (set) name, props variant props, ref = instance shows its component as is,
//   f fills, st strokes, sw stroke weight, sa stroke align, r radius, fx effects, clip,
//   TEXT: c chars, al/va align, ar auto resize, seg styled segments
//   auto layout: lm H/V, gap ('B' = space between), pad [t r b l], ma/ca alignment, wrap
//   svg key of the exported vector (public/svg/<key>.svg), rb render bounds
//   sk instance scale, vf/vs fill / stroke of a vector Figma couldn't export (hidden)
//   k children
// Frame: fix = how many of its last layers stay fixed while scrolling, ov = overlay [position, background]
// Frames that share a name are called name@id.
// Reaction: [trigger, timeout, action, dest, transition]
//   action NAVIGATE / CHANGE_TO / OVERLAY / SWAP / BACK / CLOSE / SCROLL_TO …
//   dest: frame name, or {set, props} for a variant
//   transition: [type, duration, easing, direction, matchLayers, spring [mass, stiffness, damping], bezier [x1,y1,x2,y2]]
const JOB = { part: 0, tag: 'use1', screens: ['6104:10536','4002:26205','4116:9810','4116:9866','4116:10037','4244:11523','1141:7138','4105:13620','1906:9852','1918:11402','1906:10299','1908:10949','1908:10432','1908:10792','4002:26840','4111:9284','4176:9156','4244:11330'], sets: [], follow: true, have: ['8263:10883','4144:11420','8340:10389','2134:1976','2134:1981','2013:11455','8171:12371','1574:8484','8058:10843','1586:20590','81:56','8074:13793','4144:11886','4008:11167','8078:16690','2134:1971','1564:8398','1899:9775','25:15','671:3642','671:3741','1084:6461','8031:10755','1551:9296','8031:10756'] };
figma.skipInvisibleInstanceChildren = false;
const page = await figma.getNodeByIdAsync('76:30'); await figma.setCurrentPageAsync(page);
const cnt = {}; { const t = n => { for (const c of n.children) c.type === 'SECTION' ? t(c) : (cnt[c.name] = (cnt[c.name] || 0) + 1); }; t(page); }
const uname = d => cnt[d.name] > 1 ? d.name + '@' + d.id : d.name;
const R = v => Math.round(v * 100) / 100;
const vc = {}, sc = {}, SVG = {}, IMG = new Set(), NEED = new Set();
async function vn(id) { if (!(id in vc)) { const v = await figma.variables.getVariableByIdAsync(id); vc[id] = v ? v.name : null; } return vc[id]; }
async function sn(id) { if (!id || typeof id !== 'string') return undefined; if (!(id in sc)) { const s = await figma.getStyleByIdAsync(id); sc[id] = s ? s.name : null; } return sc[id] || undefined; }
const hex = (c, o = 1) => '#' + [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('') + (o < 1 ? Math.round(o * 255).toString(16).padStart(2, '0') : '');
const M4 = m => m.map(r => r.map(v => Math.round(v * 1e4) / 1e4));
async function paints(arr) {
  if (!arr || arr === figma.mixed || !arr.length) return undefined; const out = [];
  for (const p of arr) {
    if (p.visible === false) continue; const o = {}; const op = p.opacity ?? 1;
    if (p.type === 'SOLID') { o.c = hex(p.color, op); if (p.boundVariables && p.boundVariables.color) o.v = await vn(p.boundVariables.color.id); }
    else if (p.type.startsWith('GRADIENT')) { o.g = p.type.slice(9).toLowerCase(); o.t = M4(p.gradientTransform); o.s = p.gradientStops.map(s => [hex(s.color, s.color.a * op), R(s.position)]); }
    else if (p.type === 'IMAGE') { o.img = p.imageHash; IMG.add(p.imageHash); o.m = p.scaleMode; if (p.scaleMode === 'TILE') { const im = figma.getImageByHash(p.imageHash); if (im) o.ts = R((await im.getSizeAsync()).width * p.scalingFactor); } if (op < 1) o.o = op; if (p.scaleMode === 'CROP') o.ct = M4(p.imageTransform); if (p.filters) { const fi = Object.fromEntries(Object.entries(p.filters).filter(([, v]) => v).map(([k, v]) => [k, Math.round(v * 1000) / 1000])); if (Object.keys(fi).length) o.fi = fi; } }
    else continue;
    if (p.blendMode && p.blendMode !== 'NORMAL') o.b = p.blendMode; out.push(o);
  }
  return out.length ? out : undefined;
}
const hasImg = n => 'fills' in n && Array.isArray(n.fills) && n.fills.some(p => p.type === 'IMAGE' && p.visible !== false);
const VEC = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'LINE', 'POLYGON', 'REGULAR_POLYGON']);
function graphic(n) {
  if (n.type === 'TEXT' || hasImg(n)) return false;
  if (VEC.has(n.type)) return true;
  if (n.type === 'ELLIPSE') return !!(n.arcData && (n.arcData.endingAngle - n.arcData.startingAngle < 6.28 || n.arcData.innerRadius));
  if (!('children' in n) || !n.children.length) return false;
  if (n.type === 'GROUP' && n.children.some(c => c.isMask) && !n.children.some(c => c.type === 'INSTANCE' && c.reactions && c.reactions.length)) return true;
  if (n.type === 'INSTANCE' || n.type === 'COMPONENT') return false;
  if ('layoutMode' in n && n.layoutMode !== 'NONE') return false;
  if ('effects' in n && n.effects.some(e => e.visible !== false)) return false;
  if ('reactions' in n && n.reactions && n.reactions.length) return false;
  return n.children.every(c => c.visible !== false && (VEC.has(c.type) || (graphic(c) && c.type === 'GROUP')));
}
function hkey(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }
async function svg(n) {
  try {
    let s = await n.exportAsync({ format: 'SVG_STRING' }); s = s.replace(/\n/g, '');
    const ids = {}; let i = 0; s = s.replace(/id="([^"]+)"/g, (m, id) => { ids[id] = 'q' + (i++); return 'id="' + ids[id] + '"'; });
    for (const [id, q] of Object.entries(ids)) s = s.split('#' + id + ')').join('#' + q + ')').split('"#' + id + '"').join('"#' + q + '"');
    const k = hkey(s); SVG[k] = s; return k;
  } catch (e) { return undefined; }
}
function svgBox(n, o) { const b = n.absoluteBoundingBox, r = n.absoluteRenderBounds; if (b && r) { const dx = R(r.x - b.x), dy = R(r.y - b.y); if (dx || dy || R(r.width) !== R(b.width) || R(r.height) !== R(b.height)) o.rb = [dx, dy, R(r.width), R(r.height)]; } }
function effects(n) {
  if (!('effects' in n) || !n.effects.length) return undefined;
  const o = n.effects.filter(e => e.visible !== false).map(e => e.type.endsWith('SHADOW') ? [e.type[0], R(e.offset.x), R(e.offset.y), R(e.radius), R(e.spread || 0), hex(e.color, e.color.a)] : [e.type[0], R(e.radius || 0)]);
  return o.length ? o : undefined;
}
function trans(t) {
  if (!t) return null;
  const e = t.easing || {}, sp = e.easingFunctionSpring, bz = e.easingFunctionCubicBezier;
  return [t.type, R(t.duration || 0), e.type || null, t.direction || null, !!t.matchLayers, sp ? [R(sp.mass), R(sp.stiffness), R(sp.damping)] : null, bz ? [bz.x1, bz.y1, bz.x2, bz.y2].map(v => Math.round(v * 1e4) / 1e4) : null];
}
async function reactions(n) {
  if (!('reactions' in n) || !n.reactions || !n.reactions.length) return undefined;
  const out = [];
  for (const r of n.reactions) {
    const tr = r.trigger || {};
    for (const a of (r.actions || [r.action]).filter(Boolean)) {
      const e = [tr.type, R(tr.timeout ?? tr.delay ?? 0)];
      if (a.type === 'NODE') {
        const d = a.destinationId ? await figma.getNodeByIdAsync(a.destinationId) : null;
        const dest = !d ? null : (d.parent && d.parent.type === 'COMPONENT_SET' ? { set: d.parent.name, props: d.variantProperties } : uname(d));
        e.push(a.navigation, dest, trans(a.transition));
        if (a.navigation === 'OVERLAY' && a.overlayRelativePosition) e.push([R(a.overlayRelativePosition.x), R(a.overlayRelativePosition.y)]);
      } else e.push(a.type, a.url || null, null);
      out.push(e);
    }
  }
  return out.length ? out : undefined;
}
async function node(n, parentAbs, inAuto, depth = 0) {
  const o = { n: n.name, t: n.type };
  if (n.visible === false) o.hid = 1;
  const a = n.absoluteTransform, bb = n.absoluteBoundingBox || { x: a[0][2], y: a[1][2], width: n.width, height: n.height };
  o.x = parentAbs ? R(bb.x - parentAbs.x) : 0; o.y = parentAbs ? R(bb.y - parentAbs.y) : 0; o.w = R(bb.width); o.h = R(bb.height);
  const ar = Math.round(Math.atan2(-a[1][0], a[0][0]) * 180 / Math.PI); if (ar % 360) { o.rot = ar; o.lw = R(n.width); o.lh = R(n.height); }
  if (n.opacity !== undefined && n.opacity < 1) o.op = R(n.opacity);
  if (n.blendMode && !['PASS_THROUGH', 'NORMAL'].includes(n.blendMode)) o.bl = n.blendMode;
  if (inAuto) {
    if (n.layoutPositioning === 'ABSOLUTE') o.abs = 1;
    else { o.sh = { FIXED: 'F', HUG: 'H', FILL: 'L' }[n.layoutSizingHorizontal]; o.sv = { FIXED: 'F', HUG: 'H', FILL: 'L' }[n.layoutSizingVertical]; }
  }
  const rx = await reactions(n); if (rx) o.rx = rx;
  if (n.type === 'INSTANCE') {
    if (n.scaleFactor && Math.abs(n.scaleFactor - 1) > 0.001) o.sk = Math.round(n.scaleFactor * 1e6) / 1e6;
    const mc = await n.getMainComponentAsync();
    if (mc) {
      const set = mc.parent && mc.parent.type === 'COMPONENT_SET' ? mc.parent : mc;
      o.comp = set.name; if (n.variantProperties) o.props = n.variantProperties;
      if (!mc.remote) NEED.add(set.id);
      // (text set through a component property isn't always listed as an override)
      const own = Object.entries(n.componentProperties || {}).some(([k, p]) => p.type === 'TEXT' && set.componentPropertyDefinitions[k] && p.value !== set.componentPropertyDefinitions[k].defaultValue);
      if (!own && !n.overrides.length && !mc.remote) { o.ref = 1; return o; }
    }
  }
  if (n.isMask) {
    o.mask = n.maskType || 'ALPHA'; o.svg = await svg(n); svgBox(n, o);
    if (!o.svg && 'children' in n) { const k = []; for (const c of n.children) k.push(await node(c, bb, false, depth + 1)); o.k = k; }
    return o;
  }
  if (graphic(n)) { o.svg = await svg(n); svgBox(n, o); if (!o.svg) { const sf = await paints(n.fills), ss = await paints(n.strokes); if (sf) o.vf = sf; if (ss) o.vs = ss; } return o; }
  if (n.type !== 'TEXT') { const f = await paints(n.fills); if (f) o.f = f; }
  const st = await paints(n.strokes);
  if (st) { o.st = st; o.sw = n.strokeWeight === figma.mixed ? [n.strokeTopWeight, n.strokeRightWeight, n.strokeBottomWeight, n.strokeLeftWeight] : n.strokeWeight; o.sa = n.strokeAlign[0]; if (n.dashPattern && n.dashPattern.length) o.dash = n.dashPattern; }
  if ('cornerRadius' in n) { if (n.cornerRadius === figma.mixed) o.r = [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius]; else if (n.cornerRadius) o.r = n.cornerRadius; }
  if (n.type === 'ELLIPSE') o.r = 9999;
  const fx = effects(n); if (fx) o.fx = fx;
  if (n.clipsContent) o.clip = 1;
  if (n.type === 'TEXT') {
    o.c = n.characters; o.al = n.textAlignHorizontal[0]; o.va = n.textAlignVertical[0]; o.ar = n.textAutoResize[0]; if (n.textTruncation === 'ENDING') o.tr = n.maxLines || 1;
    const segs = n.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'textStyleId', 'lineHeight', 'letterSpacing', 'textDecoration', 'textCase']);
    o.seg = [];
    for (const s of segs) {
      const g = { ts: await sn(s.textStyleId), ff: s.fontName.family, fw: s.fontName.style, fz: s.fontSize, lh: s.lineHeight.unit === 'AUTO' ? 'A' : (s.lineHeight.unit === 'PIXELS' ? R(s.lineHeight.value) : R(s.lineHeight.value) + '%'), ls: s.letterSpacing.value ? (s.letterSpacing.unit === 'PIXELS' ? R(s.letterSpacing.value) : R(s.letterSpacing.value) + '%') : undefined, fl: await paints(s.fills) };
      if (s.textDecoration !== 'NONE') g.td = s.textDecoration; if (s.textCase !== 'ORIGINAL') g.tc = s.textCase;
      if (segs.length > 1) g.c = s.characters; o.seg.push(g);
    }
    return o;
  }
  if ('layoutMode' in n && n.layoutMode !== 'NONE') {
    o.lm = n.layoutMode[0]; o.gap = n.primaryAxisAlignItems === 'SPACE_BETWEEN' ? 'B' : n.itemSpacing;
    const p = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft]; if (p.some(Boolean)) o.pad = p;
    o.ma = { MIN: 'M', MAX: 'X', CENTER: 'C', SPACE_BETWEEN: 'S' }[n.primaryAxisAlignItems]; o.ca = { MIN: 'M', MAX: 'X', CENTER: 'C', BASELINE: 'B' }[n.counterAxisAlignItems];
    if (n.layoutWrap === 'WRAP') { o.wrap = 1; o.cgap = n.counterAxisSpacing; }
  }
  if ('children' in n) { const auto = !!o.lm; const k = []; for (const c of n.children) k.push(await node(c, bb, auto, depth + 1)); if (k.length) o.k = k; }
  return o;
}
const out = { __export: JOB.tag, sets: {}, comps: {}, screens: {}, cons: {}, flips: [] };
const det = m => m[0][0] * m[1][1] - m[0][1] * m[1][0];
const scan = (root, label) => { const walk = (n, path) => { const p = n.parent; if (p && 'absoluteTransform' in p && det(n.absoluteTransform) * det(p.absoluteTransform) < 0) { const a = n.absoluteTransform, b = p.absoluteTransform; const fx = Math.sign(a[0][0] || 1) !== Math.sign(b[0][0] || 1), fy = Math.sign(a[1][1] || 1) !== Math.sign(b[1][1] || 1); out.flips.push([label, path, fx && !fy ? 'H' : fy && !fx ? 'V' : 'HV?']); } if ('children' in n) for (const c of n.children) walk(c, path + '/' + c.name); }; walk(root, ''); };
const C = { MIN: 'M', MAX: 'X', CENTER: 'C', STRETCH: 'S', SCALE: 'K' };
const cons = root => { const m = {}; for (const c of root.type === 'COMPONENT_SET' ? root.children : [root]) { const walk = (n, path) => { for (const k of ('children' in n ? n.children : [])) { const p = path + '/' + k.name; if ('constraints' in k && k.parent.type !== 'INSTANCE' && !(k.parent.layoutMode && k.parent.layoutMode !== 'NONE' && k.layoutPositioning !== 'ABSOLUTE')) { const v = C[k.constraints.horizontal] + C[k.constraints.vertical]; if (v !== 'MM') m[p] = v; } if (k.type !== 'INSTANCE') walk(k, p); } }; walk(c, ''); } out.cons[root.name] = m; };
for (const id of JOB.screens) { const f = await figma.getNodeByIdAsync(id); const e = await node(f, null, false); e.id = id; if (f.numberOfFixedChildren) e.fix = f.numberOfFixedChildren; if (f.overlayPositionType) e.ov = [f.overlayPositionType, f.overlayBackground || null, f.overlayBackgroundInteraction]; out.screens[uname(f)] = e; scan(f, uname(f)); }
const done = new Set(JOB.have), queue = [...JOB.sets];
if (JOB.follow) queue.push(...NEED);
while (queue.length) {
  const id = queue.shift(); if (done.has(id)) continue; done.add(id);
  const s = await figma.getNodeByIdAsync(id); if (!s) continue;
  if (s.type === 'COMPONENT_SET') {
    const d = s.componentPropertyDefinitions;
    out.sets[s.name] = { id, defs: Object.fromEntries(Object.entries(d).map(([k, x]) => [k, x.type === 'VARIANT' ? x.variantOptions : x.defaultValue])), v: [] };
    for (const v of s.children) { const e = await node(v, null, false); e.props = v.variantProperties; e.id = v.id; delete e.n; out.sets[s.name].v.push(e); scan(v, s.name + JSON.stringify(v.variantProperties)); }
  } else { const e = await node(s, null, false); e.id = id; out.comps[s.name] = e; scan(s, s.name); }
  cons(s);
  if (JOB.follow) queue.push(...[...NEED].filter(x => !done.has(x)));
}
out.svg = SVG; out.images = [...IMG];
// LZ compression (figma/unpack.mjs reads it): bit 0 + 7-bit char, or bit 1 + gamma(offset) + gamma(length - 3)
const S = JSON.stringify(out).replace(/[^\x20-\x7e]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; const res = []; let acc = 0, nb = 0;
const bits = (v, n) => { for (let i = n - 1; i >= 0; i--) { acc = acc << 1 | (v >> i & 1); if (++nb === 6) { res.push(B[acc]); acc = 0; nb = 0; } } };
const gam = v => { const l = 32 - Math.clz32(v); bits(l, 5); if (l > 1) bits(v & ((1 << (l - 1)) - 1), l - 1); };
const head = new Map(), prev = new Int32Array(S.length);
const add = i => { const k = S.substr(i, 4); const p = head.get(k); prev[i] = p === undefined ? -1 : p; head.set(k, i); };
for (let i = 0; i < S.length;) {
  let best = 0, off = 0, p = head.get(S.substr(i, 4)), t = 0; if (p === undefined) p = -1;
  while (p >= 0 && t++ < 40) { if (S.charCodeAt(p + best) === S.charCodeAt(i + best)) { let l = 0; while (i + l < S.length && S.charCodeAt(p + l) === S.charCodeAt(i + l)) l++; if (l > best) { best = l; off = i - p; } } p = prev[p]; }
  if (best >= 5) { bits(1, 1); gam(off); gam(best - 3); for (let j = 0; j < best; j++) add(i + j); i += best; } else { bits(0, 1); bits(S.charCodeAt(i), 7); add(i); i++; }
}
if (nb) bits(0, 6 - nb);
const Z = res.join('');
return { __z: JOB.tag, part: JOB.part, raw: S.length, len: Z.length, hash: hkey(S), d: Z.slice(JOB.part * 62000, (JOB.part + 1) * 62000) };

// Figma → prototype data exporter. Run through the Figma MCP `use_figma` tool (Plugin API), with
// the JOB line at the top replaced per call. The result is tagged with "__export" so
// figma/build.mjs can pick it out of the session log and write src/data + public/svg.
//
// JOB = { tag, page, sets: [componentSetId…], vr: [from, to] (slice of the set's variants), comps: [componentId…],
//         screens: [frameName…], stub: [layer names exported as a box only, e.g. a frame's background already exported] }
//
// Node format (compact keys):
//   n name, t type, x/y/w/h (relative to parent box), hid hidden, op opacity, bl blend, rot rotation (deg),
//   abs absolute in auto layout, sh/sv sizing H/V (F fixed, H hug, L fill), rx reactions,
//   comp component (set) name, props variant props, ref = instance shows its component as is,
//   f fills, st strokes, sw stroke weight, sa stroke align, r radius, fx effects, clip,
//   TEXT: c chars, al/va align, ar auto resize, seg styled segments
//   auto layout: lm H/V, gap ('B' = space between), pad [t r b l], ma/ca alignment, wrap
//   svg key of the exported vector (public/svg/<key>.svg), rb render bounds
//   k children
// Reaction: [trigger, timeout, action, dest, transition]
//   action NAVIGATE / CHANGE_TO / OVERLAY / SWAP / BACK / CLOSE / SCROLL_TO …
//   dest: frame name, or {set, props} for a variant
//   transition: [type, duration, easing, direction, matchLayers, spring [mass, stiffness, damping], bezier [x1,y1,x2,y2]]
figma.skipInvisibleInstanceChildren = false; // hidden layers inside instances are part of every morph
const R = v => Math.round(v * 100) / 100;
const vc = {}, sc = {}, SVG = {}, IMG = new Set();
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
    else if (p.type === 'IMAGE') { o.img = p.imageHash; IMG.add(p.imageHash); o.m = p.scaleMode; if (op < 1) o.o = op; if (p.scaleMode === 'CROP') o.ct = M4(p.imageTransform); if (p.filters) { const fi = Object.fromEntries(Object.entries(p.filters).filter(([, v]) => v).map(([k, v]) => [k, Math.round(v * 1000) / 1000])); if (Object.keys(fi).length) o.fi = fi; } }
    else continue;
    if (p.blendMode && p.blendMode !== 'NORMAL') o.b = p.blendMode; out.push(o);
  }
  return out.length ? out : undefined;
}
const hasImg = n => 'fills' in n && Array.isArray(n.fills) && n.fills.some(p => p.type === 'IMAGE' && p.visible !== false);
const VEC = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'LINE', 'POLYGON', 'REGULAR_POLYGON']);
// a layer drawn as one SVG: vectors, or a non-auto-layout group of only vectors (icons)
function graphic(n) {
  if (n.type === 'TEXT' || hasImg(n)) return false;
  if (VEC.has(n.type)) return true;
  if (n.type === 'ELLIPSE') return !!(n.arcData && (n.arcData.endingAngle - n.arcData.startingAngle < 6.28 || n.arcData.innerRadius));
  if (!('children' in n) || !n.children.length) return false;
  // a group used with a mask: Figma draws the masked result (the mask itself can't be exported alone)
  if (n.type === 'GROUP' && n.children.some(c => c.isMask) && !n.children.some(c => c.type === 'INSTANCE' && c.reactions && c.reactions.length)) return true;
  if (n.type === 'INSTANCE' || n.type === 'COMPONENT') return false; // instances keep their own layers (variants morph)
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
  const o = n.effects.filter(e => e.visible !== false).map(e => e.type.endsWith('SHADOW') ? [e.type[0], R(e.offset.x), R(e.offset.y), R(e.radius), R(e.spread || 0), hex(e.color, e.color.a)] : [e.type[0], R(e.radius)]);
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
        const dest = !d ? null : (d.parent && d.parent.type === 'COMPONENT_SET' ? { set: d.parent.name, props: d.variantProperties } : d.name);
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
  if (depth && (JOB.stub || []).includes(n.name)) { o.stub = 1; return o; }
  const rx = await reactions(n); if (rx) o.rx = rx;
  if (n.type === 'INSTANCE') {
    const mc = await n.getMainComponentAsync();
    if (mc) {
      const set = mc.parent && mc.parent.type === 'COMPONENT_SET' ? mc.parent : mc;
      o.comp = set.name; if (n.variantProperties) o.props = n.variantProperties;
      NEED.add(set.id);
      if (!n.overrides.length && !mc.remote) { o.ref = 1; return o; }
    }
  }
  if (n.isMask) {
    o.mask = n.maskType || 'ALPHA'; o.svg = await svg(n); svgBox(n, o);
    // a mask group Figma can't draw (its layers are hidden or interactive): its layers, to draw the mask live
    if (!o.svg && 'children' in n) { const k = []; for (const c of n.children) k.push(await node(c, bb, false, depth + 1)); o.k = k; }
    return o;
  }
  if (graphic(n)) { o.svg = await svg(n); svgBox(n, o); return o; }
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
  if ('children' in n) {
    const auto = !!o.lm; const k = [];
    for (const c of n.children) k.push(await node(c, bb, auto, depth + 1));
    if (k.length) o.k = k;
  }
  return o;
}
const NEED = new Set();
const page = await figma.getNodeByIdAsync(JOB.page || '76:30'); await figma.setCurrentPageAsync(page);
const out = { __export: JOB.tag, sets: {}, comps: {}, screens: {} };
for (const id of JOB.sets || []) {
  const set = await figma.getNodeByIdAsync(id);
  const defs = set.componentPropertyDefinitions;
  out.sets[set.name] = { id, defs: Object.fromEntries(Object.entries(defs).map(([k, d]) => [k, d.type === 'VARIANT' ? d.variantOptions : d.defaultValue])), v: [] };
  for (const v of set.children.slice(...(JOB.vr || [0, 999]))) { const e = await node(v, null, false); e.props = v.variantProperties; e.id = v.id; delete e.n; out.sets[set.name].v.push(e); }
}
for (const id of JOB.comps || []) { const c = await figma.getNodeByIdAsync(id); const e = await node(c, null, false); e.id = id; out.comps[c.name] = e; }
for (const name of JOB.screens || []) { const f = page.children.find(n => n.name === name); if (f) { const e = await node(f, null, false); e.id = f.id; out.screens[name] = e; } }
out.svg = SVG; out.images = [...IMG];
// components used inside these that this job did not export (so the next job can include them)
const need = [];
for (const id of NEED) { const c = await figma.getNodeByIdAsync(id); if (c) need.push([id, c.type, c.name]); }
out.need = need;
const s = JSON.stringify(out);
if (s.length > 47000 || JOB.dry) return { tag: JOB.tag, size: s.length, svgSize: JSON.stringify(SVG).length, need, parts: Object.fromEntries(['sets', 'comps', 'screens'].map(k => [k, Object.fromEntries(Object.entries(out[k]).map(([n, v]) => [n, JSON.stringify(v).length]))])) };
return out;

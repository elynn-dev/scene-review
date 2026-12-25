// Save the word: the home's "Bring something in" → the camera zooms in on the page → shutter → press a word, let go →
// the sheet fills itself in → Save → "added to Books" on the home → the library. Frames, links, timings and transitions
// are the Figma file's (savingWord-1 … 17). This file adds what a click-through file can't hold:
//   - any of the page's listed words can be pressed (the file links "provoked"); its term and definition go on
//     through the sheet and into the library
//   - the shutter is the cameraButton component (the frames hold a detached copy of it)
import type { FNode, Reaction } from '../figma/data';
import { COMPS, SCREENS } from '../figma/data';
import PAGE from '../data/pageWords.json';

type Word = [string, number, number, number, number]; // the word as printed, and its place on the zoomed-in page
const WORDS = PAGE.words as Word[];
const DICT = PAGE.dict as unknown as Record<string, [string, string]>;
const DESIGN = WORDS.find(w => w[0] === 'provoked')!; // what the frames are drawn with
let picked = DESIGN;
/** saved in this visit, newest first */
let saved: Word[] = [];

const step = (frame: string) => +(/^savingWord-(\d+)$/.exec(frame)?.[1] || 0);
const find = (n: FNode | undefined, test: (n: FNode) => boolean): FNode | null => {
  if (!n) return null;
  if (test(n)) return n;
  for (const c of n.k || []) { const r = find(c, test); if (r) return r; }
  return null;
};
/** a copy of the tree with the layers `fn` changes (null = as it is) */
const edit = (n: FNode, fn: (n: FNode) => FNode | null): FNode => fn(n) || (n.k ? { ...n, k: n.k.map(c => edit(c, fn)) } : n);
const say = (n: FNode, c: string): FNode => ({ ...n, c, seg: n.seg?.slice(0, 1) });

/** the frame's marker, on the picked word: moved by as much as that word is away from "provoked", and as much wider */
function mark(m: FNode): FNode {
  const dx = picked[1] - DESIGN[1], dy = picked[2] - DESIGN[2], dw = picked[3] - DESIGN[3];
  return { ...m, x: m.x + dx, y: m.y + dy, w: m.w + dw, k: m.k?.map(c => c.n === 'line-2' ? { ...c, x: c.x + dw } : c.n === 'line-1' ? c : { ...c, w: c.w + dw }) };
}

const pressLink = find(SCREENS['savingWord-6'], n => !!n.rx?.some(r => r[0] === 'ON_PRESS' && r[3] === 'savingWord-7'))?.rx;
const targets = (): FNode[] => WORDS.flatMap((w, i) => w === DESIGN ? [] : [{ n: `word-${i}`, t: 'RECTANGLE', x: w[1] - 2, y: w[2] - 3, w: w[3] + 4, h: w[4] + 6, rx: pressLink } as FNode]);

/** the "+" of the library's add button: Figma keeps its lines 1 px wide when the icon is smaller, a scaled drawing thins them */
const plus = (n: FNode): FNode | null => {
  const main = n.n === 'add' && n.ref ? COMPS.add : null;
  if (!main?.k) return null;
  const q = n.w / main.w;
  return { ...n, ref: undefined, clip: 1, k: main.k.map(c => ({ ...c, x: c.x * q, y: c.y * q, w: c.w * q, h: c.h * q, lh: c.lh && c.lh * q, rb: c.w ? [0, -0.5, c.w * q, 1] : [-0.5, 0, 1, c.h * q] })) };
};
let ruler: CanvasRenderingContext2D | null = null;
/** how wide a library card's term is (Oswald 16, letter spacing 2%) */
const termW = (s: string) => { ruler ||= document.createElement('canvas').getContext('2d'); if (!ruler) return 0; ruler.font = '400 16px Oswald'; return ruler.measureText(s).width + s.length * 0.32; };

export function savePatch(frame: string, f0: FNode): FNode {
  let f = f0;
  const s = step(frame);
  if (!s) return f;
  if (s >= 16) f = edit(f, plus);
  if (s >= 2 && s <= 4) return edit(f, n => {
    if (n.n === 'button' && find(n, c => c.n === 'outerRing')) return { n: 'button', t: 'INSTANCE', comp: 'cameraButton', props: { state: 'default', animation: 'none' }, ref: 1, x: n.x, y: n.y, w: n.w, h: n.h, sh: n.sh, sv: n.sv, rx: n.rx };
    // "Type instead" has no screen yet: it only has its hover
    if (n.comp === 'chipMedium') return { ...n, rx: n.rx?.filter(r => r[0] !== 'ON_CLICK') };
    return null;
  });
  if (s >= 5 && s <= 11) {
    const [term, def] = DICT[picked[0]];
    const g = picked === DESIGN ? f : edit(f, n => {
      if (n.n === 'marking' && s >= 7) return mark(n);
      if (n.n === 'section-1' || n.n === 'section-2') return edit(n, c => c.n === 'Placeholder' ? say(c, n.n === 'section-1' ? term : def) : null);
      return null;
    });
    if (s !== 6) return g;
    const at = g.k!.findIndex(c => c.n === 'marking');
    return { ...g, k: [...g.k!.slice(0, at), ...targets(), ...g.k!.slice(at)] };
  }
  // the same words "added to Books" on both frames: one layer name, so they stay put while the sky lights up
  if (s === 12) return { ...f, k: f.k!.map(c => c.n === 'guideMessage' ? { ...c, n: 'guideMessage-1' } : c) };
  if (s === 16 && saved.length) return edit(f, n => {
    if (n.n !== 'column') return null;
    const card = n.k![0], gap = +(n.gap || 0), list = saved.slice(0, 3);
    return { ...n, h: list.length * card.h + (list.length - 1) * gap, k: list.map((w, i) => {
      const [term, def] = DICT[w[0]];
      const push = Math.max(0, termW(term) + 14 - 82); // a long word moves its meaning over (82 in the file)
      return { ...edit(card, c => c.c === 'Provoke' ? say(c, term) : c.c?.startsWith('to cause a reaction') ? { ...say(c, def.replace(/^[a-z]+\.\s+/, '')), x: c.x + push, w: c.w - push } : null), y: i * (card.h + gap) };
    }) };
  });
  if (s === 17 && saved.length > 1) {
    let first = true; // the first list is Books
    return edit(f, n => { if (n.n !== 'verticalCard' || !first) return null; first = false; return edit(n, c => c.c === '1' ? say(c, String(saved.length)) : null); });
  }
  return f;
}

/** "‹ Books" goes back to the word lists (agreed with the designer; no link in the file), the way the file opens them */
export function saveLink(frame: string, layer: string): Reaction | null {
  if (frame !== 'savingWord-16' || layer !== 'linkMedium') return null;
  return find(SCREENS[frame], n => !!n.rx?.some(r => r[3] === 'savingWord-17'))?.rx?.find(r => r[3] === 'savingWord-17') || null;
}

/** The home the camera was opened from, when it still has something waiting (the review sparkle). */
let openedFrom = 'savingWord-1';
export function saveRoute(frame: string, layer: string, r: Reaction): Reaction {
  if (r[3] === 'savingWord-2') { picked = DESIGN; openedFrom = frame === 'review-4' ? frame : 'savingWord-1'; }
  if (frame === 'savingWord-6' && r[3] === 'savingWord-7') { const m = /^word-(\d+)$/.exec(layer); picked = m ? WORDS[+m[1]] : DESIGN; }
  if (r[3] === 'savingWord-12') saved = [picked, ...saved.filter(w => DICT[w[0]][0] !== DICT[picked[0]][0])];
  const s = step(frame);
  if (s >= 2 && s <= 11 && r[3] === 'savingWord-1') return [r[0], r[1], r[2], openedFrom, r[4]];
  return r;
}

/** The sky lights up when a word was added (savingWord-13), and settles again. */
export const lit = (frame: string) => frame === 'savingWord-13';

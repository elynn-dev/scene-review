// The library's word cards and the page a card opens (asked for by the designer).
//
// Long words. A word is never broken with a hyphen: the viewer is learning its spelling. Instead:
//   1. word and meaning sit in one auto layout row, so they can't overlap whatever their length
//   2. the meanings of a list start on one line: 82 px as in the file, or further right when the list's longest word
//      needs it (at least 14 px after it)
//   3. a meaning takes two lines at most and ends with "…"; the word's own page has all of it
//   4. on that page a word too long for one line gets smaller, it doesn't break
//
// The word page is the review's word card without what belongs to a review (the progress bar, ← → between the words).
import type { FNode, Reaction, Transition } from '../figma/data';
import { SCREENS } from '../figma/data';
import PAGE from '../data/pageWords.json';
import INFO from '../data/wordInfo.json';
import { scenesOf, useWord } from './use';

const PAGE_FRAME = 'wordPage';
const COLUMN = 82, AIR = 14; // where the meanings start in the file; the least space after a word
const find = (n: FNode | undefined, test: (n: FNode) => boolean): FNode | null => {
  if (!n) return null;
  if (test(n)) return n;
  for (const c of n.k || []) { const r = find(c, test); if (r) return r; }
  return null;
};
const edit = (n: FNode, fn: (n: FNode) => FNode | null): FNode => fn(n) || (n.k ? { ...n, k: n.k.map(c => edit(c, fn)) } : n);
const isCard = (n: FNode) => n.comp === 'horizontalCard' && n.props?.use === 'card';
const named = (name: string) => (n: FNode) => n.n === name;
const row = (card: FNode) => find(card, n => n.n === 'textContainer' && !n.hid && n.k?.length === 2)!;
const termOf = (card: FNode) => row(card).k![0].c!;

let ruler: CanvasRenderingContext2D | null = null;
/** how wide a text is drawn (fonts are loaded before the app starts) */
function width(text: string, font: string, spacing = 0) {
  ruler ||= document.createElement('canvas').getContext('2d');
  if (!ruler) return 0;
  ruler.font = font;
  return ruler.measureText(text).width + text.length * spacing;
}

// ---------- what is known about each word ----------
type Info = { def: string; ipa: string; eg: string; from: string };
const KNOWN: Record<string, Info> = {};
/** the review's words, as their own cards have them: wordDetail-2 … 5 */
const REVIEWED: string[] = [];
for (let i = 2; i <= 5; i++) {
  const f = SCREENS[`wordDetail-${i}`], word = find(f, named('Title'))!.c!;
  REVIEWED.push(word);
  KNOWN[word] = { def: find(f, named('definition'))!.k![1].c!.trim(), ipa: find(f, named('sound'))!.k![1].c!, eg: find(f, named('example'))!.k![1].c!, from: find(f, named('subheading'))!.k![0].c! };
}
/** the words on the page that can be saved: their meaning is the one saved with them */
for (const [word, def] of Object.values(PAGE.dict) as [string, string][]) {
  const more = (INFO as Record<string, { ipa: string; eg: string }>)[word];
  KNOWN[word] = { def: def.replace(/^[a-z]+\.\s+/, ''), ipa: more.ipa, eg: more.eg, from: 'Books' };
}

// ---------- the page ----------
{
  const f = SCREENS['wordDetail-2'];
  const up = 36; // the progress bar and the space above it
  SCREENS[PAGE_FRAME] = { ...f, n: PAGE_FRAME, h: 852, fix: 1, rx: undefined, k: f.k!.filter(c => c.n !== 'buttonContainer' && c.n !== 'buttonPagination').map(c =>
    c.n === 'contentContainer' ? { ...c, y: c.y - up }
    : c.n === 'overlayHeader' ? { ...c, h: c.h - up, k: c.k!.filter(x => x.n !== 'processBarIndicator').map(x => x.n === 'background' ? { ...x, h: x.h - up } : x) } : c) };
}
const opened = { word: REVIEWED[0], from: 'library-3' };

function page(f: FNode): FNode {
  const it = KNOWN[opened.word];
  const second = (n: FNode, c: string): FNode => ({ ...n, k: n.k!.map((x, i) => i === 1 ? { ...x, c, seg: x.seg?.slice(0, 1) } : x) });
  return edit(f, n => {
    // Use it is for words people say out loud; a word to read has only its page
    if (n.n === 'buttonContainer' && scenesOf(opened.word) < 0) return { ...n, k: n.k!.filter(c => c.n !== 'action') };
    if (n.n === 'Title') {
      const s = n.seg![0], w = width(opened.word.toUpperCase(), `500 ${s.fz}px Oswald`), q = Math.min(1, (n.w - 2) / w);
      return { ...n, c: opened.word, seg: [{ ...s, fz: Math.floor(s.fz * q) }] };
    }
    if (n.n === 'Label' && n.c === 'Label') return { ...n, c: 'Use it' }; // (the file still has the placeholder)
    if (n.n === 'subheading') return { ...n, k: n.k!.map((x, i) => i ? x : { ...x, c: it.from }) };
    if (n.n === 'sound') return second(n, it.ipa);
    if (n.n === 'definition') return second(n, it.def);
    if (n.n === 'example') return second(n, it.eg);
    return null;
  });
}

export function wordsPatch(frame: string, f: FNode): FNode {
  if (frame === PAGE_FRAME) return page(f);
  if (!/^(library-|savingWord-16$)/.test(frame)) return f;
  return edit(f, n => {
    if (n.n !== 'column' || !n.k?.some(isCard)) return null;
    const cards = n.k.filter(c => isCard(c) && !c.hid);
    const wide = (c: FNode) => width(termOf(c), '400 16px Oswald', 0.32);
    const column = Math.max(COLUMN, ...cards.map(c => Math.ceil(wide(c)) + AIR));
    return { ...n, k: n.k.map(c => {
      const i = cards.indexOf(c);
      if (i < 0) return c;
      const term = termOf(c), line = row(c);
      // (in the file, Scrutinize's and Discern's cards have two other words' meanings)
      return { ...edit(c, x => x !== line ? null : { ...x, gap: column - wide(c), k: x.k!.map((t, j) => j && KNOWN[term] ? { ...t, c: KNOWN[term].def } : t) }), n: `wordCard-${i}` };
    }) };
  });
}

// ---------- links ----------
const slide = (from: string, to: string): Transition => find(SCREENS[from], n => !!n.rx?.some(r => r[3] === to))?.rx?.find(r => r[3] === to)?.[4] || null;
const UP = slide('review-11', 'wordDetail-2'); // the way Review opens a word card, and the same back down
const DOWN: Transition = ['MOVE_OUT', 0.3, 'EASE_OUT', 'BOTTOM', false, null, null];
let shown: FNode | null = null; // the list as it is on the screen
export const rememberList = (frame: string, f: FNode): FNode => { if (/^(library-|savingWord-16$)/.test(frame)) shown = f; return f; };

export function wordsLink(frame: string, layer: string): Reaction | null {
  if (/^wordCard-\d+$/.test(layer)) return ['ON_CLICK', 0.15, 'NAVIGATE', PAGE_FRAME, UP];
  if (frame !== PAGE_FRAME) return null;
  if (layer === 'back') return ['ON_CLICK', 0, 'NAVIGATE', opened.from, DOWN];
  if (layer === 'action') return ['ON_CLICK', 0, 'NAVIGATE', 'chooseScene-1', slide('wordDetail-1', 'chooseScene-1')];
  return null;
}
export function wordsRoute(frame: string, layer: string, r: Reaction): Reaction {
  if (/^wordCard-\d+$/.test(layer)) {
    const card = find(shown!, named(layer));
    if (card) { opened.word = termOf(card); opened.from = /^library/.test(frame) ? 'library-3' : frame; }
  }
  if (frame === PAGE_FRAME && r[3] === 'chooseScene-1') useWord(scenesOf(opened.word), PAGE_FRAME);
  return r;
}

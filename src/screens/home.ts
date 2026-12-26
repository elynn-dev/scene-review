// The galaxy home's drag / scroll between zoomed out and zoomed in (agreed with the designer; Figma itself
// only links the drag out). Every step uses the file's own frames and transitions:
//   drag in  (zoomed out, review panel resting = review-4)  → review-1 "Tap to review", finishing with the
//            transition Figma uses into that pill (review-9 → review-10, custom spring 1 / 143 / 21.1)
//   drag out (zoomed in)  → the frame's own On drag link (review-1 / 2 → review-3, review-6 → review-7,
//            Smart animate 0.3 s ease out), then Figma's own After delay steps back to review-4.
//            review-10 / review-11 have no drag link in the file: they take review-1's.
// Close (×) on the TODAY card = review later: it goes the same way as dragging out (the file has no link on it),
// ending on review-4, the small sparkle with its border light loop.
// Other taps stay as linked in Figma (review-4's sparkle → review-5 → review-6; the pill → the TODAY card).
import type { FNode, Reaction, Transition } from '../figma/data';
import { SCREENS } from '../figma/data';

const ZOOMED_IN_W = 1123;
const zoomedIn = (frame: string) => SCREENS[frame]?.k?.find(c => c.n === 'zoomInOut')?.w === ZOOMED_IN_W;
const linkOf = (frame: string, trigger: string) => SCREENS[frame]?.rx?.find(r => r[0] === trigger && typeof r[3] === 'string');

// The zoom into the review star: the file's SLOW spring looks finished long before it ends, and "Tap to review" opens
// only after that. The same slowing-down move, without its long tail (asked for by the designer).
SCREENS['review-8'].rx = SCREENS['review-8'].rx!.map(r => r[0] === 'AFTER_TIMEOUT'
  ? [r[0], r[1], r[2], r[3], ['SMART_ANIMATE', 0.9, 'CUSTOM_CUBIC_BEZIER', null, false, null, [0.2, 0.5, 0.25, 1]]] as Reaction : r);

export function homeDragTo(frame: string, dir: 1 | -1): { dest: string; t: Transition } | null {
  if (dir === 1 && frame === 'review-4') {
    const into = linkOf('review-9', 'AFTER_TIMEOUT'); // review-9 → review-10: the spring into "Tap to review"
    return into ? { dest: 'review-1', t: into[4] } : null;
  }
  if (dir === -1 && zoomedIn(frame)) {
    const out = linkOf(frame, 'ON_DRAG') || linkOf('review-1', 'ON_DRAG');
    return out ? { dest: out[3] as string, t: out[4] } : null;
  }
  return null;
}

/** Links the home adds to layers that have none in Figma. */
export function homeLink(frame: string, layer: string): Reaction | null {
  if (layer === 'close' && zoomedIn(frame)) {
    const out = homeDragTo(frame, -1);
    return out ? ['ON_CLICK', 0, 'NAVIGATE', out.dest, out.t] : null;
  }
  return null;
}

// ---------- the bar and the switch, the same on every home and library ----------
// The file links them on some screens only (Practice on practiceHome, the circle on the libraries). Here each one
// does the same thing wherever it is drawn, with the transition the file gives it there. What has no screen in this
// build yet only has its hover (asked for by the designer).
const linkIn = (n: FNode | undefined, layer: string): Reaction | null => {
  if (!n) return null;
  if (n.n === layer) { const r = n.rx?.find(x => x[0] === 'ON_CLICK' && typeof x[3] === 'string'); if (r) return r; }
  for (const c of n.k || []) { const r = linkIn(c, layer); if (r) return r; }
  return null;
};
const isBar = (frame: string) => !!SCREENS[frame]?.k?.some(c => c.n === 'mainNavContainer');
const isLibrary = (frame: string) => /^library|^savingWord-1[67]$/.test(frame);

const hasPlay = (frame: string) => { const f = SCREENS[frame]; return [...(f.k || []), ...(f.k?.find(c => c.n === 'zoomInOut')?.k || [])].some(c => c.n === 'button' && (c.op ?? 1) > 0); };

export function navLink(frame: string, layer: string, comp?: string): Reaction | null {
  // (a word card's bar is called "progress" too: only the bar's own item opens the report)
  if (!isBar(frame) || (layer === 'progress' && comp !== '.mainNavItem')) return null;
  const circle = (from: string) => linkIn(SCREENS[from], 'universe');
  switch (layer) {
    case 'practice': return linkIn(SCREENS.practiceHome, 'practice');
    // the report comes up over the screen, as Practice does (the file has no link to it, only the way it goes down again)
    case 'progress': { const up = linkIn(SCREENS.practiceHome, 'practice'); return up && ['ON_CLICK', 0, 'NAVIGATE', REPORT, up[4]]; }
    case 'home': return isLibrary(frame) ? circle(frame) : null; // on a home you are there already
    case 'galleryView2': {
      if (isLibrary(frame)) return null;
      if (frame !== 'practiceHome') return linkIn(SCREENS['savingWord-1'], 'galleryView2'); // the word library
      const back = circle('libraryVoice-2');
      return back && [back[0], back[1], back[2], 'libraryVoice-2', back[4]];
    }
    // "Bring something in": the camera, from every home that shows it (while "added to Books" is on, it waits)
    case 'button': return frame === 'practiceHome' || !hasPlay(frame) || /^savingWord-1[234]$/.test(frame) ? null : linkIn(SCREENS['savingWord-1'], 'button');
  }
  return null;
}

// ---------- the report (Progress) ----------
const REPORT = 'reviewCard'; // its name in the file
/** Its × does what Done does (no link in the file). */
export const reportLink = (frame: string, layer: string): Reaction | null => frame === REPORT && layer === 'close' ? linkIn(SCREENS[REPORT], 'right') : null;
/** What lies under the report's sheet is blurred beyond recognition: the small live parts there (a pulsing star, a
 *  lit button) would only make the browser redo that blur all the time. */
// the shade under the buttons: the file's covers the lower third (it hid the numbers; the designer asked for less). One
// soft shade, from just above the buttons, in place of the file's two (vector-2 and the buttons' own background)
const SHADE = 152, SOLID = 2.2; // px from the bottom; it is full after 1/2.2 of that, where the buttons start
const shade = (f: FNode): FNode => ({ n: 'vector-2', t: 'RECTANGLE', x: 0, y: f.h - SHADE, w: f.w, h: SHADE,
  f: [{ g: 'linear', t: [[0, SOLID, 0], [-SOLID * (f.w / SHADE) ** 2, 0, SOLID * (f.w / SHADE) ** 2 / 2 + 0.5]], s: [['#32353000', 0], ['#32353099', 0.55], ['#323530', 1]] }] } as FNode);
// its × on the right (asked for by the designer; on the left in the file), where "Pick your context" has it
export const closeRight = (n: FNode): FNode => n.n === 'left' ? { ...n, ma: 'X', k: n.k!.map(c => c.n === 'close' ? { ...c, x: n.w - c.w } : c) } : n.k ? { ...n, k: n.k.map(closeRight) } : n;
export const reportPatch = (frame: string, f: FNode): FNode => frame !== REPORT ? f : { ...f, k: f.k!.filter(c => c.n !== 'button-4' && c.n !== 'modalButton-1')
  .map(c => c.n === 'vector-2' ? shade(f) : c.n === 'buttonPagination48pxContainer' ? { ...c, f: undefined } : c.n === 'phoneFrame' ? closeRight(c) : c) };

// ---------- the library's two tabs (asked for by the designer; the file's Voice tab opens the word lists) ----------
const VOICE = 'libraryVoice-2';
let words = 'savingWord-16';          // the word library Voice was opened from
let home: Reaction | null = null;     // … and the home that library belongs to
export const tabLink = (frame: string, layer: string): Reaction | null =>
  layer === 'tabBase' && isLibrary(frame) ? ['ON_CLICK', 0, 'NAVIGATE', /^libraryVoice/.test(frame) ? words : VOICE, null] : null;
function tabRoute(frame: string, layer: string, r: Reaction): Reaction {
  if (!isLibrary(frame)) { if (/^library/.test(String(r[3]))) { home = null; words = 'savingWord-16'; } return r; }
  const voice = /^libraryVoice/.test(frame);
  if (layer === 'tabBase') {
    if (!voice) { words = /^library-/.test(frame) ? 'library-3' : frame; home = linkIn(SCREENS[frame], 'universe'); }
    return tabLink(frame, layer)!;
  }
  return voice && layer === 'universe' && home ? home : r;
}

/** Leaving the practice set-up or the report goes back to the screen it was opened from. */
let openedFrom = 'practiceHome', reportFrom = 'savingWord-1';
// (the home while a word is being added goes on to its resting frame by itself: back to that one)
const resting = (frame: string) => /^savingWord-1[2-5]$/.test(frame) ? 'savingWord-1' : frame;
export function navRoute(frame: string, layer: string, r0: Reaction): Reaction {
  const r = tabRoute(frame, layer, r0);
  // (the file's Progress on libraryVoice-2 opens a summary of nothing: it opens the report, like the others)
  if (layer === 'progress' && isBar(frame)) { reportFrom = resting(frame); return navLink(frame, 'progress', '.mainNavItem') || r; }
  if (frame === REPORT && r[3] === 'savingWord-1') return [r[0], r[1], r[2], reportFrom, r[4]];
  if (r[3] === 'chatSetup-1' && isBar(frame)) openedFrom = frame;
  if (r[3] === 'practiceHome' && /^(chatSetup|scene(Chat|Start|-|\/))/.test(frame)) return [r[0], r[1], r[2], openedFrom, r[4]];
  return r;
}

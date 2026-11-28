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
import type { Reaction, Transition } from '../figma/data';
import { SCREENS } from '../figma/data';

const ZOOMED_IN_W = 1123;
const zoomedIn = (frame: string) => SCREENS[frame]?.k?.find(c => c.n === 'zoomInOut')?.w === ZOOMED_IN_W;
const linkOf = (frame: string, trigger: string) => SCREENS[frame]?.rx?.find(r => r[0] === trigger && typeof r[3] === 'string');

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

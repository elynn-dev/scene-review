// The practice set-up and the conversation as a chat (asked for by the designer, not in the Figma file): everything said
// and every choice comes in from a little lower, one after the other. The set-up's header has back (left) and close (right).
import type { FNode, Reaction, Transition } from '../figma/data';
import { SCREENS } from '../figma/data';

const isScene = (frame: string) => /^scene(-\d+$|\/)/.test(frame);
const isSetup = (frame: string) => /^chatSetup-/.test(frame);
/** frames in which what was said fades away, right before the next question */
const isLeaving = (frame: string) => !!SCREENS[frame]?.rx?.some(r => r[0] === 'AFTER_TIMEOUT' && !r[1]);
const step = (frame: string) => +(/^chatSetup-(\d+)/.exec(frame)?.[1] || 0);

// ---------- motion ----------
const RISE = 28, TIME = 560, FADE = 240, GAP = 60; // px, ms, ms, ms between one item and the next
const EASE = 'cubic-bezier(.3, .55, .25, 1)'; // seen moving: it is visible well before it settles
const QUESTION = '[data-layer="botMessage"], [data-layer="headings"]';
const OPTION = '[data-layer="options"] :is([data-layer="Group label"], [data-layer="chipMedium"], [data-layer="chipBig"])';
const ITEMS = [QUESTION, '[data-layer^="youRow-"]', '[data-layer="sceneSummary"]', OPTION].join(', ');
/** drawn, and not the fading copy of a layer that has gone */
const isHere = (el: HTMLElement) => !!el.offsetHeight && !el.closest('.f-ghost');
const calm = matchMedia('(prefers-reduced-motion: reduce)');


let said = new Set<string>(), last = 0, before = ''; // before: the frame shown before this one
const enter = (el: HTMLElement, rise: number, delay: number) => {
  if (!calm.matches) el.animate([{ translate: `0 ${rise}px` }, { translate: '0 0' }], { duration: TIME, delay, easing: EASE, fill: 'backwards' });
  // (held a little after it is over, until the frame's own Smart animate has shown the layer too)
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, delay, fill: 'both' }).finished.then(a => setTimeout(() => a.cancel(), 300), () => {});
};
/** Called when a frame has just been put on the screen: what wasn't there before comes in. */
export function chatMotion(root: HTMLElement | null, frame: string) {
  const from = before;
  before = frame;
  if (root && isScene(frame)) return sceneMotion(root, frame);
  if (root && /^wordPractice-/.test(frame)) return practiceMotion(root, frame, from);
  if (!root || !isSetup(frame)) { said = new Set(); last = 0; return; }
  const back = step(frame) < last;
  last = step(frame);
  if (isLeaving(frame)) {
    // the question goes up with the answer under it (the file moves only the answer)
    if (!calm.matches) root.querySelectorAll<HTMLElement>(QUESTION).forEach(el => el.animate([{ translate: '0 0' }, { translate: `0 ${-2 * RISE}px` }], { duration: 300, easing: 'ease-out', fill: 'forwards' }).finished.then(a => setTimeout(() => a.cancel(), 40), () => {}));
    said = new Set();
    return;
  }
  const now = new Set<string>();
  let i = 0;
  for (const el of root.querySelectorAll<HTMLElement>(ITEMS)) {
    // (a set-up frame can already hold the next answer, or still hold the options, hidden)
    if (!isHere(el)) continue;
    if (el.closest<HTMLElement>('[data-layer="options"]') && SCREENS[frame].k!.some(c => c.n === 'options' && c.op === 0)) continue;
    const key = el.dataset.layer + '|' + el.textContent;
    now.add(key);
    // (coming back from the scene, which slides away over it, the set-up is simply there)
    if (said.has(key) || /^scene/.test(from)) continue;
    enter(el, back ? -RISE : RISE, i ? 100 + i * GAP : 0);
    i++;
  }
  said = now;
}

/** The conversation: the line just said rises in; then, while the earlier lines move up, the next choices do. */
function sceneMotion(root: HTMLElement, frame: string) {
  const now = new Set<string>(), cards = [...root.querySelectorAll<HTMLElement>('[data-layer^="messageContainer-"]')].filter(isHere);
  const back = cards.length < last;
  last = cards.length;
  for (const el of cards) {
    const key = el.dataset.layer + '|' + el.textContent;
    now.add(key);
    if (!said.has(key) && !back) enter(el, RISE, 0);
  }
  // (scene-1 and scene-2 already hold the first choices, unseen)
  const box = /^scene-[12]$/.test(frame) ? undefined : [...root.querySelectorAll<HTMLElement>('[data-layer="choiceContainer"]')].find(isHere);
  if (box) {
    const key = 'choices|' + box.textContent;
    now.add(key);
    if (!said.has(key)) {
      enter(box, back ? -RISE : RISE, 160);
      box.querySelectorAll<HTMLElement>('[data-layer^="branch"]:not([data-layer^="branchingIcon"])').forEach((el, i) => enter(el, back ? -RISE / 2 : RISE / 2, 240 + i * GAP));
    }
  }
  said = now;
}

/** "Use it": the same for its conversation. Its frames hold every card from the start, unseen (0%) until it is said. */
function practiceMotion(root: HTMLElement, frame: string, from: string) {
  const find = (n: FNode): FNode | undefined => n.n === 'dialogue' && n.t === 'FRAME' ? n : n.k?.map(find).find(Boolean);
  const cards = (find(SCREENS[frame])?.k || []).filter(c => c.op !== 0 && !c.hid).map(c => c.n!);
  // older cards leave and the rest move up: the new one comes once its place is free
  const makesRoom = [...said].some(n => !cards.includes(n));
  // (coming back from the feedback, which slides away over it, the conversation is simply there)
  if (from !== 'wordFeedback') for (const name of cards) if (!said.has(name)) {
    const el = [...root.querySelectorAll<HTMLElement>(`[data-layer="dialogue"] > [data-layer="${name}"]`)].find(isHere);
    if (el) enter(el, RISE, makesRoom ? 240 : 80);
  }
  said = new Set(cards);
}

// ---------- header ----------
/** the question each step goes back to */
const BACK: Record<number, string> = {
  2: 'chatSetup-1', 5: 'chatSetup-1', 6: 'chatSetup-5@8401:22824', 7: 'chatSetup-5@8401:22824', 8: 'chatSetup-5@8401:22824',
  9: 'chatSetup-8@8032:11694', 11: 'chatSetup-8@8032:11694', 13: 'chatSetup-11@8401:26408', 15: 'chatSetup-11@8401:26408',
  16: 'chatSetup-15', 18: 'chatSetup-15',
};
const SMART: Transition = ['SMART_ANIMATE', 0.3, 'EASE_OUT', null, false, null, null];

/** How long an answer rests before it leaves, once it is in: the file has 0.8 to 1.2 s, which read as too long (the
 *  designer). The situation's question needs a little more: its options are still coming in one after the other. */
const stay = (frame: string) => frame === 'chatSetup-11@8032:11723' ? 0.7 : 0.45;

// the ← of every header (arrowLeft)
const arrow = (x: number, y: number): FNode => ({ n: 'back', t: 'INSTANCE', comp: 'arrowLeft', ref: 1, x, y, w: 24, h: 24, sh: 'F', sv: 'F' });
/** the scene from "Start a conversation" on: its header gets the same ← (asked for by the designer), level with "End
 *  scene", in the place where the file keeps a hidden one */
const withBack = (n: FNode): FNode => n.n === 'left' ? { ...n, k: n.k?.map(c => c.n === 'back' ? arrow(0, 0) : c) } : n.k ? { ...n, k: n.k.map(withBack) } : n;

export function chatPatch(frame: string, f: FNode): FNode {
  if (isScene(frame) || /^scene(Chat-|Start$)/.test(frame)) return { ...f, k: f.k!.map(c => c.n === 'overlayHeader' ? withBack(c) : c) };
  if (!isSetup(frame)) return f;
  // the first question leaves in the size it was read in: the file's leaving frame has it smaller, which broke its lines anew
  if (isLeaving(frame) && step(frame) === 5) {
    const asRead = SCREENS['chatSetup-2'].k!.find(c => c.n === 'chatLog')!.k!.find(c => c.n === 'headings')!;
    f = { ...f, k: f.k!.map(c => c.n !== 'chatLog' ? c : { ...c, k: c.k!.map(x => x.n === 'headings' ? { ...asRead, op: x.op } : x) }) };
  }
  const back = arrow(24, 56);
  // the set-up's × is another, heavier drawing in the file: the one of every other header here
  const cross: FNode = { n: 'close', t: 'INSTANCE', comp: 'close', ref: 1, x: 0, y: 0, w: 24, h: 24, sh: 'F', sv: 'F' };
  // the answer box: one line or three. Under another name the tall one is another layer, so one dissolves into the
  // other instead of stretching
  const box = (c: FNode): FNode => c.n !== 'input' ? c : { ...c, k: c.k!.map(x => x.n === 'chatInput' && x.h > 60 ? { ...x, n: 'chatInputTall' } : x) };
  return { ...f, rx: f.rx?.map(r => r[0] === 'AFTER_TIMEOUT' && r[1] ? [r[0], stay(frame), r[2], r[3], r[4]] as Reaction : r), k: f.k!.map(c => c.n !== 'header' ? box(c) : { ...c, k: c.k!.map(h => h.n === 'close' ? back
    : h.n === 'spacer' ? { ...cross, x: h.x, y: h.y } : h) }) };
}
/** Back: the question before; on the first one, the same as close. */
export function chatLink(frame: string, layer: string, close: Reaction | null): Reaction | null {
  if (layer !== 'back' || !isSetup(frame)) return null;
  const to = BACK[step(frame)];
  return to ? ['ON_CLICK', 0, 'NAVIGATE', to, SMART] : close;
}

// Practice Branching dialogue: set up the scene → open it → take turns with Jamie → summary → voice library.
// Set-up, summary and library are the Figma file's frames. The conversation is played from the script
// (scene-script/friendly-bonding.csv, copied in by scripts/copy-script.mjs): every line of it becomes two frames, made
// from the file's own ones, "just said" (Figma's branchA, scene-7) and "choose what's next" (scene-4, scene-16).
// A line with nothing after it ends the scene (scene-25). Longer scripts need no change here.
import type { FNode, Reaction, Transition } from '../figma/data';
import { resolveInstance, SCREENS } from '../figma/data';
import { closeRight } from './home';
import script from '../data/script/friendly-bonding.csv?raw';
import moveTable from '../data/script/moves.csv?raw';

// ---------- the script ----------
function csv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (cell || rows[rows.length - 1].length) rows[rows.length - 1].push(cell);
  const [head, ...body] = rows.filter(r => r.length > 1);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}
type Line = { id: string; parent: string; you: boolean; move: string; text: string; next: string[] };
export const LINES: Record<string, Line> = {};
for (const r of csv(script)) LINES[r.id] = { id: r.id, parent: r.parent, you: r.speaker === 'you', move: r.move, text: r.text, next: [] };
for (const l of Object.values(LINES)) if (l.parent) LINES[l.parent].next.push(l.id);
const MOVES: Record<string, { label: string; description: string; icon: string }> = Object.fromEntries(csv(moveTable).map(m => [m.id, m as never]));
const FIRST = 'start';

// The file offers three openers; the script answers the first. DRAFT: how Jamie's first line starts for the other two
// (what follows fits all three).
const OPENERS: { text: string; a?: string; b?: string; c?: string }[] = [
  { text: LINES[FIRST].text },
  { text: 'How are you settling in so far?',
    a: 'Really well, honestly! The food, the people, even the pace… it’s been a great change.',
    b: 'Hmm… so-so, I’d say. Some days are nice, some days feel a bit overwhelming.',
    c: 'I’m getting there… but honestly I’m still trying to get used to a lot of things.' },
  { text: 'Have you found any favorite places yet?',
    a: 'So many already! The food, the people, even the pace… it’s been a great change.',
    b: 'Hmm… a few, I’d say. Some days are nice, some days feel a bit overwhelming.',
    c: 'One or two… but honestly I’m still trying to get used to a lot of things.' },
];
// the goals of the set-up (chatSetup-15): as written on the card, in the scene's form, and on the small chip
const GOALS = [['Build rapport', 'Build rapport'], ['Keep it light', 'Keep it light'], ['Check mutual interest', 'Mutual interest']];

/** what the viewer picked; `tried` = every line of theirs they used, going back and trying another included */
const state = { opener: 0, goal: 2, tried: [] as string[], heard: [] as string[], after: {} as Record<string, string> }; // after: a move → Jamie's (last picked) response to it
const textOf = (l: Line): string => l.id === FIRST ? OPENERS[state.opener].text : (OPENERS[state.opener] as Record<string, string>)[l.id] || l.text;

// ---------- small helpers ----------
const map = (n: FNode, fn: (n: FNode) => FNode): FNode => { const m = fn(n); return m.k ? { ...m, k: m.k.map(c => map(c, fn)) } : m; };
function find(n: FNode | undefined, name: string): FNode | null {
  if (!n) return null;
  if (n.n === name) return n;
  for (const c of n.k || []) { const r = find(c, name); if (r) return r; }
  return null;
}
const say = (n: FNode, from: string, to: string) => map(n, x => x.t === 'TEXT' && x.c === from ? { ...x, c: to } : x);
const tap = (dest: string, t: Transition): Reaction => ['ON_CLICK', 0, 'NAVIGATE', dest, t];
const onTap = (n: FNode, r: Reaction): FNode => ({ ...n, rx: [...(n.rx || []).filter(x => x[0] !== 'ON_CLICK'), r] });
const quote = (s: string) => `“${s}”`;

let pen: CanvasRenderingContext2D | null = null;
/** how many lines a text takes (fonts are loaded before the prototype starts), and the text broken into them */
function wrap(text: string, width: number, font = '300 13px Geist', spacing = 0.1): string[] {
  pen ||= document.createElement('canvas').getContext('2d')!;
  pen.font = font;
  const wide = (s: string) => pen!.measureText(s).width + s.length * spacing;
  const out: string[] = [];
  let line = '';
  // a line can also break after a dash
  for (const part of text.split(/(?<=[ —])/)) {
    if (line && wide((line + part).trimEnd()) > width) { out.push(line.trimEnd()); line = ''; }
    line += part;
  }
  return [...out, line];
}

// ---------- the conversation's frames ----------
const SMART: Transition = SCREENS['branchA'].rx![0][4]; // Smart animate 0.3 s ease out, as every step of it
// after a line is said the file waits 0.15 s, then moves everything up in 0.3 s; that read as abrupt (the designer), so
// here there is a moment to read it, and the move is softer
const WAIT = 0.7;
const SETTLE: Transition = ['SMART_ANIMATE', 0.55, 'CUSTOM_CUBIC_BEZIER', null, false, null, [0.3, 0.1, 0.25, 1]];
const LINE_H = 18, GAP = 42, END_PAD = 32, TEXT_W = 215;
const said = (id: string) => `scene/${id}/said`;
const choose = (id: string) => id === FIRST ? 'scene-3' : `scene/${id}`;
const pathTo = (id: string): Line[] => { const p: Line[] = []; for (let l: Line | undefined = LINES[id]; l; l = LINES[l.parent]) p.unshift(l); return p; };

const lines = (l: Line) => wrap(quote(textOf(l)), TEXT_W);
const heightOf = (l: Line) => lines(l).length * LINE_H + (l.id === FIRST ? 42 : 88);

/** A line of the script as a message card; its arrow goes back to where it was chosen. */
function message(l: Line, i: number): FNode {
  const src = find(SCREENS['scene-25'], `messageContainer-${l.id === FIRST ? 1 : l.you ? 3 : 4}`)!;
  const h = heightOf(l), text = lines(l);
  return map({ ...src, n: `messageContainer-${i + 1}`, h }, n => {
    if (n.comp === 'message') return { ...n, h, sv: 'H' };
    if (n.n === 'button' || n.n === 'modalButton') return onTap(n, tap(choose(l.parent), SMART));
    if (n.t !== 'TEXT' || /^(You|Jamie):$/.test(n.n || '')) return n;
    return n.n === 'Enthusiastic' ? { ...n, c: MOVES[l.move].label } : { ...n, c: text.join('\n'), h: text.length * LINE_H };
  });
}

/** The choices after a line: Jamie's responses, or your moves. */
function choices(l: Line): { n: FNode; h: number } {
  const you = LINES[l.next[0]].you;
  const src = find(SCREENS[you ? 'scene-4' : 'scene-16'], 'choiceContainer')!;
  const chip = find(src, 'branchA')!;
  const k = l.next.map((id, i) => {
    const m = MOVES[LINES[id].move];
    let t = 0;
    return onTap(map({ ...chip, n: 'branch' + 'ABCDEFG'[i], y: i * 69 }, n =>
      n.n === 'branchingIcon' ? { ...n, props: { type: LINES[id].move } }
        : n.n === 'label-text' ? { ...n, c: t++ ? m.description : m.label } : n), tap(said(id), SMART));
  });
  const more = (k.length - 3) * 69;
  return { n: map(src, n => n.n === 'list' && n.k?.some(c => c.n === 'branchA') ? { ...n, h: n.h + more, k } : n), h: src.h + more };
}

function conversation(id: string, saying: boolean): FNode {
  const path = pathTo(id), l = path[path.length - 1], over = !l.next.length;
  const like = SCREENS[over ? 'scene-25' : saying ? 'scene-7' : LINES[l.next[0]].you ? 'scene-4' : 'scene-16'];
  const box = like.k!.find(c => c.n === 'dialogue')!;
  const cards = path.map(message);
  const ask = saying ? null : choices(l);
  // the box shows the last two cards, resting on its bottom edge; the earlier ones are cut off above it, as in the file
  const [one, two] = ask ? [heightOf(l), ask.h] : [heightOf(path[path.length - 2]), heightOf(l)];
  const top = box.k!.find(c => !c.hid && c.y >= 0)!.y;
  const dialogue: FNode = { ...box, h: top + one + GAP + two + END_PAD, k: ask ? [...cards, ask.n] : cards };
  return {
    ...like, k: like.k!.map(c => c === box ? dialogue : c),
    rx: saying && !over ? [['AFTER_TIMEOUT', WAIT, 'NAVIGATE', choose(id), SETTLE]] : [],
  };
}
// the frames are made when they are shown (Jamie's first line depends on the opener); here they only get their names
for (const id of Object.keys(LINES)) if (id !== FIRST) {
  SCREENS[said(id)] = SCREENS['scene-7'];
  if (LINES[id].next.length) SCREENS[choose(id)] = SCREENS['scene-4'];
}

// ---------- "Preparing a scene" ----------
// The file fills its bar in 0.46 s, which read as a jump. It fills like a gauge here (asked for by the designer): off
// slowly, steadily up, easing in at the end; then it goes on a little sooner than in the file (0.5 s).
const GAUGE: Transition = ['SMART_ANIMATE', 1.8, 'CUSTOM_CUBIC_BEZIER', null, false, null, [0.45, 0.05, 0.4, 1]];
for (const [name, wait, t] of [['modal@8411:10909', 0.25, GAUGE], ['modal@4104:13532', 0.3, null]] as const)
  SCREENS[name].rx = SCREENS[name].rx!.map(r => r[0] === 'AFTER_TIMEOUT' ? [r[0], wait, r[2], r[3], t || r[4]] : r);

// ---------- the summary ----------
const FILE_MOVE = 'moveItem-1';
// under each move: the file's lines for Explore and Share; DRAFT for the other two
const EFFECT: Record<string, string> = {
  explore: 'Conversation opened up more detail', share: 'Made interaction feel more natural',
  mirror: 'Showed you were really listening', redirect: 'Eased into something lighter',
};
// under a move Jamie has answered: what Jamie did (DRAFT, agreed with the designer; the lines above are for a move
// that was left before an answer was picked)
const REACTION: Record<string, string> = {
  clearAnswer: 'Jamie gave a clear answer', openUp: 'Jamie opened up more', uncertainMixed: 'Jamie held a little back',
  personalReflection: 'Jamie shared something personal', curiousFollowUp: 'Jamie got curious about you',
  lightEngagement: 'Jamie kept the conversation going', relief: 'Jamie felt reassured',
};
const effect = (id: string) => REACTION[LINES[state.after[id]]?.move] || EFFECT[LINES[id].move];
// what Jamie's responses are called under "You handled"; the harder ones are named first
const HANDLED: [string, string][] = [['uncertainMixed', 'uncertain'], ['openUp', 'emotional'], ['hesitant', 'hesitant'], ['personalReflection', 'personal'],
  ['relief', 'relieved'], ['curiousFollowUp', 'curious'], ['neutral', 'neutral'], ['lightEngagement', 'light'], ['clearAnswer', 'clear'], ['enthusiastic', 'enthusiastic']];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function handled(): string {
  const h = HANDLED.filter(([m]) => state.heard.some(id => LINES[id].move === m)).map(([, w]) => w).slice(0, 2);
  return h.length > 1 ? `${cap(h[0])} +\n${h[1]} responses` : `${cap(h[0] || 'enthusiastic')}\nresponses`;
}
/** Two things not tried yet: a reaction of Jamie's, then a move. */
function next(): [string, string] {
  const heard = new Set(state.heard.map(id => LINES[id].move)), used = new Set(state.tried.map(id => LINES[id].move));
  const reaction = !heard.has('hesitant') ? 'Try handling slightly negative or hesitant\nresponses' // the file's
    : !heard.has('neutral') ? 'Try a neutral reaction, where there’s\nless to build on'
      : !heard.has('enthusiastic') ? 'Try an enthusiastic reaction, and keep\nthe energy going' : 'Try the same reaction with a different\nfirst move';
  const move = !used.has('explore') ? 'Go deeper earlier' // the file's
    : !used.has('mirror') ? 'Mirror their words before you ask more' : !used.has('share') ? 'Share a bit of your own side' : 'Go deeper earlier';
  return [reaction, move];
}
function summary(f: FNode): FNode {
  const [reaction, move] = next();
  const file = find(f, FILE_MOVE)!;
  const row = file.k![0], chip = row.k![0];
  let grown = 0;
  const items = state.tried.map((id, i) => {
    const l = LINES[id], m = MOVES[l.move];
    pen ||= document.createElement('canvas').getContext('2d')!;
    const label = find(chip, 'label-text')!, g = label.seg![0];
    pen.font = `300 ${g.fz}px ${g.ff}`;
    const chipW = Math.ceil(pen.measureText(m.label).width * 1.05) + 32;
    const h = Math.max(40, wrap(quote(textOf(l)), 345 - 8 - chipW).length * LINE_H);
    grown += h + 36 + (i ? 36 : 0);
    return map({ ...file, n: `moveItem-${i + 1}`, h: h + 36 }, n =>
      n.n === 'chipMedium' ? { ...n, w: chipW, sh: 'H' } : n.n === 'label-text' ? { ...n, c: m.label, w: chipW - 32 }
        : n.n === 'branchingIcon' ? { ...n, props: { type: l.move } }
          : n.t !== 'TEXT' ? n : n.c === EFFECT.explore ? { ...n, c: effect(id) } : { ...n, c: quote(textOf(l)), h });
  });
  // the file has this line in Inter 11; the designer asked for the style of the line above it
  const above = find(f, 'description-1')!.k!.find(c => c.t === 'TEXT')!;
  const list = find(f, 'moveList')!, body = f.k!.find(c => c.n === 'contentContainer')!;
  // taller than the phone: the page scrolls under its header and Save, with room left for Save
  const h = Math.max(852, Math.ceil(body.y + body.h + grown - list.h + 120));
  const g = map(f, n => n.n === 'moveList' ? { ...n, h: grown, k: items }
    : n.t !== 'TEXT' ? n
      : n.c === '5' ? { ...n, c: String(state.tried.length) }
        : n.n === 'Uncertain + emotional responses' ? { ...n, c: handled() }
          : n.n?.startsWith('Try handling') ? { ...n, c: reaction } : n.n === 'Go deeper earlier' ? { ...n, c: move, seg: above.seg, y: 3, h: 18 } : n);
  return { ...g, h, fix: 2, k: g.k!.map(c => c.n === 'background' ? { ...c, h: Math.max(c.h, h - c.y) } : c.n === 'buttonContainer' ? { ...c, y: h - c.h } : c) };
}

// ---------- links, choices and patches ----------
const DOWN = find(SCREENS['reviewCard'], 'right')!.rx!.find(r => r[0] === 'ON_CLICK')![4];
/** Links the file leaves out: closing the set-up or the summary, and ending the scene early. */
export function branchLink(frame: string, layer: string): Reaction | null {
  const home = SCREENS['libraryVoice-1'] && find(SCREENS['libraryVoice-1'], 'universe')!.rx!.find(r => r[3] === 'practiceHome')![4];
  // the set-up came up from the bottom: closing it sends it back down (asked for by the designer), the way the file
  // sends its report page away (Move out, down)
  if (/^chatSetup-/.test(frame) && /^close$/i.test(layer)) return tap('practiceHome', DOWN);
  if (layer === 'back') {
    // the scene's ←: one step back. Before anything is said, to the scene's card in the set-up
    if (/^sceneChat-/.test(frame)) return tap('chatSetup-18', DOWN);
    if (frame === 'sceneStart') return tap('sceneChat-2', SCREENS['sceneChat-2'] && find(SCREENS['sceneChat-2'], 'conversationContainer')!.k![0].rx![0][4]);
    if (/^scene-[123]$/.test(frame)) return tap('sceneStart', SMART);
    const at = /^scene\/(.+?)(\/said)?$/.exec(frame);
    if (at) return tap(choose(LINES[at[1]].parent), SMART);
  }
  if (frame === 'sceneSummary' && layer === 'close') return tap('practiceHome', home);
  if (layer === 'action' && /^(scene(Chat|Start)?[-/]|sceneStart$)/.test(frame)) {
    // before your first move there is nothing to sum up
    return state.tried.length && /^scene\//.test(frame) ? ['ON_CLICK', 0, 'OVERLAY', 'modal@944:14847', null] : tap('practiceHome', home);
  }
  return null;
}

/** Remembers the choices; `pick:` links carry one (which opener, which goal). */
export function branchRoute(frame: string, r: Reaction): Reaction {
  const dest = r[3];
  if (typeof dest !== 'string') return r;
  const pick = /^pick:(opener|goal):(\d)$/.exec(dest);
  if (pick) {
    state[pick[1] as 'opener' | 'goal'] = +pick[2];
    if (pick[1] === 'opener') { state.tried = []; state.heard = []; state.after = {}; }
    return [r[0], r[1], r[2], pick[1] === 'opener' ? 'scene-1' : 'chatSetup-16', r[4]];
  }
  const line = /^scene\/(.+)\/said$/.exec(dest);
  if (line && (frame === 'scene-3' || frame.startsWith('scene/'))) {
    const l = LINES[line[1]], list = l.you ? state.tried : state.heard;
    if (!l.you) state.after[l.parent] = l.id;
    if (!list.includes(line[1])) list.push(line[1]);
  }
  return r;
}

export function branchPatch(frame: string, f: FNode): FNode {
  const at = /^scene\/(.+?)(\/said)?$/.exec(frame);
  if (at) return conversation(at[1], !!at[2]);
  if (/^chatSetup-/.test(frame)) {
    if (frame === 'chatSetup-15' || frame === 'chatSetup-16') {
      const goals = find(SCREENS['chatSetup-15'], 'options')!.k!.filter(c => c.n === 'chipBig');
      let i = 0;
      return map(f, n => {
        if (n.n !== 'chipBig') return n;
        const g = i++, chip = goals[g];
        // as in the file, only "Build rapport" goes on; the other goals just have their hover (asked for by the designer)
        if (frame === 'chatSetup-15') return g === 0 ? onTap(chip, tap(`pick:goal:${g}`, null)) : chip;
        return g === state.goal ? { ...resolveInstance(chip, { ...chip.props, state: 'action' }), rx: [] } : { ...chip, rx: [] };
      });
    }
    return say(say(f, 'Check mutual interest', GOALS[state.goal][0]), 'Mutual interest', GOALS[state.goal][1]);
  }
  if (frame === 'sceneStart') {
    const first = find(SCREENS['sceneStart'], 'listItem')!, link = first.rx!.find(r => r[0] === 'ON_CLICK')!;
    return map(f, n => n.n === 'listItems' ? { ...n, k: OPENERS.map((o, i) =>
      onTap(map({ ...first, y: i * 58 }, x => x.n === 'placeholder' ? { ...x, c: quote(o.text) } : x), tap(`pick:opener:${i}`, link[4]))) } : n);
  }
  if (/^scene-[123]$/.test(frame)) {
    // the opener that was picked, on as many lines as it needs
    const text = wrap(quote(textOf(LINES[FIRST])), TEXT_W), more = (text.length - 1) * LINE_H;
    const heard = /^branch([ABC])$/;
    // your opener rises in, rests, then goes up as softly as every later line
    if (frame === 'scene-1') f = { ...f, rx: f.rx!.map(r => [r[0], WAIT, r[2], r[3], SETTLE]) };
    return map(f, n => n.c === quote(OPENERS[0].text) && n.w === TEXT_W ? { ...n, c: text.join('\n'), h: n.h + more }
      : n.comp === 'message' ? { ...n, h: n.h + more, sv: 'H' }
        : n.n === 'dialogue' && more ? { ...n, h: n.h + more }
          : frame === 'scene-3' && heard.test(n.n || '') && n.rx?.length ? onTap(n, tap(said(heard.exec(n.n!)![1].toLowerCase()), SMART)) : n);
  }
  if (frame === 'sceneSummary') return summary({ ...f, k: f.k!.map(c => c.n === 'overlayHeader' ? closeRight(c) : c) }); // × right, as everywhere
  return f;
}

// Use saved words: the word cards (from TODAY's Review or a word in its list) → Use it → choose a scene →
// "Setting the scene" → practise → feedback → library. Frames, links and transitions are the Figma file's;
// this file only adds what a click-through file can't hold: which word and which scene the viewer picked,
// and the links agreed with the designer on layers that have none in Figma.
import type { FNode, Reaction, Transition } from '../figma/data';
import { resolveInstance, SCREENS } from '../figma/data';

/** the words due today, in the order of TODAY's list: word card frames wordDetail-2 … 5 */
const WORDS = ['Square off', 'Discern', 'Scrutinize', 'Plausible'];
const CHIPS = ['Branch A — Direct / Enthusiastic Answer', 'branchB', 'branchC'];
const picked = { word: 0, scene: 0 };

const DESIGN_WORD = WORDS[0]; // what the frames are drawn with

// ---------- reading the file ----------
function find(n: FNode | undefined, test: (n: FNode) => boolean): FNode | null {
  if (!n) return null;
  if (test(n)) return n;
  for (const c of n.k || []) { const r = find(c, test); if (r) return r; }
  return null;
}
const named = (name: string) => (n: FNode) => n.n === name;
/** the transition of a frame's link to `dest` */
function linkTo(frame: string, dest: string): Transition {
  const has = (n: FNode) => n.rx?.find(r => r[3] === dest);
  const n = find(SCREENS[frame], x => !!has(x));
  return n ? has(n)![4] : null;
}
const cardOf = (frame: string) => { const m = /^wordDetail-([2-5])$/.exec(frame); return m ? +m[1] - 2 : -1; };
const isToday = (frame: string) => !!find(SCREENS[frame], n => n.n === 'panel' && n.props?.state === 'today');

// ---------- links ----------
export function practiceLink(frame: string, layer: string): Reaction | null {
  const to = (dest: string, t: Transition): Reaction => ['ON_CLICK', 0, 'NAVIGATE', dest, t];
  // a word in TODAY's list lights up (listItem's action state), then opens its card the way Review opens the first one
  const row = /^listItem-([1-4])$/.exec(layer);
  if (row && isToday(frame)) return ['ON_CLICK', 0.2, 'NAVIGATE', `wordDetail-${+row[1] + 1}`, linkTo(frame, 'wordDetail-2')];
  // every card's Use it: wordDetail-1's own link
  if (cardOf(frame) >= 0 && layer === 'action') return to('chooseScene-1', linkTo('wordDetail-1', 'chooseScene-1'));
  // all three scenes can be picked (the file links the first)
  if (/^chooseScene-/.test(frame) && CHIPS.includes(layer)) return to('chooseScene-2', null);
  if (/^wordPractice-/.test(frame)) {
    if (['back', 'keyboardArrowDown', 'close'].includes(layer)) return to('chooseScene-2', linkTo('chooseScene-2', 'wordDetail-1'));
    if (layer === 'action') return to('wordFeedback', linkTo('wordPractice-6', 'wordFeedback')); // End scene
  }
  if (frame === 'wordFeedback' && layer === 'close') return to('review-15', linkTo('wordFeedback', 'library-1'));
  return null;
}

/** Remembers what was picked; closing the scene list goes back to the card it was opened from. */
export function practiceRoute(frame: string, layer: string, r: Reaction): Reaction {
  if (cardOf(frame) >= 0 && r[3] === 'chooseScene-1') { picked.word = cardOf(frame); picked.scene = 0; }
  if (/^chooseScene-/.test(frame)) {
    if (CHIPS.includes(layer)) picked.scene = CHIPS.indexOf(layer);
    if (r[3] === 'wordDetail-1') return [r[0], r[1], r[2], `wordDetail-${picked.word + 2}`, r[4]];
  }
  return r;
}

// ---------- the scenes of each word, and what is said in them ----------
// The file has the three scenes and one conversation of "Square off". Everything else here is a DRAFT, to be edited by
// the designer: three scenes that fit how each word is used, each with its situation, conversation and feedback.
// (two lines per message, as in the file, so the cards keep their size)
type Scene = { title: string; use: string; place: string; ask: string; you: string; reply: string; naturalness: string; neutral: string; casual: string;
  /** shown when the scene is tapped, before the conversation: what is going on, and what to do in it */
  context: string; part: string;
  /** after the first exchange: you, coworker, you, coworker … (two pairs in every scene; the last one ends it) */
  more: string[] };
const SCENES: Record<string, Scene[]> = {
  'Square off': [
    // the file's own scene: what the others replace
    { title: 'Confrontation', use: 'Describe a direct confrontation',
      place: 'You’re telling a coworker about a tense discussion you\nsaw during a team meeting.',
      ask: '“So how did it go? Was it\nintense?”', you: '“They basically squared off\nover every issue.”', reply: '“Yeah, it sounds like things got pretty tense.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“They clashed over almost everything.”\n(more neutral)', casual: '“They argued about basically every\nissue.” (more casual)',
      context: 'This morning’s team meeting got heated. Two teammates argued about the budget, the deadline, even the agenda. Your coworker missed it and stops by your desk to ask.',
      part: 'Use “square off” to say how direct the argument was.',
      more: ['“It did. Nobody else said a word for ten minutes.”', '“Wow. Did they agree on anything in the end?”', '“Only to meet again on Thursday, with a manager.”', '“Good idea. I’ll make sure I’m there this time.”'] },
    { title: 'Tension', use: 'Report tension between people or groups',
      place: 'You’re telling a coworker about two teams who haven’t\nagreed on anything lately.',
      ask: '“Why is everyone so quiet\ntoday?”', you: '“Sales and design squared\noff again this morning.”', reply: '“That explains the silence\nat lunch.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Sales and design disagreed again.”\n(more neutral)', casual: '“Sales and design went at it\nagain.” (more casual)',
      context: 'Sales and design have disagreed about the new homepage for two weeks. This morning they argued again, and now nobody is talking. A coworker sits down next to you at lunch, confused.',
      part: 'Use “square off” to explain the mood between the two teams.',
      more: ['“It’s the homepage again. Neither side will move.”', '“Still? I thought they settled that last week.”', '“So did I. Then sales asked for one more change.”', '“Ah. Maybe someone neutral should step in.”'] },
    { title: 'Escalation', use: 'Frame a situation as escalating conflict',
      place: 'You’re telling a coworker how a small disagreement\nturned into a bigger one.',
      ask: '“Wasn’t it just a question\nabout the budget?”', you: '“It was, until they squared\noff in front of everyone.”', reply: '“Oh no. That’s hard to\ncome back from.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“It turned into an open argument.”\n(more neutral)', casual: '“It was, and then it totally\nblew up.” (more casual)',
      context: 'Yesterday someone asked a simple question about the budget. Within minutes, two team leads were arguing in front of the whole office. Your coworker only heard the beginning.',
      part: 'Use “square off” to show the moment it became a real conflict.',
      more: ['“One of them even walked out before the end.”', '“Really? Has anyone talked to them since?”', '“Not yet. I think everyone needs a day to cool off.”', '“Makes sense. I’ll check in with them tomorrow.”'] },
  ],
  Discern: [
    { title: 'Pattern', use: 'Point out a pattern you noticed',
      place: 'You’re walking a coworker through customer feedback\nfrom the past month.',
      ask: '“Did you find anything\nuseful in there?”', you: '“I could discern a pattern\nin the complaints.”', reply: '“Really? What do they\nhave in common?”',
      naturalness: 'Sounds natural, if slightly formal.', neutral: '“I noticed a pattern in the complaints.”\n(more neutral)', casual: '“The same stuff kept\ncoming up.” (more casual)',
      context: 'You spent the week reading two hundred customer comments. At first they seemed random, but the same problem kept appearing. Your coworker wants to know if any of it is useful.',
      part: 'Use “discern” to say you noticed something that wasn’t obvious.',
      more: ['“Most people get stuck on the payment page.”', '“Interesting. Is it the same step every time?”', '“Yes, right after they enter a discount code.”', '“Great find. Let’s show that to the team.”'] },
    { title: 'Intention', use: 'Work out what someone really means',
      place: 'You’re talking with a coworker after a confusing\nmessage from your manager.',
      ask: '“So does she like the idea\nor not?”', you: '“It’s hard to discern what\nshe really thinks.”', reply: '“Maybe we should just\nask her.”',
      naturalness: 'Sounds natural, if slightly formal.', neutral: '“It’s hard to tell what she thinks.”\n(more neutral)', casual: '“I honestly can’t\nread her.” (more casual)',
      context: 'You shared an idea with your manager yesterday. She replied with one line: “Interesting, let’s see.” You and a coworker are trying to work out if that means yes or no.',
      part: 'Use “discern” to say her real opinion is hard to read.',
      more: ['“I would, but I don’t want to sound impatient.”', '“Just ask what she’d like to see next.”', '“That’s good. It sounds curious, not pushy.”', '“Exactly. And you’ll get a real answer.”'] },
    { title: 'Difference', use: 'Explain a subtle difference',
      place: 'You’re comparing two versions of a design with\na coworker.',
      ask: '“Do these two look\nthe same to you?”', you: '“I can barely discern\nany difference.”', reply: '“Look at the spacing\nnear the top.”',
      naturalness: 'Sounds natural, if slightly formal.', neutral: '“I can hardly see any difference.”\n(more neutral)', casual: '“They look pretty much\nthe same to me.” (more casual)',
      context: 'A designer sent two versions of the same page and asked which one is better. You’ve looked at both for five minutes, and they seem identical. Your coworker has sharper eyes.',
      part: 'Use “discern” to say how small the difference is.',
      more: ['“Oh, I see it now. The second one has more room.”', '“Right. Does it feel easier to read?”', '“It does. I’d go with the second one.”', '“Same here. Let’s tell the designer.”'] },
  ],
  Scrutinize: [
    { title: 'Inspection', use: 'Describe checking something closely',
      place: 'You’re telling a coworker how the contract review\nwent last week.',
      ask: '“Why did the review take\nso long?”', you: '“The lawyers scrutinized\nevery single clause.”', reply: '“Better now than after\nwe sign it.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“The lawyers checked every clause.”\n(more neutral)', casual: '“They went through it with a\nfine-tooth comb.” (more casual)',
      context: 'Your company is about to sign a contract with a new supplier. The lawyers said they needed two days, but it took the whole week. Your coworker wants to know why.',
      part: 'Use “scrutinize” to say how carefully the lawyers read it.',
      more: ['“True. They found two fees nobody had noticed.”', '“Two? Were they big ones?”', '“Big enough to change the whole budget.”', '“Then that week was worth it.”'] },
    { title: 'Doubt', use: 'Question whether a claim holds up',
      place: 'You’re discussing a surprising sales report with\na coworker.',
      ask: '“These numbers look great,\ndon’t they?”', you: '“We should scrutinize them\nbefore we celebrate.”', reply: '“Fair. Let’s check where\nthey came from.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“We should look at them more closely.”\n(more neutral)', casual: '“Let’s double-check them\nfirst.” (more casual)',
      context: 'A new report says sales doubled in one month. Everyone is excited, but nothing else changed that month, so the number looks strange to you. Your coworker is ready to share it.',
      part: 'Use “scrutinize” to suggest a careful check first.',
      more: ['“I think some orders were counted twice.”', '“Oh no. How can we find out?”', '“Let’s compare them with last month’s list.”', '“Good plan. I’ll hold off on sharing it.”'] },
    { title: 'Pressure', use: 'Talk about being watched closely',
      place: 'You’re telling a coworker about your first month\nunder a new manager.',
      ask: '“How’s it going with\nthe new manager?”', you: '“I feel like she scrutinizes\neverything I do.”', reply: '“That sounds exhausting.\nHave you told her?”',
      naturalness: 'Sounds natural in this situation.', neutral: '“I feel like she watches me closely.”\n(more neutral)', casual: '“She’s always looking over\nmy shoulder.” (more casual)',
      context: 'You got a new manager a month ago. She rereads your emails, asks for updates twice a day and comments on every small detail. You’re having coffee with a coworker you trust.',
      part: 'Use “scrutinize” to explain why work feels stressful.',
      more: ['“Not yet. I’m worried it’ll sound like a complaint.”', '“What if you suggest one update a day?”', '“That could work. It gives her what she needs.”', '“And it gives you some room to breathe.”'] },
  ],
  Plausible: [
    { title: 'Explanation', use: 'Judge whether a reason is believable',
      place: 'You’re talking with a coworker about why the launch\nwas delayed.',
      ask: '“Do you believe what they\nsaid about the delay?”', you: '“It sounds plausible, but\nI’d like to see proof.”', reply: '“Same here. Something\nfeels off.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“It sounds reasonable, but I’m not sure.”\n(more neutral)', casual: '“I guess it makes sense, but\nI’m not sold.” (more casual)',
      context: 'The launch was moved back by a month. The official reason is a supplier problem, but a week ago everything was on track. You and a coworker talk about it after the announcement.',
      part: 'Use “plausible” to say you could believe it, but aren’t sure.',
      more: ['“Last week they told us everything was on time.”', '“Right. So what changed in seven days?”', '“That’s what I’d like to ask on Monday.”', '“Ask it. I’m sure others are wondering too.”'] },
    { title: 'Prediction', use: 'Say what could realistically happen',
      place: 'You’re planning next quarter with a coworker and\nguessing how it will go.',
      ask: '“Could we really double\nour users by June?”', you: '“It’s plausible if the new\nversion goes well.”', reply: '“Then let’s plan for it,\njust in case.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“It’s possible if the launch goes well.”\n(more neutral)', casual: '“Yeah, it could totally\nhappen.” (more casual)',
      context: 'Your app has ten thousand users, and your team wants twenty thousand by June. A big new version comes out in March. You and a coworker are deciding if that goal is realistic.',
      part: 'Use “plausible” to say it could happen, and what it depends on.',
      more: ['“We’d need support ready before March, though.”', '“Good point. How many more people?”', '“Two, maybe three if it grows fast.”', '“Okay, let’s put that in the plan.”'] },
    { title: 'Excuse', use: 'Describe a story that’s hard to believe',
      place: 'You’re telling a coworker why someone missed the\nmeeting again.',
      ask: '“What was the excuse\nthis time?”', you: '“He said traffic. Not very\nplausible from home.”', reply: '“He works remotely!\nThat’s a bold one.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“His excuse was hard to believe.”\n(more neutral)', casual: '“Yeah, I’m not\nbuying it.” (more casual)',
      context: 'Someone on your team has missed three meetings this month, always with a new excuse. Today he said he was stuck in traffic, but he works from home.',
      part: 'Use “plausible” to say you don’t quite believe it.',
      more: ['“Last week it was a power cut in his building.”', '“Should someone talk to him about it?”', '“I will. Maybe something else is going on.”', '“That’s kind. He might need some help.”'] },
  ],
};
const { context: _c, part: _p, more: _m, ...IN_FILE } = SCENES[DESIGN_WORD][0]; // the texts the frames are drawn with
const scene = () => SCENES[WORDS[picked.word]][picked.scene];

// ---------- the picked word and scene, in the frames ----------
const map = (n: FNode, fn: (n: FNode) => FNode): FNode => { const m = fn(n); return m.k ? { ...m, k: m.k.map(c => map(c, fn)) } : m; };
const say = (n: FNode, from: string, to: string): FNode => from === to ? n : map(n, x => x.t === 'TEXT' && x.c === from ? { ...x, c: to } : x);
/** a scene chip of the file, with the picked word's scene written on it */
const chip = (i: number): FNode => {
  const file = SCENES[DESIGN_WORD][i], mine = SCENES[WORDS[picked.word]][i];
  return say(say(find(SCREENS['chooseScene-1'], named(CHIPS[i]))!, file.title, mine.title), file.use, mine.use);
};


// ---------- the scene's context, under the three scenes ----------
// Not in the file. Made of its pieces: the "Setting the scene" pop-up (card and title) and the practice's text styles.
function withContext(frame: string, f: FNode): FNode {
  if (frame !== 'chooseScene-2') return f;
  const { context, part } = scene();
  const { rx: _rx, ...card } = SCREENS['modal@4105:13620'];
  const heads = find(SCREENS['wordPractice-6'], named('headingsContainer'))!.k![1];
  const w = 345, pad = 24, inner = w - pad * 2;
  const block = (n: FNode, name: string, c: string): FNode => ({ ...n, n: name, c, x: 0, w: inner, ar: 'H', sh: 'L', sv: 'H' });
  const body = find(f, named('Best fits for how this word is used'))!;
  const panel: FNode = {
    // (named by scene, so that picking another one brings its context in anew)
    ...card, n: `sceneContext-${picked.scene}`, abs: 1, x: 24, y: 415, w, h: 260, lm: 'V', gap: 12, pad: [pad, pad, pad, pad], ma: 'M', ca: 'M',
    k: [
      { ...card.k![0], x: pad },
      block(body, 'context', context),
      { ...heads, n: 'yourPart', x: pad, y: 0, w: inner, sh: 'L', sv: 'H', lm: 'V', gap: 4, pad: [4, 0, 0, 0], ma: 'M', ca: 'M',
        k: [block(heads.k![0], 'label', 'Your part'), block(body, 'part', part)] },
    ],
  } as FNode;
  return { ...f, k: [f.k![0], panel, ...f.k!.slice(1)] };
}

// ---------- the rest of the conversation ----------
// The file draws one exchange (wordPractice-1 … 5) and its end (6). The exchanges after the first are made here from
// the same frames: "Thinking..." with Talk (3) → your line (4) → the coworker's answer → the next one, and 6 at the end.
/** breaks a message into two even lines, as the file's messages are */
function twoLines(t: string): string {
  if (t.length < 24) return t;
  const at = [...t.matchAll(/ /g)].map(m => m.index!).sort((a, b) => Math.abs(a - t.length / 2) - Math.abs(b - t.length / 2))[0];
  return `${t.slice(0, at)}\n${t.slice(at + 1)}`;
}
const TURNS = 1 + Math.min(...Object.values(SCENES).flat().map(s => s.more.length)) / 2;
(function addTurns() {
  const kid = (frame: string, name: string) => find(SCREENS[frame], named(name))!;
  const SMART: Transition = SCREENS['wordPractice-5'].rx![0][4];
  const after = (s: number, dest: string): Reaction[] => [['AFTER_TIMEOUT', s, 'NAVIGATE', dest, SMART]];
  const last = SCREENS['wordPractice-6'], end = find(last, named('dialogue'))!;
  const hide = (n: FNode, on = true): FNode => on ? { ...n, op: 0, pad: [16, ...n.pad!.slice(1)] } as FNode : { ...n, op: 1 };
  // message 2t is yours in turn t, message 2t + 1 the answer
  const mine = (t: number, thinking = false): FNode => {
    const talkTo = thinking ? `wordPractice-talk${t}-said` : '';
    const src = kid(thinking ? 'wordPractice-3' : 'wordPractice-6', 'messageContainer-2');
    const r = kid('wordPractice-6', 'you').r; // wordPractice-3 alone draws the card with 6 px corners
    return map({ ...src, n: `messageContainer-${2 * t}` }, x => x.n === 'you' && x.r !== r ? { ...x, r } :
      x.rx?.some(r => r[3] === 'wordPractice-4') ? { ...x, rx: x.rx.map(r => r[3] === 'wordPractice-4' ? [r[0], r[1], r[2], talkTo, r[4]] as Reaction : r) }
      : !thinking && t > 1 && x.c === IN_FILE.you ? { ...x, c: `{more ${2 * t - 4}}` } : x);
  };
  const theirs = (t: number): FNode => map({ ...kid('wordPractice-6', 'messageContainer-3'), n: `messageContainer-${2 * t + 1}` },
    x => t > 1 && x.c === IN_FILE.reply ? { ...x, c: `{more ${2 * t - 3}}` } : x);
  // everything said before turn t: only the exchange just before it still shows
  const before = (t: number, seen = true) => [hide(end.k![0]), ...Array.from({ length: t - 1 }, (_, i) => i + 1).flatMap(i =>
    [mine(i), theirs(i)].map(m => seen && i === t - 1 ? m : { ...m, op: 0 }))];
  // (low enough for an exchange and a card under it)
  const frame = (k: FNode[], rx: Reaction[] = []): FNode => ({ ...last, rx, k: last.k!.map(c => c === end ? { ...end, y: 290, h: 494, k } : c) });
  for (let t = 2; t <= TURNS; t++) {
    const id = `wordPractice-talk${t}`, lastTurn = t === TURNS;
    SCREENS[id] = frame([...before(t), mine(t, true)]);
    SCREENS[`${id}-said`] = frame([...before(t), mine(t)], after(1, `${id}-answer`));
    const next = lastTurn ? hide({ ...end.k![3] }) : hide(mine(t + 1, true));
    SCREENS[`${id}-answer`] = frame([...before(t, false), mine(t), theirs(t), next], after(0.8, lastTurn ? 'wordPractice-6' : `wordPractice-talk${t + 1}`));
  }
  if (TURNS > 1) {
    SCREENS['wordPractice-5'] = { ...SCREENS['wordPractice-5'], rx: after(0.8, 'wordPractice-talk2') };
    SCREENS['wordPractice-6'] = { ...last, k: last.k!.map(c => c === end ? { ...end, k: [...before(TURNS, false), mine(TURNS), theirs(TURNS), end.k![3]] } : c) };
  }
})();

export function practicePatch(frame: string, f: FNode): FNode {
  // cards 2 … 5 still have the button's placeholder word
  if (cardOf(frame) >= 0) return map(f, n => n.n === 'action' ? say(n, 'Label', 'Use it') : n);
  if (/^chooseScene-/.test(frame)) return withContext(frame, map(f, n => {
    const i = CHIPS.indexOf(n.n || '');
    if (i < 0) return n;
    // each chip as the file has it, chosen or not
    const base = chip(i);
    if (frame === 'chooseScene-1' || i !== picked.scene) return base;
    return { ...resolveInstance(base, { ...base.props, state: 'action' }), rx: [] };
  }));
  if (/^wordPractice-|^wordFeedback$/.test(frame)) {
    const word = WORDS[picked.word], mine = scene();
    if (/-talk\d/.test(frame) || frame === 'wordPractice-6') f = map(f, x => {
      const m = x.t === 'TEXT' && /^\{more (\d+)\}$/.exec(x.c || '');
      return m ? { ...x, c: twoLines(mine.more[+m[1]]) } : x;
    });
    return say((Object.keys(IN_FILE) as (keyof typeof IN_FILE)[]).reduce((n, k) => say(n, IN_FILE[k], mine[k]), f), DESIGN_WORD, word);
  }
  // the word that was used gets the progress (the file shows it on the first card)
  if (/^library-/.test(frame) && picked.word) return map(f, n => {
    if (n.n !== 'column') return n;
    const cards = n.k!, j = cards.findIndex(c => find(c, x => x.c === WORDS[picked.word]));
    if (j < 1) return n;
    const withProgressOf = (c: FNode, o: FNode) => map(c, x => ['gradation', 'sliderContainer'].includes(x.n || '') ? find(o, named(x.n!))! : x);
    return { ...n, k: cards.map((c, i) => i === 0 ? withProgressOf(c, cards[j]) : i === j ? withProgressOf(c, cards[0]) : c) };
  });
  return f;
}

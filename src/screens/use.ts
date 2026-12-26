// Use saved words: the word cards (from TODAY's Review or a word in its list) → Use it → choose a scene → that scene's
// page → "Setting the scene" → practise → feedback → library. Frames, links and transitions are the Figma file's;
// this file only adds what a click-through file can't hold: which word and which scene the viewer picked,
// and the links agreed with the designer on layers that have none in Figma.
import type { FNode, Reaction, Transition } from '../figma/data';
import { resolveInstance, SCREENS } from '../figma/data';
import { savedCards } from './save';

/** The words with scenes. First the ones due today, in the order of TODAY's list (word card frames wordDetail-2 … 5), then
 *  the words of the book page that people say out loud. */
const WORDS = ['Square off', 'Discern', 'Scrutinize', 'Plausible', 'Provoke', 'Mechanical', 'Rudimentary'];
const DUE = 4;
/** which scenes a word has; -1: none, it is a word to read rather than to say */
export const scenesOf = (word: string) => WORDS.indexOf(word);
const CHIPS = ['Branch A — Direct / Enthusiastic Answer', 'branchB', 'branchC'];
const picked = { word: 0, scene: 0 };
/** the word card "Use it" was tapped on */
let cardFrom = 'wordDetail-2';
/** "Use it" on a word's page in the library */
export const useWord = (word: number, from: string) => { picked.word = word; picked.scene = 0; cardFrom = from; };
/** a scene was just tapped: its button lights up, then its page opens (coming back from that page, the list stays) */
let opening = false;

const DESIGN_WORD = WORDS[0]; // what the frames are drawn with

// ---------- reading the file ----------
function find(n: FNode | undefined, test: (n: FNode) => boolean): FNode | null {
  if (!n) return null;
  if (test(n)) return n;
  for (const c of n.k || []) { const r = find(c, test); if (r) return r; }
  return null;
}
const map = (n: FNode, fn: (n: FNode) => FNode): FNode => { const m = fn(n); return m.k ? { ...m, k: m.k.map(c => map(c, fn)) } : m; };
const named = (name: string) => (n: FNode) => n.n === name;
/** the transition of a frame's link to `dest` */
function linkTo(frame: string, dest: string): Transition {
  const has = (n: FNode) => n.rx?.find(r => r[3] === dest);
  const n = find(SCREENS[frame], x => !!has(x));
  return n ? has(n)![4] : null;
}
const cardOf = (frame: string) => { const m = /^wordDetail-([2-5])$/.exec(frame); return m ? +m[1] - 2 : -1; };
const isToday = (frame: string) => !!find(SCREENS[frame], n => n.n === 'panel' && n.props?.state === 'today');

// TODAY opened from the small star (review-6) still lists "Square off" four times in the file: it shows the same card as
// after "Tap to review" (review-11)
{
  const today = find(SCREENS['review-11'], named('panel'))!;
  SCREENS['review-6'] = map(SCREENS['review-6'], n => n.n === 'panel' ? { ...today, x: n.x, y: n.y } : n);
}

// The file's example sentences read like writing, or use the word in a way people don't: replaced by sentences someone
// would say (asked for by the designer; DRAFTS). By word card, wordDetail-1 being Square off's again.
const EXAMPLES = ['• The two managers squared off over\n  the budget in today’s meeting.', '• It’s hard to discern what he really\n  wants from his emails.',
  '• My manager scrutinizes every\n  report I send.', '• It’s a plausible excuse, but I’m\n  not sure I believe it.'];
for (let i = 1; i <= 5; i++) SCREENS[`wordDetail-${i}`] = map(SCREENS[`wordDetail-${i}`], n =>
  n.n === 'example' ? { ...n, k: n.k!.map((c, j) => j === 1 ? { ...c, c: EXAMPLES[Math.max(0, i - 2)], seg: c.seg?.slice(0, 1) } : c) } : n);

// ---------- links ----------
// the way "Use it" slid in, back out; and the way the word cards came up, back down (the file's, before its links on
// ← and × were redrawn without a transition)
const AWAY: Transition = ['MOVE_OUT', 0.3, 'EASE_OUT', 'RIGHT', false, null, null];
const DOWN: Transition = ['MOVE_OUT', 0.3, 'EASE_OUT', 'BOTTOM', false, null, null];
const FADE: Transition = ['DISSOLVE', 0.25, 'EASE_OUT', null, false, null, null];
export function practiceLink(frame: string, layer: string): Reaction | null {
  const to = (dest: string, t: Transition): Reaction => ['ON_CLICK', 0, 'NAVIGATE', dest, t];
  // a word in TODAY's list lights up (listItem's action state), then opens its card the way Review opens the first one
  const row = /^listItem-([1-4])$/.exec(layer);
  if (row && isToday(frame)) return ['ON_CLICK', 0.2, 'NAVIGATE', `wordDetail-${+row[1] + 1}`, linkTo(frame, 'wordDetail-2')];
  // every card's Use it: wordDetail-1's own link
  if (cardOf(frame) >= 0 && layer === 'action') return to('chooseScene-1', linkTo('wordDetail-1', 'chooseScene-1'));
  if (/^wordDetail-/.test(frame) && layer === 'back') return to('review-11', DOWN);
  // × on every step of choosing: back to the word card, as the file has it on the first one
  if (/^chooseScene-/.test(frame) && layer === 'close') return to('wordDetail-1', AWAY);
  // all three scenes can be picked (the file links the first)
  if (/^chooseScene-/.test(frame) && CHIPS.includes(layer)) return to('chooseScene-2', null);
  if (/^wordPractice-/.test(frame)) {
    if (layer === 'back') return to('chooseScene-3', AWAY);
    if (layer === 'action') return to('wordFeedback', linkTo('wordPractice-6', 'wordFeedback')); // End scene
  }
  if (frame === 'wordFeedback' && layer === 'back') return to('wordPractice-6', DOWN); // it came up from the bottom
  if (frame === 'wordFeedback' && layer === 'close') return to('review-15', linkTo('wordFeedback', 'library-1'));
  return null;
}

/** Remembers what was picked; closing the scene list goes back to the card it was opened from. */
export function practiceRoute(frame: string, layer: string, r: Reaction): Reaction {
  if (cardOf(frame) >= 0 && r[3] === 'chooseScene-1') useWord(cardOf(frame), frame);
  if (/^chooseScene-/.test(frame)) {
    opening = CHIPS.includes(layer);
    if (opening) picked.scene = CHIPS.indexOf(layer);
    if (r[3] === 'wordDetail-1') return [r[0], r[1], r[2], cardFrom, AWAY];
    if (frame === 'chooseScene-3' && r[3] === 'chooseScene-2') return [r[0], r[1], r[2], r[3], FADE];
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
      more: ['“They did. Nobody else said a word for ten minutes.”', '“Wow. Did they agree on anything in the end?”', '“Only to meet again on Thursday, with a manager.”', '“Good idea. I’ll make sure I’m there this time.”'] },
    { title: 'Tension', use: 'Report tension between people or groups',
      place: 'You’re telling a coworker about two teams who haven’t\nagreed on anything lately.',
      ask: '“Why is everyone so quiet\ntoday?”', you: '“Sales and design squared\noff again this morning.”', reply: '“Ah, that explains\nthe silence.”',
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
      ask: '“Did you find anything\nuseful in there?”', you: '“Not at first, but then I\ncould discern a pattern.”', reply: '“Really? What do they\nhave in common?”',
      naturalness: 'Sounds natural, if slightly formal.', neutral: '“Not at first, but then I saw a pattern.”\n(more neutral)', casual: '“The same stuff kept\ncoming up.” (more casual)',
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
      ask: '“Do these two look\nthe same to you?”', you: '“Honestly, I can’t\ndiscern a difference.”', reply: '“Look at the spacing\nnear the top.”',
      naturalness: 'Sounds natural, if slightly formal.', neutral: '“Honestly, I can’t see a difference.”\n(more neutral)', casual: '“They look pretty much\nthe same to me.” (more casual)',
      context: 'A designer sent two versions of the same page and asked which one is better. You’ve looked at both for five minutes, and they seem identical. Your coworker has sharper eyes.',
      part: 'Use “discern” to say you can’t see a difference.',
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
      more: ['“We’d need a bigger support team by March, though.”', '“Good point. How many more people?”', '“Two, maybe three if it grows fast.”', '“Okay, let’s put that in the plan.”'] },
    { title: 'Excuse', use: 'Describe a story that’s hard to believe',
      place: 'You’re telling a coworker why someone missed the\nmeeting again.',
      ask: '“What was the excuse\nthis time?”', you: '“Traffic. Not very plausible\nwhen you work from home.”', reply: '“From home? Wow,\nthat’s a bold one.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“His excuse was hard to believe.”\n(more neutral)', casual: '“Yeah, I’m not\nbuying it.” (more casual)',
      context: 'Someone on your team has missed three meetings this month, always with a new excuse. Today he said he was stuck in traffic, but he works from home.',
      part: 'Use “plausible” to say you don’t quite believe it.',
      more: ['“Last week it was a power cut in his building.”', '“Should someone talk to him about it?”', '“I will. Maybe something else is going on.”', '“That’s kind. He might need some help.”'] },
  ],
  // words that can be saved from the page, and that people do say (the others have no scenes, so no Use it)
  Provoke: [
    { title: 'Misunderstanding', use: 'Clear up something you said',
      place: 'You’re clearing the air with a coworker after a\ncomment you made.',
      ask: '“That question earlier felt\na bit harsh.”', you: '“Sorry, I wasn’t trying\nto provoke you.”', reply: '“Okay. It just caught me\noff guard.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Sorry, I didn’t mean to upset you.”\n(more neutral)', casual: '“Sorry, I wasn’t trying to\npick a fight.” (more casual)',
      context: 'In this morning’s meeting you asked a coworker why their part was late. You only wanted to know, but it came out sharper than you meant. Now they stop you in the hallway.',
      part: 'Use “provoke” to say you didn’t mean to upset them.',
      more: ['“I should have asked you in private first.”', '“I’d have liked that. It’s been a rough week.”', '“Is there anything I can take off your plate?”', '“Maybe the report. Thanks for asking.”'] },
    { title: 'Advice', use: 'Warn someone not to make it worse',
      place: 'You’re helping a coworker answer an angry\ncustomer.',
      ask: '“Should I just tell him\nhe’s wrong?”', you: '“I wouldn’t. It’ll only\nprovoke him.”', reply: '“Then what should\nI write instead?”',
      naturalness: 'Sounds natural in this situation.', neutral: '“I wouldn’t. It’ll only make him angrier.”\n(more neutral)', casual: '“Don’t. You’ll just\nset him off.” (more casual)',
      context: 'A customer sent a long, angry email because his order came late. Your coworker is typing a reply just as angry, and turns to you before sending it.',
      part: 'Use “provoke” to warn that the reply would make him angrier.',
      more: ['“Start with the part he’s right about.”', '“Well, the order did come late.”', '“Good. Say that, then offer a refund.”', '“Okay. I’ll show you before I send it.”'] },
    { title: 'Reaction', use: 'Talk about what upset people',
      place: 'You’re telling a coworker how people took the\nnew office rule.',
      ask: '“How did people take\nthe new office rule?”', you: '“It provoked a lot\nof complaints.”', reply: '“I’m not surprised. Nobody\nasked us first.”',
      naturalness: 'Sounds natural, if slightly formal.', neutral: '“It caused a lot of complaints.”\n(more neutral)', casual: '“People were really\nnot happy.” (more casual)',
      context: 'Your company announced that everyone has to be in the office four days a week. By lunchtime the team chat was full of complaints. A coworker who had the day off asks what happened.',
      part: 'Use “provoke” to say what the new rule caused.',
      more: ['“There’s a meeting about it on Friday.”', '“Do you think they’ll change it?”', '“Maybe. Even two managers are against it.”', '“Then I’ll come with a few questions.”'] },
  ],
  Mechanical: [
    { title: 'Interview', use: 'Say how you sounded when nervous',
      place: 'You’re telling a coworker about a job interview\nyou had yesterday.',
      ask: '“How did the interview\ngo yesterday?”', you: '“Not great. My answers\nsounded so mechanical.”', reply: '“Did you practice them\ntoo much?”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Not great. My answers didn’t sound natural.”\n(more neutral)', casual: '“Not great. I sounded\nlike a robot.” (more casual)',
      context: 'You had an interview for another team. You practiced your answers all weekend, but when you said them, they sounded like you were reading. Your coworker asks how it went.',
      part: 'Use “mechanical” to say your answers didn’t sound natural.',
      more: ['“Probably. I knew every line by heart.”', '“Next time, just remember the main points.”', '“And if I forget something?”', '“Then take a second. Nobody minds a pause.”'] },
    { title: 'Feedback', use: 'Give gentle, honest feedback',
      place: 'You’re giving a coworker feedback on a talk they\njust practiced.',
      ask: '“Be honest. How was\nmy presentation?”', you: '“Good, but the opening felt\na bit mechanical.”', reply: '“I was afraid of that. I’ve\nsaid it so many times.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Good, but the opening sounded rehearsed.”\n(more neutral)', casual: '“Good, but you sounded kind\nof robotic at the start.” (more casual)',
      context: 'Your coworker is presenting to a big customer tomorrow and just practiced in front of you. The talk was clear, but the first minute sounded memorized. They want your honest opinion.',
      part: 'Use “mechanical” to say the opening needs more life.',
      more: ['“Try starting with the story about your first customer.”', '“The one with the broken printer?”', '“Yes! You always smile when you tell it.”', '“Okay, let me try it that way.”'] },
    { title: 'Routine', use: 'Describe work you do without thinking',
      place: 'You’re telling a coworker why you’d like to try\nsomething new.',
      ask: '“Are you still enjoying\nthe work?”', you: '“Honestly, it’s become\nkind of mechanical.”', reply: '“I get that. You’ve done it\nfor three years.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Honestly, it’s become repetitive.”\n(more neutral)', casual: '“Honestly, I’m just\non autopilot.” (more casual)',
      context: 'You’ve made the same weekly report for three years. You’re good at it, but you don’t have to think anymore. You’re having coffee with a coworker you trust.',
      part: 'Use “mechanical” to say the work no longer makes you think.',
      more: ['“I can finish the weekly report half asleep.”', '“Have you told anyone you want a change?”', '“Not yet. I don’t know how to bring it up.”', '“Start with what you’d like to learn.”'] },
  ],
  Rudimentary: [
    { title: 'Language', use: 'Be honest about your level',
      place: 'A coworker asks you to help on a call with\na French customer.',
      ask: '“You speak French, right?\nCan you join a call?”', you: '“I can, but my French is\npretty rudimentary.”', reply: '“That’s okay. They speak\nsome English too.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“I can, but my French is very basic.”\n(more neutral)', casual: '“I can, but my French\nisn’t great.” (more casual)',
      context: 'You took French for a year, a long time ago. A coworker has a call with a customer in Paris this afternoon and hopes you can help. You’re happy to, but don’t want to promise too much.',
      part: 'Use “rudimentary” to say you only know the basics.',
      more: ['“I’ll say hello, and then you take over.”', '“Perfect. That already helps a lot.”', '“What time is the call?”', '“At three. I’ll send you the link.”'] },
    { title: 'Early version', use: 'Show something that isn’t finished',
      place: 'You’re about to show a coworker an app you’ve been\nbuilding.',
      ask: '“Can I see the app\nyou’re building?”', you: '“Sure, but it’s still\npretty rudimentary.”', reply: '“That’s fine. I just want\nto get the idea.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Sure, but it’s still very simple.”\n(more neutral)', casual: '“Sure, but it’s still\npretty rough.” (more casual)',
      context: 'You’ve been building a small app in your free time. Only one part of it works so far. A coworker heard about it and wants to take a look.',
      part: 'Use “rudimentary” to say it’s still at an early stage.',
      more: ['“Right now, all you can do is save a word.”', '“And what comes next?”', '“Reviewing them. I still need ideas for that.”', '“Let me try it. I’ll tell you what I think.”'] },
    { title: 'Skills', use: 'Say how much you know',
      place: 'You’re telling a coworker how much you know about\nspreadsheets.',
      ask: '“Are you good with\nspreadsheets?”', you: '“Not really. My skills are\npretty rudimentary.”', reply: '“No problem. I can show\nyou a few things.”',
      naturalness: 'Sounds natural in this situation.', neutral: '“Not really. I only know the basics.”\n(more neutral)', casual: '“Not really. I can add up a\ncolumn, that’s it.” (more casual)',
      context: 'You have to present the budget on Thursday, and all the numbers are in a big spreadsheet. You can add up a column, but not much more. A coworker sees you struggling.',
      part: 'Use “rudimentary” to say you only know the basics.',
      more: ['“Could we do it before Thursday?”', '“Sure. What’s happening on Thursday?”', '“I have to present the budget numbers.”', '“Then let’s sit down tomorrow morning.”'] },
  ],
};
const { context: _c, part: _p, more: _m, ...IN_FILE } = SCENES[DESIGN_WORD][0]; // the texts the frames are drawn with
const scene = () => SCENES[WORDS[picked.word]][picked.scene];

// ---------- the picked word and scene, in the frames ----------
const say = (n: FNode, from: string, to: string): FNode => from === to ? n : map(n, x => x.t === 'TEXT' && x.c === from ? { ...x, c: to } : x);
/** a scene chip of the file, with the picked word's scene written on it */
const chip = (i: number): FNode => {
  const file = SCENES[DESIGN_WORD][i], mine = SCENES[WORDS[picked.word]][i];
  return say(say(find(SCREENS['chooseScene-1'], named(CHIPS[i]))!, file.title, mine.title), file.use, mine.use);
};


// ---------- the picked scene's page (chooseScene-3) ----------
/** The file's page with the picked scene written on it (its hidden left-overs of the practice set-up are left out). */
function scenePage(f: FNode): FNode {
  const { title, use, context, part } = scene();
  const shown = (n: FNode): FNode => n.k ? { ...n, k: n.k.filter(c => !c.hid).map(shown) } : n;
  const values = [context, part];
  return { ...f, k: f.k!.map(c => c.n !== 'chatLog' ? c : map(shown(c), n => n.n === 'Helper' ? { ...n, c: `${use}.` }
    : n.n === 'Question' ? { ...n, c: title } : n.n === 'Value' ? { ...n, c: values.shift()! } : n)) };
}

// ---------- "Setting the scene" ----------
// The file's bar stands still. It fills like "Preparing a scene" does in the branching dialogue (asked for by the
// designer): the same slider, from its empty to its full state, in the same time.
{
  const pop = 'modal@4105:13620', full = 'modal@4105:13620-full';
  const bar = (from: string) => SCREENS[from].k!.find(c => c.n === 'slider')!;
  const withBar = (from: string): FNode => ({ ...SCREENS[pop], k: SCREENS[pop].k!.map(c => c.n === 'slider' ? { ...bar(from), x: c.x, y: c.y } : c) });
  const [, , , dest, t] = SCREENS[pop].rx!.find(x => x[0] === 'AFTER_TIMEOUT')!;
  const gauge = SCREENS['modal@8411:10909'].rx!.find(x => x[2] === 'SWAP')!;
  const [empty, filled] = [withBar('modal@8411:10909'), withBar('modal@4104:13532')];
  SCREENS[pop] = { ...empty, rx: [[gauge[0], gauge[1], 'SWAP', full, gauge[4]]] };
  SCREENS[full] = { ...filled, rx: [['AFTER_TIMEOUT', 0.3, 'NAVIGATE', dest, t]] };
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

// The pace of the branching dialogue's conversation (asked for by the designer): what was said rests a moment, then the
// earlier lines move up softly while the next card rises in (the rising itself: chat.ts).
const PACE: Transition = ['SMART_ANIMATE', 0.55, 'CUSTOM_CUBIC_BEZIER', null, false, null, [0.3, 0.1, 0.25, 1]];
for (const name of Object.keys(SCREENS)) if (/^wordPractice-/.test(name))
  SCREENS[name].rx = SCREENS[name].rx?.map(x => x[0] === 'AFTER_TIMEOUT' ? [x[0], Math.max(0.7, x[1]), x[2], x[3], PACE] : x);
// the first "Thinking..." alone has 6 px corners in the file; every other card has 24
SCREENS['wordPractice-3'] = map(SCREENS['wordPractice-3'], n => n.n === 'you' && n.r === 6 ? { ...n, r: 24 } : n);

export function practicePatch(frame: string, f: FNode): FNode {
  // cards 2 … 5 still have the button's placeholder word
  if (cardOf(frame) >= 0) return map(f, n => n.n === 'action' ? say(n, 'Label', 'Use it') : n);
  if (frame === 'chooseScene-3') return scenePage(f);
  if (/^chooseScene-/.test(frame)) return { ...map(f, n => {
    const i = CHIPS.indexOf(n.n || '');
    if (i < 0) return n;
    // each chip as the file has it, chosen or not
    const base = chip(i);
    if (frame === 'chooseScene-1' || i !== picked.scene) return base;
    return { ...resolveInstance(base, { ...base.props, state: 'action' }), rx: opening ? [] : base.rx };
  }), rx: frame === 'chooseScene-2' && opening ? [['AFTER_TIMEOUT', 0.25, 'NAVIGATE', 'chooseScene-3', FADE]] : f.rx };
  if (/^wordPractice-|^wordFeedback$/.test(frame)) {
    const word = WORDS[picked.word], mine = scene();
    if (/-talk\d/.test(frame) || frame === 'wordPractice-6') f = map(f, x => {
      const m = x.t === 'TEXT' && /^\{more (\d+)\}$/.exec(x.c || '');
      return m ? { ...x, c: twoLines(mine.more[+m[1]]) } : x;
    });
    return say((Object.keys(IN_FILE) as (keyof typeof IN_FILE)[]).reduce((n, k) => say(n, IN_FILE[k], mine[k]), f), DESIGN_WORD, word);
  }
  // a word saved in this visit: its list is the one it was opened from, with the progress on its card
  if (/^library-/.test(frame) && picked.word >= DUE) {
    let count = 0;
    f = map(f, n => {
      if (n.n !== 'column' || !n.k?.[1]) return n;
      const col = savedCards(n, term => n.k![term === WORDS[picked.word] ? 0 : 1]);
      count = col.k!.length;
      return col;
    });
    return map(f, n => n.t === 'TEXT' && n.c === 'Books (4)' ? { ...n, c: `Books (${count})` } : n);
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

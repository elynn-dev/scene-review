// The phone stage, the Figma flow starting points, and the home screens (Figma frames over the galaxy).
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { animate } from 'motion';
import { Flow } from './proto/Flow';
import { setStageScale } from './proto/smart';
import { Galaxy, repaintGalaxy, type GalaxyState } from './galaxy/Galaxy';
import { SCREENS, type FNode, type Reaction } from './figma/data';
import { homeDragTo, homeLink, navLink, navRoute, reportLink, reportPatch, tabLink } from './screens/home';
import { branchLink, branchPatch, branchRoute } from './screens/branch';
import { chatLink, chatMotion, chatPatch } from './screens/chat';
import { lit, saveLink, savePatch, saveRoute } from './screens/save';
import { practiceLink, practicePatch, practiceRoute } from './screens/use';
import { rememberList, wordsLink, wordsPatch, wordsRoute } from './screens/words';

// ?frame=review-4 starts there (for checking a frame directly)
const startFrame = (() => { const f = new URLSearchParams(location.search).get('frame'); return f && SCREENS[f] ? f : 'lockScreen'; })();

// the Figma file's flow starting points (page Hi-fi). "Review saved words", "Review later" and "Use saved words"
// are one flow here: TODAY's Review and its words open the word cards, and every card's "Use it" goes on to practise.
const FLOWS: { name: string; frame: string; built: boolean; note?: string }[] = [
  { name: 'Review saved words · Use saved words', frame: 'lockScreen', built: true, note: 'from the lock screen notification' },
  { name: 'Save the word “provoke”', frame: 'savingWord-1', built: true, note: 'or tap the arrow under “Bring something in”' },
  { name: 'Practice Branching dialogue', frame: 'practiceHome', built: true, note: 'or tap Practice (the middle icon) on any home' },
];

// the galaxy home's frames (the others cover it). The practice home and the save-word homes are the same sky, drawn in
// Figma from its flat layers ("background"): they show the live one, like the other homes.
const flatSky = (frame: string) => /^(practiceHome|savingWord-(1|12|13|14|15))$/.test(frame);
const isHome = (frame: string) => flatSky(frame) || !!SCREENS[frame]?.k?.some(c => c.n === 'zoomInOut');
const liveSky = (frame: string, f: FNode): FNode => flatSky(frame) ? { ...f, k: f.k!.filter(c => c.n !== 'background') } : f;
const links = (frame: string, layer: string, comp?: string) => wordsLink(frame, layer) || homeLink(frame, layer) || reportLink(frame, layer) || tabLink(frame, layer) || saveLink(frame, layer) || practiceLink(frame, layer) || branchLink(frame, layer) || chatLink(frame, layer, branchLink(frame, 'close')) || navLink(frame, layer, comp);
const always = (frame: string, layer: string) => /^chatSetup-/.test(frame) && (layer === 'back' || layer === 'close');
const patch = (frame: string, f: FNode) => rememberList(frame, wordsPatch(frame, reportPatch(frame, savePatch(frame, chatPatch(frame, branchPatch(frame, practicePatch(frame, liveSky(frame, f))))))));
const route = (frame: string, layer: string, r: Reaction) => navRoute(frame, layer, branchRoute(frame, practiceRoute(frame, layer, saveRoute(frame, layer, wordsRoute(frame, layer, r)))));

function useStageScale() {
  const [s, setS] = useState(1);
  useLayoutEffect(() => {
    const fit = () => {
      const k = Math.min(1, (innerHeight - 24) / 852, (innerWidth - 24) / 393);
      const small = innerWidth < 560;
      const v = small ? Math.min(innerWidth / 393, innerHeight / 852) : k;
      setS(v); setStageScale(v);
    };
    fit(); addEventListener('resize', fit); return () => removeEventListener('resize', fit);
  }, []);
  return s;
}

export function App() {
  const scale = useStageScale();
  const [flow, setFlow] = useState({ frame: startFrame, run: 0 });
  const [open, setOpen] = useState(false);

  // the sky's light for a saved word takes the time of the frames' own transitions (savingWord-12 → 13 → 14)
  const sky = useRef<GalaxyState>({ flare: 0, today: 0 });
  const onFrame = useCallback((frame: string) => {
    const to = lit(frame) ? 1 : 0;
    if (sky.current.flare !== to) animate(sky.current.flare, to, { duration: to ? 0.3 : 0.5, ease: 'easeOut', onUpdate: v => { sky.current.flare = v; } });
  }, []);

  const underlay = useCallback((frame: string, root: () => HTMLElement | null) => frame === 'lockScreen' ? null : (
    <Galaxy state={sky} shown={isHome(frame)} zoomEl={() => root()?.querySelector(':scope > [data-layer="zoomInOut"]') as HTMLElement | null} />
  ), []);

  return (
    <>
      <div className="stage framed" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <Flow key={flow.frame + flow.run} start={flow.frame} underlay={underlay} dragTo={homeDragTo} extraLink={links} always={always} patch={patch} route={route} beforeCopy={repaintGalaxy} onShown={chatMotion} onFrame={onFrame} />
      </div>
      <div className="flows">
        <button onClick={() => setOpen(o => !o)}>Flows</button>
        {open && (
          <ul>
            {FLOWS.map(f => (
              <li key={f.name}>
                <button disabled={!f.built} onClick={() => { setFlow(p => ({ frame: f.frame, run: p.run + 1 })); setOpen(false); }}>
                  {f.name}<small>{f.built ? f.note : 'not built yet'}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}


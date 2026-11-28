// The phone stage, the Figma flow starting points, and the home screens (Figma frames over the galaxy).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Flow } from './proto/Flow';
import { setStageScale } from './proto/smart';
import { Galaxy } from './galaxy/Galaxy';
import { SCREENS } from './figma/data';
import { homeDragTo, homeLink } from './screens/home';

// ?frame=review-4 starts there (for checking a frame directly)
const startFrame = (() => { const f = new URLSearchParams(location.search).get('frame'); return f && SCREENS[f] ? f : 'lockScreen'; })();

// the Figma file's flow starting points (page Hi-fi). "Review saved words", "Review later" and "Use saved words"
// are one flow here: the galaxy home, where the review panel lives (Use saved words: next to build).
const FLOWS: { name: string; frame: string; built: boolean; note?: string }[] = [
  { name: 'Review saved words · Review later', frame: 'lockScreen', built: true, note: 'from the lock screen notification' },
  { name: 'Home (review waiting)', frame: 'review-4', built: true, note: 'drag down or tap the sparkle' },
  { name: 'Use saved words', frame: 'wordDetail-1', built: false },
  { name: "Save the word 'provoke'", frame: 'savingWord-1', built: false },
  { name: 'Onboarding', frame: 'Onboarding-1', built: false },
  { name: 'Practice Branching dialogue', frame: 'practiceHome', built: false },
];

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
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef(0);
  const onMissing = useCallback((dest: string) => {
    setToast(`“${dest}” isn't built in the React version yet.`);
    clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const underlay = useCallback((frame: string, root: () => HTMLElement | null) => frame === 'lockScreen' ? null : (
    <Galaxy zoomEl={() => root()?.querySelector(':scope > [data-layer="zoomInOut"]') as HTMLElement | null} />
  ), []);

  return (
    <>
      <div className="stage framed" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <Flow key={flow.frame + flow.run} start={flow.frame} underlay={underlay} onMissing={onMissing} dragTo={homeDragTo} extraLink={homeLink} />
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
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}


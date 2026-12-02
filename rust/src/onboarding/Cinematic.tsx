import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Lock, Shield } from 'lucide-react';
import { Painting, grainDataUrl } from './pastel';
import { introStrokes } from './scene';
import { playChime, playHit, playRelease, playSwell, primeAudio } from './sound';
import { prefersReducedMotion } from '../shared/motion';
import { SiteIcon } from '../components/SiteIcon';
import './intro.css';

/**
 * The opening: Serica assembles itself in front of you, as real interface.
 *
 * 1. The name rises letter by letter, then flies off as a browser window
 *    opens in its place.
 * 2. Tabs slide into the sidebar and the address bar types itself.
 * 3. The camera turns the window as it moves through three spaces, each with
 *    its own colour and its own tabs.
 * 4. Trackers stream in from every side and break on the shield while a
 *    counter climbs.
 * 5. A lock: what you do stays on this device.
 * 6. Everything but the address bar falls away, and the address bar lands
 *    on the name field. Setup begins.
 *
 * Drawn in the DOM (sharp at any size), moved with transform and opacity on
 * one clock. Any key, a click, or "Skip intro" jumps to the hand-off. Behind
 * setup, a finished oil pastel painting rests as a soft backdrop.
 */
export interface IntroProps {
  /** The element the address bar lands on (the name field's underline). */
  target: React.RefObject<HTMLElement>;
  onMorph: () => void;
  onDone: () => void;
  playing: boolean;
}

/** Scene start times, in seconds. */
const SCENES = [0, 3.0, 5.6, 8.6, 11.6, 14.2] as const;
const HANDOFF = 15.6;
const END = 16.9;

const TABS: Record<number, { url: string; title: string }[]> = {
  0: [
    { url: 'https://github.com', title: 'Pull requests' },
    { url: 'https://www.figma.com', title: 'Homepage, draft 3' },
    { url: 'https://linear.app', title: 'Sprint board' },
    { url: 'https://mail.google.com', title: 'Inbox' },
    { url: 'https://www.notion.so', title: 'Quarter plan' },
  ],
  1: [
    { url: 'https://en.wikipedia.org', title: 'Photosynthesis' },
    { url: 'https://www.khanacademy.org', title: 'Calculus, unit 4' },
    { url: 'https://docs.google.com', title: 'Essay draft' },
    { url: 'https://scholar.google.com', title: 'Sources' },
  ],
  2: [
    { url: 'https://www.youtube.com', title: 'Live at the Barbican' },
    { url: 'https://open.spotify.com', title: 'Sunday mix' },
    { url: 'https://www.airbnb.com', title: 'Lisbon, 3 nights' },
    { url: 'https://www.nytimes.com', title: 'Cooking: one-pan' },
  ],
};
const SPACE_NAMES = ['Work', 'Study', 'Home'];
const URLS = ['github.com/serica', 'en.wikipedia.org/wiki/Photosynthesis', 'youtube.com/watch'];

const CAPTIONS: { t0: number; t1: number; title: string; line: string }[] = [
  { t0: 1.0, t1: 2.9, title: '', line: 'The calm browser' },
  { t0: 3.4, t1: 5.5, title: 'Everything in one window', line: 'Tabs down the side, or across the top' },
  { t0: 6.0, t1: 8.5, title: 'Spaces', line: 'Work, study and home, each with its own tabs' },
  { t0: 9.0, t1: 11.5, title: 'Serica Shields', line: 'Ads and trackers stopped before they load' },
  { t0: 12.0, t1: 14.1, title: 'Yours alone', line: 'History and passwords stay on this device' },
];

/** Where each tracker starts, relative to the shield, and when it leaves. */
const TRACKERS = Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * Math.PI * 2 + (i % 3) * 0.37;
  const r = 300 + (i % 5) * 50;
  return { x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r * 0.6), delay: ((i * 7) % 28) * 0.075 };
});

export const Cinematic: React.FC<IntroProps> = ({ target, onMorph, onDone, playing }) => {
  const [scene, setScene] = useState(-1);
  const [caption, setCaption] = useState(-1);
  const [typed, setTyped] = useState('');
  const [space, setSpace] = useState(0);
  const [handoff, setHandoff] = useState(false);
  const startRef = useRef(0);
  const fired = useRef({ scenes: new Set<number>(), handoff: false, morph: false, done: false });
  const countRef = useRef<HTMLSpanElement>(null);
  const urlRef = useRef<HTMLDivElement>(null);
  const cbs = useRef({ onMorph, onDone });
  cbs.current = { onMorph, onDone };

  // Behind setup: a finished oil pastel painting, blurred into a backdrop.
  const backdropRef = useRef<HTMLCanvasElement>(null);
  const [grain] = useState(grainDataUrl);
  useLayoutEffect(() => {
    const c = backdropRef.current;
    if (!c) return;
    const p = new Painting(c, introStrokes());
    p.finish();
    const onResize = () => {
      p.resize();
      p.finish();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (prefersReducedMotion()) {
      fired.current = { scenes: new Set(), handoff: true, morph: true, done: true };
      setHandoff(true);
      cbs.current.onMorph();
      cbs.current.onDone();
      return;
    }
    primeAudio();
    startRef.current = performance.now();
    playHit();
    playSwell();
    let raf = 0;
    const frame = (now: number) => {
      const t = (now - startRef.current) / 1000;
      const f = fired.current;
      let s = -1;
      SCENES.forEach((t0, i) => t >= t0 && (s = i));
      setScene((cur) => (cur === s ? cur : s));
      const k = CAPTIONS.findIndex((c) => t >= c.t0 && t < c.t1);
      setCaption((cur) => (cur === k ? cur : k));
      SCENES.forEach((t0, i) => {
        if (i > 0 && t >= t0 && !f.scenes.has(i)) {
          f.scenes.add(i);
          playChime(i - 1);
        }
      });
      // Spaces: Work, then Study, then Home, then back to Work.
      const sp = t < 6.3 ? 0 : t < 7.3 ? 1 : t < 8.3 ? 2 : 0;
      setSpace((cur) => (cur === sp ? cur : sp));
      // The address bar types itself whenever a new page opens.
      const typeFrom = sp === 0 && t < 6.3 ? 3.5 : sp === 0 ? 8.3 : sp === 1 ? 6.3 : 7.3;
      const word = URLS[sp];
      const n = Math.max(0, Math.min(word.length, Math.floor((t - typeFrom) / 0.035)));
      const next = word.slice(0, n);
      setTyped((cur) => (cur === next ? cur : next));
      // The counter climbs while the shield works.
      if (countRef.current) {
        const p = Math.max(0, Math.min(1, (t - 8.9) / 2.4));
        countRef.current.textContent = Math.round((1 - Math.pow(1 - p, 3)) * 1284).toLocaleString();
      }
      if (t >= HANDOFF && !f.handoff) {
        f.handoff = true;
        setHandoff(true);
        playRelease();
      }
      if (t >= HANDOFF + 0.3 && !f.morph) {
        f.morph = true;
        cbs.current.onMorph();
      }
      if (t >= END && !f.done) {
        f.done = true;
        cbs.current.onDone();
      }
      if (t < END + 0.5) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // The last beat: the address bar glides to the middle of the screen. The
  // offset is worked out from layout (offsets ignore the camera's transform).
  const centre = useRef({ x: 0, y: 0 });
  useLayoutEffect(() => {
    if (scene < 5) return;
    const bar = urlRef.current;
    const main = bar?.closest('.iv-main') as HTMLElement | null;
    const win = bar?.closest('.iv-window') as HTMLElement | null;
    if (!bar || !main || !win || centre.current.x || centre.current.y) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = (vw - win.offsetWidth) / 2;
    const top = (vh * 0.85 - win.offsetHeight) / 2;
    const x = left + main.offsetLeft + bar.offsetLeft + bar.offsetWidth / 2;
    const y = top + main.offsetTop + bar.offsetTop + bar.offsetHeight / 2;
    centre.current = { x: Math.round(vw / 2 - x), y: Math.round(vh * 0.44 - y) };
    bar.style.setProperty('--cx', `${centre.current.x}px`);
    bar.style.setProperty('--cy', `${centre.current.y}px`);
  }, [scene]);

  // The hand-off: the address bar lands on the name field's line.
  useLayoutEffect(() => {
    if (!handoff) return;
    const bar = urlRef.current;
    const goal = target.current;
    if (!bar || !goal) return;
    const b = goal.getBoundingClientRect();
    if (!b.width || !bar.offsetWidth) return;
    // Its resting place, without the last beat's move and scale.
    const a = bar.getBoundingClientRect();
    const cx = a.left + a.width / 2 - centre.current.x;
    const cy = a.top + a.height / 2 - centre.current.y;
    bar.style.setProperty('--hx', `${Math.round(b.left + b.width / 2 - cx)}px`);
    bar.style.setProperty('--hy', `${Math.round(b.top + b.height / 2 - cy)}px`);
    bar.style.setProperty('--hs', `${(b.width / bar.offsetWidth).toFixed(3)}`);
  }, [handoff, target]);

  // Skip: straight to the last beat, so the hand-off still plays.
  const skip = () => {
    const f = fired.current;
    if (f.handoff) return;
    startRef.current = performance.now() - (SCENES[5] + 0.2) * 1000;
    SCENES.forEach((_, i) => f.scenes.add(i));
  };
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (fired.current.handoff) return;
      e.preventDefault();
      skip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const cap = caption >= 0 ? CAPTIONS[caption] : null;
  const tabs = TABS[space];

  return (
    <>
      <div className={`ob-backdrop${handoff || !playing ? ' on' : ''}`} aria-hidden="true">
        <canvas ref={backdropRef} className="ob-backdrop-paint" />
        <div className="ob-grain on" style={{ '--ob-grain-url': `url(${grain})` } as React.CSSProperties} />
        <div className="ob-paint-veil on" />
      </div>
      {playing && (
        <div className={`iv${handoff ? ' handoff' : ''}`} data-scene={scene} data-space={space} onPointerDown={() => !fired.current.handoff && skip()}>
          <div className="iv-glow" aria-hidden="true" />

          <h1 className="iv-hero" aria-label="Serica">
            {'Serica'.split('').map((l, i) => (
              <span key={i} style={{ animationDelay: `${120 + i * 60}ms` }} aria-hidden="true">
                {l}
              </span>
            ))}
          </h1>

          <div className="iv-stage" aria-hidden="true">
            <div className="iv-window">
              <div className="iv-side">
                <div className="iv-side-head">
                  <span className="iv-space-name" key={space}>
                    {SPACE_NAMES[space]}
                  </span>
                </div>
                <div className="iv-tabs" key={space}>
                  {tabs.map((tab, i) => (
                    <div key={tab.url} className={`iv-tab${i === 0 ? ' on' : ''}`} style={{ '--i': i } as React.CSSProperties}>
                      <SiteIcon url={tab.url} name={tab.title} size={14} />
                      <span>{tab.title}</span>
                    </div>
                  ))}
                </div>
                <div className="iv-dots">
                  {SPACE_NAMES.map((s, i) => (
                    <i key={s} className={i === space ? 'on' : ''} />
                  ))}
                </div>
              </div>
              <div className="iv-main">
                <div className="iv-toolbar">
                  <div className="iv-url" ref={urlRef}>
                    <Lock size={11} strokeWidth={2.2} />
                    <span className="iv-typed">{typed}</span>
                    <span className="iv-caret" />
                  </div>
                </div>
                <div className="iv-page" key={space}>
                  <b />
                  <i />
                  <i />
                  <i className="short" />
                  <div className="iv-cards">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
                <div className="iv-shield">
                  <div className="iv-shield-mark">
                    <span className="iv-shield-ring" />
                    <Shield size={34} strokeWidth={1.5} />
                  </div>
                  <div className="iv-count">
                    <span ref={countRef} className="tnum">
                      0
                    </span>{' '}
                    trackers blocked
                  </div>
                  {scene === 3 &&
                    TRACKERS.map((d, i) => (
                      <i key={i} className="iv-tracker" style={{ '--tx': `${d.x}px`, '--ty': `${d.y}px`, animationDelay: `${0.3 + d.delay}s` } as React.CSSProperties} />
                    ))}
                </div>
                <div className="iv-private">
                  <span className="iv-lock">
                    <Lock size={26} strokeWidth={1.6} />
                  </span>
                  <span className="iv-private-line">On this device only</span>
                </div>
              </div>
            </div>
          </div>

          <div className="iv-caption" aria-live="polite">
            {cap && (
              <div key={caption} className="iv-cap" style={{ animationDuration: `${cap.t1 - cap.t0}s` }}>
                {cap.title && (
                  <p className="iv-cap-title">
                    {cap.title.split(' ').map((w, k) => (
                      <span key={k} style={{ animationDelay: `${k * 60}ms` }}>
                        {w}{' '}
                      </span>
                    ))}
                  </p>
                )}
                <p className="iv-cap-line">{cap.line}</p>
              </div>
            )}
          </div>

          <div className="iv-grain" style={{ backgroundImage: `url(${grain})` }} aria-hidden="true" />

          <div className="iv-foot">
            <ol className="ob-intro-dots" aria-label="Introduction">
              {CAPTIONS.map((_, i) => (
                <li key={i} className={i === caption ? 'on' : i < caption || scene >= 5 ? 'done' : ''} />
              ))}
            </ol>
            <button
              type="button"
              className="ob-intro-skip"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                skip();
              }}
            >
              Skip intro
            </button>
          </div>
        </div>
      )}
    </>
  );
};

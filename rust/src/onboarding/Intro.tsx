import React, { useEffect, useRef, useState } from 'react';
import { Stars, Thread, paintThread, stillMotion, useDesignFit, useFitLine } from '../components/Silk';
import { DESIGN_H, DESIGN_W, SILK_FRAME, loopThread, noteAt, threadDistance, toPath, underlineThread, type Pt, type WordBox } from '../shared/silk';
import { chord, pluck } from './sound';
import './intro.css';

/**
 * The welcome and the final greeting: a line of text whose last word is tied
 * by a silk thread. `loop` (welcome) has the button; `underline` (the
 * greeting) signs the name with a pen stroke instead. The thread leans toward
 * the pointer and sounds a note when it is crossed.
 */
export const Intro: React.FC<{
  lead: string;
  word: string;
  variant: 'loop' | 'underline';
  /** The button (or Enter) was pressed and the thread has closed into its knot. */
  onDone?: () => void;
  /** The thread has finished drawing. */
  onDrawn?: () => void;
}> = ({ lead, word, variant, onDone, onDrawn }) => {
  const [still] = useState(stillMotion);
  const [leaving, setLeaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const threadRef = useRef<SVGSVGElement>(null);
  const { k, pad } = useDesignFit(rootRef);
  const size = useFitLine(titleRef, 66, 1120, word);
  const padRef = useRef(pad);
  padRef.current = pad;
  const goTarget = useRef(0);
  const greeted = useRef(false);
  const done = useRef({ onDone, onDrawn });
  done.current = { onDone, onDrawn };

  useEffect(() => {
    const root = rootRef.current!;
    const svg = threadRef.current!;
    const box: WordBox = { x: 640, y: 326, w: 118, h: 66 };
    const s = { t: 0, cx: 640, cy: -999, inf: 0 };
    const pointer = { x: 640, y: -999, inside: false, touching: false };
    let go = 0;
    let frame = 0;
    let raf = 0;

    // offset* are layout values: the word's own entrance (a transform) doesn't move the loop.
    const measure = () => {
      const w = wordRef.current;
      if (!w?.offsetWidth) return;
      box.w = w.offsetWidth;
      box.h = w.offsetHeight;
      box.x = w.offsetLeft + box.w / 2;
      box.y = 292 + w.offsetTop + box.h / 2;
    };
    const lines = (): Pt[][] => (variant === 'underline' ? underlineThread(s, box, padRef.current) : loopThread(s, box, go, padRef.current));
    const paint = () => {
      const ls = lines();
      paintThread(svg, ls.map(toPath), (s.t * 90) % 2560);
      return ls;
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - s.t * 1000 < SILK_FRAME) return;
      s.t = now / 1000;
      s.cx += (pointer.x - s.cx) * 0.12;
      s.cy += (pointer.y - s.cy) * 0.12;
      s.inf += ((pointer.inside ? 1 : 0) - s.inf) * 0.08;
      go += (goTarget.current - go) * 0.06;
      if (frame++ % 45 === 0) measure();
      const ls = paint();
      if (goTarget.current && stageRef.current) stageRef.current.style.setProperty('--fade', String(1 - Math.min(1, go * 1.4)));
      if (!pointer.inside) return;
      const d = threadDistance(ls, pointer.x, pointer.y);
      if (d < 16 && !pointer.touching) {
        pointer.touching = true;
        pluck(noteAt(pointer.x));
      } else if (d > 30) pointer.touching = false;
    };
    const onMove = (e: PointerEvent) => {
      const r = stageRef.current!.getBoundingClientRect();
      pointer.x = ((e.clientX - r.left) * DESIGN_W) / r.width;
      pointer.y = ((e.clientY - r.top) * DESIGN_H) / r.height;
      pointer.inside = true;
    };
    const onLeave = () => {
      pointer.inside = false;
    };
    const onDown = (e: PointerEvent) => {
      if (greeted.current || (e.target as HTMLElement).closest('button')) return;
      greeted.current = true;
      pluck(261.63, 0.13);
      pluck(392, 0.1, 0.09);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (!still && !document.hidden) raf = requestAnimationFrame(tick);
    };

    measure();
    paint();
    void document.fonts.ready.then(() => {
      measure();
      paint();
    });
    run();
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerdown', onDown);
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerdown', onDown);
      document.removeEventListener('visibilitychange', run);
    };
    // Redrawn for a new size too: reduced motion has no frames to catch up in.
  }, [variant, still, word, size, pad]);

  // The greeting is read once its line is drawn (or, without motion, after a moment).
  useEffect(() => {
    if (variant !== 'underline') return;
    const path = threadRef.current?.querySelector('.silk-draw');
    const drawn = () => done.current.onDrawn?.();
    if (still) {
      const t = window.setTimeout(drawn, 1500);
      return () => window.clearTimeout(t);
    }
    path?.addEventListener('animationend', drawn);
    return () => path?.removeEventListener('animationend', drawn);
  }, [variant, still]);

  const begin = () => {
    if (leaving) return;
    setLeaving(true);
    greeted.current = true;
    chord([261.63, 311.13, 392, 523.25]);
    goTarget.current = 1;
    window.setTimeout(() => done.current.onDone?.(), still ? 0 : 900);
  };

  // Enter and Space begin at once, before the button has faded in.
  useEffect(() => {
    if (variant !== 'loop') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return;
      e.preventDefault();
      begin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div
      ref={rootRef}
      className={`silk intro${still ? ' is-still' : ''}`}
      data-silk="night"
      data-sheen={variant === 'underline' ? 'silver' : undefined}
      style={{ '--silk-k': k } as React.CSSProperties}
    >
      <Stars />
      <div ref={stageRef} className="silk-stage">
        <h1 ref={titleRef} className="intro-title" style={{ fontSize: size }}>
          {lead.split(' ').map((w, i) => (
            <React.Fragment key={w}>
              <span className="silk-word" style={{ animationDelay: `${0.25 + i * 0.15}s` }}>
                {w}
              </span>{' '}
            </React.Fragment>
          ))}
          <span ref={wordRef} className="silk-word silk-italic intro-you">
            {word}
          </span>
        </h1>
        <Thread ref={threadRef} id="intro" strands={variant === 'loop' ? 2 : 1} glow={0.45} glowY={[160, 660]} />
        {variant === 'loop' && (
          <div className="intro-foot">
            <button type="button" className="intro-go" aria-label="Get started" onClick={begin}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

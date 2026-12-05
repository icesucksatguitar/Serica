import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { prefersReducedMotion } from '../shared/motion';
import './intro.css';

const LINES = ['A quieter window to the web'];
/** Per letter: 35ms apart, the first at 0.8s (as Zen's welcome). */
const START = 0.8;
const STAGGER = 0.035;
const EXIT_STAGGER = 0.012;

/**
 * The opening: on a flat warm ground (#FEF2EB) the line rises in letter by
 * letter with a little spring, then a black button with an arrow fades up
 * and waits. Pressing it (or Enter) lifts the letters away while the ground
 * cross-fades into setup's white page, in the same window, so nothing
 * flashes or jumps.
 */
export const Intro: React.FC<{ onDone: () => void; onLeave?: () => void; sound?: boolean }> = ({ onDone, onLeave }) => {
  const [leaving, setLeaving] = useState(false);
  const cb = useRef(onDone);
  cb.current = onDone;
  const leaveCb = useRef(onLeave);
  leaveCb.current = onLeave;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const chars = LINES.reduce((n, l) => n + l.replace(/ /g, '').length, 0);
  const total = chars + 1;
  const reduced = prefersReducedMotion();

  const go = () => {
    if (leaving) return;
    setLeaving(true);
    // The letters leave in 0.3s plus their stagger; setup fades in after.
    const out = reduced ? 150 : 300 + total * EXIT_STAGGER * 1000;
    window.setTimeout(() => leaveCb.current?.(), out);
    window.setTimeout(() => cb.current(), out + 450);
  };
  const goRef = useRef(go);
  goRef.current = go;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        goRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    const focus = window.setTimeout(() => buttonRef.current?.focus({ preventScroll: true }), (START + chars * STAGGER) * 1000);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(focus);
    };
  }, [chars]);

  let k = 0;
  return (
    <div className={`iv5${leaving ? ' leaving' : ''}`}>
      <div className="iv5-start">
        <h1 className="iv5-title" aria-label={LINES.join(' ')}>
          {LINES.map((line) => (
            <span key={line} className="iv5-line" aria-hidden="true">
              {[...line].map((ch, i) => {
                if (ch === ' ') return <span key={i} className="iv5-space"> </span>;
                const n = k++;
                return (
                  <span key={i} className="iv5-char" style={{ '--n': n } as React.CSSProperties}>
                    {ch}
                  </span>
                );
              })}
            </span>
          ))}
        </h1>
        <button
          ref={buttonRef}
          type="button"
          className="iv5-go"
          style={{ '--in': `${START + chars * STAGGER + 0.35}s` } as React.CSSProperties}
          aria-label="Get started"
          onClick={go}
        >
          <ArrowRight size={17} strokeWidth={2.2} color="#FFFFFF" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

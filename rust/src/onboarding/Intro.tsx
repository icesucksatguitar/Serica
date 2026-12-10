import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { prefersReducedMotion } from '../shared/motion';
import './intro.css';

/**
 * The light behind setup (Onboarding draws it under everything): it rises
 * from the bottom middle of a black window and fills it; `retract` pulls it
 * back down into the same point, leaving black. `dim` quiets it behind the
 * setup steps. Only transform and opacity animate.
 */
export const Glow: React.FC<{ retract?: boolean; dim?: boolean }> = ({ retract, dim }) => (
  <div className={`glow${retract ? ' retract' : ''}${dim ? ' dim' : ''}`} aria-hidden="true">
    <i className="glow-a" />
    <i className="glow-b" />
    <i className="glow-c" />
  </div>
);

/** When the line and the button arrive, after the light has risen. */
const TITLE_IN = 0.9;
const BUTTON_IN = 1.5;

/**
 * The opening: on the rising light, "Internet starts with you" and a black
 * button with a white arrow. The button (or Enter, or Space) fades them away
 * and setup comes in over the same light.
 */
export const Intro: React.FC<{ onDone: () => void; onLeave?: () => void; sound?: boolean }> = ({ onDone, onLeave }) => {
  const [leaving, setLeaving] = useState(false);
  const cb = useRef(onDone);
  cb.current = onDone;
  const leaveCb = useRef(onLeave);
  leaveCb.current = onLeave;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const reduced = prefersReducedMotion();

  const go = () => {
    if (leaving) return;
    setLeaving(true);
    const out = reduced ? 150 : 380;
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
    const focus = window.setTimeout(() => buttonRef.current?.focus({ preventScroll: true }), BUTTON_IN * 1000);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(focus);
    };
  }, []);

  return (
    <div className={`iv5${leaving ? ' leaving' : ''}`}>
      <div className="iv5-start">
        <h1 className="iv5-title" style={{ '--in': `${TITLE_IN}s` } as React.CSSProperties}>
          Internet starts with <em>you</em>
        </h1>
        <button
          ref={buttonRef}
          type="button"
          className="iv5-go"
          style={{ '--in': `${BUTTON_IN}s` } as React.CSSProperties}
          aria-label="Get started"
          onClick={go}
        >
          <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

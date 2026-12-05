// The holidays (1 December to 6 January, see src-tauri/src/festive.rs):
// the mark in a Santa hat, and a few hidden things to find (they ring
// bells). Sounds are synthesized (no audio files) and only
// ever play in answer to something the person did.
import { useEffect, useState } from 'react';

/** Same window as the backend: 1 December to 6 January, local time. */
export function inSeason(d = new Date()): boolean {
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}

let cached: boolean | null = null;
const listeners = new Set<(on: boolean) => void>();

/** Whether the festive look is on (in season and not turned off in Settings). */
export function useFestive(): boolean {
  const [on, setOn] = useState(cached ?? false);
  useEffect(() => {
    listeners.add(setOn);
    if (cached === null) {
      const ask = window.serica?.festiveState;
      void (ask ? ask() : Promise.resolve(inSeason()))
        .catch(() => false)
        .then((v) => {
          cached = Boolean(v);
          for (const l of listeners) l(cached);
        });
    }
    return () => {
      listeners.delete(setOn);
    };
  }, []);
  return on;
}

/** Settings › Festive changed. */
export function refreshFestive(): void {
  cached = null;
  void window.serica?.festiveApply?.();
  const ask = window.serica?.festiveState;
  void (ask ? ask() : Promise.resolve(inSeason()))
    .catch(() => false)
    .then((v) => {
      cached = Boolean(v);
      for (const l of listeners) l(cached);
    });
}

// ---------------------------------------------------------------- sound

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** One small bell: bright inharmonic partials, a fast strike, a short ring. */
function bell(c: AudioContext, out: AudioNode, at: number, freq: number, gain: number, ring = 0.5) {
  for (const [ratio, g, decay] of [
    [1, 1, ring],
    [2.42, 0.5, ring * 0.6],
    [4.1, 0.25, ring * 0.35],
    [6.3, 0.12, ring * 0.2],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq * ratio;
    const v = c.createGain();
    v.gain.setValueAtTime(0.0001, at);
    v.gain.exponentialRampToValueAtTime(gain * g, at + 0.004);
    v.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    o.connect(v).connect(out);
    o.start(at);
    o.stop(at + decay + 0.05);
  }
}

function bus(c: AudioContext, level = 0.5): GainNode {
  const g = c.createGain();
  g.gain.value = level;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14;
  g.connect(comp).connect(c.destination);
  return g;
}

/** The opening of "Jingle Bells" on a glockenspiel, over sleigh bells. */
export function playJingle(): void {
  const c = audio();
  if (!c) return;
  const out = bus(c, 0.4);
  const E5 = 659.25, G5 = 783.99, C5 = 523.25, D5 = 587.33;
  const beat = 0.21;
  // Jingle bells, jingle bells, jingle all the way
  const notes: [number, number][] = [
    [E5, 1], [E5, 1], [E5, 2],
    [E5, 1], [E5, 1], [E5, 2],
    [E5, 1], [G5, 1], [C5, 1.5], [D5, 0.5], [E5, 4],
  ];
  let at = c.currentTime + 0.05;
  for (const [f, len] of notes) {
    bell(c, out, at, f * 2, 0.16, 1.1);
    bell(c, out, at, f, 0.08, 0.9);
    at += len * beat;
  }
  // Sleigh bells on the beat underneath.
  const end = at;
  for (let t = c.currentTime + 0.05; t < end; t += beat) {
    for (let k = 0; k < 3; k++) bell(c, out, t + Math.random() * 0.03, 3000 + Math.random() * 1500, 0.025, 0.18);
  }
}

// ---------------------------------------------------------------- easter eggs

/** Words that ring bells on the new tab instead of searching. */
export const BELL_WORDS = /^(ho ho ho|jingle bells|merry christmas|santa)$/i;

/** ↑ ↑ ↓ ↓ ← → ← → B A, anywhere in the interface. */
export function onKonami(cb: () => void): () => void {
  const seq = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let i = 0;
  const onKey = (e: KeyboardEvent) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    i = k === seq[i] ? i + 1 : k === seq[0] ? 1 : 0;
    if (i === seq.length) {
      i = 0;
      cb();
    }
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

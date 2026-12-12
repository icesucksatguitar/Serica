// Sound for first launch, synthesized with Web Audio (no audio files).
// Everything runs through one soft limiter, so stacked notes never clip.

const MUTE_KEY = 'serica_setup_muted';

let ctx: AudioContext | null = null;
let out: DynamicsCompressorNode | null = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {
  // Storage unavailable: sound starts on.
}

/** Starts (or resumes) the audio clock. Call it from a click or key press: browsers block it before one. */
function wake(): void {
  if (muted) return;
  if (!ctx) {
    const C: typeof AudioContext | undefined = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!C) return;
    ctx = new C({ latencyHint: 'interactive' });
    out = ctx.createDynamicsCompressor();
    out.threshold.value = -10;
    out.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

/** Wakes the audio on every click or key press. Returns the cleanup. */
export function wakeOnInteraction(): () => void {
  window.addEventListener('pointerdown', wake, true);
  window.addEventListener('keydown', wake, true);
  return () => {
    window.removeEventListener('pointerdown', wake, true);
    window.removeEventListener('keydown', wake, true);
  };
}

/** A plucked string: a triangle and its octave, the brightness falling away. Silent before the first gesture. */
export function pluck(freq: number, vol = 0.12, delay = 0): void {
  if (muted || !ctx || !out) return;
  const t = ctx.currentTime + delay;
  const gain = ctx.createGain();
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(3200, t);
  low.frequency.exponentialRampToValueAtTime(420, t + 1.4);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 2);
  low.connect(gain).connect(out);
  for (const [type, f] of [['triangle', freq], ['sine', freq * 2.001]] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.connect(low);
    o.start(t);
    o.stop(t + 2.1);
  }
}

/** Notes 70ms apart. */
export const chord = (freqs: readonly number[], vol = 0.12): void => freqs.forEach((f, i) => pluck(f, vol, i * 0.07));

export const isMuted = (): boolean => muted;

/** Remembered on this computer. Muting stops what is ringing. */
export function setMuted(m: boolean): void {
  muted = m;
  try {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  } catch {
    // It holds until the window closes.
  }
  if (m) void ctx?.suspend();
  else wake();
}

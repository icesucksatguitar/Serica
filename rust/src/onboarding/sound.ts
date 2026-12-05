// Sound for first-run setup, synthesized with Web Audio (no audio files).
//
// Everything runs through one bus: a gentle low-shelf trim, a soft limiter
// (so stacked sounds never clip) and a short generated room. Every gain change
// is scheduled on the audio clock with exponential ramps, never set
// instantly, so nothing clicks.

type Ctx = AudioContext;

let ctx: Ctx | null = null;
let bus: GainNode | null = null;
let room: ConvolverNode | null = null;
let muted = false;

/** A small, dark room: decaying stereo noise, 1.6 s. */
function makeRoom(c: Ctx): AudioBuffer {
  const len = Math.floor(c.sampleRate * 1.6);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // One-pole low-pass on the noise keeps the tail warm instead of hissy.
      lp += 0.18 * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - t, 3.2);
    }
  }
  return buf;
}

function audio(): { c: Ctx; out: GainNode; wet: ConvolverNode } | null {
  if (muted) return null;
  try {
    if (!ctx) {
      const C: typeof AudioContext | undefined = window.AudioContext ?? (window as any).webkitAudioContext;
      if (!C) return null;
      ctx = new C({ latencyHint: 'interactive' });
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.18;
      const master = ctx.createGain();
      master.gain.value = 0.9;
      bus = ctx.createGain();
      bus.gain.value = 1;
      room = ctx.createConvolver();
      room.buffer = makeRoom(ctx);
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.22;
      bus.connect(limiter);
      room.connect(wetGain).connect(limiter);
      limiter.connect(master).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return { c: ctx, out: bus!, wet: room! };
  } catch {
    return null;
  }
}

/** Starts the audio clock early so the first sound has no start-up delay. */
export function primeAudio(): void {
  audio();
}

/** Resumes audio after the first key press or click, where autoplay isn't allowed. */
export function resumeOnInteraction(): () => void {
  const go = () => {
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
  return () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
  };
}

export function setMuted(m: boolean): void {
  muted = m;
  if (m && ctx && bus) {
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0.0001, now, 0.05);
  } else if (!m && ctx && bus) {
    bus.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
  }
}

export function isMuted(): boolean {
  return muted;
}


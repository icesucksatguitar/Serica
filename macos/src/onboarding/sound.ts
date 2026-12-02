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

/** An envelope: silence → peak over `attack`, hold, → silence over `release` (seconds, from `at`). */
function envelope(g: GainNode, at: number, peak: number, attack: number, hold: number, release: number): number {
  const p = g.gain;
  p.cancelScheduledValues(at);
  p.setValueAtTime(0.0001, at);
  p.exponentialRampToValueAtTime(peak, at + attack);
  p.setValueAtTime(peak, at + attack + hold);
  p.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
  return at + attack + hold + release;
}

/**
 * The opening swell: an open fifth with a ninth on top (D, A, E), slightly
 * detuned pairs for width, opening through a low-pass that sweeps up and
 * back down. About 7.5 s, under the first chapters.
 */
export function playSwell(): void {
  const a = audio();
  if (!a) return;
  const { c, out, wet } = a;
  const t0 = c.currentTime + 0.03;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(220, t0);
  filter.frequency.exponentialRampToValueAtTime(2200, t0 + 3.2);
  filter.frequency.exponentialRampToValueAtTime(600, t0 + 7.5);
  const g = c.createGain();
  const end = envelope(g, t0, 0.13, 2.8, 1.6, 3.2);
  filter.connect(g);
  g.connect(out);
  g.connect(wet);
  const notes = [146.83, 220.0, 329.63, 293.66 * 2];
  notes.forEach((f, i) => {
    for (const detune of [-6, 6]) {
      const o = c.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      o.frequency.value = f;
      o.detune.value = detune;
      const og = c.createGain();
      og.gain.value = i === 3 ? 0.18 : 0.32;
      o.connect(og).connect(filter);
      o.start(t0 + i * 0.12);
      o.stop(end + 0.05);
    }
  });
}

/**
 * A chapter's chime: one soft sine note from the swell's chord, rising a step
 * per chapter, with a slow decay into the room. Quiet enough to sit under
 * the picture rather than announce it.
 */
export function playChime(chapter: number): void {
  const a = audio();
  if (!a) return;
  const { c, out, wet } = a;
  const t0 = c.currentTime + 0.02;
  const notes = [587.33, 659.25, 739.99, 880, 987.77];
  const f = notes[Math.max(0, Math.min(notes.length - 1, chapter))];
  const g = c.createGain();
  const end = envelope(g, t0, 0.045, 0.02, 0.05, 1.8);
  g.connect(out);
  g.connect(wet);
  for (const [mul, v] of [
    [1, 1],
    [2, 0.18],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * mul;
    const og = c.createGain();
    og.gain.value = v;
    o.connect(og).connect(g);
    o.start(t0);
    o.stop(end + 0.05);
  }
}

/**
 * The opening hit, under the first strokes: a soft, deep thump (a sine
 * falling from 110 to 46 Hz) with a breath of filtered noise on top, so the
 * first second lands instead of fading in.
 */
export function playHit(): void {
  const a = audio();
  if (!a) return;
  const { c, out, wet } = a;
  const t0 = c.currentTime + 0.02;
  const body = c.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(110, t0);
  body.frequency.exponentialRampToValueAtTime(46, t0 + 0.5);
  const bg = c.createGain();
  const end = envelope(bg, t0, 0.32, 0.008, 0.05, 0.9);
  body.connect(bg).connect(out);
  body.start(t0);
  body.stop(end + 0.05);
  const len = Math.floor(c.sampleRate * 0.9);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const noise = c.createBufferSource();
  noise.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2400;
  bp.Q.value = 0.8;
  const ng = c.createGain();
  envelope(ng, t0, 0.05, 0.02, 0.1, 0.7);
  noise.connect(bp).connect(ng);
  ng.connect(out);
  ng.connect(wet);
  noise.start(t0);
}

/** A crisp release: a short bell-like pluck (E6 with an octave partial) that rings into the room. */
export function playRelease(): void {
  const a = audio();
  if (!a) return;
  const { c, out, wet } = a;
  const t0 = c.currentTime + 0.01;
  const g = c.createGain();
  const end = envelope(g, t0, 0.09, 0.004, 0.02, 1.1);
  g.connect(out);
  g.connect(wet);
  for (const [f, v] of [
    [1318.5, 1],
    [2637, 0.25],
    [659.25, 0.35],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = v;
    o.connect(og).connect(g);
    o.start(t0);
    o.stop(end + 0.05);
  }
}

/** The closing chord for "Welcome to Serica": the swell's voicing, lower and slower. */
export function playWelcome(): void {
  const a = audio();
  if (!a) return;
  const { c, out, wet } = a;
  const t0 = c.currentTime + 0.02;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(400, t0);
  filter.frequency.exponentialRampToValueAtTime(1800, t0 + 1.2);
  filter.frequency.exponentialRampToValueAtTime(500, t0 + 3);
  const g = c.createGain();
  const end = envelope(g, t0, 0.13, 1.1, 0.5, 1.6);
  filter.connect(g);
  g.connect(out);
  g.connect(wet);
  for (const f of [110, 164.81, 246.94, 369.99]) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = 0.3;
    o.connect(og).connect(filter);
    o.start(t0);
    o.stop(end + 0.05);
  }
}

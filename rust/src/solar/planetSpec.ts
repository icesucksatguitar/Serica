// What a planet is: decided once, from a random seed, when its space is
// created. Everything the renderer needs at runtime is in here or in the
// baked textures/tables that go with it (see bake.worker.ts).

import type { AtmosphereParams } from './atmosphere';
import { range, rng, weighted, pick, type Rand } from './noise';

export const SPEC_VERSION = 2;

export type PlanetKind = 'terran' | 'ocean' | 'desert' | 'ice' | 'lava' | 'barren' | 'gas' | 'icegiant' | 'toxic';

export const KIND_LABEL: Record<PlanetKind, string> = {
  terran: 'Temperate world',
  ocean: 'Ocean world',
  desert: 'Desert world',
  ice: 'Ice world',
  lava: 'Volcanic world',
  barren: 'Barren world',
  gas: 'Gas giant',
  icegiant: 'Ice giant',
  toxic: 'Shrouded world',
};

export type RGB = [number, number, number];

export interface RingSpec {
  /** In planet radii. */
  inner: number;
  outer: number;
  seed: number;
  colorA: RGB;
  colorB: RGB;
  opacity: number;
}

export interface MoonSpec {
  seed: number;
  icy: boolean;
  /** Scene units. */
  radius: number;
  orbit: number;
  /** Radians per second. */
  speed: number;
  phase: number;
  inclination: number;
  node: number;
}

export interface BeltSpec {
  seed: number;
  /** Scene units, around the star. */
  radius: number;
  width: number;
  thickness: number;
  count: number;
  dust: number;
  color: RGB;
  inclination: number;
  node: number;
  /** Radians per second (the whole belt turns as one). */
  speed: number;
}

export interface PlanetSpec {
  version: number;
  /** Light the air gives off by itself (per unit column): rings the night limb too. */
  airglow: RGB;
  seed: number;
  kind: PlanetKind;
  slot: number;
  /** Scene units. */
  orbitRadius: number;
  orbitPhase: number;
  /** Radians per second around the star. */
  orbitSpeed: number;
  orbitInclination: number;
  /** Scene units. */
  radius: number;
  /** Physical radius, km (the atmosphere tables are in km). */
  radiusKm: number;
  /** Axial tilt and its direction, radians. */
  tilt: number;
  tiltDir: number;
  /** Radians per second about the planet's own axis. */
  spin: number;
  /** Extra longitudinal drift of the cloud layer, in texture widths per second. */
  cloudDrift: number;
  atmosphere: AtmosphereParams | null;
  emission: RGB;
  emissionStrength: number;
  /** Bump strength used when the normals were baked (relative). */
  relief: number;
  ring: RingSpec | null;
  moons: MoonSpec[];
  belt: BeltSpec | null;
  /** Gas giant palette etc. are only needed by the bake, but kept for re-bakes. */
  palette: RGB[];
  /** Sea level for terran/ocean, -1 when there is no liquid. */
  sea: number;
  inhabited: boolean;
  textureWidth: number;
}

export interface StarSpec {
  seed: number;
  tempK: number;
  color: RGB;
  /** Scene units. */
  radius: number;
  /** Radiance scale at the reference orbit. */
  intensity: number;
}

/** Order in which orbit slots are filled: the first spaces get the temperate and outer slots. */
export const SLOT_ORDER = [2, 4, 3, 1, 5, 0, 6, 7, 8, 9, 10, 11, 12, 13];
export const slotRadius = (slot: number) => 52 * Math.pow(1.5, slot);

export function nextSlot(used: readonly number[]): number {
  for (const s of SLOT_ORDER) if (!used.includes(s)) return s;
  let s = 14;
  while (used.includes(s)) s++;
  return s;
}

function kindForSlot(r: Rand, slot: number): PlanetKind {
  switch (slot) {
    case 0:
      return weighted<PlanetKind>(r, [['lava', 0.4], ['barren', 0.3], ['toxic', 0.3]]);
    case 1:
      return weighted<PlanetKind>(r, [['desert', 0.35], ['toxic', 0.3], ['barren', 0.15], ['lava', 0.2]]);
    case 2:
      return weighted<PlanetKind>(r, [['terran', 0.7], ['ocean', 0.18], ['desert', 0.12]]);
    case 3:
      return weighted<PlanetKind>(r, [['terran', 0.35], ['ocean', 0.15], ['desert', 0.3], ['ice', 0.2]]);
    case 4:
      return weighted<PlanetKind>(r, [['gas', 0.8], ['icegiant', 0.1], ['ice', 0.1]]);
    case 5:
      return weighted<PlanetKind>(r, [['gas', 0.5], ['icegiant', 0.3], ['ice', 0.2]]);
    default:
      return weighted<PlanetKind>(r, [['icegiant', 0.4], ['gas', 0.3], ['ice', 0.2], ['barren', 0.1]]);
  }
}

const AIRGLOW: Record<PlanetKind, RGB> = {
  terran: [0.35, 1, 0.55], // atomic oxygen's green line
  ocean: [0.35, 1, 0.6],
  desert: [1, 0.55, 0.3],
  toxic: [0.85, 1, 0.4],
  ice: [0.45, 0.7, 1],
  lava: [1, 0.45, 0.2],
  barren: [0.6, 0.65, 0.8],
  gas: [1, 0.7, 0.45],
  icegiant: [0.35, 0.85, 1],
};

const scale3 = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Thickens an atmosphere by k (same optical depth, spread over k times the height), then densifies it by `boost`. */
function inflate(a: AtmosphereParams, k: number, boost: number): AtmosphereParams {
  return {
    ...a,
    Rt: a.Rg + (a.Rt - a.Rg) * k,
    HR: a.HR * k,
    HM: a.HM * k,
    absCenter: a.absCenter * k,
    absWidth: a.absWidth * k,
    betaR: scale3(a.betaR, boost / k),
    betaM: scale3(a.betaM, boost / k),
    betaA: scale3(a.betaA, 1 / k),
  };
}

/** Rayleigh coefficients (per km) for a vertical optical depth in blue and a wavelength exponent. */
function rayleigh(tauBlue: number, H: number, exponent: number, tint: RGB = [1, 1, 1]): RGB {
  const k = tauBlue / H;
  const at = (nm: number) => k * Math.pow(440 / nm, exponent);
  return [at(680) * tint[0], at(550) * tint[1], at(440) * tint[2]];
}

function hsl(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

function gasPalette(r: Rand, icy: boolean): RGB[] {
  const n = 5 + Math.floor(r() * 3);
  const out: RGB[] = [];
  if (icy) {
    const base = range(r, 0.47, 0.6);
    for (let i = 0; i < n; i++) out.push(hsl((base + range(r, -0.04, 0.04) + 1) % 1, range(r, 0.25, 0.55), range(r, 0.5, 0.78)));
    return out;
  }
  const family = weighted(r, [['jovian', 0.5], ['saturnine', 0.25], ['exotic', 0.25]] as const);
  for (let i = 0; i < n; i++) {
    if (family === 'jovian') {
      out.push(i % 2 ? hsl(range(r, 0.05, 0.09), range(r, 0.35, 0.6), range(r, 0.45, 0.62)) : hsl(range(r, 0.08, 0.12), range(r, 0.15, 0.35), range(r, 0.75, 0.88)));
    } else if (family === 'saturnine') {
      out.push(hsl(range(r, 0.1, 0.14), range(r, 0.3, 0.5), range(r, 0.62, 0.8)));
    } else {
      const base = r();
      out.push(hsl((base + range(r, -0.05, 0.05) + 1) % 1, range(r, 0.15, 0.35), range(r, 0.5, 0.75)));
    }
  }
  return out;
}

export function makePlanetSpec(seed: number, slot: number, beltSlotsUsed: readonly number[]): PlanetSpec {
  const r = rng(seed);
  const kind = kindForSlot(r, slot);
  const orbitRadius = slotRadius(slot) * range(r, 0.97, 1.03);
  const giant = kind === 'gas' || kind === 'icegiant';

  const radius =
    kind === 'gas' ? range(r, 3.6, 5.2)
    : kind === 'icegiant' ? range(r, 2.4, 3.2)
    : kind === 'barren' ? range(r, 0.55, 0.85)
    : kind === 'lava' ? range(r, 0.7, 1.05)
    : kind === 'ice' ? range(r, 0.7, 1.15)
    : kind === 'desert' ? range(r, 0.8, 1.15)
    : range(r, 1.0, 1.4);
  const radiusKm = radius * (giant ? 16000 : 5200) * range(r, 0.9, 1.1);

  // Atmosphere: composition decided here, integrated by the bake.
  let atmosphere: AtmosphereParams | null = null;
  const Rg = radiusKm;
  const mk = (o: Omit<AtmosphereParams, 'Rg' | 'Rt'> & { top: number }): AtmosphereParams => {
    const { top, ...rest } = o;
    return { Rg, Rt: Rg + top, ...rest };
  };
  const scaleH = radiusKm / 6360; // heights scale with the planet so the limb reads alike
  switch (kind) {
    case 'terran':
    case 'ocean': {
      const H = range(r, 7.5, 10.5) * scaleH * 2.4;
      const HM = H * 0.16;
      const tau = range(r, 0.22, 0.42);
      atmosphere = mk({
        betaR: rayleigh(tau, H, range(r, 3.8, 4.15)),
        HR: H,
        betaM: [1, 1, 1].map(() => (range(r, 0.025, 0.06) / HM)) as RGB,
        mieExt: 1.11,
        HM,
        g: range(r, 0.72, 0.82),
        betaA: r() < 0.8 ? ([0.00065, 0.00188, 0.000085].map((v) => (v * 15) / (H * 1.875)) as RGB) : [0, 0, 0],
        absCenter: H * 3.1,
        absWidth: H * 1.9,
        top: H * 9,
      });
      break;
    }
    case 'desert': {
      const H = range(r, 9, 13) * scaleH * 1.4;
      const HM = H * range(r, 0.7, 1.1);
      const dust: RGB = [1, range(r, 0.62, 0.78), range(r, 0.38, 0.5)];
      const m = range(r, 0.06, 0.16) / HM;
      atmosphere = mk({
        betaR: rayleigh(range(r, 0.02, 0.07), H, 4),
        HR: H,
        betaM: [m * dust[0], m * dust[1], m * dust[2]],
        mieExt: 1.35,
        HM,
        g: range(r, 0.6, 0.72),
        betaA: [0, 0, 0],
        absCenter: 0,
        absWidth: 0,
        top: Math.max(H, HM) * 8,
      });
      break;
    }
    case 'toxic': {
      const H = range(r, 14, 20) * scaleH * 1.4;
      const HM = H * 0.8;
      const haze: RGB = [1, range(r, 0.85, 0.95), range(r, 0.55, 0.72)];
      const m = range(r, 0.2, 0.35) / HM;
      atmosphere = mk({
        betaR: rayleigh(range(r, 0.15, 0.3), H, 4),
        HR: H,
        betaM: [m * haze[0], m * haze[1], m * haze[2]],
        mieExt: 1.25,
        HM,
        g: range(r, 0.55, 0.7),
        betaA: [0.0004 / H, 0.0016 / H, 0.009 / H],
        absCenter: 0,
        absWidth: 0,
        top: H * 8,
      });
      break;
    }
    case 'gas':
    case 'icegiant': {
      const H = range(r, 0.0028, 0.0042) * radiusKm;
      const HM = H * 0.5;
      const icy = kind === 'icegiant';
      const m = range(r, 0.008, 0.03) / HM;
      atmosphere = mk({
        // Thin haze above the cloud tops: the limb glows, the bands stay vivid.
        betaR: rayleigh(range(r, 0.05, 0.14), H, 4),
        HR: H,
        betaM: icy ? [m * 0.8, m * 0.95, m] : [m, m * 0.92, m * 0.8],
        mieExt: 1.1,
        HM,
        g: range(r, 0.65, 0.8),
        // Methane takes red out of ice giants.
        betaA: icy ? [0.9 / H, 0.12 / H, 0.01 / H] : [0.06 / H, 0.03 / H, 0.01 / H],
        absCenter: 0,
        absWidth: 0,
        top: H * 7,
      });
      break;
    }
    case 'ice': {
      if (r() < 0.45) {
        const titan = r() < 0.4;
        const H = range(r, 10, 18) * scaleH * 1.4;
        const HM = H * 0.9;
        const m = (titan ? range(r, 0.15, 0.3) : range(r, 0.01, 0.03)) / HM;
        atmosphere = mk({
          betaR: rayleigh(range(r, 0.05, 0.15), H, 4),
          HR: H,
          betaM: titan ? [m, m * 0.7, m * 0.38] : [m, m, m],
          mieExt: titan ? 1.4 : 1.1,
          HM,
          g: 0.7,
          betaA: [0, 0, 0],
          absCenter: 0,
          absWidth: 0,
          top: H * 8,
        });
      }
      break;
    }
    case 'lava': {
      if (r() < 0.55) {
        const H = range(r, 8, 12) * scaleH * 1.4;
        const HM = H * 0.7;
        const m = range(r, 0.04, 0.1) / HM;
        atmosphere = mk({
          // Volcanic haze: sulphur and ash, little blue sky.
          betaR: rayleigh(range(r, 0.015, 0.05), H, 4),
          HR: H,
          betaM: [m, m * 0.9, m * 0.75],
          mieExt: 1.6,
          HM,
          g: 0.65,
          betaA: [0, 0, 0],
          absCenter: 0,
          absWidth: 0,
          top: H * 8,
        });
      }
      break;
    }
    case 'barren':
      break;
  }

  // Unrealistically generous air, on purpose: several times thicker than
  // nature, a little denser, and every world gets some (airless ones a thin
  // dusty exosphere), so no planet ends in a hard edge against space. Its own
  // random stream, so the rest of the planet is unchanged by it.
  const ra = rng((seed ^ 0x2545f491) >>> 0);
  if (!atmosphere) {
    const H = radiusKm * range(ra, 0.003, 0.0045);
    const tint: RGB = kind === 'lava' ? [1, 0.7, 0.45] : kind === 'ice' ? [0.75, 0.88, 1] : [1, 0.92, 0.82];
    const m = range(ra, 0.02, 0.04) / H;
    atmosphere = mk({
      betaR: rayleigh(range(ra, 0.03, 0.06), H, 4),
      HR: H,
      betaM: [m * tint[0], m * tint[1], m * tint[2]],
      mieExt: 1.2,
      HM: H,
      g: 0.6,
      betaA: [0, 0, 0],
      absCenter: 0,
      absWidth: 0,
      top: H * 8,
    });
  }
  atmosphere = inflate(atmosphere, giant ? 3.6 : 4.5, giant ? 1.2 : 1.35);
  const airglow = scale3(AIRGLOW[kind], range(ra, 0.007, 0.012));

  // Rings: common on giants, rare elsewhere.
  const ringChance = kind === 'gas' ? 0.6 : kind === 'icegiant' ? 0.5 : kind === 'ice' || kind === 'barren' ? 0.1 : 0.06;
  let ring: RingSpec | null = null;
  if (r() < ringChance) {
    const inner = range(r, 1.25, 1.65);
    const icyRing = kind === 'icegiant' || r() < 0.55;
    ring = {
      inner,
      outer: inner + range(r, giant ? 0.6 : 0.4, giant ? 1.35 : 0.9),
      seed: Math.floor(r() * 2 ** 31),
      colorA: icyRing ? hsl(range(r, 0.08, 0.6), range(r, 0.05, 0.2), range(r, 0.75, 0.9)) : hsl(range(r, 0.06, 0.11), range(r, 0.25, 0.45), range(r, 0.55, 0.72)),
      colorB: icyRing ? hsl(range(r, 0.55, 0.62), range(r, 0.05, 0.15), range(r, 0.6, 0.8)) : hsl(range(r, 0.04, 0.09), range(r, 0.2, 0.4), range(r, 0.35, 0.5)),
      opacity: range(r, 0.6, 0.95),
    };
  }

  // Moons.
  const moonCount =
    kind === 'gas' ? 1 + Math.floor(r() * 3)
    : kind === 'icegiant' ? 1 + Math.floor(r() * 2)
    : kind === 'terran' || kind === 'ocean' ? (r() < 0.65 ? 1 : 0) + (r() < 0.15 ? 1 : 0)
    : r() < 0.35 ? 1 : 0;
  const moons: MoonSpec[] = [];
  let orbit = Math.max(ring ? ring.outer * radius * 1.25 : 0, radius * range(r, 2.6, 3.4));
  for (let i = 0; i < moonCount; i++) {
    const mr = giant ? range(r, 0.22, 0.55) : radius * range(r, 0.15, 0.3);
    orbit += mr * 3 + radius * range(r, 0.4, 1.0);
    moons.push({
      seed: Math.floor(r() * 2 ** 31),
      icy: kind === 'icegiant' || kind === 'ice' || (giant && r() < 0.5),
      radius: mr,
      orbit,
      speed: (range(r, 0.6, 1.2) * 0.02) / Math.sqrt(orbit / radius),
      phase: r() * Math.PI * 2,
      inclination: range(r, -0.12, 0.12),
      node: r() * Math.PI * 2,
    });
  }

  // An asteroid belt sometimes forms in the gap inside this orbit.
  // The roll is always drawn, so a planet re-baked from its seed comes out the same.
  let belt: BeltSpec | null = null;
  const beltRoll = r();
  if (slot > 0 && !beltSlotsUsed.includes(slot) && beltRoll < 0.4) {
    // Its own stream, so whether a belt forms never shifts the planet's other draws.
    const r = rng((seed ^ 0x5bd1e995) >>> 0);
    const a = slotRadius(slot - 1);
    const b = slotRadius(slot);
    const dense = r() < 0.5;
    belt = {
      seed: Math.floor(r() * 2 ** 31),
      radius: (a + b) / 2,
      width: (b - a) * range(r, 0.12, 0.22),
      thickness: range(r, 0.6, 1.6),
      count: dense ? 2400 : 1400,
      dust: dense ? 9000 : 5000,
      color: hsl(range(r, 0.05, 0.1), range(r, 0.08, 0.2), range(r, 0.32, 0.48)),
      inclination: range(r, -0.03, 0.03),
      node: r() * Math.PI * 2,
      speed: 0.0008 / Math.sqrt(((a + b) / 2) / 52),
    };
  }

  const palette: RGB[] = giant ? gasPalette(r, kind === 'icegiant') : [];
  const terranLike = kind === 'terran' || kind === 'ocean';
  const lava = kind === 'lava';
  return {
    version: SPEC_VERSION,
    airglow,
    seed,
    kind,
    slot,
    orbitRadius,
    orbitPhase: r() * Math.PI * 2,
    orbitSpeed: 0.0004 / Math.pow(orbitRadius / 52, 1.5),
    orbitInclination: range(r, -0.025, 0.025),
    radius,
    radiusKm,
    tilt: giant ? range(r, 0.02, 0.5) : range(r, 0.05, 0.45),
    tiltDir: r() * Math.PI * 2,
    spin: (giant ? range(r, 0.03, 0.05) : range(r, 0.012, 0.025)) * (r() < 0.1 ? -1 : 1),
    cloudDrift: giant ? 0 : range(r, 0.0004, 0.0012),
    atmosphere,
    emission: lava ? [1.0, 0.36, 0.08] : [1.0, 0.72, 0.42],
    emissionStrength: lava ? range(r, 2.5, 4.5) : terranLike ? range(r, 0.8, 1.4) : 0,
    relief: giant ? 0.0015 : kind === 'barren' ? 0.02 : kind === 'ocean' ? 0.008 : 0.014,
    ring,
    moons,
    belt,
    palette,
    sea: kind === 'terran' ? range(r, -0.05, 0.12) : kind === 'ocean' ? range(r, 0.22, 0.34) : -1,
    inhabited: terranLike && r() < 0.6,
    textureWidth: 2048,
  };
}

/** Black-body colour (approximate, normalised) for a star's surface temperature. */
export function blackbody(tempK: number): RGB {
  const t = tempK / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (v: number) => Math.max(0, Math.min(255, v)) / 255;
  const out: RGB = [c(r), c(g), c(b)];
  const m = Math.max(...out);
  return [out[0] / m, out[1] / m, out[2] / m];
}

export function makeStarSpec(seed: number): StarSpec {
  const r = rng(seed);
  const tempK = weighted(r, [[range(r, 5400, 6100), 0.6], [range(r, 4500, 5400), 0.25], [range(r, 6100, 7200), 0.15]] as const);
  return { seed, tempK, color: blackbody(tempK), radius: range(r, 5, 6.5), intensity: 18 };
}

export { pick };

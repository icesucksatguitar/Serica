// Atmosphere bake: physically based single scattering (Rayleigh + Mie, with
// an optional absorbing layer), integrated once when a planet is created and
// stored as look-up tables. At runtime the shaders only read the tables.
//
// The camera is always outside the atmosphere (it sits in orbit), so a view
// ray is fully described by its impact parameter h (closest distance to the
// planet's centre) and the sun's direction in the ray's own frame: the ray
// direction d, the radial direction n at closest approach, and their normal.
// Mirror symmetry removes the third component, leaving a 3D table:
//   x: h            (ground-hitting half and limb half, kept apart)
//   y: dot(sun, d)
//   z: atan(dot(sun, n), dot(sun, b)) with b = d x n taken on the sun's side,
//      an angle in [-90°, 90°], so every texel of the table is a real direction
//      (a disc-shaped domain would leave invalid texels at its rim, and
//      filtering across them draws a line where the sun is in the ray's plane).
// Each point of the ray lies in span(d, n), so the sun's zenith angle along
// the whole path (and with it the planet's shadow in the air, the reddening
// at the terminator) follows from those two numbers exactly.
//
// Units are kilometres. Shaders rescale scene units to km.

export interface AtmosphereParams {
  /** Ground (or cloud-top) radius, km. */
  Rg: number;
  /** Top of the atmosphere, km. */
  Rt: number;
  /** Rayleigh scattering at sea level, per km, RGB (680, 550, 440 nm). */
  betaR: [number, number, number];
  HR: number;
  /** Mie scattering at sea level, per km, RGB (dust can be coloured). */
  betaM: [number, number, number];
  /** Extinction / scattering ratio for Mie (> 1 means the aerosol absorbs). */
  mieExt: number;
  HM: number;
  /** Mie anisotropy (Cornette-Shanks g). */
  g: number;
  /** Absorption per km at the layer's peak, RGB (ozone, methane...). */
  betaA: [number, number, number];
  /** Absorbing layer: centre and half-width in km; width 0 = follows the Rayleigh profile. */
  absCenter: number;
  absWidth: number;
}

export const SCATTER_NH = 64; // 32 ground + 32 limb
export const SCATTER_NSD = 48;
export const SCATTER_NSN = 48;
export const AUX_W = 256;
export const AUX_H = 2; // row 0: transmittance at the ground over mu; row 1: sky irradiance over mu_s
/** Row 0 covers mu in [AUX_T_MU0, 1]; row 1 covers mu_s in [AUX_E_MU0, 1]. */
export const AUX_T_MU0 = -0.1;
export const AUX_E_MU0 = -0.35;

const TR_NR = 48;
const TR_NMU = 192;

type V3 = [number, number, number];

function densities(p: AtmosphereParams, alt: number): V3 {
  const r = Math.exp(-Math.max(0, alt) / p.HR);
  const m = Math.exp(-Math.max(0, alt) / p.HM);
  let a: number;
  if (p.absWidth > 0) a = Math.max(0, 1 - Math.abs(alt - p.absCenter) / p.absWidth);
  else a = r;
  return [r, m, a];
}

function extinction(p: AtmosphereParams, d: V3, out: Float64Array) {
  out[0] = p.betaR[0] * d[0] + p.betaM[0] * p.mieExt * d[1] + p.betaA[0] * d[2];
  out[1] = p.betaR[1] * d[0] + p.betaM[1] * p.mieExt * d[1] + p.betaA[1] * d[2];
  out[2] = p.betaR[2] * d[0] + p.betaM[2] * p.mieExt * d[1] + p.betaA[2] * d[2];
}

const distToTop = (Rt: number, r: number, mu: number) => {
  const disc = r * r * (mu * mu - 1) + Rt * Rt;
  return Math.max(0, -r * mu + Math.sqrt(Math.max(0, disc)));
};

/** Transmittance table over (r, mu) for rays that reach space, Bruneton's mapping. */
class Transmittance {
  private data = new Float64Array(TR_NR * TR_NMU * 3);
  private H: number;
  constructor(private p: AtmosphereParams) {
    const { Rg, Rt } = p;
    this.H = Math.sqrt(Rt * Rt - Rg * Rg);
    const ext = new Float64Array(3);
    const STEPS = 96;
    for (let ir = 0; ir < TR_NR; ir++) {
      const xr = ir / (TR_NR - 1);
      const rho = this.H * xr;
      const r = Math.sqrt(rho * rho + Rg * Rg);
      for (let im = 0; im < TR_NMU; im++) {
        const xm = im / (TR_NMU - 1);
        const dmin = Rt - r;
        const dmax = rho + this.H;
        const d = dmin + xm * (dmax - dmin);
        const mu = d === 0 ? 1 : Math.max(-1, Math.min(1, (this.H * this.H - rho * rho - d * d) / (2 * r * d)));
        const len = distToTop(Rt, r, mu);
        const ds = len / STEPS;
        let t0 = 0, t1 = 0, t2 = 0;
        for (let k = 0; k < STEPS; k++) {
          const t = (k + 0.5) * ds;
          const rr = Math.sqrt(r * r + t * t + 2 * r * mu * t);
          extinction(p, densities(p, rr - Rg), ext);
          t0 += ext[0] * ds;
          t1 += ext[1] * ds;
          t2 += ext[2] * ds;
        }
        const o = (ir * TR_NMU + im) * 3;
        this.data[o] = Math.exp(-t0);
        this.data[o + 1] = Math.exp(-t1);
        this.data[o + 2] = Math.exp(-t2);
      }
    }
  }

  /** Transmittance from (r, mu) to space, 0 when the planet is in the way (soft over the sun's disc). */
  sample(r: number, mu: number, out: Float64Array) {
    const { Rg, Rt } = this.p;
    r = Math.max(Rg, Math.min(Rt, r));
    const rho = Math.sqrt(Math.max(0, r * r - Rg * Rg));
    const muH = -rho / r;
    const eps = 0.0045;
    const shadow = mu >= muH + eps ? 1 : mu <= muH - eps ? 0 : smooth((mu - (muH - eps)) / (2 * eps));
    if (shadow <= 0) {
      out[0] = out[1] = out[2] = 0;
      return;
    }
    const m = Math.max(mu, muH + 1e-6);
    const d = distToTop(Rt, r, m);
    const dmin = Rt - r;
    const dmax = rho + this.H;
    const xm = dmax > dmin ? (d - dmin) / (dmax - dmin) : 0;
    const xr = rho / this.H;
    const fr = Math.min(TR_NR - 1.0001, Math.max(0, xr * (TR_NR - 1)));
    const fm = Math.min(TR_NMU - 1.0001, Math.max(0, xm * (TR_NMU - 1)));
    const ir = Math.floor(fr), im = Math.floor(fm);
    const ar = fr - ir, am = fm - im;
    const D = this.data;
    for (let c = 0; c < 3; c++) {
      const a = D[(ir * TR_NMU + im) * 3 + c];
      const b = D[(ir * TR_NMU + im + 1) * 3 + c];
      const e = D[((ir + 1) * TR_NMU + im) * 3 + c];
      const f = D[((ir + 1) * TR_NMU + im + 1) * 3 + c];
      out[c] = ((a * (1 - am) + b * am) * (1 - ar) + (e * (1 - am) + f * am) * ar) * shadow;
    }
  }
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// --- half floats -----------------------------------------------------------

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 0xff) - 127 + 15;
  let m = x & 0x7fffff;
  if (e <= 0) {
    if (e < -10) return sign;
    m = (m | 0x800000) >> (1 - e);
    return sign | ((m + 0x1000) >> 13);
  }
  if (e >= 31) return sign | 0x7bff; // clamp to the largest finite half
  const h = sign | (e << 10) | ((m + 0x1000) >> 13);
  return h;
}

// --- phase functions (shared with the shaders) ------------------------------

const rayleighPhase = (nu: number) => (3 / (16 * Math.PI)) * (1 + nu * nu);
const miePhase = (nu: number, g: number) => {
  const g2 = g * g;
  return ((3 / (8 * Math.PI)) * (1 - g2) * (1 + nu * nu)) / ((2 + g2) * Math.pow(1 + g2 - 2 * g * nu, 1.5));
};

// --- the bake ---------------------------------------------------------------

export interface AtmosphereBake {
  /** RGBA half floats, SCATTER_NH x SCATTER_NSD x SCATTER_NSN: Rayleigh in-scatter (phase not applied); A = airglow column. */
  scatterR: Uint16Array;
  /** Same layout: Mie in-scatter (phase not applied). */
  scatterM: Uint16Array;
  /** RGBA half floats, AUX_W x AUX_H. */
  aux: Uint16Array;
}

/** Impact parameter for the x texel of the scattering table. */
export function texelToH(ix: number, Rg: number, Rt: number): number {
  const half = SCATTER_NH / 2;
  if (ix < half) {
    // Ground half: s = sqrt(Rg^2 - h^2) / Rg goes 1 -> 0 (centre -> grazing).
    const s = 1 - ix / (half - 1);
    return Rg * Math.sqrt(Math.max(0, 1 - s * s));
  }
  const l = (ix - half) / (half - 1);
  return Math.sqrt(Rg * Rg + l * l * (Rt * Rt - Rg * Rg));
}

export function bakeAtmosphere(p: AtmosphereParams): AtmosphereBake {
  const s = bakeAtmosphereSlice(p, 0, SCATTER_NSN, true);
  return { scatterR: s.scatterR, scatterM: s.scatterM, aux: s.aux! };
}

/**
 * Slabs [iz0, iz1) of the scattering tables (z is the outermost axis, so a
 * slab is contiguous); with `withAux`, also the transmittance/irradiance rows.
 * The bake runs slabs on several workers at once.
 */
export function bakeAtmosphereSlice(p: AtmosphereParams, iz0: number, iz1: number, withAux: boolean): { scatterR: Uint16Array; scatterM: Uint16Array; aux: Uint16Array | null } {
  const { Rg, Rt } = p;
  const T = new Transmittance(p);
  const NH = SCATTER_NH, NSD = SCATTER_NSD;
  const scatterR = new Uint16Array(NH * NSD * (iz1 - iz0) * 4);
  const scatterM = new Uint16Array(NH * NSD * (iz1 - iz0) * 4);
  const ext = new Float64Array(3);
  const ts = new Float64Array(3);
  const STEPS = 56;
  const half = NH / 2;
  const one = toHalf(1);

  for (let ix = 0; ix < NH; ix++) {
    const h = texelToH(ix, Rg, Rt);
    const tTop = Math.sqrt(Math.max(0, Rt * Rt - h * h));
    const hitsGround = ix < half;
    const t0 = -tTop;
    const t1 = hitsGround ? -Math.sqrt(Math.max(0, Rg * Rg - h * h)) : tTop;
    const ds = (t1 - t0) / STEPS;
    // Densities and view transmittance along the ray do not depend on the sun.
    const rs = new Float64Array(STEPS);
    const tvs = new Float64Array(STEPS * 3);
    const dR = new Float64Array(STEPS);
    const dM = new Float64Array(STEPS);
    const tss = new Float64Array(STEPS);
    let a0 = 0, a1 = 0, a2 = 0;
    let glow = 0;
    for (let k = 0; k < STEPS; k++) {
      const t = t0 + (k + 0.5) * ds;
      const r = Math.sqrt(h * h + t * t);
      const den = densities(p, r - Rg);
      extinction(p, den, ext);
      const half0 = a0 + ext[0] * ds * 0.5, half1 = a1 + ext[1] * ds * 0.5, half2 = a2 + ext[2] * ds * 0.5;
      tvs[k * 3] = Math.exp(-half0);
      tvs[k * 3 + 1] = Math.exp(-half1);
      tvs[k * 3 + 2] = Math.exp(-half2);
      a0 += ext[0] * ds;
      a1 += ext[1] * ds;
      a2 += ext[2] * ds;
      rs[k] = r;
      tss[k] = t;
      dR[k] = den[0];
      dM[k] = den[1];
      // Airglow: light the air gives off by itself, sun or no sun. Its column
      // (in scale heights, dimmed by the air in front) rings the whole planet.
      glow += den[0] * (tvs[k * 3] + tvs[k * 3 + 1] + tvs[k * 3 + 2]) / 3 * ds / p.HR;
    }
    const glowHalf = toHalf(glow);
    for (let iy = 0; iy < NSD; iy++) {
      const sd = (iy / (NSD - 1)) * 2 - 1;
      const perp = Math.sqrt(Math.max(0, 1 - sd * sd));
      for (let iz = iz0; iz < iz1; iz++) {
        const phi = (iz / (SCATTER_NSN - 1) - 0.5) * Math.PI;
        const sn = perp * Math.sin(phi);
        let r0 = 0, r1 = 0, r2 = 0, m0 = 0, m1 = 0, m2 = 0;
        for (let k = 0; k < STEPS; k++) {
          const r = rs[k];
          const muS = (h * sn + tss[k] * sd) / r;
          T.sample(r, muS, ts);
          const w0 = tvs[k * 3] * ts[0] * ds;
          const w1 = tvs[k * 3 + 1] * ts[1] * ds;
          const w2 = tvs[k * 3 + 2] * ts[2] * ds;
          r0 += dR[k] * w0; r1 += dR[k] * w1; r2 += dR[k] * w2;
          m0 += dM[k] * w0; m1 += dM[k] * w1; m2 += dM[k] * w2;
        }
        const o = (ix + NH * (iy + NSD * (iz - iz0))) * 4;
        scatterR[o] = toHalf(r0 * p.betaR[0]);
        scatterR[o + 1] = toHalf(r1 * p.betaR[1]);
        scatterR[o + 2] = toHalf(r2 * p.betaR[2]);
        scatterR[o + 3] = glowHalf;
        scatterM[o] = toHalf(m0 * p.betaM[0]);
        scatterM[o + 1] = toHalf(m1 * p.betaM[1]);
        scatterM[o + 2] = toHalf(m2 * p.betaM[2]);
        scatterM[o + 3] = one;
      }
    }
  }

  if (!withAux) return { scatterR, scatterM, aux: null };
  // Aux row 0: transmittance from the ground to space; row 1: sky irradiance on the ground.
  const aux = new Uint16Array(AUX_W * AUX_H * 4);
  for (let i = 0; i < AUX_W; i++) {
    const mu = AUX_T_MU0 + (1 - AUX_T_MU0) * (i / (AUX_W - 1));
    T.sample(Rg, mu, ts);
    const o = i * 4;
    aux[o] = toHalf(ts[0]);
    aux[o + 1] = toHalf(ts[1]);
    aux[o + 2] = toHalf(ts[2]);
    aux[o + 3] = one;
  }
  const RINGS = 8, AZ = 16, SKY_STEPS = 24;
  for (let i = 0; i < AUX_W; i++) {
    const muS = AUX_E_MU0 + (1 - AUX_E_MU0) * (i / (AUX_W - 1));
    const sun: V3 = [Math.sqrt(Math.max(0, 1 - muS * muS)), 0, muS];
    let e0 = 0, e1 = 0, e2 = 0;
    for (let a = 0; a < RINGS; a++) {
      const th = ((a + 0.5) / RINGS) * (Math.PI / 2);
      const cosT = Math.cos(th), sinT = Math.sin(th);
      const dOmega = sinT * (Math.PI / 2 / RINGS) * ((2 * Math.PI) / AZ);
      for (let b = 0; b < AZ; b++) {
        const ph = ((b + 0.5) / AZ) * 2 * Math.PI;
        const w: V3 = [sinT * Math.cos(ph), sinT * Math.sin(ph), cosT];
        const nu = w[0] * sun[0] + w[2] * sun[2];
        const pr = rayleighPhase(nu), pm = miePhase(nu, p.g);
        const len = distToTop(Rt, Rg, cosT);
        const ds = len / SKY_STEPS;
        let a0 = 0, a1 = 0, a2 = 0, l0 = 0, l1 = 0, l2 = 0;
        for (let k = 0; k < SKY_STEPS; k++) {
          const t = (k + 0.5) * ds;
          const px = w[0] * t, py = w[1] * t, pz = Rg + w[2] * t;
          const r = Math.sqrt(px * px + py * py + pz * pz);
          const den = densities(p, r - Rg);
          extinction(p, den, ext);
          const tv0 = Math.exp(-(a0 + ext[0] * ds * 0.5));
          const tv1 = Math.exp(-(a1 + ext[1] * ds * 0.5));
          const tv2 = Math.exp(-(a2 + ext[2] * ds * 0.5));
          a0 += ext[0] * ds; a1 += ext[1] * ds; a2 += ext[2] * ds;
          const muSp = (px * sun[0] + pz * sun[2]) / r;
          T.sample(r, muSp, ts);
          l0 += (p.betaR[0] * den[0] * pr + p.betaM[0] * den[1] * pm) * tv0 * ts[0] * ds;
          l1 += (p.betaR[1] * den[0] * pr + p.betaM[1] * den[1] * pm) * tv1 * ts[1] * ds;
          l2 += (p.betaR[2] * den[0] * pr + p.betaM[2] * den[1] * pm) * tv2 * ts[2] * ds;
        }
        e0 += l0 * cosT * dOmega;
        e1 += l1 * cosT * dOmega;
        e2 += l2 * cosT * dOmega;
      }
    }
    // Single scattering only; a factor stands in for the light scattered more than once.
    const ms = 1.6;
    const o = (AUX_W + i) * 4;
    aux[o] = toHalf(e0 * ms);
    aux[o + 1] = toHalf(e1 * ms);
    aux[o + 2] = toHalf(e2 * ms);
    aux[o + 3] = one;
  }

  return { scatterR, scatterM, aux };
}

// Surface bake: equirectangular maps for a planet, written once in the bake
// worker. Every map is sampled on the sphere (3D noise), so there are no
// seams at the date line or pinching at the poles.
//
// Layout (all W x H, row 0 = south pole, column 0 = longitude -180°):
//   albedo  RGB (sRGB)
//   normal  RGB, object-space normal * 0.5 + 0.5 (relief baked from heights)
//   data    R = cloud density, G = specular (water/ice), B = emission

import { clamp, fbm, hash3, lerp, ridged, rng, range, simplex3, smoothstep, type Noise3 } from './noise';
import type { BeltSpec, MoonSpec, PlanetSpec, RGB, RingSpec } from './planetSpec';

export interface SurfaceMaps {
  width: number;
  height: number;
  albedo: Uint8ClampedArray;
  normal: Uint8ClampedArray;
  data: Uint8ClampedArray;
}

type Sample = {
  h: number;
  r: number;
  g: number;
  b: number;
  spec: number;
  emit: number;
};

const mix3 = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hex = (s: string): RGB => [parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255];
const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Craters: cellular noise, one crater per cell, a few scales. Returns a height offset. */
function craters(x: number, y: number, z: number, seed: number, freq: number, density: number): number {
  let total = 0;
  for (let octave = 0; octave < 3; octave++) {
    const f = freq * Math.pow(2.2, octave);
    const px = x * f, py = y * f, pz = z * f;
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    // Craters reach at most 0.56 of a cell, so only the 2x2x2 cells on the near side matter.
    const sx = px - cx < 0.5 ? -1 : 0, sy = py - cy < 0.5 ? -1 : 0, sz = pz - cz < 0.5 ? -1 : 0;
    let h = 0;
    for (let i = sx; i <= sx + 1; i++)
      for (let j = sy; j <= sy + 1; j++)
        for (let k = sz; k <= sz + 1; k++) {
          const gx = cx + i, gy = cy + j, gz = cz + k;
          const s = seed + octave * 7919;
          if (hash3(gx, gy, gz, s + 3) > density) continue;
          const ox = gx + hash3(gx, gy, gz, s), oy = gy + hash3(gx, gy, gz, s + 1), oz = gz + hash3(gx, gy, gz, s + 2);
          const rad = 0.15 + 0.25 * hash3(gx, gy, gz, s + 4);
          const dx = px - ox, dy = py - oy, dz = pz - oz;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / rad;
          if (d < 1.35) {
            // Bowl, raised rim, faint ejecta.
            const bowl = d < 1 ? d * d - 1 : 0;
            const rim = Math.exp(-((d - 1) * (d - 1)) / 0.02) * 0.35;
            h += (bowl * 0.6 + rim) * rad;
          }
        }
    total += h / Math.pow(1.8, octave);
  }
  return total;
}

function terranSampler(spec: PlanetSpec): (x: number, y: number, z: number, lat: number) => Sample {
  const s = spec.seed;
  const nC = simplex3(s + 1), nW = simplex3(s + 2), nM = simplex3(s + 3), nD = simplex3(s + 4), nL = simplex3(s + 5), nR = simplex3(s + 6);
  const r = rng(s + 77);
  const sea = spec.sea;
  // Mostly Earth-like; sometimes the vegetation is not green.
  const alien = r() < 0.25;
  const hueShift = alien ? range(r, -0.35, 0.35) : 0;
  const tint = (c: RGB): RGB => {
    if (!alien) return c;
    // Rotate the chroma around grey.
    const m = (c[0] + c[1] + c[2]) / 3;
    const a = hueShift * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const u = [c[0] - m, c[1] - m, c[2] - m];
    const k = 1 / Math.sqrt(3);
    const cr = (v: number[], w: number[]) => [v[1] * w[2] - v[2] * w[1], v[2] * w[0] - v[0] * w[2], v[0] * w[1] - v[1] * w[0]];
    const ax = [k, k, k];
    const c1 = cr(ax, u);
    const dot = ax[0] * u[0] + ax[1] * u[1] + ax[2] * u[2];
    return [0, 1, 2].map((i) => clamp(m + u[i] * ca + c1[i] * sa + ax[i] * dot * (1 - ca))) as RGB;
  };
  const deep = hex(r() < 0.5 ? '0a1f3c' : '0b2a42');
  const shallow = hex(r() < 0.5 ? '1d6c8a' : '22788c');
  const sand = hex('c9b48a');
  const desert = tint(hex(r() < 0.5 ? 'c4a46e' : 'b98d5c'));
  const savanna = tint(hex('9a9258'));
  const grass = tint(hex('4f6b2c'));
  const forest = tint(hex('25401c'));
  const jungle = tint(hex('1c3a16'));
  const tundra = hex('7c7464');
  const rock = hex('6b6157');
  const snow = hex('eef2f6');
  const seaIce = hex('d9e4ec');
  const mountains = range(r, 0.35, 0.6);
  const tempBias = range(r, -0.08, 0.08);
  return (x, y, z, lat) => {
    const wx = x + 0.4 * fbm(nW, x * 1.4, y * 1.4, z * 1.4, 3);
    const wy = y + 0.4 * fbm(nW, x * 1.4 + 5.2, y * 1.4 + 1.3, z * 1.4, 3);
    const wz = z + 0.4 * fbm(nW, x * 1.4 + 9.1, y * 1.4 + 4.7, z * 1.4 + 2.1, 3);
    const cont = fbm(nC, wx * 1.15, wy * 1.15, wz * 1.15, 7);
    const landness = smoothstep(sea - 0.02, sea + 0.22, cont);
    const mtn = ridged(nR, wx * 3.1, wy * 3.1, wz * 3.1, 6) * landness;
    const h = cont + mtn * mountains * 0.55;
    const al = Math.abs(lat) / (Math.PI / 2);
    const detail = fbm(nD, x * 24, y * 24, z * 24, 3);
    const temp = 1 - al * 1.2 + 0.14 * fbm(nM, x * 2.1 + 7, y * 2.1, z * 2.1, 3) - Math.max(0, h - sea) * 1.3 + tempBias;
    const moist = clamp(0.5 + 0.65 * fbm(nM, x * 1.7 + 3.3, y * 1.7, z * 1.7, 5) - smoothstep(0.55, 0.15, al) * 0.12 * (al < 0.35 && al > 0.15 ? 1 : 0));
    const coastMix = smoothstep(sea - 0.006, sea + 0.006, h);
    let water: Sample | null = null;
    if (coastMix < 1) {
      const depth = Math.max(0, sea - h);
      let c = mix3(shallow, deep, smoothstep(0.0, 0.22, depth));
      c = shade(c, 1 + detail * 0.04);
      let spec = 1;
      if (temp < 0.08) {
        const ice = smoothstep(0.08, -0.02, temp + detail * 0.05);
        c = mix3(c, seaIce, ice);
        spec = 1 - ice * 0.8;
      }
      water = { h: sea, r: c[0], g: c[1], b: c[2], spec, emit: 0 };
      if (coastMix <= 0) return water;
    }
    const elev = Math.max(0, h - sea);
    let c = mix3(desert, savanna, smoothstep(0.25, 0.45, moist));
    c = mix3(c, grass, smoothstep(0.42, 0.6, moist));
    c = mix3(c, temp > 0.75 ? jungle : forest, smoothstep(0.58, 0.78, moist));
    c = mix3(c, tundra, smoothstep(0.32, 0.18, temp));
    c = mix3(c, sand, smoothstep(0.018, 0.0, elev) * 0.7);
    c = mix3(c, rock, smoothstep(0.25, 0.5, elev) * 0.8);
    c = shade(c, 1 + detail * 0.12);
    const snowAmt = smoothstep(0.12, 0.02, temp + detail * 0.06);
    c = mix3(c, snow, snowAmt);
    let emit = 0;
    if (spec.inhabited && snowAmt < 0.5) {
      const region = smoothstep(0.1, 0.5, fbm(nL, x * 3.2, y * 3.2, z * 3.2, 4));
      const coast = smoothstep(0.22, 0.0, elev);
      const habitable = smoothstep(0.2, 0.35, temp) * smoothstep(0.2, 0.4, moist + 0.15);
      const city = Math.pow(clamp(0.5 + 0.9 * fbm(nL, x * 70, y * 70, z * 70, 3)), 5);
      emit = clamp(city * region * (0.35 + coast) * habitable * 2.2);
    }
    const land: Sample = { h, r: c[0], g: c[1], b: c[2], spec: snowAmt * 0.25, emit };
    if (!water) return land;
    return {
      h: lerp(water.h, land.h, coastMix),
      r: lerp(water.r, land.r, coastMix),
      g: lerp(water.g, land.g, coastMix),
      b: lerp(water.b, land.b, coastMix),
      spec: lerp(water.spec, land.spec, coastMix),
      emit: land.emit * coastMix,
    };
  };
}

function desertSampler(spec: PlanetSpec): (x: number, y: number, z: number, lat: number) => Sample {
  const s = spec.seed;
  const n1 = simplex3(s + 11), n2 = simplex3(s + 12), n3 = simplex3(s + 13), n4 = simplex3(s + 14);
  const r = rng(s + 78);
  // Rust, ochre, butterscotch: iron oxides, never fire-engine red.
  const hue = range(r, 0.035, 0.1);
  const base = hslRgb(hue, range(r, 0.32, 0.48), range(r, 0.36, 0.46));
  const light = hslRgb(hue + 0.02, range(r, 0.25, 0.4), range(r, 0.56, 0.66));
  const dark = hslRgb(hue - 0.01, range(r, 0.22, 0.35), range(r, 0.17, 0.24));
  const caps = r() < 0.7;
  return (x, y, z, lat) => {
    const wx = x + 0.3 * fbm(n2, x * 2, y * 2, z * 2, 3);
    const wy = y + 0.3 * fbm(n2, x * 2 + 4, y * 2, z * 2, 3);
    const wz = z + 0.3 * fbm(n2, x * 2, y * 2 + 8, z * 2, 3);
    const big = fbm(n1, wx * 1.3, wy * 1.3, wz * 1.3, 6);
    const canyon = Math.pow(ridged(n3, wx * 2.4, wy * 2.4, wz * 2.4, 5), 3);
    const cr = craters(x, y, z, s, 3, 0.35);
    const h = big * 0.6 - canyon * 0.25 + cr * 0.35;
    const detail = fbm(n4, x * 30, y * 30, z * 30, 3);
    let c = mix3(dark, base, smoothstep(-0.45, 0.05, big));
    c = mix3(c, light, smoothstep(0.1, 0.5, big + detail * 0.2));
    c = mix3(c, dark, canyon * 0.6);
    c = shade(c, 1 + detail * 0.1 + cr * 0.4);
    let spec = 0;
    if (caps) {
      const cap = smoothstep(1.2, 1.32, Math.abs(lat) + fbm(n4, x * 4, y * 4, z * 4, 3) * 0.12);
      c = mix3(c, [0.93, 0.92, 0.9], cap);
      spec = cap * 0.2;
    }
    return { h, r: c[0], g: c[1], b: c[2], spec, emit: 0 };
  };
}

function iceSampler(spec: PlanetSpec): (x: number, y: number, z: number, lat: number) => Sample {
  const s = spec.seed;
  const n1 = simplex3(s + 21), n2 = simplex3(s + 22), n3 = simplex3(s + 23);
  const r = rng(s + 79);
  const ice = hslRgb(range(r, 0.52, 0.6), range(r, 0.1, 0.3), range(r, 0.78, 0.88));
  const grey = hslRgb(range(r, 0.55, 0.62), range(r, 0.08, 0.2), range(r, 0.55, 0.65));
  const crack = hslRgb(range(r, 0.03, 0.09), range(r, 0.3, 0.55), range(r, 0.35, 0.5));
  return (x, y, z) => {
    const b = fbm(n1, x * 1.6, y * 1.6, z * 1.6, 6);
    const lines = Math.pow(ridged(n2, x * 3.2, y * 3.2, z * 3.2, 5), 4);
    const lines2 = Math.pow(ridged(n2, x * 9 + 3, y * 9, z * 9, 3), 6);
    const cr = craters(x, y, z, s, 2.4, 0.18);
    const detail = fbm(n3, x * 28, y * 28, z * 28, 3);
    let c = mix3(grey, ice, smoothstep(-0.4, 0.3, b));
    c = mix3(c, crack, clamp(lines * 0.85 + lines2 * 0.5));
    c = shade(c, 1 + detail * 0.06 + cr * 0.3);
    return { h: b * 0.3 + lines * 0.25 + cr * 0.4, r: c[0], g: c[1], b: c[2], spec: 0.35, emit: 0 };
  };
}

function lavaSampler(spec: PlanetSpec): (x: number, y: number, z: number, lat: number) => Sample {
  const s = spec.seed;
  const n1 = simplex3(s + 31), n2 = simplex3(s + 32), n3 = simplex3(s + 33);
  const basalt = hex('1c1a19');
  const ash = hex('3a3532');
  const crust = hex('2a1c16');
  return (x, y, z) => {
    const wx = x + 0.35 * fbm(n3, x * 2, y * 2, z * 2, 3);
    const wy = y + 0.35 * fbm(n3, x * 2 + 3, y * 2, z * 2, 3);
    const wz = z + 0.35 * fbm(n3, x * 2, y * 2 + 6, z * 2, 3);
    const big = fbm(n1, wx * 1.4, wy * 1.4, wz * 1.4, 6);
    const cracks = Math.pow(ridged(n2, wx * 4, wy * 4, wz * 4, 5), 5);
    const lake = smoothstep(-0.18, -0.32, big);
    const detail = fbm(n3, x * 30, y * 30, z * 30, 3);
    let c = mix3(basalt, ash, smoothstep(-0.1, 0.5, big + detail * 0.3));
    c = mix3(c, crust, lake);
    const emit = clamp(cracks * 1.4 * (1 - lake * 0.5) + lake * (0.55 + 0.45 * detail));
    return { h: big * 0.5 - lake * 0.1 - cracks * 0.05, r: c[0], g: c[1], b: c[2], spec: lake * 0.15, emit };
  };
}

function barrenSampler(spec: PlanetSpec, seedOverride?: number, icy = false): (x: number, y: number, z: number, lat: number) => Sample {
  const s = seedOverride ?? spec.seed;
  const n1 = simplex3(s + 41), n2 = simplex3(s + 42);
  const r = rng(s + 80);
  const hue = icy ? range(r, 0.5, 0.62) : range(r, 0.04, 0.12);
  const lightC = hslRgb(hue, icy ? range(r, 0.05, 0.15) : range(r, 0.04, 0.18), icy ? range(r, 0.7, 0.82) : range(r, 0.5, 0.62));
  const darkC = hslRgb(hue, icy ? range(r, 0.05, 0.12) : range(r, 0.04, 0.14), icy ? range(r, 0.45, 0.55) : range(r, 0.22, 0.32));
  const density = range(r, 0.3, 0.55);
  return (x, y, z) => {
    const maria = smoothstep(0.05, -0.15, fbm(n1, x * 1.2, y * 1.2, z * 1.2, 5));
    const cr = craters(x, y, z, s, 2.2, density);
    const detail = fbm(n2, x * 26, y * 26, z * 26, 4);
    let c = mix3(lightC, darkC, maria * 0.85);
    c = shade(c, 1 + detail * 0.1 + cr * 0.5);
    return { h: cr * 1.1 - maria * 0.12 + detail * 0.04, r: c[0], g: c[1], b: c[2], spec: 0, emit: 0 };
  };
}

function bandSampler(spec: PlanetSpec, venus: boolean): (x: number, y: number, z: number, lat: number, lon: number) => Sample {
  const s = spec.seed;
  const n1 = simplex3(s + 51), n2 = simplex3(s + 52), n3 = simplex3(s + 53);
  const r = rng(s + 81);
  const pal: RGB[] = venus
    ? [hex('e8d9b0'), hex('d9c48f'), hex('efe3c3'), hex('cfb27a'), hex('e2d2a4')]
    : spec.palette.length ? spec.palette : [hex('d8c8a8'), hex('b07850')];
  const icy = spec.kind === 'icegiant';
  // Band profile over latitude: light zones and dark belts in turn, each a
  // plateau with soft edges and faint sub-bands, like real giant planets.
  const N = 1024;
  const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const sorted = [...pal].sort((a, b) => lum(a) - lum(b));
  const half = Math.max(1, Math.floor(sorted.length / 2));
  const darkSet = sorted.slice(0, half);
  const lightSet = sorted.slice(sorted.length - half);
  const contrast = venus ? 0.3 : icy ? 0.4 : 1;
  const mean = pal.reduce<RGB>((a, c) => [a[0] + c[0] / pal.length, a[1] + c[1] / pal.length, a[2] + c[2] / pal.length], [0, 0, 0]);
  const list: { a: number; b: number; c: RGB }[] = [];
  let pos = 0;
  let zone = r() < 0.5;
  while (pos < 1) {
    // Wider bands near the equator (t = 0.5), narrower toward the poles.
    const eq = 1 - Math.abs(pos - 0.5) * 1.2;
    const w = range(r, 0.018, 0.06) * (0.6 + eq);
    const set = zone ? lightSet : darkSet;
    const c = shade(set[Math.floor(r() * set.length) % set.length], range(r, 0.9, 1.08));
    list.push({ a: pos, b: Math.min(1, pos + w), c });
    pos += w;
    if (r() < 0.85) zone = !zone;
  }
  const prof: RGB[] = [];
  let bi = 0;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    while (bi < list.length - 1 && t > list[bi].b) bi++;
    const band = list[bi];
    const w = band.b - band.a;
    let c = band.c;
    const edge = w * 0.22;
    if (bi > 0 && t - band.a < edge) c = mix3(list[bi - 1].c, c, 0.5 + 0.5 * smoothstep(0, edge, t - band.a));
    if (bi < list.length - 1 && band.b - t < edge) c = mix3(list[bi + 1].c, c, 0.5 + 0.5 * smoothstep(0, edge, band.b - t));
    c = shade(c, 1 + 0.045 * Math.sin(((t - band.a) / w) * Math.PI * 2 * 3));
    prof.push(mix3(mean, c, contrast));
  }
  const storms: { lat: number; lon: number; a: number; b: number; color: RGB; spin: number }[] = [];
  const stormCount = venus ? 0 : Math.floor(range(r, icy ? 0 : 1, icy ? 2 : 4));
  for (let i = 0; i < stormCount; i++) {
    storms.push({
      lat: range(r, -0.6, 0.6),
      lon: range(r, -Math.PI, Math.PI),
      a: range(r, 0.08, i === 0 ? 0.28 : 0.12),
      b: 0,
      color: icy ? hex('1d2f6a') : r() < 0.6 ? hex('c0603a') : hex('efe6d8'),
      spin: range(r, 2, 5) * (r() < 0.5 ? 1 : -1),
    });
    storms[i].b = storms[i].a * range(r, 0.45, 0.6);
  }
  const turb = venus ? 0.12 : icy ? 0.04 : range(r, 0.06, 0.12);
  return (x, y, z, lat, lon) => {
    let la = lat, lo = lon;
    for (const st of storms) {
      let dlon = lo - st.lon;
      if (dlon > Math.PI) dlon -= 2 * Math.PI;
      if (dlon < -Math.PI) dlon += 2 * Math.PI;
      const dx = (dlon * Math.cos(st.lat)) / st.a;
      const dy = (la - st.lat) / st.b;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1.6) {
        const ang = st.spin * Math.pow(Math.max(0, 1 - d / 1.6), 2);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca;
        lo = st.lon + (rx * st.a) / Math.cos(st.lat);
        la = st.lat + ry * st.b;
      }
    }
    // Cylinder coordinates: noise stretched along the bands, no seam.
    const cx = Math.cos(lo), cz = Math.sin(lo);
    const warp = fbm(n1, cx * 1.8, la * 9, cz * 1.8, 5);
    const fine = fbm(n2, cx * 7, la * 46, cz * 7, 4);
    const edges = Math.abs(fbm(n3, cx * 3.5, la * 18, cz * 3.5, 4));
    const v = clamp((la / Math.PI + 0.5) + warp * turb * 0.25 + fine * turb * 0.05 + edges * turb * 0.04, 0, 0.999);
    let c = prof[Math.floor(v * N)];
    c = shade(c, 1 + fine * (venus ? 0.04 : 0.08));
    let stormEmit = 0;
    for (const st of storms) {
      let dlon = lon - st.lon;
      if (dlon > Math.PI) dlon -= 2 * Math.PI;
      if (dlon < -Math.PI) dlon += 2 * Math.PI;
      const dx = (dlon * Math.cos(st.lat)) / st.a;
      const dy = (lat - st.lat) / st.b;
      const d = Math.sqrt(dx * dx + dy * dy);
      const k = smoothstep(1.0, 0.5, d + fine * 0.15);
      c = mix3(c, st.color, k * 0.8);
      stormEmit += k;
    }
    const polar = smoothstep(1.15, 1.5, Math.abs(lat));
    c = mix3(c, shade(mean, icy ? 0.85 : 0.75), polar * 0.6);
    return { h: (warp * 0.5 + fine * 0.5) * 0.4 + stormEmit * 0.1, r: c[0], g: c[1], b: c[2], spec: 0, emit: 0 };
  };
}

function hslRgb(h: number, s: number, l: number): RGB {
  h = ((h % 1) + 1) % 1;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

function cloudSampler(spec: PlanetSpec): ((x: number, y: number, z: number, lat: number) => number) | null {
  const kind = spec.kind;
  if (kind === 'gas' || kind === 'icegiant' || kind === 'barren') return null;
  if ((kind === 'ice' || kind === 'lava') && !spec.atmosphere) return null;
  const s = spec.seed;
  const n1 = simplex3(s + 61), n2 = simplex3(s + 62), n3 = simplex3(s + 63);
  const r = rng(s + 82);
  const coverage =
    kind === 'ocean' ? range(r, 0.48, 0.58)
    : kind === 'terran' ? range(r, 0.5, 0.62)
    : kind === 'toxic' ? 0.05
    : kind === 'desert' ? range(r, 0.72, 0.85)
    : range(r, 0.62, 0.75);
  const toxic = kind === 'toxic';
  return (x, y, z, lat) => {
    // Swirl: rotate the sample point about the axis by an amount that varies with latitude and noise.
    const sw = fbm(n2, x * 1.3, y * 1.3, z * 1.3, 3) * 0.75 + Math.sin(lat * 3) * 0.35;
    const ca = Math.cos(sw), sa = Math.sin(sw);
    const qx = x * ca - z * sa, qz = x * sa + z * ca;
    const stretch = toxic ? 4 : 1.35;
    // Warped once more at small scale: billows and broken edges rather than smooth streaks.
    const wq = 0.12 * fbm(n3, x * 6, y * 6, z * 6, 3);
    const v = fbm(n1, qx * 2.2 + wq, y * 2.2 * stretch + wq, qz * 2.2 - wq, 7) * 0.5 + 0.5;
    const detail = fbm(n3, x * 14, y * 14, z * 14, 3);
    // Hadley cells: cloudier near the equator and at 60°, clearer at 30°.
    const band = 0.08 * Math.cos(lat * 6) + 0.03;
    const c = smoothstep(coverage - band, coverage - band + 0.28, v + detail * 0.06);
    return toxic ? 0.15 + 0.35 * c : c;
  };
}

export interface SurfaceRows {
  y0: number;
  y1: number;
  albedo: Uint8ClampedArray;
  data: Uint8ClampedArray;
  normal: Uint8ClampedArray;
}

/**
 * Rows [y0, y1) of the surface maps. The bake splits a planet into row bands
 * across several workers; normals are derived afterwards from all heights.
 */
export function bakeSurfaceRows(spec: PlanetSpec, width: number, y0: number, y1: number): SurfaceRows {
  const W = width, H = width / 2;
  const kind = spec.kind;
  const sampler =
    kind === 'terran' || kind === 'ocean' ? terranSampler(spec)
    : kind === 'desert' ? desertSampler(spec)
    : kind === 'ice' ? iceSampler(spec)
    : kind === 'lava' ? lavaSampler(spec)
    : kind === 'barren' ? barrenSampler(spec)
    : null;
  const bands = kind === 'gas' || kind === 'icegiant' || kind === 'toxic' ? bandSampler(spec, kind === 'toxic') : null;
  const cloud = cloudSampler(spec);
  // One row of heights either side, for the normals at the band's edges.
  const hy0 = Math.max(0, y0 - 1), hy1 = Math.min(H, y1 + 1);
  const n = (y1 - y0) * W;
  const heights = new Float32Array((hy1 - hy0) * W);
  const albedo = new Uint8ClampedArray(n * 4);
  const data = new Uint8ClampedArray(n * 4);
  const sRGB = (v: number) => Math.round(clamp(v) * 255);
  for (let y = hy0; y < hy1; y++) {
    if (y >= y0 && y < y1) continue;
    const lat = ((y + 0.5) / H - 0.5) * Math.PI;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      const px = cl * Math.cos(lon), py = sl, pz = cl * Math.sin(lon);
      heights[(y - hy0) * W + x] = (bands ? bands(px, py, pz, lat, lon) : sampler!(px, py, pz, lat)).h;
    }
  }
  for (let y = y0; y < y1; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      const px = cl * Math.cos(lon), py = sl, pz = cl * Math.sin(lon);
      const smp = bands ? bands(px, py, pz, lat, lon) : sampler!(px, py, pz, lat);
      const i = (y - y0) * W + x;
      heights[(y - hy0) * W + x] = smp.h;
      albedo[i * 4] = sRGB(smp.r);
      albedo[i * 4 + 1] = sRGB(smp.g);
      albedo[i * 4 + 2] = sRGB(smp.b);
      albedo[i * 4 + 3] = 255;
      data[i * 4] = cloud ? sRGB(cloud(px, py, pz, lat)) : 0;
      data[i * 4 + 1] = sRGB(smp.spec);
      data[i * 4 + 2] = sRGB(smp.emit);
      data[i * 4 + 3] = 255;
    }
  }
  return { y0, y1, albedo, data, normal: bakeNormalRows(heights, hy0, W, H, spec.relief, y0, y1) };
}

/** Object-space normals from a height field on the sphere. */
export function bakeNormals(heights: Float32Array, W: number, H: number, relief: number): Uint8ClampedArray {
  return bakeNormalRows(heights, 0, W, H, relief, 0, H);
}

/**
 * Normals for rows [y0, y1). `heights` holds rows from `hy0` on and must
 * include one row above and below the range (where the planet has them).
 */
export function bakeNormalRows(heights: Float32Array, hy0: number, W: number, H: number, relief: number, y0: number, y1: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * (y1 - y0) * 4);
  // Heights are roughly in [-1, 1]; relief is the displacement as a fraction of the radius.
  const pos = (x: number, y: number, o: Float64Array) => {
    const xx = (x + W) % W;
    const yy = Math.max(0, Math.min(H - 1, y));
    const lat = ((yy + 0.5) / H - 0.5) * Math.PI;
    const lon = ((xx + 0.5) / W - 0.5) * 2 * Math.PI;
    const r = 1 + relief * heights[(yy - hy0) * W + xx];
    o[0] = r * Math.cos(lat) * Math.cos(lon);
    o[1] = r * Math.sin(lat);
    o[2] = r * Math.cos(lat) * Math.sin(lon);
  };
  const e = new Float64Array(3), w = new Float64Array(3), n = new Float64Array(3), s = new Float64Array(3);
  for (let y = y0; y < y1; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      const ux = Math.cos(lat) * Math.cos(lon), uy = Math.sin(lat), uz = Math.cos(lat) * Math.sin(lon);
      pos(x + 1, y, e);
      pos(x - 1, y, w);
      pos(x, y + 1, n);
      pos(x, y - 1, s);
      const tx = e[0] - w[0], ty = e[1] - w[1], tz = e[2] - w[2];
      const bx = n[0] - s[0], by = n[1] - s[1], bz = n[2] - s[2];
      let nx = ty * bz - tz * by, ny = tz * bx - tx * bz, nz = tx * by - ty * bx;
      let len = Math.hypot(nx, ny, nz);
      if (len < 1e-12 || nx * ux + ny * uy + nz * uz <= 0) {
        // Degenerate at the poles: fall back to the sphere's own normal.
        if (len > 1e-12 && nx * ux + ny * uy + nz * uz < 0) {
          nx = -nx; ny = -ny; nz = -nz;
        } else {
          nx = ux; ny = uy; nz = uz; len = 1;
        }
      }
      // Fade relief out near the poles where the grid collapses.
      const pole = smoothstep(0.985, 0.999, Math.abs(uy));
      nx = lerp(nx / len, ux, pole);
      ny = lerp(ny / len, uy, pole);
      nz = lerp(nz / len, uz, pole);
      len = Math.hypot(nx, ny, nz);
      const i = ((y - y0) * W + x) * 4;
      out[i] = Math.round((nx / len) * 127.5 + 127.5);
      out[i + 1] = Math.round((ny / len) * 127.5 + 127.5);
      out[i + 2] = Math.round((nz / len) * 127.5 + 127.5);
      out[i + 3] = 255;
    }
  }
  return out;
}

export function bakeMoon(spec: PlanetSpec, moon: MoonSpec, width: number): SurfaceMaps {
  const W = width, H = width / 2;
  const sampler = barrenSampler(spec, moon.seed, moon.icy);
  const heights = new Float32Array(W * H);
  const albedo = new Uint8ClampedArray(W * H * 4);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      const smp = sampler(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), lat);
      const i = y * W + x;
      heights[i] = smp.h;
      albedo[i * 4] = Math.round(clamp(smp.r) * 255);
      albedo[i * 4 + 1] = Math.round(clamp(smp.g) * 255);
      albedo[i * 4 + 2] = Math.round(clamp(smp.b) * 255);
      albedo[i * 4 + 3] = 255;
      data[i * 4 + 3] = 255;
    }
  }
  return { width: W, height: H, albedo, normal: bakeNormals(heights, W, H, 0.03), data };
}

/** Ring profile: RGBA over radius (inner -> outer), alpha = optical density. */
export function bakeRing(ring: RingSpec): Uint8Array {
  const N = 1024;
  const out = new Uint8Array(N * 4);
  const n = simplex3(ring.seed);
  const r = rng(ring.seed + 5);
  const gaps: { at: number; w: number; depth: number }[] = [];
  const gapCount = 1 + Math.floor(r() * 4);
  for (let i = 0; i < gapCount; i++) gaps.push({ at: range(r, 0.2, 0.9), w: range(r, 0.004, i === 0 ? 0.04 : 0.015), depth: range(r, 0.7, 1) });
  const innerFade = range(r, 0.05, 0.25);
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    let d = 0.55 + 0.25 * fbm(n, t * 6, 0.5, 0.1, 3) + 0.2 * fbm(n, t * 60, 1.5, 0.3, 3) + 0.12 * n(t * 260, 2.5, 0.7);
    d *= smoothstep(0, innerFade, t) * (0.35 + 0.65 * smoothstep(0, 0.4, t)) * smoothstep(1, 0.96, t);
    for (const g of gaps) d *= 1 - g.depth * smoothstep(g.w, g.w * 0.3, Math.abs(t - g.at));
    d = clamp(d * ring.opacity);
    const c = mix3(ring.colorB, ring.colorA, clamp(0.5 + 0.5 * fbm(n, t * 9, 3.3, 1.1, 3) + (t - 0.5) * 0.4));
    out[i * 4] = Math.round(clamp(c[0]) * 255);
    out[i * 4 + 1] = Math.round(clamp(c[1]) * 255);
    out[i * 4 + 2] = Math.round(clamp(c[2]) * 255);
    out[i * 4 + 3] = Math.round(d * 255);
  }
  return out;
}

/**
 * Asteroid belt: per rock position (belt plane, around the star), rotation,
 * scale and shape variant: 8 floats each. Dust: 4 floats each (position, size).
 */
export function bakeBelt(belt: BeltSpec): { rocks: Float32Array; dust: Float32Array } {
  const r = rng(belt.seed);
  const gauss = () => {
    const u = Math.max(1e-9, r()), v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const rocks = new Float32Array(belt.count * 8);
  for (let i = 0; i < belt.count; i++) {
    const a = r() * Math.PI * 2;
    const rad = belt.radius + gauss() * belt.width * 0.35;
    const o = i * 8;
    rocks[o] = Math.cos(a) * rad;
    rocks[o + 1] = gauss() * belt.thickness * 0.5;
    rocks[o + 2] = Math.sin(a) * rad;
    rocks[o + 3] = r() * Math.PI * 2;
    rocks[o + 4] = r() * Math.PI * 2;
    rocks[o + 5] = r() * Math.PI * 2;
    // Mostly small, a few large: a power law.
    rocks[o + 6] = 0.035 + 0.32 * Math.pow(r(), 7) + 0.05 * r();
    rocks[o + 7] = Math.floor(r() * 4);
  }
  const dust = new Float32Array(belt.dust * 4);
  for (let i = 0; i < belt.dust; i++) {
    const a = r() * Math.PI * 2;
    const rad = belt.radius + gauss() * belt.width * 0.45;
    const o = i * 4;
    dust[o] = Math.cos(a) * rad;
    dust[o + 1] = gauss() * belt.thickness * 0.7;
    dust[o + 2] = Math.sin(a) * rad;
    dust[o + 3] = 0.5 + r() * 1.2;
  }
  return { rocks, dust };
}

// --- the sky ------------------------------------------------------------------
// Denser than any real sky, on purpose: a broad, grainy Milky Way with dust
// lanes, nebulae, small far galaxies, star clusters, and a few novae.

type Dir = [number, number, number];

interface SkyLayout {
  gn: Dir; // galactic pole
  gc: Dir; // galactic centre
  nebulae: { d: Dir; r: number; a: RGB; b: RGB; k: number; seed: number }[];
  galaxies: { d: Dir; u: Dir; v: Dir; r: number; q: number; k: number }[];
}

function unit(x: number, y: number, z: number): Dir {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
function cross3(a: Dir, b: Dir): Dir {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function randomDir(r: () => number): Dir {
  const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return [s * Math.cos(a), u, s * Math.sin(a)];
}
/** A direction near the galactic plane (spread in latitude). */
function bandDir(r: () => number, L: SkyLayout, spread: number): Dir {
  const e2 = cross3(L.gn, L.gc);
  const a = r() * Math.PI * 2;
  const b = (r() * 2 - 1) * spread;
  return unit(
    (L.gc[0] * Math.cos(a) + e2[0] * Math.sin(a)) * Math.cos(b) + L.gn[0] * Math.sin(b),
    (L.gc[1] * Math.cos(a) + e2[1] * Math.sin(a)) * Math.cos(b) + L.gn[1] * Math.sin(b),
    (L.gc[2] * Math.cos(a) + e2[2] * Math.sin(a)) * Math.cos(b) + L.gn[2] * Math.sin(b)
  );
}

function skyLayout(seed: number): SkyLayout {
  const r = rng(seed);
  const th = r() * Math.PI * 2, ph = range(r, 0.35, 1.1);
  const gn = unit(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
  const gc = unit(...cross3(gn, Math.abs(gn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const L: SkyLayout = { gn, gc, nebulae: [], galaxies: [] };
  const palette: RGB[] = [
    [1, 0.22, 0.32], // hydrogen-alpha
    [0.15, 0.85, 0.78], // oxygen
    [0.3, 0.48, 1], // reflection
    [0.72, 0.32, 1], // violet
    [1, 0.55, 0.25], // warm dust
  ];
  const nCount = 18 + Math.floor(r() * 6);
  for (let i = 0; i < nCount; i++) {
    const d = r() < 0.5 ? bandDir(r, L, 0.3) : randomDir(r);
    const a = palette[Math.floor(r() * palette.length)];
    const b = palette[Math.floor(r() * palette.length)];
    L.nebulae.push({ d, r: range(r, 0.04, i < 6 ? 0.34 : 0.16), a, b, k: range(r, 0.05, 0.14), seed: Math.floor(r() * 1e9) });
  }
  for (let i = 0; i < 26; i++) {
    const d = randomDir(r);
    const t = unit(...cross3(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const b = cross3(d, t);
    const ang = r() * Math.PI;
    const u: Dir = [t[0] * Math.cos(ang) + b[0] * Math.sin(ang), t[1] * Math.cos(ang) + b[1] * Math.sin(ang), t[2] * Math.cos(ang) + b[2] * Math.sin(ang)];
    L.galaxies.push({ d, u, v: cross3(d, u), r: range(r, 0.003, 0.012), q: range(r, 0.2, 0.9), k: range(r, 0.15, 0.45) });
  }
  return L;
}

/** Rows [y0, y1) of the equirectangular sky, sRGB with dither. */
export function bakeSkyRows(seed: number, W: number, y0: number, y1: number): Uint8ClampedArray {
  const H = W / 2;
  const L = skyLayout(seed);
  const n1 = simplex3(seed + 1), n2 = simplex3(seed + 2), n3 = simplex3(seed + 3), n4 = simplex3(seed + 4);
  const px = new Uint8ClampedArray((y1 - y0) * W * 4);
  const dither = rng(seed + 9 + y0);
  const out = (v: number) => Math.round(Math.pow(clamp(v), 1 / 2.2) * 255 + dither() - 0.5);
  for (let y = y0; y < y1; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      const dx = Math.cos(lat) * Math.cos(lon), dy = Math.sin(lat), dz = Math.cos(lat) * Math.sin(lon);
      const b = dx * L.gn[0] + dy * L.gn[1] + dz * L.gn[2];
      const toC = dx * L.gc[0] + dy * L.gc[1] + dz * L.gc[2];
      const core = Math.exp(-(1 - toC) * 2.6);
      // Broad band, wider and brighter toward the centre; a wide faint skirt.
      const width = 0.2 + 0.14 * core;
      const band = Math.exp(-(b * b) / (width * width));
      const skirt = Math.exp(-(b * b) / 0.36);
      const clumps = 0.45 + 0.55 * (fbm(n1, dx * 3.5, dy * 3.5, dz * 3.5, 6) * 0.5 + 0.5);
      // Star clouds at a scale the texture can hold (fine sparkle comes from the point stars).
      const grain = Math.pow(clamp(fbm(n4, dx * 18, dy * 18, dz * 18, 4) * 0.5 + 0.5), 1.6);
      const laneN = fbm(n2, dx * 5 + 1.3, dy * 5, dz * 5, 6);
      const lanes = smoothstep(-0.05, 0.4, laneN + 0.15) * Math.exp(-(b * b) / 0.012);
      const stars = band * clumps * (0.55 + 0.9 * grain) * (0.3 + core * 1.3) * (1 - lanes * 0.88);
      const warm = clamp(core * 1.1);
      // Blue-white arms, a golden core.
      let cR = stars * lerp(0.55, 1.0, warm) * 0.05 + skirt * 0.005;
      let cG = stars * lerp(0.68, 0.82, warm) * 0.05 + skirt * 0.005;
      let cB = stars * lerp(1.0, 0.58, warm) * 0.05 + skirt * 0.009;
      // Faint coloured haze everywhere, so no part of the sky is empty black.
      const hz = fbm(n3, dx * 1.6 + 7, dy * 1.6, dz * 1.6, 4) * 0.5 + 0.5;
      const hzT = fbm(n2, dx * 1.1, dy * 1.1 + 3, dz * 1.1, 3) * 0.5 + 0.5;
      const haze = Math.pow(hz, 2.5) * 0.02;
      cR += haze * lerp(0.35, 0.9, hzT);
      cG += haze * lerp(0.3, 0.45, hzT);
      cB += haze * lerp(0.85, 0.75, hzT);
      // Dust glowing faintly brown where it is thickest.
      cR += lanes * band * 0.006;
      cG += lanes * band * 0.003;
      for (const nb of L.nebulae) {
        const cd = dx * nb.d[0] + dy * nb.d[1] + dz * nb.d[2];
        const ang = Math.acos(Math.min(1, cd));
        if (ang > nb.r * 2.2) continue;
        const f = Math.exp(-(ang / nb.r) * (ang / nb.r) * 1.6);
        const sx = dx * 9 + nb.seed % 97, sy = dy * 9, sz = dz * 9;
        const body = clamp(fbm(n3, sx, sy, sz, 5) * 0.6 + 0.55);
        const fil = Math.pow(ridged(n3, sx * 1.7, sy * 1.7, sz * 1.7, 4), 3);
        const mixT = clamp(fbm(n1, sx * 0.6, sy * 0.6 + 4, sz * 0.6, 3) * 0.8 + 0.5);
        const v = f * (body * body * 0.8 + fil * 0.9) * nb.k;
        cR += lerp(nb.a[0], nb.b[0], mixT) * v;
        cG += lerp(nb.a[1], nb.b[1], mixT) * v;
        cB += lerp(nb.a[2], nb.b[2], mixT) * v;
      }
      for (const g of L.galaxies) {
        const cd = dx * g.d[0] + dy * g.d[1] + dz * g.d[2];
        if (cd < Math.cos(g.r * 4)) continue;
        const pu = (dx * g.u[0] + dy * g.u[1] + dz * g.u[2]) / g.r;
        const pv = (dx * g.v[0] + dy * g.v[1] + dz * g.v[2]) / (g.r * g.q);
        const rr = pu * pu + pv * pv;
        const v = (Math.exp(-rr * 3) * 0.7 + Math.exp(-rr * 0.6) * 0.3) * g.k;
        cR += v * 1.0;
        cG += v * 0.92;
        cB += v * 0.82;
      }
      const i = ((y - y0) * W + x) * 4;
      px[i] = out(cR + 0.0015);
      px[i + 1] = out(cG + 0.0018);
      px[i + 2] = out(cB + 0.0028);
      px[i + 3] = 255;
    }
  }
  return px;
}

/**
 * Point stars (7 floats: direction, brightness, colour) with clusters, and
 * novae (8 floats: direction, size in px, colour, phase).
 */
export function bakeStarfield(seed: number): { stars: Float32Array; novae: Float32Array } {
  const L = skyLayout(seed);
  const r = rng(seed + 17);
  const COUNT = 60000;
  const stars = new Float32Array(COUNT * 7);
  const tempColor = (temp: number): RGB => {
    const t = temp / 100;
    const cr = t <= 66 ? 1 : Math.min(1, 1.29 * Math.pow(t - 60, -0.133));
    const cg = t <= 66 ? Math.min(1, Math.max(0, 0.39 * Math.log(t) - 0.63)) : Math.min(1, 1.13 * Math.pow(t - 60, -0.0755));
    const cb = t >= 66 ? 1 : t <= 19 ? 0 : Math.min(1, Math.max(0, 0.543 * Math.log(t - 10) - 1.196));
    return [cr, cg, cb];
  };
  const clusters = Array.from({ length: 9 }, () => ({ d: r() < 0.7 ? bandDir(r, L, 0.2) : randomDir(r), s: range(r, 0.01, 0.04) }));
  for (let i = 0; i < COUNT; i++) {
    let d: Dir;
    const kind = r();
    if (kind < 0.08) {
      // A member of a cluster.
      const c = clusters[Math.floor(r() * clusters.length)];
      const g = randomDir(r);
      const k = c.s * Math.sqrt(-2 * Math.log(Math.max(1e-6, r())));
      d = unit(c.d[0] + g[0] * k, c.d[1] + g[1] * k, c.d[2] + g[2] * k);
    } else if (kind < 0.6) {
      d = bandDir(r, L, 0.22 * Math.sqrt(-2 * Math.log(Math.max(1e-6, r()))) * 0.6);
    } else {
      d = randomDir(r);
    }
    const mag = Math.pow(r(), 10);
    const c = tempColor(3200 + Math.pow(r(), 1.6) * 10000);
    const o = i * 7;
    stars[o] = d[0]; stars[o + 1] = d[1]; stars[o + 2] = d[2];
    stars[o + 3] = 0.16 + mag * 3.8;
    stars[o + 4] = c[0]; stars[o + 5] = c[1]; stars[o + 6] = c[2];
  }
  const NOVAE = 24;
  const novae = new Float32Array(NOVAE * 8);
  const hues: RGB[] = [[0.7, 0.82, 1], [1, 0.62, 0.75], [1, 0.8, 0.5], [0.55, 1, 0.92], [0.85, 0.7, 1]];
  for (let i = 0; i < NOVAE; i++) {
    const d = r() < 0.5 ? bandDir(r, L, 0.3) : randomDir(r);
    const c = hues[Math.floor(r() * hues.length)];
    const o = i * 8;
    novae[o] = d[0]; novae[o + 1] = d[1]; novae[o + 2] = d[2];
    novae[o + 3] = range(r, 14, 46);
    novae[o + 4] = c[0]; novae[o + 5] = c[1]; novae[o + 6] = c[2];
    novae[o + 7] = r() * 100;
  }
  return { stars, novae };
}

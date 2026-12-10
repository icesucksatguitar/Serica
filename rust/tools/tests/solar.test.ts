// Tests for the solar system's bake (src/solar): the generator must be
// deterministic from its seed, split bakes must equal whole ones, and the
// atmosphere tables must be physically sane.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import {
  AUX_T_MU0,
  AUX_W,
  SCATTER_NH,
  SCATTER_NSD,
  SCATTER_NSN,
  bakeAtmosphere,
  bakeAtmosphereSlice,
  texelToH,
  toHalf,
} from '../../src/solar/atmosphere';
import { SLOT_ORDER, makePlanetSpec, makeStarSpec, nextSlot, slotRadius } from '../../src/solar/planetSpec';
import { bakeBelt, bakeRing, bakeSurfaceRows } from '../../src/solar/surfaces';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

test('half floats round-trip within half precision', () => {
  for (const v of [0, 1, 0.5, 3.14159, 1e-3, 6e-5, 1e-6, 1234.5, 65504]) {
    const back = fromHalf(toHalf(v));
    assert.ok(Math.abs(back - v) <= Math.max(1e-7, Math.abs(v) * 1e-3), `${v} -> ${back}`);
  }
  assert.equal(fromHalf(toHalf(1e9)), 65504, 'clamps to the largest finite half');
});

test('a planet is the same every time it is made from its seed', () => {
  for (const slot of [0, 2, 4, 6]) {
    const a = makePlanetSpec(12345 + slot, slot, []);
    const b = makePlanetSpec(12345 + slot, slot, []);
    assert.deepEqual(a, b);
  }
});

test('neighbouring belts do not change the rest of a planet (re-bakes stay the same world)', () => {
  for (let seed = 1; seed < 40; seed++) {
    const a = makePlanetSpec(seed, 3, []);
    const b = makePlanetSpec(seed, 3, [3]);
    assert.equal(b.belt, null);
    assert.deepEqual({ ...a, belt: null }, { ...b, belt: null });
  }
});

test('orbit slots fill temperate first and never repeat', () => {
  assert.equal(nextSlot([]), SLOT_ORDER[0]);
  const used: number[] = [];
  for (let i = 0; i < 20; i++) {
    const s = nextSlot(used);
    assert.ok(!used.includes(s));
    used.push(s);
  }
  assert.ok(slotRadius(1) > slotRadius(0));
});

test('planets fit between their neighbours (rings and moons inside the orbit gap)', () => {
  for (let seed = 1; seed < 200; seed++) {
    for (const slot of [0, 1, 2, 3, 4, 5, 6]) {
      const p = makePlanetSpec(seed * 7919 + slot, slot, []);
      const reach = Math.max(p.radius * (p.ring?.outer ?? 1), ...p.moons.map((m) => m.orbit + m.radius));
      const gap = slot === 0 ? slotRadius(0) : slotRadius(slot) - slotRadius(slot - 1);
      assert.ok(reach < gap * 0.5, `slot ${slot} seed ${seed}: reach ${reach.toFixed(1)} vs gap ${gap.toFixed(1)}`);
    }
  }
});

test('star colour is a normalised black body', () => {
  const s = makeStarSpec(99);
  assert.ok(Math.max(...s.color) === 1 && Math.min(...s.color) > 0.3);
});

// An Earth-like atmosphere for the physics checks.
const earth = (() => {
  for (let seed = 1; ; seed++) {
    const p = makePlanetSpec(seed, 2, []);
    if (p.kind === 'terran' && p.atmosphere) return p.atmosphere;
  }
})();
const atmo = bakeAtmosphere(earth);
const at = (arr: Uint16Array, ix: number, iy: number, iz: number) => {
  const o = (ix + SCATTER_NH * (iy + SCATTER_NSD * iz)) * 4;
  return [fromHalf(arr[o]), fromHalf(arr[o + 1]), fromHalf(arr[o + 2])];
};

test('atmosphere tables are finite and non-negative', () => {
  for (const arr of [atmo.scatterR, atmo.scatterM, atmo.aux]) {
    for (let i = 0; i < arr.length; i++) {
      const v = fromHalf(arr[i]);
      assert.ok(Number.isFinite(v) && v >= 0, `bad value ${v} at ${i}`);
    }
  }
});

test('ground transmittance is within [0, 1], zero below the horizon, rising with the sun', () => {
  let prev = -1;
  for (let i = 0; i < AUX_W; i++) {
    const mu = AUX_T_MU0 + (1 - AUX_T_MU0) * (i / (AUX_W - 1));
    const t = fromHalf(atmo.aux[i * 4 + 2]);
    assert.ok(t >= 0 && t <= 1.0005);
    if (mu < -0.02) assert.equal(t, 0);
    assert.ok(t >= prev - 1e-3, 'monotonic in mu');
    prev = t;
  }
  // Red gets through better than blue (why sunsets are red).
  const i = Math.round(((0.05 - AUX_T_MU0) / (1 - AUX_T_MU0)) * (AUX_W - 1));
  assert.ok(fromHalf(atmo.aux[i * 4]) > fromHalf(atmo.aux[i * 4 + 2]));
});

test('Rayleigh light is blue, and the limb glows brighter than the view straight down', () => {
  const mid = Math.floor(SCATTER_NSN / 2);
  // dot(sun, ray) < 0: the sun is behind the camera, so the ground below is in daylight.
  const sunUp = Math.floor(SCATTER_NSD / 4);
  const down = at(atmo.scatterR, 0, sunUp, mid); // through the centre of the disc
  const limb = at(atmo.scatterR, SCATTER_NH / 2 + 2, sunUp, mid);
  assert.ok(down[2] > down[0], 'blue over red');
  assert.ok(limb[2] > down[2], 'limb brighter');
});

test('the planet shades its own air: no scattered sunlight on the far side of the night limb', () => {
  // Limb ray, sun straight behind the planet relative to the ray's closest point (sn = -1).
  const v = at(atmo.scatterR, SCATTER_NH / 2 + 1, Math.floor(SCATTER_NSD / 2), 0);
  const lit = at(atmo.scatterR, SCATTER_NH / 2 + 1, Math.floor(SCATTER_NSD / 2), SCATTER_NSN - 1);
  assert.ok(v[2] < lit[2] * 0.05, `${v[2]} vs ${lit[2]}`);
});

test('impact parameter covers the ground half and the limb half', () => {
  assert.equal(texelToH(0, earth.Rg, earth.Rt), 0);
  assert.ok(Math.abs(texelToH(SCATTER_NH / 2 - 1, earth.Rg, earth.Rt) - earth.Rg) < 1e-6);
  assert.ok(Math.abs(texelToH(SCATTER_NH - 1, earth.Rg, earth.Rt) - earth.Rt) < 1e-6);
});

test('atmosphere slabs baked apart equal the whole table', () => {
  const a = bakeAtmosphereSlice(earth, 0, 20, true);
  const b = bakeAtmosphereSlice(earth, 20, SCATTER_NSN, false);
  const slab = SCATTER_NH * SCATTER_NSD * 4;
  assert.deepEqual(a.scatterR, atmo.scatterR.subarray(0, 20 * slab));
  assert.deepEqual(b.scatterM, atmo.scatterM.subarray(20 * slab));
  assert.deepEqual(a.aux, atmo.aux);
  assert.equal(b.aux, null);
});

test('surface row bands baked apart equal one band (normals included)', () => {
  for (const seed of [3, 8, 21]) {
    const spec = { ...makePlanetSpec(seed, 2, []), textureWidth: 64 };
    const whole = bakeSurfaceRows(spec, 64, 0, 32);
    const top = bakeSurfaceRows(spec, 64, 0, 13);
    const bottom = bakeSurfaceRows(spec, 64, 13, 32);
    for (const k of ['albedo', 'data', 'normal'] as const) {
      const joined = new Uint8ClampedArray(whole[k].length);
      joined.set(top[k], 0);
      joined.set(bottom[k], top[k].length);
      assert.deepEqual(joined, whole[k], `${k} for seed ${seed}`);
    }
  }
});

test('rings and belts bake from their own seeds', () => {
  for (let seed = 1; seed < 400; seed++) {
    const p = makePlanetSpec(seed, 4, []);
    if (!p.ring) continue;
    const r = bakeRing(p.ring);
    assert.equal(r.length, 1024 * 4);
    assert.deepEqual(r, bakeRing(p.ring));
    let alpha = 0;
    for (let i = 3; i < r.length; i += 4) alpha += r[i];
    assert.ok(alpha > 0);
    break;
  }
  for (let seed = 1; seed < 400; seed++) {
    const p = makePlanetSpec(seed, 3, []);
    if (!p.belt) continue;
    const b = bakeBelt(p.belt);
    assert.equal(b.rocks.length, p.belt.count * 8);
    assert.deepEqual(b.rocks, bakeBelt(p.belt).rocks);
    break;
  }
});

console.log(`solar: ${passed} passed`);

// Planets live in IndexedDB, keyed by space id. A planet is baked exactly
// once, when its space is created (or, for spaces that existed before the
// solar system, the first time the system sees them), and read back from
// then on. Bakes run one at a time in a worker.

import { SCATTER_NH, SCATTER_NSD, SCATTER_NSN } from './atmosphere';
import { makePlanetSpec, makeStarSpec, nextSlot } from './planetSpec';
import type { BakeRequest, BakeResponse, PlanetRecord, SystemRecord } from './types';

const DB_NAME = 'serica-solar';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('planets')) d.createObjectStore('planets', { keyPath: 'spaceId' });
        if (!d.objectStoreNames.contains('system')) d.createObjectStore('system', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = run(t.objectStore(store));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

// --- worker pool -------------------------------------------------------------------
// A planet bake is split into row bands and atmosphere slabs that run on
// several workers at once, then one worker assembles and encodes the result.
// The pool is created for a bake and closed a while after the last one.

type JobRequest = BakeRequest extends infer R ? (R extends BakeRequest ? Omit<R, 'job'> : never) : never;
interface PoolWorker {
  worker: Worker;
  busy: number;
}
let pool: PoolWorker[] = [];
let poolIdle = 0;
let jobSeq = 0;
const waiting = new Map<number, { resolve: (r: BakeResponse) => void; reject: (e: Error) => void; owner: PoolWorker }>();
const POOL_SIZE = Math.max(2, Math.min(6, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) - 1));

function spawn(): PoolWorker {
  const pw: PoolWorker = {
    worker: new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module', name: 'serica-planet-bake' }),
    busy: 0,
  };
  pw.worker.onmessage = (e: MessageEvent<BakeResponse>) => {
    const w = waiting.get(e.data.job);
    if (!w) return;
    waiting.delete(e.data.job);
    pw.busy--;
    if (e.data.type === 'error') w.reject(new Error(e.data.message));
    else w.resolve(e.data);
  };
  pw.worker.onerror = (e) => {
    for (const [job, w] of waiting) {
      if (w.owner !== pw) continue;
      waiting.delete(job);
      w.reject(new Error(e.message || 'bake worker failed'));
    }
    pw.worker.terminate();
    pool = pool.filter((p) => p !== pw);
  };
  return pw;
}

function runJob(req: JobRequest, transfer: Transferable[] = []): Promise<BakeResponse> {
  window.clearTimeout(poolIdle);
  while (pool.length < POOL_SIZE) pool.push(spawn());
  const pw = pool.reduce((a, b) => (b.busy < a.busy ? b : a));
  pw.busy++;
  const job = ++jobSeq;
  return new Promise<BakeResponse>((resolve, reject) => {
    waiting.set(job, { resolve, reject, owner: pw });
    pw.worker.postMessage({ ...req, job } as BakeRequest, transfer);
  }).finally(() => {
    if (waiting.size === 0) {
      window.clearTimeout(poolIdle);
      // Nothing left to bake: give the threads and their memory back.
      poolIdle = window.setTimeout(() => {
        if (waiting.size) return;
        for (const p of pool) p.worker.terminate();
        pool = [];
      }, 20_000);
    }
  });
}

/** Bumped when the stored tables or maps change shape: older planets are re-baked from their own seed. */
export const BAKE_FORMAT = 4;

async function bakePlanet(spaceId: string, seed: number, slot: number, beltSlotsUsed: number[]): Promise<PlanetRecord> {
  const startedAt = Date.now();
  const spec = makePlanetSpec(seed, slot, beltSlotsUsed);
  const W = spec.textureWidth, H = W / 2;
  const bands = POOL_SIZE * 3;
  const rowJobs: Promise<BakeResponse>[] = [];
  for (let i = 0; i < bands; i++) {
    const y0 = Math.floor((H * i) / bands), y1 = Math.floor((H * (i + 1)) / bands);
    rowJobs.push(runJob({ type: 'rows', spec, width: W, y0, y1 }));
  }
  const atmoJobs: Promise<BakeResponse>[] = [];
  if (spec.atmosphere) {
    const slabs = POOL_SIZE * 2;
    for (let i = 0; i < slabs; i++) {
      const iz0 = Math.floor((SCATTER_NSN * i) / slabs), iz1 = Math.floor((SCATTER_NSN * (i + 1)) / slabs);
      atmoJobs.push(runJob({ type: 'atmo', params: spec.atmosphere, iz0, iz1, withAux: i === 0 }));
    }
  }
  const extrasJob = runJob({ type: 'extras', spec });

  const rows = await Promise.all(rowJobs);
  const albedo = new Uint8ClampedArray(W * H * 4);
  const data = new Uint8ClampedArray(W * H * 4);
  const normal = new Uint8ClampedArray(W * H * 4);
  for (const r of rows) {
    if (r.type !== 'rows') throw new Error('unexpected bake result');
    albedo.set(r.albedo, r.y0 * W * 4);
    data.set(r.data, r.y0 * W * 4);
    normal.set(r.normal, r.y0 * W * 4);
  }
  const enc = (rgba: Uint8ClampedArray, lossless: boolean) => runJob({ type: 'encode', rgba, width: W, liteWidth: 512, lossless }, [rgba.buffer]);
  const encodes = Promise.all([enc(albedo, false), enc(normal, true), enc(data, true)]);

  let atmo: PlanetRecord['atmo'] = null;
  if (spec.atmosphere) {
    const slabSize = SCATTER_NH * SCATTER_NSD * 4;
    const scatterR = new Uint16Array(slabSize * SCATTER_NSN);
    const scatterM = new Uint16Array(slabSize * SCATTER_NSN);
    let aux: Uint16Array | null = null;
    for (const a of await Promise.all(atmoJobs)) {
      if (a.type !== 'atmo') throw new Error('unexpected bake result');
      scatterR.set(a.scatterR, a.iz0 * slabSize);
      scatterM.set(a.scatterM, a.iz0 * slabSize);
      if (a.aux) aux = a.aux;
    }
    atmo = { scatterR, scatterM, aux: aux! };
  }
  const [[ea, en, ed], ex] = await Promise.all([encodes, extrasJob]);
  if (ea.type !== 'encode' || en.type !== 'encode' || ed.type !== 'encode' || ex.type !== 'extras') throw new Error('unexpected bake result');
  return {
    spaceId,
    format: BAKE_FORMAT,
    createdAt: Date.now(),
    bakeMs: Date.now() - startedAt,
    spec,
    maps: {
      full: { albedo: ea.full, normal: en.full, data: ed.full, width: W },
      lite: { albedo: ea.lite, normal: en.lite, data: ed.lite, width: 512 },
    },
    atmo,
    ring: ex.ring,
    moons: ex.moons,
    belt: ex.belt,
  };
}

/** Bakes run strictly one after another, so slot allocation never races. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

const randomSeed = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] & 0x7fffffff;
};

// --- change notifications ------------------------------------------------------

type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((fn) => fn());

// --- system ------------------------------------------------------------------------

/** Bumped when the sky's layout changes: the system keeps its star and seed, the sky is re-baked. */
export const SKY_FORMAT = 4;
const SKY_WIDTH = 4096;

async function bakeSystem(seed: number): Promise<SystemRecord> {
  const H = SKY_WIDTH / 2;
  const bands = POOL_SIZE * 3;
  const rowJobs: Promise<BakeResponse>[] = [];
  for (let i = 0; i < bands; i++) {
    const y0 = Math.floor((H * i) / bands), y1 = Math.floor((H * (i + 1)) / bands);
    rowJobs.push(runJob({ type: 'skyRows', seed, width: SKY_WIDTH, y0, y1 }));
  }
  const starsJob = runJob({ type: 'stars', seed });
  const pixels = new Uint8ClampedArray(SKY_WIDTH * H * 4);
  for (const r of await Promise.all(rowJobs)) {
    if (r.type !== 'skyRows') throw new Error('unexpected bake result');
    pixels.set(r.pixels, r.y0 * SKY_WIDTH * 4);
  }
  // Lossless: lossy WebP turns faint gradients into blocks.
  const [enc, st] = await Promise.all([
    runJob({ type: 'encode', rgba: pixels, width: SKY_WIDTH, liteWidth: 0, lossless: true }, [pixels.buffer]),
    starsJob,
  ]);
  if (enc.type !== 'encode' || st.type !== 'stars') throw new Error('unexpected bake result');
  return { key: 'system', format: SKY_FORMAT, createdAt: Date.now(), star: makeStarSpec(seed), sky: enc.full, skyWidth: SKY_WIDTH, stars: st.stars, novae: st.novae };
}

let systemPromise: Promise<SystemRecord> | null = null;
export function getSystem(): Promise<SystemRecord> {
  if (!systemPromise) {
    systemPromise = (async () => {
      const existing = await tx<SystemRecord | undefined>('system', 'readonly', (s) => s.get('system'));
      if (existing && existing.format === SKY_FORMAT) return existing;
      // First run, or an older sky: the star (and its seed) stay.
      const record = await enqueue(() => bakeSystem(existing?.star.seed ?? randomSeed()));
      await tx('system', 'readwrite', (s) => s.put(record));
      return record;
    })();
    systemPromise.catch(() => {
      systemPromise = null;
    });
  }
  return systemPromise;
}

// --- planets -----------------------------------------------------------------------

const cache = new Map<string, PlanetRecord>();
const inflight = new Map<string, Promise<PlanetRecord>>();
const baking = new Set<string>();

export function isBaking(spaceId: string): boolean {
  return baking.has(spaceId);
}

/** A stored planet in the current format; an older one is left for ensurePlanet to re-bake. */
export async function getPlanet(spaceId: string): Promise<PlanetRecord | undefined> {
  const hit = cache.get(spaceId);
  if (hit) return hit;
  const rec = await storedPlanet(spaceId);
  if (rec && rec.format === BAKE_FORMAT) {
    cache.set(spaceId, rec);
    return rec;
  }
  return undefined;
}

function storedPlanet(spaceId: string): Promise<PlanetRecord | undefined> {
  return tx<PlanetRecord | undefined>('planets', 'readonly', (s) => s.get(spaceId));
}

/**
 * The planet for a space: read back if it exists, otherwise baked now (once).
 * `siblings` are the ids of the spaces shown alongside it, so it takes a free orbit.
 */
export function ensurePlanet(spaceId: string, siblings: readonly string[]): Promise<PlanetRecord> {
  const hit = cache.get(spaceId);
  if (hit) return Promise.resolve(hit);
  const running = inflight.get(spaceId);
  if (running) return running;
  const p = (async () => {
    const existing = await getPlanet(spaceId);
    if (existing) return existing;
    return enqueue(async () => {
      // Another caller may have finished it while this one waited.
      const again = await getPlanet(spaceId);
      if (again) return again;
      const others = (await Promise.all(siblings.filter((id) => id !== spaceId).map((id) => storedPlanet(id)))).filter(Boolean) as PlanetRecord[];
      // A planet from an older format keeps its seed and orbit: same world, new bake.
      const stale = await storedPlanet(spaceId);
      const slot = stale ? stale.spec.slot : nextSlot(others.map((o) => o.spec.slot));
      const beltSlotsUsed = others.filter((o) => o.spec.belt).map((o) => o.spec.slot);
      const seed = stale ? stale.spec.seed : randomSeed();
      baking.add(spaceId);
      emit();
      try {
        const record = await bakePlanet(spaceId, seed, slot, stale ? (stale.spec.belt ? [] : [slot]) : beltSlotsUsed);
        await tx('planets', 'readwrite', (s) => s.put(record));
        cache.set(spaceId, record);
        return record;
      } finally {
        baking.delete(spaceId);
        emit();
      }
    });
  })();
  inflight.set(spaceId, p);
  p.finally(() => inflight.delete(spaceId)).catch(() => undefined);
  return p;
}

/** Called when a space is deleted: its planet goes with it. */
export async function deletePlanet(spaceId: string): Promise<void> {
  cache.delete(spaceId);
  try {
    await tx('planets', 'readwrite', (s) => s.delete(spaceId));
  } catch {
    // Nothing stored, or storage unavailable.
  }
  emit();
}

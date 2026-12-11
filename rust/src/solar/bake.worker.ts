// The bake: runs once per planet (when its space is created) and once per
// system, off the main thread, split across a small pool of these workers.
// The result goes to IndexedDB; the renderer never generates anything itself.

import { bakeAtmosphereSlice } from './atmosphere';
import type { PlanetSpec } from './planetSpec';
import { bakeBelt, bakeMoon, bakeRing, bakeSkyRows, bakeStarfield, bakeSurfaceRows } from './surfaces';
import type { BakeRequest, BakeResponse, PlanetRecord } from './types';

const ctx = self as unknown as {
  postMessage(message: BakeResponse, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<BakeRequest>) => void) | null;
};

function encode(canvas: OffscreenCanvas, lossless: boolean): Promise<Blob> {
  // Lossy WebP subsamples chroma, which would mix packed channels and bend
  // normals: only colour maps are lossy.
  return lossless ? canvas.convertToBlob({ type: 'image/png' }) : canvas.convertToBlob({ type: 'image/webp', quality: 0.92 });
}

function toCanvas(rgba: Uint8ClampedArray, w: number, h: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.byteLength), w, h), 0, 0);
  return c;
}

function downscale(src: OffscreenCanvas, w: number, h: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return c;
}

/** A map at full size and a small copy for when the planet is far away. */
async function encodePair(rgba: Uint8ClampedArray, W: number, liteWidth: number, lossless: boolean): Promise<{ full: Blob; lite: Blob }> {
  const c = toCanvas(rgba, W, W / 2);
  if (liteWidth <= 0) {
    const full = await encode(c, lossless);
    return { full, lite: full };
  }
  const [full, lite] = await Promise.all([encode(c, lossless), encode(downscale(c, liteWidth, liteWidth / 2), lossless)]);
  return { full, lite };
}

async function extras(spec: PlanetSpec): Promise<{ ring: PlanetRecord['ring']; moons: PlanetRecord['moons']; belt: PlanetRecord['belt'] }> {
  const ring = spec.ring ? bakeRing(spec.ring) : null;
  const moons: PlanetRecord['moons'] = [];
  for (const m of spec.moons) {
    const mm = bakeMoon(spec, m, 512);
    const [albedo, normal] = await Promise.all([encode(toCanvas(mm.albedo, mm.width, mm.height), false), encode(toCanvas(mm.normal, mm.width, mm.height), true)]);
    moons.push({ albedo, normal });
  }
  const belt = spec.belt ? bakeBelt(spec.belt) : null;
  return { ring, moons, belt };
}

ctx.onmessage = async (e) => {
  const req = e.data;
  try {
    switch (req.type) {
      case 'rows': {
        const r = bakeSurfaceRows(req.spec, req.width, req.y0, req.y1);
        ctx.postMessage({ type: 'rows', job: req.job, ...r }, [r.albedo.buffer, r.data.buffer, r.normal.buffer]);
        break;
      }
      case 'atmo': {
        const r = bakeAtmosphereSlice(req.params, req.iz0, req.iz1, req.withAux);
        const transfer: Transferable[] = [r.scatterR.buffer, r.scatterM.buffer];
        if (r.aux) transfer.push(r.aux.buffer);
        ctx.postMessage({ type: 'atmo', job: req.job, iz0: req.iz0, iz1: req.iz1, ...r }, transfer);
        break;
      }
      case 'encode': {
        const r = await encodePair(req.rgba, req.width, req.liteWidth, req.lossless);
        ctx.postMessage({ type: 'encode', job: req.job, ...r });
        break;
      }
      case 'extras': {
        const r = await extras(req.spec);
        const transfer: Transferable[] = r.belt ? [r.belt.rocks.buffer, r.belt.dust.buffer] : [];
        ctx.postMessage({ type: 'extras', job: req.job, ...r }, transfer);
        break;
      }
      case 'skyRows': {
        const pixels = bakeSkyRows(req.seed, req.width, req.y0, req.y1);
        ctx.postMessage({ type: 'skyRows', job: req.job, y0: req.y0, pixels }, [pixels.buffer]);
        break;
      }
      case 'stars': {
        const r = bakeStarfield(req.seed);
        ctx.postMessage({ type: 'stars', job: req.job, ...r }, [r.stars.buffer, r.novae.buffer]);
        break;
      }
    }
  } catch (err) {
    ctx.postMessage({ type: 'error', job: req.job, message: String((err as Error)?.message ?? err) });
  }
};

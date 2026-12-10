import type { AtmosphereParams } from './atmosphere';
import type { PlanetSpec, StarSpec } from './planetSpec';

export interface EncodedMaps {
  albedo: Blob;
  normal: Blob;
  data: Blob;
  width: number;
}

/** Everything baked for one space's planet. Stored in IndexedDB, keyed by space id. */
export interface PlanetRecord {
  spaceId: string;
  /** Layout of the baked data (see BAKE_FORMAT). */
  format: number;
  createdAt: number;
  bakeMs: number;
  spec: PlanetSpec;
  /** Full resolution for the planet you are orbiting, lite for the rest of the system. */
  maps: { full: EncodedMaps; lite: EncodedMaps };
  atmo: { scatterR: Uint16Array; scatterM: Uint16Array; aux: Uint16Array } | null;
  /** 1024 x RGBA ring profile. */
  ring: Uint8Array | null;
  moons: { albedo: Blob; normal: Blob }[];
  belt: { rocks: Float32Array; dust: Float32Array } | null;
}

export interface SystemRecord {
  key: 'system';
  /** Layout of the baked sky (see SKY_FORMAT); an older one is re-baked from the same seed. */
  format: number;
  createdAt: number;
  star: StarSpec;
  sky: Blob;
  skyWidth: number;
  /** 7 floats per star: direction, brightness, colour. */
  stars: Float32Array;
  /** 8 floats per nova: direction, size (px), colour, phase. */
  novae: Float32Array;
}

/** Work the bake pool does. A planet is many `rows` and `atmo` jobs, then `encode` and `extras` jobs, all in parallel. */
export type BakeRequest =
  | { type: 'rows'; job: number; spec: PlanetSpec; width: number; y0: number; y1: number }
  | { type: 'atmo'; job: number; params: AtmosphereParams; iz0: number; iz1: number; withAux: boolean }
  | { type: 'encode'; job: number; rgba: Uint8ClampedArray; width: number; liteWidth: number; lossless: boolean }
  | { type: 'extras'; job: number; spec: PlanetSpec }
  | { type: 'skyRows'; job: number; seed: number; width: number; y0: number; y1: number }
  | { type: 'stars'; job: number; seed: number };

export type BakeResponse =
  | { type: 'rows'; job: number; y0: number; y1: number; albedo: Uint8ClampedArray; data: Uint8ClampedArray; normal: Uint8ClampedArray }
  | { type: 'atmo'; job: number; iz0: number; iz1: number; scatterR: Uint16Array; scatterM: Uint16Array; aux: Uint16Array | null }
  | { type: 'encode'; job: number; full: Blob; lite: Blob }
  | { type: 'extras'; job: number; ring: PlanetRecord['ring']; moons: PlanetRecord['moons']; belt: PlanetRecord['belt'] }
  | { type: 'skyRows'; job: number; y0: number; pixels: Uint8ClampedArray }
  | { type: 'stars'; job: number; stars: Float32Array; novae: Float32Array }
  | { type: 'error'; job: number; message: string };

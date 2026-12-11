// The home page's solar system: one star, one planet per space. A single
// renderer lives for the whole session and moves between new tabs, so
// opening a tab never creates a WebGL context or re-uploads textures.
//
// Runtime work per frame: a few matrix updates and one draw per object. All
// surfaces, clouds, rings, belts and atmospheres come from the bake.

import * as THREE from 'three';
import { AUX_H, AUX_W, SCATTER_NH, SCATTER_NSD, SCATTER_NSN } from './atmosphere';
import { KIND_LABEL, slotRadius, type PlanetSpec, type RGB } from './planetSpec';
import { rng } from './noise';
import { deletePlanet as _deletePlanet, ensurePlanet, getSystem, isBaking, subscribe } from './planetStore';
import {
  dustFragment,
  dustVertex,
  moteFragment,
  moteVertex,
  novaFragment,
  novaVertex,
  orbitFragment,
  orbitVertex,
  glowFragment,
  glowVertex,
  planetFragment,
  planetVertex,
  ringFragment,
  ringVertex,
  shellFragment,
  shellVertex,
  starFragment,
  starVertex,
  sunFragment,
  sunVertex,
} from './shaders';
import type { EncodedMaps, PlanetRecord, SystemRecord } from './types';

export interface SolarSpace {
  id: string;
  name: string;
}

export type SolarStatus =
  | { state: 'loading' }
  | { state: 'unsupported' }
  | { state: 'forming'; spaceName: string }
  | { state: 'ready'; spaceName: string; label: string };

/** Side of the box of dust that travels with the camera (scene units). */
const MOTE_BOX = 26;

/** Sphere meshes are scaled past the true radius so their polygon edge never falls inside it. */
const MESH_OVERSIZE = 1.0012;
const v3 = (c: RGB) => new THREE.Vector3(c[0], c[1], c[2]);
/** Critically damped spring (Game Programming Gems 4): smooth from any velocity, never overshoots. */
function smoothDamp(cur: THREE.Vector3, vel: THREE.Vector3, target: THREE.Vector3, smoothTime: number, dt: number) {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur.clone().sub(target);
  const temp = vel.clone().addScaledVector(change, omega).multiplyScalar(dt);
  vel.sub(temp.clone().multiplyScalar(omega)).multiplyScalar(e);
  cur.copy(target).add(change.add(temp).multiplyScalar(e));
}

/** Spectral class from surface temperature. */
const spectral = (k: number) => (k >= 30000 ? 'O' : k >= 10000 ? 'B' : k >= 7500 ? 'A' : k >= 6000 ? 'F' : k >= 5200 ? 'G' : k >= 3700 ? 'K' : 'M');

// --- HUD markers ------------------------------------------------------------------
// Thin brackets and labels on the planets, the star and the belts, placed by
// projecting their positions each frame (transform and opacity only).

interface Mark {
  el: HTMLDivElement;
  name: HTMLElement;
  meta: HTMLElement;
  shown: boolean;
}

class Hud {
  readonly el = document.createElement('div');
  private marks = new Map<string, Mark>();
  constructor() {
    this.el.className = 'solar-hud';
  }
  mark(id: string, kind: 'planet' | 'star' | 'belt', name: string, meta: string): Mark {
    let m = this.marks.get(id);
    if (!m) {
      const el = document.createElement('div');
      el.className = `solar-mark is-${kind}`;
      const box = document.createElement('i');
      box.className = 'solar-mark-box';
      const label = document.createElement('span');
      label.className = 'solar-mark-label';
      const n = document.createElement('b');
      const t = document.createElement('span');
      label.append(n, t);
      el.append(box, label);
      this.el.appendChild(el);
      m = { el, name: n, meta: t, shown: false };
      this.marks.set(id, m);
    }
    if (m.name.textContent !== name) m.name.textContent = name;
    if (m.meta.textContent !== meta) m.meta.textContent = meta;
    return m;
  }
  place(m: Mark, x: number, y: number, size: number, visible: boolean) {
    if (visible) {
      m.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      m.el.style.setProperty('--s', `${size.toFixed(1)}px`);
    }
    if (visible !== m.shown) {
      m.shown = visible;
      m.el.classList.toggle('is-shown', visible);
    }
  }
  prune(keep: Set<string>) {
    for (const [id, m] of this.marks) {
      if (!keep.has(id)) {
        m.el.remove();
        this.marks.delete(id);
      }
    }
  }
}
const now = () => Date.now() / 1000;

// --- shared resources ----------------------------------------------------------

let sharedGeo: { sphere: THREE.SphereGeometry; moon: THREE.SphereGeometry; shell: THREE.SphereGeometry } | null = null;
function geo() {
  if (!sharedGeo) {
    sharedGeo = {
      sphere: new THREE.SphereGeometry(1, 192, 128),
      moon: new THREE.SphereGeometry(1, 64, 40),
      shell: new THREE.SphereGeometry(1, 128, 80),
    };
  }
  return sharedGeo;
}

let blackTex: THREE.DataTexture | null = null;
function black(): THREE.DataTexture {
  if (!blackTex) {
    blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    blackTex.needsUpdate = true;
  }
  return blackTex;
}

let dummy3D: THREE.Data3DTexture | null = null;
function dummyLut(): THREE.Data3DTexture {
  if (!dummy3D) {
    dummy3D = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
    dummy3D.needsUpdate = true;
  }
  return dummy3D;
}

async function bitmapTexture(blob: Blob, srgb: boolean, aniso: number): Promise<THREE.Texture> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

interface MapSet {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  data: THREE.Texture;
}

async function loadMaps(m: EncodedMaps, aniso: number): Promise<MapSet> {
  const [albedo, normal, data] = await Promise.all([bitmapTexture(m.albedo, true, aniso), bitmapTexture(m.normal, false, aniso), bitmapTexture(m.data, false, aniso)]);
  return { albedo, normal, data };
}

function disposeMaps(m: MapSet | null) {
  if (!m) return;
  for (const t of [m.albedo, m.normal, m.data]) {
    (t.image as ImageBitmap | undefined)?.close?.();
    t.dispose();
  }
}

// --- guides: orbit and belt lines ---------------------------------------------------

function guideLine(radius: number, inclination: number, opts: { trail: number; dashes: number; base: number; near: number }): THREE.Line {
  const N = 720;
  const pos = new Float32Array((N + 1) * 3);
  const ang = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * radius;
    pos[i * 3 + 1] = Math.sin(a) * radius * inclination;
    pos[i * 3 + 2] = Math.sin(a) * radius;
    ang[i] = a;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aAngle', new THREE.BufferAttribute(ang, 1));
  const line = new THREE.Line(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Vector3(0.55, 0.62, 0.75) },
        uPlanetAngle: { value: -100 },
        uTrail: { value: opts.trail },
        uDashes: { value: opts.dashes },
        uBase: { value: opts.base },
        uNear: { value: opts.near },
      },
      vertexShader: orbitVertex,
      fragmentShader: orbitFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  line.frustumCulled = false;
  line.renderOrder = 1;
  return line;
}

const GUIDE_IDLE = new THREE.Vector3(0.42, 0.5, 0.62);
const GUIDE_ACTIVE = new THREE.Vector3(0.45, 0.82, 1.0);

// --- one planet -----------------------------------------------------------------

class PlanetView {
  readonly spec: PlanetSpec;
  readonly orbit = new THREE.Group();
  readonly tilt = new THREE.Group();
  readonly body: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  shell: THREE.Mesh | null = null;
  ring: THREE.Mesh | null = null;
  moons: { pivot: THREE.Group; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; spec: PlanetSpec['moons'][number] }[] = [];
  private lite: MapSet | null = null;
  private full: MapSet | null = null;
  private fullLoading: Promise<void> | null = null;
  private owned: THREE.Texture[] = [];
  fade = 0;
  /** Its orbit, drawn around the star (added to the scene by the system). */
  readonly guide: THREE.Line;
  private wantFull = false;
  private m3 = new THREE.Matrix3();
  private tmp = new THREE.Vector3();
  private q = new THREE.Quaternion();

  private constructor(readonly record: PlanetRecord, private aniso: number) {
    const s = record.spec;
    this.spec = s;
    const atmo = s.atmosphere;
    const uniforms: Record<string, THREE.IUniform> = {
      uAlbedo: { value: black() },
      uNormal: { value: black() },
      uData: { value: black() },
      uRot: { value: new THREE.Matrix3() },
      uRadius: { value: s.radius },
      uHasAtmo: { value: atmo ? 1 : 0 },
      uCloudOffset: { value: 0 },
      uEmission: { value: v3(s.emission) },
      uEmissionI: { value: s.emissionStrength },
      uEmitNightOnly: { value: s.kind === 'lava' ? 0 : 1 },
      uHasRing: { value: s.ring ? 1 : 0 },
      uRingIn: { value: s.ring ? s.ring.inner * s.radius : 0 },
      uRingOut: { value: s.ring ? s.ring.outer * s.radius : 1 },
      uRing: { value: black() },
      uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
      uFade: { value: 0 },
      uScatR: { value: dummyLut() },
      uScatM: { value: dummyLut() },
      uAux: { value: black() },
      uRg: { value: atmo?.Rg ?? 1 },
      uRt: { value: atmo?.Rt ?? 1 },
      uG: { value: atmo?.g ?? 0.76 },
      uCenter: { value: new THREE.Vector3() },
      uKmPerUnit: { value: s.radiusKm / s.radius },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uSunColor: { value: new THREE.Vector3(1, 1, 1) },
      uSunI: { value: 18 },
      uAirglow: { value: v3(s.airglow ?? [0, 0, 0]) },
    };
    if (atmo && record.atmo) {
      const lut = (data: Uint16Array) => {
        const t = new THREE.Data3DTexture(data, SCATTER_NH, SCATTER_NSD, SCATTER_NSN);
        t.format = THREE.RGBAFormat;
        t.type = THREE.HalfFloatType;
        t.minFilter = THREE.LinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
        t.unpackAlignment = 1;
        t.needsUpdate = true;
        this.owned.push(t);
        return t;
      };
      uniforms.uScatR.value = lut(record.atmo.scatterR);
      uniforms.uScatM.value = lut(record.atmo.scatterM);
      const aux = new THREE.DataTexture(record.atmo.aux, AUX_W, AUX_H, THREE.RGBAFormat, THREE.HalfFloatType);
      aux.minFilter = aux.magFilter = THREE.LinearFilter;
      aux.wrapS = aux.wrapT = THREE.ClampToEdgeWrapping;
      aux.needsUpdate = true;
      this.owned.push(aux);
      uniforms.uAux.value = aux;
    }
    if (s.ring && record.ring) {
      const rt = new THREE.DataTexture(record.ring, 1024, 1, THREE.RGBAFormat);
      rt.colorSpace = THREE.SRGBColorSpace;
      rt.minFilter = THREE.LinearFilter;
      rt.magFilter = THREE.LinearFilter;
      rt.wrapS = rt.wrapT = THREE.ClampToEdgeWrapping;
      rt.needsUpdate = true;
      this.owned.push(rt);
      uniforms.uRing.value = rt;
    }
    this.material = new THREE.ShaderMaterial({ uniforms, vertexShader: planetVertex, fragmentShader: planetFragment });
    this.body = new THREE.Mesh(geo().sphere, this.material);
    // Circumscribes the sphere (the shader cuts the exact silhouette).
    this.body.scale.setScalar(s.radius * MESH_OVERSIZE);
    this.tilt.add(this.body);
    this.tilt.quaternion.setFromAxisAngle(new THREE.Vector3(Math.cos(s.tiltDir), 0, Math.sin(s.tiltDir)), s.tilt);
    this.orbit.add(this.tilt);
    this.guide = guideLine(s.orbitRadius, s.orbitInclination, { trail: 0.55, dashes: 180, base: 0.11, near: s.radius * 1.5 });

    if (atmo && record.atmo) {
      const shellMat = new THREE.ShaderMaterial({
        uniforms: {
          uScatR: uniforms.uScatR,
          uScatM: uniforms.uScatM,
          uAux: uniforms.uAux,
          uRg: uniforms.uRg,
          uRt: uniforms.uRt,
          uG: uniforms.uG,
          uCenter: uniforms.uCenter,
          uKmPerUnit: uniforms.uKmPerUnit,
          uSunDir: uniforms.uSunDir,
          uSunColor: uniforms.uSunColor,
          uSunI: uniforms.uSunI,
          uAirglow: uniforms.uAirglow,
          uFade: uniforms.uFade,
        },
        vertexShader: shellVertex,
        fragmentShader: shellFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.shell = new THREE.Mesh(geo().shell, shellMat);
      this.shell.scale.setScalar((atmo.Rt / (s.radiusKm / s.radius)) * 1.003);
      this.shell.renderOrder = 2;
      this.orbit.add(this.shell);
    }

    if (s.ring && record.ring) {
      const segs = 256;
      const pos: number[] = [];
      const idx: number[] = [];
      const ri = s.ring.inner * s.radius;
      const ro = s.ring.outer * s.radius;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const c = Math.cos(a), sn = Math.sin(a);
        // Slightly past the true radii: the shader cuts the exact edge.
        pos.push(c * ri * 0.995, 0, sn * ri * 0.995, (c * ro) / Math.cos(Math.PI / segs), 0, (sn * ro) / Math.cos(Math.PI / segs));
        if (i < segs) {
          const k = i * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      const ringMat = new THREE.ShaderMaterial({
        uniforms: {
          uRing: uniforms.uRing,
          uRingIn: uniforms.uRingIn,
          uRingOut: uniforms.uRingOut,
          uCenter: uniforms.uCenter,
          uRadius: uniforms.uRadius,
          uSunDir: uniforms.uSunDir,
          uSunColor: uniforms.uSunColor,
          uSunI: uniforms.uSunI,
          uRingNormal: uniforms.uRingNormal,
          uFade: uniforms.uFade,
        },
        vertexShader: ringVertex,
        fragmentShader: ringFragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      });
      this.ring = new THREE.Mesh(g, ringMat);
      this.ring.renderOrder = 3;
      this.tilt.add(this.ring);
    }
  }

  static async create(record: PlanetRecord, aniso: number): Promise<PlanetView> {
    const view = new PlanetView(record, aniso);
    view.lite = await loadMaps(record.maps.lite, aniso);
    view.applyMaps(view.lite);
    // Moons: small, always at their single resolution.
    for (let i = 0; i < record.spec.moons.length; i++) {
      const ms = record.spec.moons[i];
      const enc = record.moons[i];
      if (!enc) continue;
      const [albedo, normal] = await Promise.all([bitmapTexture(enc.albedo, true, aniso), bitmapTexture(enc.normal, false, aniso)]);
      view.owned.push(albedo, normal);
      const u = view.material.uniforms;
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uAlbedo: { value: albedo },
          uNormal: { value: normal },
          uData: { value: black() },
          uRot: { value: new THREE.Matrix3() },
          uRadius: { value: ms.radius },
          uHasAtmo: { value: 0 },
          uCloudOffset: { value: 0 },
          uEmission: { value: new THREE.Vector3() },
          uEmissionI: { value: 0 },
          uEmitNightOnly: { value: 1 },
          uHasRing: { value: 0 },
          uRingIn: { value: 0 },
          uRingOut: { value: 1 },
          uRing: { value: black() },
          uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
          uFade: u.uFade,
          uScatR: { value: dummyLut() },
          uScatM: { value: dummyLut() },
          uAux: { value: black() },
          uRg: { value: 1 },
          uRt: { value: 1 },
          uG: { value: 0.7 },
          uCenter: { value: new THREE.Vector3() },
          uKmPerUnit: { value: 1 },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uSunColor: u.uSunColor,
          uSunI: u.uSunI,
          uAirglow: { value: new THREE.Vector3() },
        },
        vertexShader: planetVertex,
        fragmentShader: planetFragment,
      });
      const mesh = new THREE.Mesh(geo().moon, mat);
      mesh.scale.setScalar(ms.radius * MESH_OVERSIZE);
      const pivot = new THREE.Group();
      pivot.quaternion.setFromAxisAngle(new THREE.Vector3(Math.cos(ms.node), 0, Math.sin(ms.node)), ms.inclination);
      pivot.add(mesh);
      view.orbit.add(pivot);
      view.moons.push({ pivot, mesh, mat, spec: ms });
    }
    return view;
  }

  private applyMaps(m: MapSet) {
    const u = this.material.uniforms;
    u.uAlbedo.value = m.albedo;
    u.uNormal.value = m.normal;
    u.uData.value = m.data;
  }

  /** Full-resolution maps for the planet being orbited; the lite set for the rest. */
  setDetail(full: boolean) {
    this.wantFull = full;
    if (full) {
      if (this.full) this.applyMaps(this.full);
      else if (!this.fullLoading) {
        this.fullLoading = loadMaps(this.record.maps.full, this.aniso).then((m) => {
          this.fullLoading = null;
          if (this.disposed || !this.wantFull) {
            disposeMaps(m);
            return;
          }
          this.full = m;
          this.applyMaps(m);
        });
      }
    } else if (this.full) {
      if (this.lite) this.applyMaps(this.lite);
      disposeMaps(this.full);
      this.full = null;
    }
  }

  /** World position of the planet at time t (seconds). */
  positionAt(t: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.spec;
    const a = s.orbitPhase + t * s.orbitSpeed;
    out.set(Math.cos(a) * s.orbitRadius, 0, Math.sin(a) * s.orbitRadius);
    out.y = Math.sin(a) * s.orbitRadius * s.orbitInclination;
    return out;
  }

  setActive(active: boolean) {
    const u = (this.guide.material as THREE.ShaderMaterial).uniforms;
    (u.uColor.value as THREE.Vector3).copy(active ? GUIDE_ACTIVE : GUIDE_IDLE);
    u.uBase.value = active ? 0.16 : 0.1;
  }

  update(t: number, star: { color: THREE.Vector3; intensity: number }) {
    const s = this.spec;
    (this.guide.material as THREE.ShaderMaterial).uniforms.uPlanetAngle.value = (((s.orbitPhase + t * s.orbitSpeed) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    this.positionAt(t, this.orbit.position);
    this.body.rotation.y = (t * s.spin) % (Math.PI * 2);
    this.orbit.updateMatrixWorld(true);
    const u = this.material.uniforms;
    (u.uCenter.value as THREE.Vector3).copy(this.orbit.position);
    (u.uSunDir.value as THREE.Vector3).copy(this.orbit.position).negate().normalize();
    this.m3.setFromMatrix4(this.body.matrixWorld).multiplyScalar(1 / (s.radius * MESH_OVERSIZE));
    (u.uRot.value as THREE.Matrix3).copy(this.m3);
    u.uCloudOffset.value = (t * s.cloudDrift) % 1;
    (u.uRingNormal.value as THREE.Vector3).set(0, 1, 0).applyQuaternion(this.tilt.getWorldQuaternion(this.q));
    (u.uSunColor.value as THREE.Vector3).copy(star.color);
    // Light falls off gently with distance (a true 1/r² would leave the outer system black).
    u.uSunI.value = star.intensity * Math.min(1.25, Math.pow(52 / s.orbitRadius, 0.45));
    this.fade = Math.min(1, this.fade + 0.02);
    u.uFade.value = this.fade;
    for (const m of this.moons) {
      const a = m.spec.phase + t * m.spec.speed;
      m.mesh.position.set(Math.cos(a) * m.spec.orbit, 0, Math.sin(a) * m.spec.orbit);
      m.mesh.rotation.y = a; // tidally locked
      m.mesh.updateMatrixWorld(true);
      const mu = m.mat.uniforms;
      const c = m.mesh.getWorldPosition(this.tmp);
      (mu.uCenter.value as THREE.Vector3).copy(c);
      (mu.uSunDir.value as THREE.Vector3).copy(c).negate().normalize();
      this.m3.setFromMatrix4(m.mesh.matrixWorld).multiplyScalar(1 / (m.spec.radius * MESH_OVERSIZE));
      (mu.uRot.value as THREE.Matrix3).copy(this.m3);
    }
  }

  private disposed = false;
  dispose() {
    this.disposed = true;
    this.orbit.removeFromParent();
    this.guide.removeFromParent();
    this.guide.geometry.dispose();
    (this.guide.material as THREE.Material).dispose();
    disposeMaps(this.lite);
    disposeMaps(this.full);
    this.lite = this.full = null;
    for (const t of this.owned) {
      (t.image as ImageBitmap | undefined)?.close?.();
      t.dispose();
    }
    this.material.dispose();
    (this.shell?.material as THREE.Material | undefined)?.dispose();
    if (this.ring) {
      this.ring.geometry.dispose();
      (this.ring.material as THREE.Material).dispose();
    }
    for (const m of this.moons) m.mat.dispose();
  }
}

// --- asteroid belt ----------------------------------------------------------------

function rockGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  // Lumpy: a fixed per-vertex displacement from the seed (a few dozen vertices, once).
  const seen = new Map<string, number>();
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const sx = 0.7 + rand() * 0.6, sy = 0.6 + rand() * 0.5, sz = 0.7 + rand() * 0.6;
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) {
      k = 0.7 + rand() * 0.5;
      seen.set(key, k);
    }
    p.setXYZ(i, p.getX(i) * k * sx, p.getY(i) * k * sy, p.getZ(i) * k * sz);
  }
  g.computeVertexNormals();
  return g;
}

class BeltView {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private dust: THREE.Points;
  constructor(readonly record: PlanetRecord, dpr: number) {
    const b = record.spec.belt!;
    const data = record.belt!;
    this.group.quaternion.setFromAxisAngle(new THREE.Vector3(Math.cos(b.node), 0, Math.sin(b.node)), b.inclination);
    const variants = 4;
    const counts = new Array(variants).fill(0);
    for (let i = 0; i < b.count; i++) counts[data.rocks[i * 8 + 7]]++;
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(b.color[0], b.color[1], b.color[2]), roughness: 0.95, metalness: 0, flatShading: true });
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (let v = 0; v < variants; v++) {
      const mesh = new THREE.InstancedMesh(rockGeometry(b.seed + v * 101), mat, counts[v]);
      let k = 0;
      for (let i = 0; i < b.count; i++) {
        const o = i * 8;
        if (data.rocks[o + 7] !== v) continue;
        pos.set(data.rocks[o], data.rocks[o + 1], data.rocks[o + 2]);
        q.setFromEuler(e.set(data.rocks[o + 3], data.rocks[o + 4], data.rocks[o + 5]));
        scl.setScalar(data.rocks[o + 6]);
        mesh.setMatrixAt(k++, m4.compose(pos, q, scl));
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    const dg = new THREE.BufferGeometry();
    const n = data.dust.length / 4;
    const dp = new Float32Array(n * 3);
    const ds = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      dp[i * 3] = data.dust[i * 4];
      dp[i * 3 + 1] = data.dust[i * 4 + 1];
      dp[i * 3 + 2] = data.dust[i * 4 + 2];
      ds[i] = data.dust[i * 4 + 3];
    }
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('aSize', new THREE.BufferAttribute(ds, 1));
    this.dust = new THREE.Points(
      dg,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Vector3(b.color[0] * 0.5, b.color[1] * 0.5, b.color[2] * 0.5) }, uScale: { value: dpr } },
        vertexShader: dustVertex,
        fragmentShader: dustFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.dust.frustumCulled = false;
    this.group.add(this.dust);
    for (const edge of [-1, 1]) {
      const g = guideLine(b.radius + edge * b.width * 0.75, 0, { trail: 0, dashes: 420, base: 0.07, near: 2 });
      (g.material as THREE.ShaderMaterial).uniforms.uColor.value.set(0.75, 0.62, 0.45);
      this.guides.push(g);
      this.group.add(g);
    }
  }
  private guides: THREE.Line[] = [];
  update(t: number) {
    this.group.rotation.y = (t * this.record.spec.belt!.speed) % (Math.PI * 2);
  }
  dispose() {
    this.group.removeFromParent();
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    (this.meshes[0]?.material as THREE.Material | undefined)?.dispose();
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
    for (const g of this.guides) {
      g.geometry.dispose();
      (g.material as THREE.Material).dispose();
    }
  }
}

// --- the system -------------------------------------------------------------------

interface Framing {
  az: number;
  el: number;
  dist: number;
}

class SolarSystemImpl {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.02, 30000);
  private host: HTMLElement | null = null;
  private resizeObs: ResizeObserver | null = null;
  private raf = 0;
  private lastRender = 0;
  private supported = true;
  private software = false;
  private drawn = false;

  private system: SystemRecord | null = null;
  private star = { color: new THREE.Vector3(1, 1, 1), intensity: 18 };
  private sky = new THREE.Group();
  private sun: THREE.Mesh | null = null;
  private glow: THREE.Mesh | null = null;
  private sunLight = new THREE.PointLight(0xffffff, 2.5, 0, 0);
  private novaMat: THREE.ShaderMaterial | null = null;
  private moteMat: THREE.ShaderMaterial | null = null;

  private spaces: SolarSpace[] = [];
  private activeId: string | null = null;
  private planets = new Map<string, PlanetView>();
  private belts = new Map<string, BeltView>();
  private loading = new Set<string>();

  private framing: Framing = { az: 1.25, el: 0.2, dist: 3.2 };
  private target = new THREE.Vector3();
  /** The camera is a damped spring toward a goal recomputed every frame: redirecting it mid-flight bends the path instead of restarting it. */
  private cam = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), snap: true, moving: false };
  private lastFrameMs = 0;
  private formingSeen = new Set<string>();
  private hud = new Hud();
  private focusedId: string | null = null;
  private drag: { x: number; y: number; az: number; el: number } | null = null;
  private velocity = { az: 0, el: 0 };
  private statusFn: ((s: SolarStatus) => void) | null = null;
  private releaseTimer = 0;
  private unsub: (() => void) | null = null;

  private initRenderer(): boolean {
    if (this.renderer) return true;
    if (!this.supported) return false;
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance', alpha: false });
      if (!gl) throw new Error('no webgl2');
      this.renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
    } catch {
      this.supported = false;
      return false;
    }
    const r = this.renderer;
    // With hardware acceleration off, WebGL runs on the CPU (SwiftShader): then
    // the scene is drawn only when something changes, at one pixel per pixel.
    try {
      const gl = r.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      this.software = /swiftshader|llvmpipe|software|basic render/i.test(name);
    } catch {
      this.software = false;
    }
    r.setPixelRatio(this.software ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.62;
    r.setClearColor(0x000000, 1);
    r.domElement.style.display = 'block';
    r.domElement.style.width = '100%';
    r.domElement.style.height = '100%';
    r.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.raf);
    });
    this.scene.add(this.sky);
    this.scene.add(this.sunLight);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.02));
    this.unsub = subscribe(() => this.report());
    void this.loadSystem();
    return true;
  }

  private async loadSystem() {
    try {
      const sys = await getSystem();
      this.system = sys;
      const st = sys.star;
      this.star.color.set(st.color[0], st.color[1], st.color[2]);
      this.star.intensity = st.intensity;
      this.sunLight.color.setRGB(st.color[0], st.color[1], st.color[2]);

      const bmp = await createImageBitmap(sys.sky, { imageOrientation: 'none' });
      const skyTex = new THREE.Texture(bmp);
      skyTex.colorSpace = THREE.SRGBColorSpace;
      skyTex.flipY = false;
      // Always magnified: no mipmaps (a quarter less memory).
      skyTex.generateMipmaps = false;
      skyTex.minFilter = THREE.LinearFilter;
      skyTex.magFilter = THREE.LinearFilter;
      skyTex.needsUpdate = true;
      const skyMesh = new THREE.Mesh(
        new THREE.SphereGeometry(9000, 64, 32),
        new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, toneMapped: false })
      );
      skyMesh.renderOrder = -10;
      this.sky.add(skyMesh);

      const n = sys.stars.length / 7;
      const p = new Float32Array(n * 3), mag = new Float32Array(n), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const o = i * 7;
        p[i * 3] = sys.stars[o] * 8500;
        p[i * 3 + 1] = sys.stars[o + 1] * 8500;
        p[i * 3 + 2] = sys.stars[o + 2] * 8500;
        mag[i] = sys.stars[o + 3];
        col[i * 3] = sys.stars[o + 4];
        col[i * 3 + 1] = sys.stars[o + 5];
        col[i * 3 + 2] = sys.stars[o + 6];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
      g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
      const stars = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          uniforms: { uScale: { value: this.renderer?.getPixelRatio() ?? 1 } },
          vertexShader: starVertex,
          fragmentShader: starFragment,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      stars.frustumCulled = false;
      stars.renderOrder = -9;
      this.sky.add(stars);

      // Novae.
      if (sys.novae) {
        const nn = sys.novae.length / 8;
        const np = new Float32Array(nn * 3), ns = new Float32Array(nn), nc = new Float32Array(nn * 3), nph = new Float32Array(nn);
        for (let i = 0; i < nn; i++) {
          const o = i * 8;
          np[i * 3] = sys.novae[o] * 8400;
          np[i * 3 + 1] = sys.novae[o + 1] * 8400;
          np[i * 3 + 2] = sys.novae[o + 2] * 8400;
          ns[i] = sys.novae[o + 3];
          nc[i * 3] = sys.novae[o + 4];
          nc[i * 3 + 1] = sys.novae[o + 5];
          nc[i * 3 + 2] = sys.novae[o + 6];
          nph[i] = sys.novae[o + 7];
        }
        const ng = new THREE.BufferGeometry();
        ng.setAttribute('position', new THREE.BufferAttribute(np, 3));
        ng.setAttribute('aSize', new THREE.BufferAttribute(ns, 1));
        ng.setAttribute('aColor', new THREE.BufferAttribute(nc, 3));
        ng.setAttribute('aPhase', new THREE.BufferAttribute(nph, 1));
        this.novaMat = new THREE.ShaderMaterial({
          uniforms: { uScale: { value: this.renderer?.getPixelRatio() ?? 1 }, uTime: { value: 0 } },
          vertexShader: novaVertex,
          fragmentShader: novaFragment,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const novae = new THREE.Points(ng, this.novaMat);
        novae.frustumCulled = false;
        novae.renderOrder = -8;
        this.sky.add(novae);
      }

      // Dust around the camera: it streams past when the camera moves.
      const MOTES = 1600;
      const mr = rng(st.seed + 404);
      const mp = new Float32Array(MOTES * 3), msz = new Float32Array(MOTES);
      for (let i = 0; i < MOTES; i++) {
        mp[i * 3] = mr() * MOTE_BOX;
        mp[i * 3 + 1] = mr() * MOTE_BOX;
        mp[i * 3 + 2] = mr() * MOTE_BOX;
        msz[i] = 0.4 + Math.pow(mr(), 3) * 1.4;
      }
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
      mg.setAttribute('aSize', new THREE.BufferAttribute(msz, 1));
      this.moteMat = new THREE.ShaderMaterial({
        uniforms: {
          uCam: { value: new THREE.Vector3() },
          uBox: { value: MOTE_BOX },
          uTime: { value: 0 },
          uScale: { value: this.renderer?.getPixelRatio() ?? 1 },
          uColor: { value: new THREE.Vector3(0.32, 0.3, 0.28) },
        },
        vertexShader: moteVertex,
        fragmentShader: moteFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const motes = new THREE.Points(mg, this.moteMat);
      motes.frustumCulled = false;
      this.scene.add(motes);

      this.sun = new THREE.Mesh(
        new THREE.SphereGeometry(st.radius, 64, 32),
        new THREE.ShaderMaterial({ uniforms: { uColor: { value: this.star.color } }, vertexShader: sunVertex, fragmentShader: sunFragment })
      );
      this.scene.add(this.sun);
      this.glow = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: this.star.color }, uSize: { value: 100 }, uIntensity: { value: 1 } },
          vertexShader: glowVertex,
          fragmentShader: glowFragment,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      this.glow.frustumCulled = false;
      this.glow.renderOrder = 5;
      this.scene.add(this.glow);
    } catch {
      // Without the sky the planets still show.
    }
    this.kick();
  }

  attach(host: HTMLElement, onStatus: (s: SolarStatus) => void): boolean {
    this.statusFn = onStatus;
    if (!this.initRenderer()) {
      onStatus({ state: 'unsupported' });
      return false;
    }
    const r = this.renderer!;
    this.host = host;
    this.drawn = false;
    host.appendChild(r.domElement);
    this.resizeObs?.disconnect();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    host.appendChild(this.hud.el);
    this.lastFrameMs = 0;
    this.bindPointer(host);
    window.clearTimeout(this.releaseTimer);
    if (this.focusedId) this.planets.get(this.focusedId)?.setDetail(true);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.report();
    this.kick();
    return true;
  }

  detach(host: HTMLElement) {
    if (this.host !== host) return;
    // Closed for a minute: give the full-resolution maps back (the lite ones stay).
    window.clearTimeout(this.releaseTimer);
    this.releaseTimer = window.setTimeout(() => {
      if (!this.host) for (const v of this.planets.values()) v.setDetail(false);
    }, 60_000);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.unbindPointer?.();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer?.domElement.remove();
    this.hud.el.remove();
    this.host = null;
    this.statusFn = null;
  }

  private onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else this.kick();
  };

  private resize() {
    if (!this.renderer || !this.host) return;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.lastRender = 0;
  }

  setSpaces(spaces: SolarSpace[], activeId: string | null) {
    this.spaces = spaces;
    const ids = spaces.map((s) => s.id);
    for (const [id, view] of this.planets) {
      if (!ids.includes(id)) {
        view.dispose();
        this.planets.delete(id);
        this.belts.get(id)?.dispose();
        this.belts.delete(id);
      }
    }
    if (this.renderer) {
      // The planet in view first, then the rest of the system.
      const order = activeId && ids.includes(activeId) ? [activeId, ...ids.filter((id) => id !== activeId)] : ids;
      for (const id of order) {
        if (this.planets.has(id) || this.loading.has(id)) continue;
        this.loading.add(id);
        ensurePlanet(id, ids)
          .then(async (rec) => {
            if (!this.spaces.some((s) => s.id === id) || this.planets.has(id)) return;
            const aniso = Math.min(8, this.renderer?.capabilities.getMaxAnisotropy() ?? 1);
            const view = await PlanetView.create(rec, aniso);
            if (!this.spaces.some((s) => s.id === id) || this.planets.has(id)) {
              view.dispose();
              return;
            }
            this.planets.set(id, view);
            this.scene.add(view.orbit);
            this.scene.add(view.guide);
            view.setActive(id === this.focusedId);
            if (rec.spec.belt && rec.belt) {
              const belt = new BeltView(rec, this.renderer?.getPixelRatio() ?? 1);
              this.belts.set(id, belt);
              this.scene.add(belt.group);
            }
            if (id === this.activeId) this.focus(id);
            this.report();
            this.kick();
          })
          .catch(() => undefined)
          .finally(() => this.loading.delete(id));
      }
    }
    if (activeId !== this.activeId) {
      this.activeId = activeId;
      if (activeId && this.planets.has(activeId)) this.focus(activeId);
    }
    this.report();
  }

  private defaultFraming(view: PlanetView): Framing {
    const s = view.spec;
    const ring = s.ring ? s.ring.outer : 0;
    // Close enough that the planet fills the lower part of the window; further for ringed worlds.
    const dist = ring ? Math.max(3.2, ring * 1.5) : s.kind === 'gas' || s.kind === 'icegiant' ? 2.9 : 2.8;
    return { az: 1.2, el: 0.16 + (ring ? 0.12 : 0), dist };
  }

  private focus(id: string) {
    const view = this.planets.get(id);
    if (!view) return;
    const prev = this.focusedId ? this.planets.get(this.focusedId) : null;
    // Open straight in orbit when this new tab has not drawn yet; otherwise the
    // camera travels (from the wide view too, when a planet has just formed).
    // Coming from the wide view only counts when the planet formed while watched;
    // a planet just read back from storage is simply there when the tab opens.
    if (!this.drawn || reduceMotionPreferred() || (!this.focusedId && !this.formingSeen.has(id))) this.cam.snap = true;
    this.focusedId = id;
    this.framing = this.defaultFraming(view);
    this.velocity = { az: 0, el: 0 };
    for (const [pid, v] of this.planets) {
      v.setActive(pid === id);
      if (pid !== id && v !== prev) v.setDetail(false);
    }
    if (prev && prev !== view) {
      // Keep its detail until the camera has left.
      window.setTimeout(() => {
        if (this.focusedId !== prev.record.spaceId) prev.setDetail(false);
      }, 8000);
    }
    this.kick();
  }

  private report() {
    if (!this.statusFn) return;
    if (!this.supported) return this.statusFn({ state: 'unsupported' });
    const space = this.spaces.find((s) => s.id === this.activeId);
    if (!space) return this.statusFn({ state: 'loading' });
    const view = this.planets.get(space.id);
    if (view) return this.statusFn({ state: 'ready', spaceName: space.name, label: KIND_LABEL[view.spec.kind] });
    if (isBaking(space.id)) {
      this.formingSeen.add(space.id);
      return this.statusFn({ state: 'forming', spaceName: space.name });
    }
    this.statusFn({ state: 'loading' });
  }

  // --- camera -------------------------------------------------------------------

  private framePose(view: PlanetView, t: number, f: Framing, outPos: THREE.Vector3, outTarget: THREE.Vector3) {
    const c = view.positionAt(t, new THREE.Vector3());
    const R = view.spec.radius;
    // Azimuth is measured from the direction of the star, so the lighting stays the same as the planet orbits.
    const sunAz = Math.atan2(-c.z, -c.x);
    const az = sunAz + f.az;
    const d = f.dist * R;
    outPos.set(c.x + Math.cos(az) * Math.cos(f.el) * d, c.y + Math.sin(f.el) * d, c.z + Math.sin(az) * Math.cos(f.el) * d);
    // Look above the planet so only its upper arc shows, its horizon a little
    // below the middle of the window (under the greeting and the search).
    const toCam = outPos.clone().sub(c).normalize();
    const upish = new THREE.Vector3(0, 1, 0).sub(toCam.clone().multiplyScalar(toCam.y)).normalize();
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const below = Math.atan(Math.tan(halfFov) * 0.3);
    const centre = Math.asin(Math.min(0.999, 1 / f.dist)) + below;
    outTarget.copy(c).addScaledVector(upish, Math.tan(centre) * f.dist * R);
  }

  private updateCamera(t: number, dt: number) {
    const view = this.focusedId ? this.planets.get(this.focusedId) : null;
    const goal = new THREE.Vector3();
    const aim = new THREE.Vector3();
    let smoothTime = 1.4;
    let turnTime = 0.5;
    if (!view) {
      // Nothing to orbit yet: a wide view of the system, the star low in the
      // window so its glare stays clear of the greeting and the search.
      goal.set(0, 140, 260);
      aim.set(62, 58, 0);
    } else {
      if (!this.drag && (Math.abs(this.velocity.az) > 1e-5 || Math.abs(this.velocity.el) > 1e-5)) {
        this.framing.az += this.velocity.az;
        this.framing.el = clampEl(this.framing.el + this.velocity.el);
        this.velocity.az *= 0.92;
        this.velocity.el *= 0.92;
      }
      const tgt = new THREE.Vector3();
      this.framePose(view, t, this.framing, goal, tgt);
      const R = view.spec.radius;
      const dest = view.positionAt(t, new THREE.Vector3());
      const away = this.cam.snap ? 0 : this.cam.pos.distanceTo(goal);
      // Far from it: travel above the orbital plane, the system below, and aim
      // above the destination so it rises from the lower part of the window.
      const far = smooth01((away - 3 * R) / (40 * R));
      goal.y += away * 0.28 * far;
      const above = dest.clone().add(new THREE.Vector3(0, this.cam.pos.distanceTo(dest) * 0.26, 0));
      aim.lerpVectors(tgt, above, far);
      // Heavy on the way, settling gently, responsive once in orbit (drag).
      const near = smooth01(away / (10 * R));
      smoothTime = 0.28 + 1.45 * near;
      turnTime = 0.15 + 0.75 * near;
      if (away < 12 * R) view.setDetail(true);
    }
    const c = this.cam;
    if (c.snap) {
      c.pos.copy(goal);
      c.vel.set(0, 0, 0);
      c.dir.copy(aim).sub(goal).normalize();
      c.snap = false;
      c.moving = false;
    } else {
      smoothDamp(c.pos, c.vel, goal, smoothTime, dt);
      const want = aim.clone().sub(c.pos).normalize();
      const before = c.dir.clone();
      c.dir.lerp(want, 1 - Math.exp(-dt / turnTime)).normalize();
      c.moving = c.vel.length() > 0.004 * (view ? view.spec.radius : 1) || before.angleTo(c.dir) > 2e-4;
    }
    this.camera.position.copy(c.pos);
    this.camera.up.set(0, 1, 0);
    this.target.copy(c.pos).add(c.dir);
    this.camera.lookAt(this.target);
  }

  private updateHud() {
    if (!this.host) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const cam = this.camera.position;
    const pxPerRad = h / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const focused = this.focusedId ? this.planets.get(this.focusedId) : null;
    const v = new THREE.Vector3();
    const keep = new Set<string>();
    const au = (r: number) => (r / slotRadius(2)).toFixed(2);
    // Hidden behind the planet being orbited (its air included)?
    const occluded = (p: THREE.Vector3) => {
      if (!focused) return false;
      const c = focused.orbit.position;
      const rad = focused.spec.radius * 1.12;
      const d = p.clone().sub(cam);
      const len = d.length();
      d.divideScalar(len);
      const oc = cam.clone().sub(c);
      const b = oc.dot(d);
      const disc = b * b - (oc.lengthSq() - rad * rad);
      if (disc < 0) return false;
      const tHit = -b - Math.sqrt(disc);
      return tHit > 0 && tHit < len;
    };
    const put = (id: string, kind: 'planet' | 'star' | 'belt', name: string, meta: string, p: THREE.Vector3, radius: number, maxPx: number) => {
      keep.add(id);
      const m = this.hud.mark(id, kind, name, meta);
      v.copy(p).project(this.camera);
      const dist = p.distanceTo(cam);
      const px = (radius / Math.max(dist, 1e-3)) * pxPerRad;
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      const visible = onScreen && px < maxPx && !occluded(p);
      this.hud.place(m, (v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, Math.max(14, px * 2.6), visible);
    };
    for (const [id, view] of this.planets) {
      const space = this.spaces.find((x) => x.id === id);
      if (!space) continue;
      put(id, 'planet', space.name, `${KIND_LABEL[view.spec.kind]} · ${au(view.spec.orbitRadius)} AU`, view.orbit.position, view.spec.radius, 60);
    }
    for (const [id, belt] of this.belts) {
      const b = belt.record.spec.belt!;
      const a = Math.atan2(cam.z, cam.x) + 0.35;
      put(`belt:${id}`, 'belt', 'Asteroid belt', `${au(b.radius)} AU`, new THREE.Vector3(Math.cos(a) * b.radius, 0, Math.sin(a) * b.radius), 0.5, 60);
    }
    if (this.system && this.sun) {
      const st = this.system.star;
      put('star', 'star', 'Star', `${spectral(st.tempK)}-type · ${Math.round(st.tempK / 10) * 10} K`, this.sun.position, st.radius, 90);
    }
    this.hud.prune(keep);
  }

  private unbindPointer: (() => void) | null = null;
  private bindPointer(host: HTMLElement) {
    this.unbindPointer?.();
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !this.focusedId) return;
      this.drag = { x: e.clientX, y: e.clientY, az: this.framing.az, el: this.framing.el };
      this.velocity = { az: 0, el: 0 };
      host.setPointerCapture(e.pointerId);
      host.classList.add('is-dragging');
      this.kick();
    };
    let lastX = 0, lastY = 0;
    const move = (e: PointerEvent) => {
      if (!this.drag) return;
      const h = Math.max(1, host.clientHeight);
      const dx = (e.clientX - this.drag.x) / h;
      const dy = (e.clientY - this.drag.y) / h;
      this.framing.az = this.drag.az + dx * 2.4;
      this.framing.el = clampEl(this.drag.el + dy * 1.6);
      this.velocity = { az: ((e.clientX - lastX) / h) * 2.4, el: ((e.clientY - lastY) / h) * 1.6 };
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (!this.drag) return;
      this.drag = null;
      host.classList.remove('is-dragging');
      try {
        host.releasePointerCapture(e.pointerId);
      } catch {
        // already released
      }
    };
    const downWrap = (e: PointerEvent) => {
      lastX = e.clientX;
      lastY = e.clientY;
      down(e);
    };
    const wheel = (e: WheelEvent) => {
      const view = this.focusedId ? this.planets.get(this.focusedId) : null;
      if (!view) return;
      const base = this.defaultFraming(view).dist;
      this.framing.dist = Math.max(base * 0.62, Math.min(base * 2.6, this.framing.dist * Math.exp(e.deltaY * 0.0012)));
      this.kick();
    };
    host.addEventListener('pointerdown', downWrap);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', up);
    host.addEventListener('wheel', wheel, { passive: true });
    this.unbindPointer = () => {
      host.removeEventListener('pointerdown', downWrap);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerup', up);
      host.removeEventListener('pointercancel', up);
      host.removeEventListener('wheel', wheel);
      this.unbindPointer = null;
    };
  }

  // --- loop ---------------------------------------------------------------------

  private kick() {
    if (!this.raf && this.host && this.renderer && !document.hidden) this.raf = requestAnimationFrame(this.loop);
  }

  private loop = (ms: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const moving = this.cam.moving || !!this.drag || Math.abs(this.velocity.az) > 1e-4 || Math.abs(this.velocity.el) > 1e-4;
    let fading = false;
    for (const p of this.planets.values()) if (p.fade < 1) fading = true;
    // Everything else in the scene moves slowly: 24 fps is plenty when nobody
    // is steering, and a software renderer redraws only for changes (and every few seconds).
    const idleMs = this.software ? 4000 : 41;
    if (!moving && !fading && ms - this.lastRender < idleMs) return;
    this.lastRender = ms;
    this.render(ms);
  };

  private render(ms: number) {
    const r = this.renderer;
    if (!r) return;
    // The active planet is being read back from storage: draw nothing yet
    // rather than a glimpse of the wide view.
    if (this.activeId && !this.focusedId && this.loading.has(this.activeId) && !isBaking(this.activeId)) return;
    const t = now();
    for (const v of this.planets.values()) v.update(t, this.star);
    for (const b of this.belts.values()) b.update(t);
    const nowMs = performance.now();
    const dt = this.lastFrameMs ? Math.min(0.1, (nowMs - this.lastFrameMs) / 1000) : 1 / 60;
    this.lastFrameMs = nowMs;
    this.updateCamera(t, dt);
    this.sky.position.copy(this.camera.position);
    const secs = (nowMs / 1000) % 10000;
    if (this.novaMat) this.novaMat.uniforms.uTime.value = secs;
    if (this.moteMat) {
      this.moteMat.uniforms.uTime.value = secs;
      (this.moteMat.uniforms.uCam.value as THREE.Vector3).copy(this.camera.position);
    }
    this.updateHud();
    if (this.glow) {
      const d = this.camera.position.length();
      (this.glow.material as THREE.ShaderMaterial).uniforms.uSize.value = d * 0.3;
    }
    r.render(this.scene, this.camera);
    this.drawn = true;
    void ms;
  }
}

const smooth01 = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
const clampEl = (el: number) => Math.max(-1.1, Math.min(1.1, el));

function reduceMotionPreferred(): boolean {
  if (document.documentElement.dataset.reduceMotion === 'on') return true;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const solarSystem = new SolarSystemImpl();
export { _deletePlanet as deletePlanet };

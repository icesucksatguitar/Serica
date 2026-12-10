// Shaders. Per pixel they only read baked textures and tables: no noise, no
// ray marching. The atmosphere is one 3D-table lookup per pixel.

import { AUX_E_MU0, AUX_T_MU0, AUX_W, SCATTER_NH, SCATTER_NSD, SCATTER_NSN } from './atmosphere';

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

const ATMO_COMMON = /* glsl */ `
#define PI 3.14159265359
uniform highp sampler3D uScatR;
uniform highp sampler3D uScatM;
uniform sampler2D uAux;
uniform float uRg;
uniform float uRt;
uniform float uG;
uniform vec3 uCenter;
uniform float uKmPerUnit;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uAirglow;

float auxX(float mu, float mu0) {
  float t = clamp((mu - mu0) / (1.0 - mu0), 0.0, 1.0);
  return (t * ${f(AUX_W - 1)} + 0.5) / ${f(AUX_W)};
}
vec3 groundTransmittance(float mu) { return texture(uAux, vec2(auxX(mu, ${f(AUX_T_MU0)}), 0.25)).rgb; }
vec3 skyIrradiance(float muS) { return texture(uAux, vec2(auxX(muS, ${f(AUX_E_MU0)}), 0.75)).rgb; }

float rayleighPhase(float nu) { return 3.0 / (16.0 * PI) * (1.0 + nu * nu); }
float miePhase(float nu, float g) {
  float g2 = g * g;
  return 3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + nu * nu) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * g * nu, 1.5));
}

// In-scattered light along the camera ray, for a camera outside the atmosphere.
// ground: the ray ends on the planet (the table's first half) or passes it (second half).
vec3 inscatter(vec3 camKm, vec3 D, bool ground) {
  float tca = -dot(camKm, D);
  vec3 P = camKm + D * tca;
  float h = length(P);
  vec3 n = h > 1e-3 ? P / h : normalize(cross(D, abs(D.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  float sd = dot(uSunDir, D);
  float sn = dot(uSunDir, n);
  float half_ = ${f(SCATTER_NH / 2)};
  float x;
  if (ground) {
    h = min(h, uRg * 0.999999);
    float s = sqrt(max(0.0, 1.0 - (h * h) / (uRg * uRg)));
    x = ((1.0 - s) * (half_ - 1.0) + 0.5) / ${f(SCATTER_NH)};
  } else {
    h = max(h, uRg);
    float l = sqrt(clamp((h * h - uRg * uRg) / (uRt * uRt - uRg * uRg), 0.0, 1.0));
    x = (half_ + l * (half_ - 1.0) + 0.5) / ${f(SCATTER_NH)};
  }
  float y = ((sd * 0.5 + 0.5) * ${f(SCATTER_NSD - 1)} + 0.5) / ${f(SCATTER_NSD)};
  float sb = sqrt(max(0.0, 1.0 - sd * sd - sn * sn));
  float phi = atan(sn, sb) / PI + 0.5;
  float z = (phi * ${f(SCATTER_NSN - 1)} + 0.5) / ${f(SCATTER_NSN)};
  vec3 uvw = vec3(x, y, z);
  vec4 R = texture(uScatR, uvw);
  vec3 M = texture(uScatM, uvw).rgb;
  return uSunI * uSunColor * (R.rgb * rayleighPhase(sd) + M * miePhase(sd, uG)) + uAirglow * R.a;
}
`;

export const planetVertex = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorld;
void main() {
  vObj = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const planetFragment = /* glsl */ `
${ATMO_COMMON}
#define TAU 6.28318530718
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform sampler2D uData;
uniform mat3 uRot;
uniform float uRadius;
uniform float uHasAtmo;
uniform float uCloudOffset;
uniform vec3 uEmission;
uniform float uEmissionI;
uniform float uEmitNightOnly;
uniform float uHasRing;
uniform float uRingIn;
uniform float uRingOut;
uniform sampler2D uRing;
uniform vec3 uRingNormal;
uniform float uFade;
varying vec3 vObj;
varying vec3 vWorld;

vec2 equirect(vec3 n) {
  return vec2(atan(n.z, n.x) / TAU + 0.5, asin(clamp(n.y, -1.0, 1.0)) / PI + 0.5);
}
// Picks whichever longitude parametrisation is continuous across this pixel,
// so mip selection has no seam at the date line.
vec4 sampleEq(sampler2D t, vec2 uv) {
  float u2 = fract(uv.x + 0.5) - 0.5;
  float u = fwidth(uv.x) <= fwidth(u2) + 1e-6 ? uv.x : u2;
  return texture(t, vec2(u, uv.y));
}

float ringShadow(vec3 P, vec3 L) {
  if (uHasRing < 0.5) return 1.0;
  float denom = dot(L, uRingNormal);
  if (abs(denom) < 1e-4) return 1.0;
  float t = dot(uCenter - P, uRingNormal) / denom;
  if (t <= 0.0) return 1.0;
  float d = length(P + L * t - uCenter);
  if (d < uRingIn || d > uRingOut) return 1.0;
  float a = texture(uRing, vec2((d - uRingIn) / (uRingOut - uRingIn), 0.5)).a;
  return 1.0 - a * 0.85;
}

void main() {
  // The mesh is a polygon slightly larger than the sphere: the silhouette is
  // cut per pixel against the true sphere, and the atmosphere shell takes
  // exactly the pixels outside it.
  vec3 rayDir = normalize(vWorld - cameraPosition);
  vec3 oc = cameraPosition - uCenter;
  if (length(oc - rayDir * dot(oc, rayDir)) > uRadius) discard;
  vec3 n = normalize(vObj);
  vec2 uv = equirect(n);
  vec3 albedo = sampleEq(uAlbedo, uv).rgb;
  vec3 N = normalize(uRot * (sampleEq(uNormal, uv).xyz * 2.0 - 1.0));
  vec3 data = sampleEq(uData, uv).rgb;
  vec3 up = normalize(uRot * n);
  vec3 L = uSunDir;
  vec3 V = normalize(cameraPosition - vWorld);
  float muS = dot(up, L);

  // Clouds drift over the surface; their shadow falls a little away from the sun.
  vec3 Lo = transpose(uRot) * L;
  vec3 east = normalize(vec3(-n.z, 0.0, n.x) + 1e-6);
  vec3 north = cross(east, n);
  float cosLat = max(sqrt(1.0 - n.y * n.y), 0.05);
  vec2 cuv = vec2(uv.x + uCloudOffset, uv.y);
  float cloud = sampleEq(uData, cuv).r;
  vec2 sh = 0.006 * vec2(dot(Lo, east), dot(Lo, north)) / max(dot(n, Lo), 0.25);
  float cloudShadow = sampleEq(uData, cuv + vec2(sh.x / (TAU * cosLat), sh.y / PI)).r;

  vec3 Tsun;
  vec3 E;
  if (uHasAtmo > 0.5) {
    Tsun = groundTransmittance(muS);
    E = skyIrradiance(muS);
  } else {
    Tsun = vec3(smoothstep(-0.03, 0.03, muS));
    E = vec3(0.0008);
  }
  float rs = ringShadow(vWorld, L);
  vec3 sun = uSunI * uSunColor * Tsun * rs;
  float NdotL = max(dot(N, L), 0.0);
  vec3 lin = albedo / PI;
  vec3 col = lin * sun * NdotL * (1.0 - 0.55 * cloudShadow) + lin * uSunI * uSunColor * E * mix(1.0, rs, 0.5);

  // Water and ice: a GGX sun glint.
  float specMask = data.g;
  if (specMask > 0.01) {
    vec3 Ns = normalize(mix(up, N, 0.35));
    vec3 H = normalize(L + V);
    float NdotH = max(dot(Ns, H), 0.0);
    float NdotV = max(dot(Ns, V), 1e-3);
    float NdotLs = max(dot(Ns, L), 0.0);
    float a = 0.11;
    float a2 = a * a;
    float dd = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    float k = a * 0.5;
    float G = (NdotLs / (NdotLs * (1.0 - k) + k)) * (NdotV / (NdotV * (1.0 - k) + k));
    col += sun * (D * F * G / (4.0 * NdotV + 1e-4)) * specMask * (1.0 - cloud);
  }

  // Night lights (or lava glow, day and night).
  float night = mix(1.0, 1.0 - smoothstep(-0.12, 0.06, muS), uEmitNightOnly);
  col += uEmission * uEmissionI * data.b * data.b * night * (1.0 - cloud * 0.85);

  // Cloud tops: bright, lit by the reddened sun and the sky.
  vec3 cloudCol = 0.92 / PI * uSunI * uSunColor * (Tsun * rs * (max(muS, 0.0) * 0.85 + 0.15 * smoothstep(-0.05, 0.1, muS)) + E);
  col = mix(col, cloudCol, cloud);

  if (uHasAtmo > 0.5) {
    vec3 camKm = (cameraPosition - uCenter) * uKmPerUnit;
    vec3 D = normalize(vWorld - cameraPosition);
    vec3 Tview = groundTransmittance(max(dot(up, -D), 0.0));
    col = col * Tview + inscatter(camKm, D, true);
  }

  gl_FragColor = vec4(col * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const shellVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const shellFragment = /* glsl */ `
${ATMO_COMMON}
uniform float uFade;
varying vec3 vWorld;
void main() {
  vec3 camKm = (cameraPosition - uCenter) * uKmPerUnit;
  vec3 D = normalize(vWorld - cameraPosition);
  float tca = -dot(camKm, D);
  float h = length(camKm + D * tca);
  // Rays that reach the ground are drawn by the planet itself.
  // A hair of overlap: the planet's own test rounds differently.
  if (h < uRg * (1.0 - 4e-5) || h > uRt) discard;
  vec3 col = inscatter(camKm, D, false);
  gl_FragColor = vec4(col * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const ringVertex = /* glsl */ `
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = position.xz;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const ringFragment = /* glsl */ `
#define PI 3.14159265359
uniform sampler2D uRing;
uniform float uRingIn;
uniform float uRingOut;
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uRingNormal;
uniform float uFade;
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  float t = (length(vLocal) - uRingIn) / (uRingOut - uRingIn);
  if (t < 0.0 || t > 1.0) discard;
  vec4 s = texture(uRing, vec2(t, 0.5));
  if (s.a < 0.004) discard;
  // The planet's shadow across the rings.
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, uSunDir);
  float c = dot(oc, oc) - uRadius * uRadius;
  float disc = b * b - c;
  float shadow = 1.0;
  if (b < 0.0 && disc > 0.0) shadow = 1.0 - smoothstep(-0.02, 0.06, sqrt(disc) / uRadius);
  vec3 V = normalize(cameraPosition - vWorld);
  float lit = abs(dot(uRingNormal, uSunDir));
  // Dense parts reflect; thin parts glow when lit from behind (forward scattering).
  float sameSide = step(0.0, dot(uRingNormal, uSunDir) * dot(uRingNormal, V));
  float g = 0.65;
  float nu = dot(-uSunDir, V);
  float hg = (1.0 - g * g) / pow(1.0 + g * g + 2.0 * g * nu, 1.5) * 0.25;
  vec3 albedo = s.rgb;
  // Lambert-like on the lit face; the unlit face only gets light through the particles.
  vec3 refl = albedo / PI * (0.03 + 0.97 * lit) * mix(0.3, 1.0, sameSide);
  vec3 fwd = albedo * hg * (1.0 - s.a) * 0.6;
  vec3 col = uSunI * uSunColor * (refl + fwd) * shadow;
  gl_FragColor = vec4(col * s.a * uFade, s.a * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const sunVertex = /* glsl */ `
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const sunFragment = /* glsl */ `
uniform vec3 uColor;
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float mu = max(dot(normalize(vN), V), 0.0);
  // Limb darkening (quadratic law).
  float ld = 1.0 - 0.55 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
  vec3 c = uColor * 60.0 * ld;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Camera-facing quad: the sun's glare. */
export const glowVertex = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 c = viewMatrix * modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  c.xy += position.xy * uSize;
  gl_Position = projectionMatrix * c;
}
`;

export const glowFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float g = exp(-r * 9.0) * 1.4 + 0.12 / (1.0 + pow(r * 14.0, 2.0)) + exp(-r * 3.0) * 0.06;
  float streak = exp(-abs(vUv.y) * 160.0) * exp(-abs(vUv.x) * 2.5) * 0.35;
  float a = (g + streak) * smoothstep(1.0, 0.7, r);
  gl_FragColor = vec4(uColor * a * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const starVertex = /* glsl */ `
attribute float aMag;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
varying float vMag;
void main() {
  vColor = aColor;
  vMag = aMag;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((1.2 + sqrt(aMag) * 1.6) * uScale, 1.0, 7.0 * uScale);
}
`;

export const starFragment = /* glsl */ `
varying vec3 vColor;
varying float vMag;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 4.0);
  gl_FragColor = vec4(vColor * vMag * a * 0.9, 1.0);
}
`;

export const dustVertex = /* glsl */ `
attribute float aSize;
uniform float uScale;
varying float vFade;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = -mv.z;
  vFade = clamp(40.0 / d, 0.0, 1.0);
  gl_PointSize = clamp(aSize * uScale * 60.0 / d, 0.6, 3.0 * uScale);
}
`;

export const dustFragment = /* glsl */ `
uniform vec3 uColor;
varying float vFade;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(uColor * (1.0 - r2) * (0.35 + 0.65 * vFade), 1.0);
}
`;

/** Distant novae: a hot core, a halo, diffraction spikes, a slow pulse. */
export const novaVertex = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
uniform float uScale;
uniform float uTime;
varying vec3 vColor;
varying float vPulse;
varying float vRot;
void main() {
  vColor = aColor;
  vPulse = 0.8 + 0.2 * sin(uTime * (0.25 + fract(aPhase) * 0.3) + aPhase);
  vRot = aPhase;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale * (0.92 + 0.08 * vPulse);
}
`;

export const novaFragment = /* glsl */ `
varying vec3 vColor;
varying float vPulse;
varying float vRot;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vRot), s = sin(vRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float r = length(p);
  if (r > 1.0) discard;
  float core = exp(-r * r * 160.0) * 2.2;
  float halo = exp(-r * 6.0) * 0.45;
  float spikes = (exp(-abs(p.x) * 70.0) + exp(-abs(p.y) * 70.0)) * pow(1.0 - r, 2.0) * 0.6;
  vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.7071;
  float spikes2 = (exp(-abs(q.x) * 110.0) + exp(-abs(q.y) * 110.0)) * pow(1.0 - r, 3.0) * 0.2;
  float a = (core + halo + spikes + spikes2) * vPulse;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), clamp(core * 0.4, 0.0, 1.0)) * a, 1.0);
}
`;

/** Dust drifting around the camera (wrapped in a box that follows it): shows motion. */
export const moteVertex = /* glsl */ `
attribute float aSize;
uniform vec3 uCam;
uniform float uBox;
uniform float uTime;
uniform float uScale;
varying float vFade;
void main() {
  vec3 drift = vec3(0.21, 0.05, 0.13) * uTime;
  vec3 rel = mod(position + drift - uCam + uBox * 0.5, uBox) - uBox * 0.5;
  vec4 mv = viewMatrix * vec4(uCam + rel, 1.0);
  float d = -mv.z;
  vFade = smoothstep(uBox * 0.5, uBox * 0.2, length(rel)) * smoothstep(0.3, 1.5, d);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale * 10.0 / max(d, 0.1), 0.0, 5.0 * uScale);
}
`;

export const moteFragment = /* glsl */ `
uniform vec3 uColor;
varying float vFade;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0 || vFade <= 0.0) discard;
  gl_FragColor = vec4(uColor * (1.0 - r2) * vFade, 1.0);
}
`;

/** Orbit and belt guides: dashed, with a bright trail behind the planet. */
export const orbitVertex = /* glsl */ `
attribute float aAngle;
varying float vAngle;
varying float vDist;
void main() {
  vAngle = aAngle;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDist = distance(wp.xyz, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const orbitFragment = /* glsl */ `
#define TAU 6.28318530718
uniform vec3 uColor;
uniform float uPlanetAngle;
uniform float uTrail;
uniform float uDashes;
uniform float uBase;
uniform float uNear;
varying float vAngle;
varying float vDist;
void main() {
  float behind = mod(uPlanetAngle - vAngle, TAU);
  float trail = uTrail * exp(-behind * 2.4);
  float dash = 0.45 + 0.55 * step(0.4, fract(vAngle * uDashes / TAU));
  float a = (uBase * dash + trail) * smoothstep(uNear, uNear * 5.0, vDist);
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

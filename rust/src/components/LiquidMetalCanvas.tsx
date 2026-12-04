import React, { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../shared/motion';

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Domain-warped monochrome liquid chrome surface in pure grayscale (black, grey, silver-white).
const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform float u_time;
uniform vec2 u_res;
uniform vec2 u_pointer;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.04;
    a *= 0.5;
  }
  return v;
}

float metalHeight(vec2 p, float t) {
  vec2 q = vec2(
    fbm(p + vec2(t * 0.16, -t * 0.11)),
    fbm(p + vec2(-t * 0.14 + 4.2, t * 0.18 + 1.7))
  );
  vec2 r = vec2(
    fbm(p + 2.35 * q + vec2(1.7 - t * 0.12, 9.2 + t * 0.08)),
    fbm(p + 2.35 * q + vec2(8.3 + t * 0.09, 2.8 - t * 0.15))
  );
  float wave = fbm(p + 2.1 * r);
  // Subtle organic liquid folds
  float fold = sin(p.x * 2.1 + q.x * 4.5 + t * 0.45) * 0.14 + cos(p.y * 1.9 - r.y * 4.0 - t * 0.38) * 0.14;
  return wave + fold;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 p = (v_uv - 0.5) * aspect * 2.3;
  vec2 m = (u_pointer - 0.5) * aspect;
  float dist = length((v_uv - 0.5) * aspect - m);
  p += normalize((v_uv - 0.5) * aspect - m + 0.0001) * exp(-dist * 3.5) * 0.12;

  float t = u_time;
  float eps = 0.012;
  float h = metalHeight(p, t);
  float hx = metalHeight(p + vec2(eps, 0.0), t);
  float hy = metalHeight(p + vec2(0.0, eps), t);

  vec3 n = normalize(vec3((h - hx) * 16.0, (h - hy) * 16.0, 1.0));
  vec3 viewDir = normalize(vec3(0.0, 0.0, 1.0));
  vec3 refl = reflect(-viewDir, n);

  // Monochrome studio softbox environment reflection
  float horizon = smoothstep(-0.32, 0.35, refl.y + sin(refl.x * 3.0 + t * 0.25) * 0.12);
  float band1 = exp(-pow((refl.y - 0.42 + refl.x * 0.25) * 4.8, 2.0));
  float band2 = exp(-pow((refl.y + 0.38 - refl.x * 0.32) * 5.6, 2.0));
  float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4);

  vec3 l1 = normalize(vec3(0.55, 0.72, 0.55));
  vec3 l2 = normalize(vec3(-0.65, -0.35, 0.45));
  float spec1 = pow(max(dot(refl, l1), 0.0), 34.0);
  float spec2 = pow(max(dot(refl, l2), 0.0), 18.0);

  float lum = 0.045;
  lum += horizon * 0.24;
  lum += band1 * 0.56 + band2 * 0.30;
  lum += rim * 0.38;
  lum += spec1 * 0.92 + spec2 * 0.45;
  lum *= smoothstep(1.38, 0.22, length(v_uv - 0.5));
  // Subtle micro film grain
  lum += (hash(v_uv * u_res + fract(t) * 17.0) - 0.5) * 0.022;
  lum = clamp(lum, 0.02, 0.98);

  gl_FragColor = vec4(vec3(lum), 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export const LiquidMetalCanvas: React.FC<{ className?: string }> = ({ className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduced = prefersReducedMotion();
    const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
    const onMove = (e: PointerEvent) => {
      pointer.tx = Math.max(0, Math.min(1, e.clientX / Math.max(window.innerWidth, 1)));
      pointer.ty = 1 - Math.max(0, Math.min(1, e.clientY / Math.max(window.innerHeight, 1)));
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    let raf = 0;
    const start = performance.now();
    let lastDraw = -Infinity;
    let hidden = document.hidden;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(320, Math.round(window.innerWidth * dpr));
      const h = Math.max(200, Math.round(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (gl) gl.viewport(0, 0, w, h);
    };
    resize();
    window.addEventListener('resize', resize);

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      const prog = vs && fs ? gl.createProgram() : null;
      if (vs && fs && prog) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          gl.useProgram(prog);
          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
          const loc = gl.getAttribLocation(prog, 'a_pos');
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

          const uTime = gl.getUniformLocation(prog, 'u_time');
          const uRes = gl.getUniformLocation(prog, 'u_res');
          const uPtr = gl.getUniformLocation(prog, 'u_pointer');

          const drawFrame = (now: number) => {
            pointer.x += (pointer.tx - pointer.x) * 0.05;
            pointer.y += (pointer.ty - pointer.y) * 0.05;
            const elapsed = (now - start) / 1000;
            gl.uniform1f(uTime, elapsed);
            gl.uniform2f(uRes, canvas.width, canvas.height);
            gl.uniform2f(uPtr, pointer.x, pointer.y);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          };
          drawFrame(start);
          const render = (now: number) => {
            raf = 0;
            if (hidden || reduced) return;
            if (now - lastDraw >= 15) {
              lastDraw = now;
              drawFrame(now);
            }
            raf = requestAnimationFrame(render);
          };
          const onVis = () => {
            hidden = document.hidden;
            if (!hidden && !reduced && !raf) raf = requestAnimationFrame(render);
          };
          document.addEventListener('visibilitychange', onVis);
          if (!reduced && !hidden) raf = requestAnimationFrame(render);

          return () => {
            cancelAnimationFrame(raf);
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('resize', resize);
            window.removeEventListener('pointermove', onMove);
            gl.deleteProgram(prog);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            if (buf) gl.deleteBuffer(buf);
          };
        }
      }
    }

    // 2D fallback: flowing monochrome silver-grey radial waves if WebGL context isn't available.
    const ctx = canvas.getContext('2d');
    const draw2d = (now: number) => {
      if (!ctx) return;
      const t = (now - start) / 1000;
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#070709';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const cx = w * (0.5 + 0.28 * Math.sin(t * (0.3 + i * 0.07) + i * 1.4));
        const cy = h * (0.5 + 0.24 * Math.cos(t * (0.26 + i * 0.06) + i * 2.1));
        const r = Math.max(w, h) * (0.38 + i * 0.08);
        const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
        g.addColorStop(0, i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(180,184,192,0.18)');
        g.addColorStop(0.55, 'rgba(90,94,102,0.09)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    };
    draw2d(start);
    const render2d = (now: number) => {
      raf = 0;
      if (hidden || reduced) return;
      if (now - lastDraw >= 15) {
        lastDraw = now;
        draw2d(now);
      }
      raf = requestAnimationFrame(render2d);
    };
    const onVis2d = () => {
      hidden = document.hidden;
      if (!hidden && !reduced && !raf) raf = requestAnimationFrame(render2d);
    };
    document.addEventListener('visibilitychange', onVis2d);
    if (!reduced && !hidden) raf = requestAnimationFrame(render2d);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis2d);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  return <canvas ref={canvasRef} className={`liquid-metal-canvas ${className}`.trim()} aria-hidden="true" />;
};

export default LiquidMetalCanvas;

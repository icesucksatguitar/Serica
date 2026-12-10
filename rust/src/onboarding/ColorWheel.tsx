import React, { useEffect, useRef } from 'react';
import { hslToHex, hueSatToWheelPos, wheelPosToHueSat } from '../shared/spaceTheme';

export interface WheelColor {
  hue: number;
  saturation: number;
}

/**
 * A hue/saturation wheel: angle is hue, distance from the centre is
 * saturation. It carries one handle per colour (one for a solid colour,
 * three for a gradient). Dragging moves the handle nearest the pointer;
 * the arrow keys move the active one (left/right: hue, up/down: saturation;
 * Shift for bigger steps) and Tab-like cycling is left to the caller.
 */
export const ColorWheel: React.FC<{
  colors: WheelColor[];
  /** The handle the keyboard moves and that is drawn on top. */
  active?: number;
  size?: number;
  /** Lightness the wheel is painted at (matches how the colour will be used). */
  lightness?: number;
  onChange: (index: number, hue: number, saturation: number) => void;
  /** A handle was picked up (pointer down on or nearest it). */
  onActiveChange?: (index: number) => void;
  /** A drag ended, or a key moved a handle: the moment to save. */
  onRelease?: () => void;
}> = ({ colors, active = 0, size = 176, lightness = 56, onChange, onActiveChange, onRelease }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef<number | null>(null);

  useEffect(() => {
    const c = canvasRef.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    c.width = px;
    c.height = px;
    const g = c.getContext('2d')!;
    const img = g.createImageData(px, px);
    const r = px / 2;
    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        const dx = x + 0.5 - r;
        const dy = y + 0.5 - r;
        const d = Math.hypot(dx, dy);
        const i = (y * px + x) * 4;
        if (d > r) {
          img.data[i + 3] = 0;
          continue;
        }
        const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const hex = hslToHex(h, (d / r) * 100, lightness);
        img.data[i] = parseInt(hex.slice(1, 3), 16);
        img.data[i + 1] = parseInt(hex.slice(3, 5), 16);
        img.data[i + 2] = parseInt(hex.slice(5, 7), 16);
        // Soft anti-aliased rim.
        img.data[i + 3] = Math.round(255 * Math.min(1, r - d));
      }
    }
    g.putImageData(img, 0, 0);
  }, [size, lightness]);

  const at = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };
  const move = (index: number, e: React.PointerEvent) => {
    const p = at(e);
    const { hue: h, saturation: s } = wheelPosToHueSat(p.x, p.y);
    onChange(index, Math.round(h), Math.round(s));
  };
  const nearest = (e: React.PointerEvent) => {
    const p = at(e);
    let best = active;
    let bestD = Infinity;
    colors.forEach((c, k) => {
      const q = hueSatToWheelPos(c.hue, c.saturation);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    });
    return best;
  };

  const cur = colors[active] ?? colors[0];
  // Draw the active handle last, so it is on top where handles overlap.
  const order = colors.map((_, k) => k).sort((a, b) => (a === active ? 1 : b === active ? -1 : a - b));

  return (
    <div
      className="cw"
      style={{ width: size, height: size }}
      role="slider"
      tabIndex={0}
      aria-label={colors.length > 1 ? `Colour ${active + 1} of ${colors.length}` : 'Colour'}
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(cur.hue)}
      aria-valuetext={`Hue ${Math.round(cur.hue)} degrees, saturation ${Math.round(cur.saturation)} percent`}
      onPointerDown={(e) => {
        const k = colors.length > 1 ? nearest(e) : 0;
        dragging.current = k;
        onActiveChange?.(k);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        move(k, e);
      }}
      onPointerMove={(e) => dragging.current !== null && move(dragging.current, e)}
      onPointerUp={() => {
        if (dragging.current !== null) onRelease?.();
        dragging.current = null;
      }}
      onKeyDown={(e) => {
        const big = e.shiftKey ? 10 : 2;
        let h = cur.hue;
        let s = cur.saturation;
        if (e.key === 'ArrowLeft') h = (h - big + 360) % 360;
        else if (e.key === 'ArrowRight') h = (h + big) % 360;
        else if (e.key === 'ArrowUp') s = Math.min(100, s + big);
        else if (e.key === 'ArrowDown') s = Math.max(0, s - big);
        else return;
        e.preventDefault();
        e.stopPropagation();
        onChange(active, h, s);
        onRelease?.();
      }}
    >
      <canvas ref={canvasRef} style={{ width: size, height: size }} />
      {order.map((k) => {
        const c = colors[k];
        const pos = hueSatToWheelPos(c.hue, c.saturation);
        return (
          <span
            key={k}
            className={`cw-handle${k === active ? ' on' : ''}`}
            style={{ transform: `translate(${pos.x * size}px, ${pos.y * size}px) translate(-50%, -50%)`, background: hslToHex(c.hue, c.saturation, lightness) }}
          >
            {colors.length > 1 && <b>{k + 1}</b>}
          </span>
        );
      })}
    </div>
  );
};

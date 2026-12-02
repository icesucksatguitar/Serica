import React, { useEffect, useRef } from 'react';
import { hslToHex, hueSatToWheelPos, wheelPosToHueSat } from '../shared/spaceTheme';

/**
 * A hue/saturation wheel: angle is hue, distance from the centre is
 * saturation. Drag the handle, click anywhere on the wheel, or use the arrow
 * keys (left/right: hue, up/down: saturation; Shift for bigger steps).
 */
export const ColorWheel: React.FC<{
  hue: number;
  saturation: number;
  size?: number;
  /** Lightness the wheel is painted at (matches how the colour will be used). */
  lightness?: number;
  onChange: (hue: number, saturation: number) => void;
  /** End of a drag or key press (for a click sound, saving, etc.). */
  onCommit?: () => void;
}> = ({ hue, saturation, size = 176, lightness = 56, onChange, onCommit }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);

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

  const pick = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const { hue: h, saturation: s } = wheelPosToHueSat((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
    onChange(Math.round(h), Math.round(s));
  };

  const pos = hueSatToWheelPos(hue, saturation);
  const swatch = hslToHex(hue, saturation, lightness);

  return (
    <div
      className="cw"
      style={{ width: size, height: size }}
      role="slider"
      tabIndex={0}
      aria-label="Colour"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(hue)}
      aria-valuetext={`Hue ${Math.round(hue)} degrees, saturation ${Math.round(saturation)} percent`}
      onPointerDown={(e) => {
        dragging.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => dragging.current && pick(e)}
      onPointerUp={() => {
        if (dragging.current) onCommit?.();
        dragging.current = false;
      }}
      onKeyDown={(e) => {
        const big = e.shiftKey ? 10 : 2;
        let h = hue;
        let s = saturation;
        if (e.key === 'ArrowLeft') h = (hue - big + 360) % 360;
        else if (e.key === 'ArrowRight') h = (hue + big) % 360;
        else if (e.key === 'ArrowUp') s = Math.min(100, saturation + big);
        else if (e.key === 'ArrowDown') s = Math.max(0, saturation - big);
        else return;
        e.preventDefault();
        e.stopPropagation();
        onChange(h, s);
        onCommit?.();
      }}
    >
      <canvas ref={canvasRef} style={{ width: size, height: size }} />
      <span className="cw-handle" style={{ transform: `translate(${pos.x * size}px, ${pos.y * size}px) translate(-50%, -50%)`, background: swatch }} />
    </div>
  );
};

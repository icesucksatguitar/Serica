import React from 'react';
import '../styles/slider.css';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'max'> & {
  value: number;
  min: number;
  max: number;
  /** What the track is painted with, when it isn't "filled, then the rest". */
  paint?: string;
};

/** Serica's slider: a thin track, filled up to the thumb. A native range underneath, so keys and screen readers work as ever. */
export const Slider = React.forwardRef<HTMLInputElement, Props>(({ value, min, max, paint, className, style, ...input }, ref) => {
  const at = Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
  const vars = {
    '--pct': `${at * 100}%`,
    ...(paint && { '--slider-paint': paint }),
    ...style,
  } as React.CSSProperties;
  return (
    <span className={`ui-slider${className ? ` ${className}` : ''}`} style={vars}>
      <i aria-hidden="true" />
      <input ref={ref} type="range" min={min} max={max} value={value} {...input} />
    </span>
  );
});
Slider.displayName = 'Slider';

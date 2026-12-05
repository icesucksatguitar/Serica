import React, { useId } from 'react';

/**
 * The Serica mark: two slanted glass panes, the front one lit from its top
 * right corner. Each pane is a rounded square mapped onto its slant, the same
 * geometry the app icon is rendered from.
 */
export const SericaLogo: React.FC<{ size?: number | string; className?: string; festive?: boolean }> = ({ size = 24, className, festive }) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={festive ? "-40 -150 640 640" : "22.5 38.5 520 520"}
      role="img"
      aria-label="Serica"
    >
      <defs>
        <linearGradient id={`${id}-front`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFCF7" stopOpacity="0.97" />
          <stop offset="1" stopColor="#969696" stopOpacity="0.8" />
        </linearGradient>
        <linearGradient id={`${id}-back`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#969696" stopOpacity="0.62" />
          <stop offset="1" stopColor="#5C5C5C" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={`${id}-hat`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#A8202C" />
          <stop offset="1" stopColor="#E0434A" />
        </linearGradient>
      </defs>
      <rect width="1" height="1" rx="0.15" fill={`url(#${id}-back)`} transform="matrix(345 -135 -25 270 170 285)" />
      <rect width="1" height="1" rx="0.15" fill={`url(#${id}-front)`} transform="matrix(345 -135 -25 270 70 180)" />
      {festive && (
        // A Santa hat on the front pane's top left corner (the holidays).
        <g transform="translate(118 168) rotate(-21) scale(1.55)">
          <path d="M-62 0 C-58 -62 -30 -128 22 -140 C68 -150 106 -116 110 -66 C96 -86 76 -100 48 -94 C56 -62 60 -30 62 0 Z" fill={`url(#${id}-hat)`} />
          <rect x="-78" y="-20" width="156" height="40" rx="20" fill="#F6F3EE" />
          <circle cx="114" cy="-58" r="24" fill="#F6F3EE" />
        </g>
      )}
    </svg>
  );
};

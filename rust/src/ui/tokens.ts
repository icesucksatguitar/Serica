// Typed mirror of tokens.css for code that needs values, not variables
// (the Web Animations API, layout maths). Keep in step with tokens.css;
// tools/tests/tokens.test.ts checks that every value here matches it.

export const duration = {
  instant: 80,
  fast: 120,
  base: 200,
  slow: 320,
} as const;

/** The curves as numbers, for code that drives motion itself (native regions). */
export const bezier = {
  out: [0.2, 0.8, 0.2, 1],
  in: [0.7, 0, 0.84, 0],
  inout: [0.65, 0, 0.35, 1],
  spring: [0.34, 1.3, 0.64, 1],
} as const;

export const easing = {
  out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  in: 'cubic-bezier(0.7, 0, 0.84, 0)',
  inout: 'cubic-bezier(0.65, 0, 0.35, 1)',
  spring: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
} as const;

export const radius = { sm: 4, md: 6, lg: 10, xl: 14 } as const;

export const space = [2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 56, 80] as const;

export const size = { hitIcon: 28, row: 32, input: 36 } as const;

export type DurationToken = keyof typeof duration;
export type EasingToken = keyof typeof easing;

/** CSS variable names, so components reference tokens without typos. */
export const cssVar = {
  bgApp: 'var(--bg-app)',
  bgSurface: 'var(--bg-surface)',
  bgElevated: 'var(--bg-elevated)',
  textPrimary: 'var(--text-primary)',
  textSecondary: 'var(--text-secondary)',
  textTertiary: 'var(--text-tertiary)',
  accent: 'var(--accent)',
  borderDefault: 'var(--border-default)',
} as const;

/** The opaque app background per theme, for native views and the window
 *  (they paint before any CSS loads). Matches --bg-app. */
export const nativeBackground = {
  light: '#f8f9fa',
  dark: '#111214',
} as const;

/** True when motion should be reduced (OS setting or Serica's own). */
export function reduceMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.reduceMotion === 'on') return true;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

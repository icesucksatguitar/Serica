import React from 'react';
import type { SpaceThemeMode } from '../../shared/spaceTheme';

const IS_MAC = /Mac/i.test(navigator.platform);

/** A small drawing of the window in one look: ground, sidebar and a page. */
const ModeArt: React.FC<{ mode: 'light' | 'dark' | 'auto' }> = ({ mode }) => {
  const half = (m: 'light' | 'dark', clip?: string) => (
    <g clipPath={clip}>
      <rect className={`ma-ground ${m}`} x="0.5" y="0.5" width="139" height="87" rx="8" />
      <rect className={`ma-side ${m}`} x="6" y="6" width="34" height="76" rx="5" />
      <rect className={`ma-line ${m}`} x="11" y="13" width="22" height="4" rx="2" />
      <rect className={`ma-line ${m} faint`} x="11" y="22" width="18" height="4" rx="2" />
      <rect className={`ma-line ${m} faint`} x="11" y="31" width="20" height="4" rx="2" />
      <rect className={`ma-page ${m}`} x="45" y="6" width="89" height="76" rx="5" />
      <rect className={`ma-line ${m}`} x="53" y="15" width="40" height="5" rx="2.5" />
      <rect className={`ma-line ${m} faint`} x="53" y="26" width="70" height="4" rx="2" />
      <rect className={`ma-line ${m} faint`} x="53" y="34" width="58" height="4" rx="2" />
    </g>
  );
  return (
    <svg className="s2-art" viewBox="0 0 140 88" aria-hidden="true">
      {mode === 'auto' ? (
        <>
          <defs>
            <clipPath id="ma-left">
              <rect x="0" y="0" width="70" height="88" />
            </clipPath>
            <clipPath id="ma-right">
              <rect x="70" y="0" width="70" height="88" />
            </clipPath>
          </defs>
          {half('light', 'url(#ma-left)')}
          {half('dark', 'url(#ma-right)')}
        </>
      ) : (
        half(mode)
      )}
      <rect className="ma-frame" x="0.5" y="0.5" width="139" height="87" rx="8" />
    </svg>
  );
};

/** The two tab layouts as small line drawings. */
const LayoutArt: React.FC<{ layout: 'sidebar' | 'top' }> = ({ layout }) => (
  <svg className="s2-art" viewBox="0 0 140 88" aria-hidden="true">
    <rect className="la-ground" x="0.5" y="0.5" width="139" height="87" rx="8" />
    {layout === 'sidebar' ? (
      <>
        <rect className="la-panel" x="6" y="6" width="34" height="76" rx="5" />
        <rect className="la-on" x="11" y="12" width="24" height="6" rx="3" />
        {[23, 32, 41].map((y) => (
          <rect key={y} className="la-row" x="11" y={y} width={y === 41 ? 16 : 22} height="4" rx="2" />
        ))}
        <rect className="la-page" x="45" y="6" width="89" height="76" rx="5" />
      </>
    ) : (
      <>
        <circle className="la-on" cx="11" cy="10" r="3.5" />
        <path className="la-tab" d="M30 18 q3 0 3 -3 v-5 q0 -4 4 -4 h28 q4 0 4 4 v5 q0 3 3 3 z" />
        <rect className="la-row" x="76" y="9" width="22" height="4" rx="2" />
        <rect className="la-tool" x="6" y="18" width="128" height="9" />
        <rect className="la-page" x="6" y="31" width="128" height="51" rx="5" />
      </>
    )}
    <rect className="ma-frame" x="0.5" y="0.5" width="139" height="87" rx="8" />
  </svg>
);

/** Choice cards with a drawing each (Light / Dark / Match, Sidebar / Top). */
export const PreviewCards = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; art: React.ReactNode }[];
  onChange: (v: T) => void;
}) => (
  <div className="s2-cards" role="radiogroup" aria-label={label} style={{ '--n': options.length } as React.CSSProperties}>
    {options.map((o) => {
      const on = o.value === value;
      return (
        <button key={o.value} type="button" role="radio" aria-checked={on} className={`s2-pcard${on ? ' on' : ''}`} onClick={() => onChange(o.value)}>
          {o.art}
          <span className="s2-pcard-label">{o.label}</span>
        </button>
      );
    })}
  </div>
);

export const ModeCards: React.FC<{ value: SpaceThemeMode; onChange: (m: SpaceThemeMode) => void }> = ({ value, onChange }) => (
  <PreviewCards
    label="Appearance"
    value={value}
    onChange={onChange}
    options={[
      { value: 'light', label: 'Light', art: <ModeArt mode="light" /> },
      { value: 'dark', label: 'Dark', art: <ModeArt mode="dark" /> },
      { value: 'auto', label: IS_MAC ? 'Match macOS' : 'Match Windows', art: <ModeArt mode="auto" /> },
    ]}
  />
);

export const LayoutCards: React.FC<{ value: 'sidebar' | 'top'; onChange: (v: 'sidebar' | 'top') => void }> = ({ value, onChange }) => (
  <PreviewCards
    label="Tabs"
    value={value}
    onChange={onChange}
    options={[
      { value: 'sidebar', label: 'Sidebar', art: <LayoutArt layout="sidebar" /> },
      { value: 'top', label: 'Across the top', art: <LayoutArt layout="top" /> },
    ]}
  />
);

/** Theme Studio as one banner: the space's live colours, and a way in. */
export const ThemeBanner: React.FC<{ onOpen: () => void }> = ({ onOpen }) => (
  <button type="button" className="s2-banner" data-setting-id="appearance.studio" onClick={onOpen}>
    <span className="s2-banner-swatch" aria-hidden="true">
      <span style={{ background: 'var(--theme-backdrop-c1)' }} />
      <span style={{ background: 'var(--theme-backdrop-c2)' }} />
      <span style={{ background: 'var(--theme-surface-solid)' }} />
    </span>
    <span className="s2-banner-text">
      <span className="s2-row-title">Theme Studio</span>
      <span className="s2-row-detail">Palettes, your own colour, and how strongly it shows. Each space can have its own.</span>
    </span>
    <span className="s2-banner-go">Open</span>
  </button>
);

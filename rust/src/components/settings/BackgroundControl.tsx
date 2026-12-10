// §5.3 background: Plain · Solid · Gradient (2-3 stops from the wheel, and
// an angle) · Picture (a local file, with blur and dim), for every space or
// for this one. Drags edit a local draft; the background is saved when a
// drag ends.
import React, { useRef, useState } from 'react';
import { tauriBridge } from '../../adapter/tauriBridge';
import { ColorWheel } from '../../onboarding/ColorWheel';
import type { HomeBackground } from '../../shared/settings';
import { hexToHsl, hslToHex } from '../../shared/spaceTheme';
import type { BrowserSettings } from '../../types';
import { Segmented } from '../Segmented';

type Mode = 'theme' | 'solid' | 'gradient' | 'image';

const evenStops = (colors: string[]) => colors.map((color, i) => ({ color, at: Math.round((i / (colors.length - 1)) * 100) }));

export const BackgroundControl: React.FC<{
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  /** The active space; without one only the global background can be set. */
  spaceId?: string;
  /** Low tier: the picture is never blurred. */
  lowTier: boolean;
}> = ({ settings, onUpdateSettings, spaceId, lowTier }) => {
  const override = spaceId ? settings.spaceBackgrounds[spaceId] : undefined;
  const saved = override ?? settings.homeBackground;
  const [draft, setDraft] = useState<HomeBackground | null>(null);
  const draftRef = useRef<HomeBackground | null>(null);
  draftRef.current = draft;
  const bg = draft ?? saved;
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const save = (next: HomeBackground) => {
    setDraft(null);
    if (override && spaceId) onUpdateSettings({ spaceBackgrounds: { ...settings.spaceBackgrounds, [spaceId]: next } });
    else onUpdateSettings({ homeBackground: next });
  };
  const release = () => draftRef.current && save(draftRef.current);
  const setScope = (scope: 'all' | 'space') => {
    if (!spaceId) return;
    if (scope === 'space') onUpdateSettings({ spaceBackgrounds: { ...settings.spaceBackgrounds, [spaceId]: settings.homeBackground } });
    else {
      const { [spaceId]: _dropped, ...rest } = settings.spaceBackgrounds;
      onUpdateSettings({ spaceBackgrounds: rest });
    }
  };
  const mode: Mode = bg.mode === 'solid' || bg.mode === 'gradient' || bg.mode === 'image' ? bg.mode : 'theme';
  const colors = mode === 'solid' ? [bg.solid] : bg.gradient.stops.map((s) => s.color);
  const idx = Math.min(active, colors.length - 1);
  const { l } = hexToHsl(colors[idx]);
  const withColor = (i: number, hex: string): HomeBackground =>
    mode === 'solid' ? { ...bg, solid: hex } : { ...bg, gradient: { ...bg.gradient, stops: evenStops(colors.map((c, k) => (k === i ? hex : c))) } };

  const pickPicture = () => {
    setError(null);
    void tauriBridge
      .pickBackgroundImage()
      .then((r) => r && save({ ...bg, mode: 'image', image: { ...bg.image, file: r.file } }))
      .catch((e: unknown) => setError(e === 'too-large' ? 'That picture is over 40 MB.' : e === 'not-an-image' ? 'That file is not a picture.' : String(e)));
  };

  return (
    <div className="ap-bg">
      <div className="ap-bg-bar">
        {spaceId && (
          <Segmented
            label="Background applies to"
            value={override ? 'space' : 'all'}
            options={[
              { value: 'all', label: 'All spaces' },
              { value: 'space', label: 'This space' },
            ]}
            onChange={setScope}
          />
        )}
        <Segmented
          label="Background"
          value={mode}
          options={[
            { value: 'theme', label: 'Plain' },
            { value: 'solid', label: 'Solid' },
            { value: 'gradient', label: 'Gradient' },
            { value: 'image', label: 'Picture' },
          ]}
          onChange={(m) => (m === 'image' && !bg.image.file ? pickPicture() : save({ ...bg, mode: m }))}
        />
      </div>

      {(mode === 'solid' || mode === 'gradient') && (
        <div className="ap-accent-pick">
          <ColorWheel
            size={132}
            lightness={l}
            colors={colors.map((c) => {
              const hsl = hexToHsl(c);
              return { hue: hsl.h, saturation: hsl.s };
            })}
            active={idx}
            onActiveChange={setActive}
            onChange={(i, hue, sat) => setDraft(withColor(i, hslToHex(hue, sat, hexToHsl(colors[i]).l)))}
            onRelease={release}
          />
          <div className="ap-accent-side">
            <label className="ap-accent-light">
              <span>Lightness</span>
              <input
                type="range"
                min={4}
                max={96}
                value={Math.round(l)}
                aria-valuetext={`${Math.round(l)} percent`}
                onChange={(e) => {
                  const { h, s } = hexToHsl(colors[idx]);
                  setDraft(withColor(idx, hslToHex(h, s, Number(e.target.value))));
                }}
                onPointerUp={release}
                onKeyUp={release}
              />
            </label>
            {mode === 'gradient' && (
              <>
                <Segmented
                  label="Gradient colours"
                  value={String(colors.length) as '2' | '3'}
                  options={[
                    { value: '2', label: '2 colours' },
                    { value: '3', label: '3 colours' },
                  ]}
                  onChange={(n) =>
                    save({
                      ...bg,
                      gradient: { ...bg.gradient, type: 'linear', stops: evenStops(n === '2' ? [colors[0], colors[colors.length - 1]] : [colors[0], mixMid(colors[0], colors[colors.length - 1]), colors[colors.length - 1]]) },
                    })
                  }
                />
                <label className="ap-accent-light">
                  <span>Angle</span>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={bg.gradient.angle}
                    aria-valuetext={`${bg.gradient.angle} degrees`}
                    onChange={(e) => setDraft({ ...bg, gradient: { ...bg.gradient, type: 'linear', angle: Number(e.target.value) } })}
                    onPointerUp={release}
                    onKeyUp={release}
                  />
                </label>
              </>
            )}
          </div>
        </div>
      )}

      {mode === 'image' && (
        <div className="ap-accent-side">
          <div className="ap-bg-bar">
            <button type="button" className="set-btn" onClick={pickPicture}>
              Choose picture…
            </button>
          </div>
          <label className="ap-accent-light">
            <span>Blur</span>
            <input
              type="range"
              min={0}
              max={40}
              disabled={lowTier}
              value={lowTier ? 0 : bg.image.blur}
              aria-valuetext={`${bg.image.blur} pixels`}
              onChange={(e) => setDraft({ ...bg, image: { ...bg.image, blur: Number(e.target.value) } })}
              onPointerUp={release}
              onKeyUp={release}
            />
          </label>
          {lowTier && <p className="ap-note">Blur is off on this PC to keep it fast.</p>}
          <label className="ap-accent-light">
            <span>Dim</span>
            <input
              type="range"
              min={0}
              max={60}
              value={Math.round(bg.image.dim * 100)}
              aria-valuetext={`${Math.round(bg.image.dim * 100)} percent`}
              onChange={(e) => setDraft({ ...bg, image: { ...bg.image, dim: Number(e.target.value) / 100 } })}
              onPointerUp={release}
              onKeyUp={release}
            />
          </label>
        </div>
      )}
      {error && <p className="ap-note is-error">{error}</p>}
    </div>
  );
};

/** The colour halfway between two, for a new middle stop. */
function mixMid(a: string, b: string): string {
  const x = hexToHsl(a);
  const y = hexToHsl(b);
  const dh = ((y.h - x.h + 540) % 360) - 180;
  return hslToHex((x.h + dh / 2 + 360) % 360, (x.s + y.s) / 2, (x.l + y.l) / 2);
}

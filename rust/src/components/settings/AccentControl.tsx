// §5.2 accent: a hue/saturation wheel with a lightness slider, one text
// field (hex, rgb() or oklch()), the eyedropper, twelve swatches and the
// colours used lately. While the wheel is dragged only the preview follows
// (onDraft); the colour is saved when the drag ends, so the settings file
// is written once per pick, not on every pointer move.
import React, { useEffect, useRef, useState } from 'react';
import { Pipette } from 'lucide-react';
import { ColorWheel } from '../../onboarding/ColorWheel';
import { DEFAULT_CUSTOM_ACCENT } from '../../shared/accent';
import { hexToHsl, hslToHex } from '../../shared/spaceTheme';
import { ACCENT_PRESET_HEX, ACCENT_SWATCHES, buildPalette, formatColor, parseColor, type ColorFormat } from '../../shared/theme';
import type { BrowserSettings } from '../../types';
import { Segmented } from '../Segmented';
import { Slider } from '../Slider';

interface EyeDropperResult {
  sRGBHex: string;
}
const EyeDropperCtor = (window as unknown as { EyeDropper?: new () => { open: () => Promise<EyeDropperResult> } }).EyeDropper;

export const AccentControl: React.FC<{
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  dark: boolean;
  /** The colour being dragged (null when none), for the preview. */
  onDraft: (hex: string | null) => void;
}> = ({ settings, onUpdateSettings, dark, onDraft }) => {
  const preset = settings.accentPreset ?? 'cobalt';
  const saved =
    preset === 'custom' ? settings.accentCustom ?? DEFAULT_CUSTOM_ACCENT : preset === 'system' ? null : ACCENT_PRESET_HEX[preset] ?? DEFAULT_CUSTOM_ACCENT;
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  draftRef.current = draft;
  const shown = draft ?? saved ?? DEFAULT_CUSTOM_ACCENT;
  const { h, s, l } = hexToHsl(shown);
  const [format, setFormat] = useState<ColorFormat>('hex');
  const [text, setText] = useState(formatColor(shown, format));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText(formatColor(shown, format));
    setInvalid(false);
  }, [shown, format]);
  useEffect(() => onDraft(draft), [draft, onDraft]);

  const commit = (hex: string) => {
    const c = hex.toLowerCase();
    setDraft(null);
    onUpdateSettings({ accentPreset: 'custom', accentCustom: c, accentRecent: [c, ...settings.accentRecent.filter((r) => r !== c)].slice(0, 8) });
  };
  const commitText = () => {
    const hex = parseColor(text);
    if (hex) commit(hex);
    else setInvalid(true);
  };
  const adjusted = saved !== null && buildPalette(saved, dark).adjusted;
  const chip = (hex: string, label?: string) => (
    <button
      key={hex}
      type="button"
      className={`ap-swatch${saved === hex.toLowerCase() ? ' is-on' : ''}`}
      style={{ background: hex }}
      aria-label={label ?? formatColor(hex, 'hex')}
      aria-pressed={saved === hex.toLowerCase()}
      onClick={() => commit(hex)}
    />
  );

  return (
    <div className="ap-accent">
      <div className="ap-accent-pick">
        <ColorWheel
          size={132}
          lightness={l}
          colors={[{ hue: h, saturation: s }]}
          onChange={(_, hue, saturation) => setDraft(hslToHex(hue, saturation, l))}
          onRelease={() => draftRef.current && commit(draftRef.current)}
        />
        <div className="ap-accent-side">
          <label className="ap-accent-light">
            <span>Lightness</span>
            <Slider
              min={10}
              max={90}
              value={Math.round(l)}
              aria-valuetext={`${Math.round(l)} percent`}
              onChange={(e) => setDraft(hslToHex(h, s, Number(e.target.value)))}
              onPointerUp={() => draftRef.current && commit(draftRef.current)}
              onKeyUp={() => draftRef.current && commit(draftRef.current)}
            />
          </label>
          <div className="ap-accent-text">
            <input
              className="set-input"
              aria-label="Accent colour"
              aria-invalid={invalid}
              spellCheck={false}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setInvalid(false);
              }}
              onKeyDown={(e) => e.key === 'Enter' && commitText()}
              onBlur={() => text !== formatColor(shown, format) && commitText()}
            />
            {EyeDropperCtor && (
              <button
                type="button"
                className="set-btn"
                aria-label="Pick a colour from the screen"
                title="Pick a colour from the screen"
                onClick={() =>
                  void new EyeDropperCtor()
                    .open()
                    .then((r) => commit(r.sRGBHex))
                    .catch((e: unknown) => {
                      // Escape closes the eyedropper: that is a cancel, not an error.
                      if ((e as { name?: string })?.name !== 'AbortError') throw e;
                    })
                }
              >
                <Pipette size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <Segmented
            label="Colour format"
            value={format}
            options={[
              { value: 'hex', label: 'Hex' },
              { value: 'rgb', label: 'RGB' },
              { value: 'oklch', label: 'OKLCH' },
            ]}
            onChange={setFormat}
          />
          {invalid && <p className="ap-note is-error">Use #RRGGBB, rgb(r g b) or oklch(L C H).</p>}
          {adjusted && <p className="ap-note">Adjusted for readability in {dark ? 'dark' : 'light'} mode.</p>}
        </div>
      </div>
      <div className="ap-swatches" role="group" aria-label="Accent colours">
        <button
          type="button"
          className={`ap-swatch ap-swatch-system${preset === 'system' ? ' is-on' : ''}`}
          aria-pressed={preset === 'system'}
          aria-label="System accent"
          title="Windows accent colour"
          onClick={() => onUpdateSettings({ accentPreset: 'system' })}
        />
        {ACCENT_SWATCHES.map((c) => chip(c))}
      </div>
      {settings.accentRecent.length > 0 && (
        <div className="ap-swatches" role="group" aria-label="Recent colours">
          <span className="ap-swatches-label">Recent</span>
          {settings.accentRecent.map((c) => chip(c))}
        </div>
      )}
    </div>
  );
};

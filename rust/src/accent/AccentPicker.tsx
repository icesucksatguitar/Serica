// The accent colour picker, in a window of its own (accent_window.rs).
// Presets or any colour from the wheel; every change is saved at once and
// the browser window follows it. Cancel puts back what was there.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { ColorWheel } from '../onboarding/ColorWheel';
import { ACCENT_PRESETS, type AccentPreset } from '../shared/settings';
import { DEFAULT_CUSTOM_ACCENT, customAccentVars, isAccentHex } from '../shared/accent';
import { hexToHsl, hslToHex } from '../shared/spaceTheme';
import './accent.css';
import { Slider } from '../components/Slider';

const PRESETS = (Object.keys(ACCENT_PRESETS) as AccentPreset[]).filter((k) => k !== 'custom');

interface Choice {
  preset: AccentPreset;
  custom: string;
}

const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';

/** Paints this window's own accent, the way the browser window will. */
function paint(choice: Choice): void {
  const root = document.documentElement;
  for (const p of ['--accent', '--accent-hover', '--accent-text', '--focus-ring']) root.style.removeProperty(p);
  root.setAttribute('data-accent', choice.preset);
  if (choice.preset === 'custom') {
    const v = customAccentVars(choice.custom, dark());
    root.style.setProperty('--accent', v.accent);
    root.style.setProperty('--accent-hover', v.hover);
    root.style.setProperty('--accent-text', v.text);
    root.style.setProperty('--focus-ring', v.focusRing);
  } else if (choice.preset === 'system') {
    void window.serica?.getSystemAccent?.().then((pal) => {
      if (!pal || root.getAttribute('data-accent') !== 'system') return;
      const d = dark();
      root.style.setProperty('--accent', d ? pal.dark : pal.light);
      root.style.setProperty('--accent-hover', d ? pal.darkHover : pal.lightHover);
      root.style.setProperty('--accent-text', d ? pal.darkText : pal.lightText);
      root.style.setProperty('--focus-ring', d ? pal.focusRingDark : pal.focusRingLight);
    });
  }
}

export const AccentPicker: React.FC = () => {
  const [choice, setChoice] = useState<Choice | null>(null);
  const original = useRef<Choice | null>(null);
  const [hexDraft, setHexDraft] = useState('');

  useEffect(() => {
    void Promise.resolve(window.serica?.getSettings?.())
      .catch(() => null)
      .then((s: any) => {
        const preset: AccentPreset = s?.accentPreset && s.accentPreset in ACCENT_PRESETS ? s.accentPreset : 'cobalt';
        const custom = isAccentHex(s?.accentCustom) ? s.accentCustom : DEFAULT_CUSTOM_ACCENT;
        const c = { preset, custom };
        original.current = c;
        setChoice(c);
        setHexDraft(custom.toUpperCase());
      });
  }, []);

  // Shown once it is drawn: no empty frame first.
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (!choice) return;
    paint(choice);
    if (!shown.current) {
      shown.current = true;
      requestAnimationFrame(() => void window.serica?.accentWindowReady?.());
    }
  }, [choice]);

  // Saved shortly after each change (dragging on the wheel saves once it rests).
  const saveTimer = useRef(0);
  const save = useCallback((c: Choice) => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void window.serica?.updateSettings?.(c.preset === 'custom' ? { accentPreset: 'custom', accentCustom: c.custom } : { accentPreset: c.preset });
    }, 90);
  }, []);
  const choose = useCallback(
    (c: Choice) => {
      setChoice(c);
      save(c);
    },
    [save]
  );

  const close = useCallback(() => void window.serica?.closeAccentWindow?.(), []);
  const cancel = useCallback(() => {
    const o = original.current;
    if (o) {
      window.clearTimeout(saveTimer.current);
      void Promise.resolve(
        window.serica?.updateSettings?.(o.preset === 'custom' ? { accentPreset: 'custom', accentCustom: o.custom } : { accentPreset: o.preset })
      ).finally(close);
    } else close();
  }, [close]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancel]);

  const hsl = useMemo(() => hexToHsl(choice?.custom ?? DEFAULT_CUSTOM_ACCENT), [choice?.custom]);
  const setCustom = (hex: string) => {
    if (!choice) return;
    choose({ preset: 'custom', custom: hex.toLowerCase() });
    setHexDraft(hex.toUpperCase());
  };

  if (!choice) return <div className="acc-root" />;
  return (
    <div className="acc-root">
      <header className="acc-head">
        <h1 className="acc-title">Accent color</h1>
        <button type="button" className="acc-close" aria-label="Cancel and close" title="Cancel (Esc)" onClick={cancel}>
          <X size={15} aria-hidden="true" />
        </button>
      </header>

      <div className="acc-body">
        {/* What the accent touches, drawn with it. */}
        <div className="acc-preview" aria-hidden="true">
          <span className="acc-pv-btn">Save</span>
          <span className="acc-pv-switch">
            <i />
          </span>
          <span className="acc-pv-seg">
            <span className="on">Day</span>
            <span>Week</span>
          </span>
          <span className="acc-pv-link">A link</span>
          <span className="acc-pv-field">Focused field</span>
        </div>

        <section className="acc-section" aria-labelledby="acc-presets">
          <h2 id="acc-presets" className="acc-label">
            Presets
          </h2>
          <div className="acc-presets" role="radiogroup" aria-labelledby="acc-presets">
            {PRESETS.map((key) => {
              const on = choice.preset === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`acc-preset${on ? ' on' : ''}`}
                  onClick={() => choose({ ...choice, preset: key })}
                >
                  <span className="acc-dot" style={{ background: `var(--accent-preset-${key})` }}>
                    {on && <Check size={11} strokeWidth={3} aria-hidden="true" />}
                  </span>
                  {ACCENT_PRESETS[key].label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="acc-section" aria-labelledby="acc-custom">
          <h2 id="acc-custom" className="acc-label">
            Your own
          </h2>
          <div className={`acc-custom${choice.preset === 'custom' ? ' on' : ''}`}>
            <ColorWheel
              size={148}
              lightness={hsl.l}
              colors={[{ hue: hsl.h, saturation: hsl.s }]}
              onChange={(_i, hue, saturation) => setCustom(hslToHex(hue, saturation, hsl.l))}
            />
            <div className="acc-custom-side">
              <label className="acc-field">
                <span>Hex</span>
                <input
                  className="acc-hex"
                  value={hexDraft}
                  spellCheck={false}
                  maxLength={7}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    setHexDraft(v.toUpperCase());
                    const hex = v.startsWith('#') ? v : `#${v}`;
                    if (isAccentHex(hex)) choose({ preset: 'custom', custom: hex.toLowerCase() });
                  }}
                />
              </label>
              <label className="acc-field">
                <span>Lightness</span>
                <Slider
                  min={20}
                  max={80}
                  value={Math.round(hsl.l)}
                  paint={`linear-gradient(90deg, hsl(${hsl.h} ${hsl.s}% 20%), hsl(${hsl.h} ${hsl.s}% 50%), hsl(${hsl.h} ${hsl.s}% 80%))`}
                  onChange={(e) => setCustom(hslToHex(hsl.h, hsl.s, Number(e.target.value)))}
                />
              </label>
              <p className="acc-note">Fitted to light and dark mode so text on it stays readable.</p>
            </div>
          </div>
        </section>
      </div>

      <footer className="acc-foot">
        <button type="button" className="acc-btn" onClick={cancel}>
          Cancel
        </button>
        <button type="button" className="acc-btn primary" onClick={close}>
          Done
        </button>
      </footer>
    </div>
  );
};

export default AccentPicker;

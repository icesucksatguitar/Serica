// §5.9 built-in themes, and themes as .serica-theme.json files.
import React, { useState } from 'react';
import { tauriBridge } from '../../adapter/tauriBridge';
import { ACCENT_PRESET_HEX, backgroundLayers, parseColor } from '../../shared/theme';
import { parseThemeFile, THEME_PRESETS, themeFromSettings, themePatch, type ThemeFile } from '../../shared/themeFile';
import type { BrowserSettings } from '../../types';

export const ThemeFiles: React.FC<{
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  /** The open space. */
  spaceId?: string;
}> = ({ settings, onUpdateSettings, spaceId }) => {
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const apply = (t: ThemeFile) => onUpdateSettings(themePatch(t, settings.accentRecent, settings.spaceBackgrounds, spaceId));
  const fail = (e: unknown) => setNote({ text: e === 'too-large' || e === 'not-a-theme' ? 'That file is not a Serica theme.' : String(e), error: true });

  const exportTheme = () => {
    // The accent as drawn (it may be the Windows accent), not just the saved choice.
    const accent = parseColor(getComputedStyle(document.documentElement).getPropertyValue('--accent')) ?? ACCENT_PRESET_HEX.cobalt;
    const background = settings.spaceBackgrounds[spaceId ?? ''] ?? settings.homeBackground;
    const t = themeFromSettings({ ...settings, homeBackground: background }, accent, 'My theme');
    setNote(null);
    tauriBridge
      .saveThemeFile(t.name, JSON.stringify(t, null, 2))
      .then((saved) => saved && setNote({ text: background.mode === 'image' ? 'Exported. Pictures stay on this PC, so the file has a plain background.' : 'Exported.' }))
      .catch(fail);
  };
  const importTheme = () => {
    setNote(null);
    tauriBridge
      .openThemeFile()
      .then((text) => {
        if (text === null) return;
        const t = parseThemeFile(text);
        if (!t) return fail('not-a-theme');
        apply(t);
        setNote({ text: `Applied ${t.name}.` });
      })
      .catch(fail);
  };

  return (
    <div className="ap-themes">
      <div className="ap-theme-list" role="group" aria-label="Built-in themes">
        {THEME_PRESETS.map((t) => (
          <button key={t.name} type="button" className="ap-theme" onClick={() => apply(t)}>
            <span className="ap-theme-swatch" style={{ backgroundColor: t.background.solid, backgroundImage: backgroundLayers(t.background).css }} aria-hidden="true">
              <i style={{ background: t.accent }} />
            </span>
            {t.name}
          </button>
        ))}
      </div>
      <div className="ap-bg-bar">
        <button type="button" className="set-btn" onClick={importTheme}>
          Import…
        </button>
        <button type="button" className="set-btn" onClick={exportTheme}>
          Export…
        </button>
      </div>
      {note && <p className={`ap-note${note.error ? ' is-error' : ''}`}>{note.text}</p>}
    </div>
  );
};

// Settings › Appearance (§5): controls on the left, a live mini preview of
// the browser on the right. The preview is drawn from the same :root
// variables as the interface (theme.ts), so it changes the moment a setting does.
import React, { useEffect, useRef, useState } from 'react';
import {
  TEXT_SIZE_PX,
  type InterfaceDensity,
  type SidebarPosition,
  type ThemeMode,
  textScaleToPx,
} from '../../shared/settings';
import type { BrowserSettings } from '../../types';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { Changed } from './Changed';
import { AccentControl } from './AccentControl';
import { motionPatch } from '../../shared/settings';
import { BackgroundControl } from './BackgroundControl';
import { ThemeFiles } from './ThemeFiles';
import { resolveDark } from '../../shared/theme';

/**
 * Text size (B5). Saving it zooms the whole interface, this slider included,
 * so it is saved on release (the input's `change`), not on every move: the
 * value and the preview follow the pointer from local state meanwhile.
 */
const TextSizeSlider: React.FC<{ textScale: number; onCommit: (textScale: number) => void }> = ({ textScale, onCommit }) => {
  const savedPx = textScaleToPx(textScale);
  const [px, setPx] = useState(savedPx);
  const inputRef = useRef<HTMLInputElement>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => setPx(savedPx), [savedPx]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const onChange = () => commitRef.current(Number(el.value) / 16);
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
  const { min, max } = TEXT_SIZE_PX;
  return (
    <div className="set-scale-wrap">
      <div className="set-scale" style={{ '--pct': `${((px - min) / (max - min)) * 100}%` } as React.CSSProperties}>
        <span className="set-scale-a small" aria-hidden="true">A</span>
        <div className="set-scale-track">
          <input
            ref={inputRef}
            type="range"
            className="set-scale-input"
            min={min}
            max={max}
            step={1}
            aria-label="Text size"
            aria-valuetext={`${px} pixels`}
            value={px}
            onChange={(e) => setPx(Number(e.target.value))}
          />
        </div>
        <span className="set-scale-a large" aria-hidden="true">A</span>
        <output className="set-scale-value">{px} px</output>
      </div>
      {/* The interface is zoomed by the saved size, so scale against it to show the new size. */}
      <div className="set-scale-preview" aria-hidden="true" style={{ fontSize: `${(13 * px) / savedPx}px` }}>
        The quick brown fox
      </div>
    </div>
  );
};

/** The browser in miniature: sidebar, tabs, a page, and the settings sheet over it. */
/** A range that previews nothing and saves once, when it is let go. */
const ReleaseSlider: React.FC<{ label: string; min: number; max: number; unit: string; value: number; onCommit: (v: number) => void }> = ({ label, min, max, unit, value, onCommit }) => {
  const [draft, setDraft] = useState<number | null>(null);
  const v = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="ap-accent-light">
      <input type="range" min={min} max={max} value={v} aria-label={label} aria-valuetext={`${v}${unit}`} onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <span>{v}{unit}</span>
    </label>
  );
};

const AppearancePreview: React.FC<{ accent: string | null }> = ({ accent }) => (
  <div className="ap-preview" aria-hidden="true" style={accent ? ({ '--accent': accent } as React.CSSProperties) : undefined}>
    <div className="ap-pv-window">
      <div className="ap-pv-sidebar">
        <span className="ap-pv-space" />
        <span className="ap-pv-tab is-active" />
        <span className="ap-pv-tab" />
        <span className="ap-pv-tab short" />
      </div>
      <div className="ap-pv-main">
        <span className="ap-pv-address" />
        <div className="ap-pv-page">
          <span className="ap-pv-line wide" />
          <span className="ap-pv-line" />
          <span className="ap-pv-line short" />
          <span className="ap-pv-link" />
        </div>
      </div>
      <div className="ap-pv-sheet">
        <span className="ap-pv-line" />
        <span className="ap-pv-toggle" />
        <span className="ap-pv-button" />
      </div>
    </div>
  </div>
);

export interface AppearanceSectionProps {
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  mode: ThemeMode;
  onSetMode: (mode: ThemeMode) => void;
  activeSpaceId?: string;
  /** Highlights search hits in a label. */
  H: (text: string) => React.ReactNode;
  matchesRow: (id: string) => boolean;
  hasGroupMatch: (...ids: string[]) => boolean;
  isSearching: boolean;
}

export const AppearanceSection: React.FC<AppearanceSectionProps> = ({
  settings,
  onUpdateSettings,
  mode,
  onSetMode,
  activeSpaceId,
  H,
  matchesRow,
  hasGroupMatch,
  isSearching,
}) => {
  const topTabs = settings.tabLayout === 'top';
  const dark = resolveDark(mode, settings.themeSchedule, window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true, new Date());
  // The accent being dragged: the preview shows it before it is saved.
  const [draftAccent, setDraftAccent] = useState<string | null>(null);
  return (
  <div className={isSearching ? undefined : 'ap-layout'}>
  <div className="ap-controls">
    {hasGroupMatch('appearance.theme', 'appearance.accent') && (
    <div className="set-group">
      <h2 className="set-group-title">Theme & color</h2>
      {matchesRow('appearance.theme') && (
        <div className="set-row" data-setting="appearance.theme">
          <div className="set-row-text">
            <div className="set-row-label">{H('Theme')}<Changed id="appearance.theme" label="Theme" /></div>
            <div className="set-row-desc">{H('Follow the system, lock to Light or Dark, or switch at set times')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Theme mode"
              value={mode}
              options={[
                { value: 'auto', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'scheduled', label: 'Scheduled' },
              ]}
              onChange={(m) => onSetMode(m)}
            />
            {mode === 'scheduled' && (
              <div className="ap-schedule">
                {(['light', 'dark'] as const).map((k) => (
                  <label key={k} className="ap-schedule-field">
                    <span>{k === 'light' ? 'Light from' : 'Dark from'}</span>
                    <input
                      type="time"
                      className="set-input"
                      value={settings.themeSchedule[k]}
                      onChange={(e) => e.target.value && onUpdateSettings({ themeSchedule: { ...settings.themeSchedule, [k]: e.target.value } })}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {matchesRow('appearance.accent') && (
        <div className="set-row ap-row-stack" data-setting="appearance.accent">
          <div className="set-row-text">
            <div className="set-row-label">{H('Accent color')}<Changed id="appearance.accent" label="Accent color" /></div>
            <div className="set-row-desc">{H('The interface palette is generated from it, readable in light and dark')}</div>
          </div>
          <AccentControl settings={settings} onUpdateSettings={onUpdateSettings} dark={dark} onDraft={setDraftAccent} />
        </div>
      )}

    </div>
    )}

    {hasGroupMatch('appearance.themes') && (
    <div className="set-group">
      <h2 className="set-group-title">Themes</h2>
      {matchesRow('appearance.themes') && (
        <div className="set-row ap-row-stack" data-setting="appearance.themes">
          <div className="set-row-text">
            <div className="set-row-label">{H('Themes')}</div>
            <div className="set-row-desc">{H('Start from a built-in look, or share yours as a .serica-theme.json file')}</div>
          </div>
          <ThemeFiles settings={settings} onUpdateSettings={onUpdateSettings} />
        </div>
      )}
    </div>
    )}

    {hasGroupMatch('appearance.background') && (
    <div className="set-group">
      <h2 className="set-group-title">Background</h2>
      {matchesRow('appearance.background') && (
        <div className="set-row ap-row-stack" data-setting="appearance.background">
          <div className="set-row-text">
            <div className="set-row-label">{H('Window background')}<Changed id="appearance.background" label="Window background" /></div>
            <div className="set-row-desc">{H('Behind the sidebar and on the new tab: plain, a colour, a gradient or a picture')}</div>
          </div>
          <BackgroundControl
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            spaceId={activeSpaceId}
            lowTier={document.documentElement.dataset.reducedEffects === 'on'}
          />
        </div>
      )}
    </div>
    )}

    {hasGroupMatch('appearance.topbar', 'appearance.tabLayout', 'appearance.sidebarSide', 'appearance.autoHide', 'appearance.density', 'appearance.glass', 'appearance.radius', 'appearance.textScale', 'appearance.fonts') && (
    <div className="set-group">
      <h2 className="set-group-title">Chrome & layout</h2>
      {matchesRow('appearance.topbar') && (
        <div className="set-row" data-setting="appearance.topbar">
          <div className="set-row-text">
            <div className="set-row-label">{H('Top bar')}<Changed id="appearance.topbar" label="Top bar" /></div>
            <div className="set-row-desc">{H('Full, Slim (32px), or Hidden — cycle anytime with Ctrl+Shift+B')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Top bar mode"
              disabled={topTabs}
              value={settings.topBarMode ?? 'full'}
              options={[
                { value: 'full', label: 'Full' },
                { value: 'slim', label: 'Slim' },
                { value: 'hidden', label: 'Hidden' },
              ]}
              onChange={(topBarMode) => onUpdateSettings({ topBarMode })}
            />
          </div>
        </div>
      )}

      {matchesRow('appearance.tabLayout') && (
        <div className="set-row" data-setting="appearance.tabLayout">
          <div className="set-row-text">
            <div className="set-row-label">{H('Tabs placement')}<Changed id="appearance.tabLayout" label="Tabs placement" /></div>
            <div className="set-row-desc">{H('Docked sidebar or classic tab strip across the top')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Tabs placement"
              value={settings.tabLayout}
              options={[
                { value: 'sidebar', label: 'Sidebar' },
                { value: 'top', label: 'Across the top' },
              ]}
              onChange={(tabLayout) => onUpdateSettings({ tabLayout })}
            />
          </div>
        </div>
      )}

      {matchesRow('appearance.sidebarSide') && (
        <div className="set-row" data-setting="appearance.sidebarSide">
          <div className="set-row-text">
            <div className="set-row-label">{H('Sidebar position')}<Changed id="appearance.sidebarSide" label="Sidebar position" /></div>
            <div className="set-row-desc">{H('Choose which edge of the window holds the sidebar')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Sidebar position"
              disabled={topTabs}
              value={(settings.sidebarPosition ?? 'left') as SidebarPosition}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
              ]}
              onChange={(sidebarPosition) => onUpdateSettings({ sidebarPosition })}
            />
          </div>
        </div>
      )}

      {matchesRow('appearance.autoHide') && (
        <div className="set-row" data-setting="appearance.autoHide">
          <div className="set-row-text">
            <div className="set-row-label">{H('Hide sidebar automatically')}<Changed id="appearance.autoHide" label="Hide sidebar automatically" /></div>
            <div className="set-row-desc">{H('The sidebar slides away and comes back when the pointer reaches the edge')}</div>
          </div>
          <div className="set-row-control">
            <Switch
              checked={settings.sidebarAutoHide}
              label="Hide sidebar automatically"
              onChange={(sidebarAutoHide) => onUpdateSettings({ sidebarAutoHide })}
            />
          </div>
        </div>
      )}

      {matchesRow('appearance.density') && (
        <div className="set-row" data-setting="appearance.density">
          <div className="set-row-text">
            <div className="set-row-label">{H('Interface density')}<Changed id="appearance.density" label="Interface density" /></div>
            <div className="set-row-desc">{H('Tighter rows in Compact, roomier ones in Spacious')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Interface density"
              value={(settings.interfaceDensity ?? 'comfortable') as InterfaceDensity}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
                { value: 'spacious', label: 'Spacious' },
              ]}
              onChange={(interfaceDensity) => onUpdateSettings({ interfaceDensity })}
            />
          </div>
        </div>
      )}

      {matchesRow('appearance.glass') && (
        <div className="set-row" data-setting="appearance.glass">
          <div className="set-row-text">
            <div className="set-row-label">{H('Glass')}<Changed id="appearance.glass" label="Glass" /></div>
            <div className="set-row-desc">{H('How much of the background shows through the sidebar and panels. Off on low-end PCs')}</div>
          </div>
          <div className="set-row-control">
            <ReleaseSlider label="Glass" min={0} max={100} unit="%" value={settings.glassIntensity} onCommit={(glassIntensity) => onUpdateSettings({ glassIntensity })} />
          </div>
        </div>
      )}

      {matchesRow('appearance.radius') && (
        <div className="set-row" data-setting="appearance.radius">
          <div className="set-row-text">
            <div className="set-row-label">{H('Corner radius')}<Changed id="appearance.radius" label="Corner radius" /></div>
            <div className="set-row-desc">{H('Square to round corners on panels, menus and buttons')}</div>
          </div>
          <div className="set-row-control">
            <ReleaseSlider label="Corner radius" min={0} max={20} unit="px" value={settings.cornerRadius} onCommit={(cornerRadius) => onUpdateSettings({ cornerRadius })} />
          </div>
        </div>
      )}

      {matchesRow('appearance.textScale') && (
        <div className="set-row" data-setting="appearance.textScale">
          <div className="set-row-text">
            <div className="set-row-label">{H('Text size')}<Changed id="appearance.textScale" label="Text size" /></div>
            <div className="set-row-desc">
              {H('Interface and default page zoom')}
            </div>
          </div>
          <div className="set-row-control">
            <TextSizeSlider textScale={settings.textScale} onCommit={(textScale) => onUpdateSettings({ textScale })} />
          </div>
        </div>
      )}

      {matchesRow('appearance.fonts') && (
        <div className="set-row" data-setting="appearance.fonts">
          <div className="set-row-text">
            <div className="set-row-label">{H('Fonts')}<Changed id="appearance.fonts" label="Fonts" /></div>
            <div className="set-row-desc">{H('Interface font, and the font for code and addresses')}</div>
          </div>
          <div className="set-row-control ap-fonts">
            <Segmented
              label="Interface font"
              value={settings.uiFont}
              options={[
                { value: 'system', label: 'System' },
                { value: 'geist', label: 'Geist' },
                { value: 'fira', label: 'Fira Sans' },
                { value: 'outfit', label: 'Outfit' },
              ]}
              onChange={(uiFont) => onUpdateSettings({ uiFont })}
            />
            <Segmented
              label="Code font"
              value={settings.monoFont}
              options={[
                { value: 'geist', label: 'Geist Mono' },
                { value: 'system', label: 'System mono' },
              ]}
              onChange={(monoFont) => onUpdateSettings({ monoFont })}
            />
          </div>
        </div>
      )}

    </div>
    )}

    {hasGroupMatch('appearance.homeClock', 'appearance.homeShields') && (
    <div className="set-group">
      <h2 className="set-group-title">New tab</h2>
      {matchesRow('appearance.homeClock') && (
        <div className="set-row" data-setting="appearance.homeClock">
          <div className="set-row-text">
            <div className="set-row-label">{H('Clock')}<Changed id="appearance.homeClock" label="Clock" /></div>
            <div className="set-row-desc">{H('The time in the middle of a new tab. Its background is the window background above')}</div>
          </div>
          <div className="set-row-control">
            <Switch checked={settings.homeClock} label="Clock" onChange={(homeClock) => onUpdateSettings({ homeClock })} />
          </div>
        </div>
      )}

      {matchesRow('appearance.homeShields') && (
        <div className="set-row" data-setting="appearance.homeShields">
          <div className="set-row-text">
            <div className="set-row-label">{H('Shields line')}<Changed id="appearance.homeShields" label="Shields line" /></div>
            <div className="set-row-desc">{H('How many trackers Shields blocked this week, at the foot of a new tab')}</div>
          </div>
          <div className="set-row-control">
            <Switch checked={settings.homeShieldsLine} label="Shields line" onChange={(homeShieldsLine) => onUpdateSettings({ homeShieldsLine })} />
          </div>
        </div>
      )}
    </div>
    )}

    {hasGroupMatch('appearance.reduceMotion', 'appearance.sweep') && (
    <div className="set-group">
      <h2 className="set-group-title">Motion</h2>
      {matchesRow('appearance.reduceMotion') && (
        <div className="set-row" data-setting="appearance.reduceMotion">
          <div className="set-row-text">
            <div className="set-row-label">{H('Motion')}<Changed id="appearance.reduceMotion" label="Motion" /></div>
            <div className="set-row-desc">{H('Reduced swaps springs and slides for quick fades; Off stops movement entirely')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Motion"
              value={settings.motionMode}
              options={[
                { value: 'full', label: 'Full' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={(m) => onUpdateSettings(motionPatch(m))}
            />
          </div>
        </div>
      )}

      {matchesRow('appearance.sweep') && (
        <div className="set-row" data-setting="appearance.sweep">
          <div className="set-row-text">
            <div className="set-row-label">{H('Highlight controls when settings opens')}<Changed id="appearance.sweep" label="Highlight controls when settings opens" /></div>
            <div className="set-row-desc">{H('A brief outline sweeps across the controls each time settings opens')}</div>
          </div>
          <div className="set-row-control">
            <Switch
              checked={settings.settingsSweep !== false}
              label="Highlight controls when settings opens"
              onChange={(settingsSweep) => onUpdateSettings({ settingsSweep })}
            />
          </div>
        </div>
      )}
    </div>
    )}
  </div>
  {!isSearching && <AppearancePreview accent={draftAccent} />}
  </div>
  );
};

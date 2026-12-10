import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, CornerDownLeft, Feather, HardDrive, Layers, Loader2, Minus, PanelLeft, PanelTop, Pin, ShieldCheck, Volume2, VolumeX, X, type LucideIcon } from 'lucide-react';
import type { ImportReport, ImportSource, ImportStage } from '../adapter/tauriBridge';
import { DEFAULT_SPACE_GLOW, computeThemePalette, hslToHex, mixHex, type SpaceTheme, type SpaceThemeMode, type ThemePalette } from '../shared/spaceTheme';
import { applySpaceThemeToRoot, getOsPrefersDark } from '../utils/applySpaceTheme';
import { ColorWheel, type WheelColor } from './ColorWheel';
import { Glow, Intro } from './Intro';
import { isMuted, resumeOnInteraction, setMuted } from './sound';
import { SETUP_VERSION } from '../shared/settings';
import { notesFor } from '../shared/releaseNotes';
import './onboarding.css';

/**
 * The three theme points for a hue. Deep, close colours for dark mode and
 * soft ones for light mode, so text contrast holds either way (the palette
 * code then picks the text colour with the best worst-case contrast).
 */
function familyTheme(hue: number, sat: number, mode: SpaceThemeMode, intensity: number, dark: boolean): SpaceTheme {
  const L = dark ? 22 : 86;
  const step = dark ? 6 : -4;
  const pt = (h: number, s: number, l: number, x: number, y: number) => ({ color: hslToHex(((h % 360) + 360) % 360, Math.max(0, Math.min(100, s)), l), x, y });
  return {
    mode,
    intensity,
    grain: 0,
    points: [pt(hue, sat, L, 0.3, 0.35), pt(hue + 16, sat * 0.9, L + step, 0.7, 0.4), pt(hue - 14, sat * 0.8, L - step, 0.5, 0.75)],
    glow: { ...DEFAULT_SPACE_GLOW, style: 'off', intensity: 0 },
  };
}

// The email step (newsletter) is on hold: it goes between 'theme' and 'keys'.
type Step = 'name' | 'import' | 'tabs' | 'theme' | 'keys';
const STEPS: Step[] = ['name', 'import', 'tabs', 'theme', 'keys'];

const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl';
const THIS_COMPUTER = IS_MAC ? 'this Mac' : 'this PC';

const BROWSER_SITE: Record<string, string> = {
  chrome: 'google.com/chrome',
  'chrome-beta': 'google.com/chrome',
  'chrome-dev': 'google.com/chrome',
  'chrome-canary': 'google.com/chrome',
  edge: 'microsoft.com/edge',
  'edge-beta': 'microsoft.com/edge',
  'edge-dev': 'microsoft.com/edge',
  'edge-canary': 'microsoft.com/edge',
  brave: 'brave.com',
  'brave-beta': 'brave.com',
  'brave-nightly': 'brave.com',
  vivaldi: 'vivaldi.com',
  opera: 'opera.com',
  operagx: 'opera.com/gx',
  'opera-air': 'opera.com',
  arc: 'arc.net',
  dia: 'diabrowser.com',
  chromium: 'chromium.org',
  helium: 'helium.computer',
  thorium: 'thorium.rocks',
  comet: 'perplexity.ai',
  yandex: 'browser.yandex.com',
  cent: 'centbrowser.com',
  firefox: 'firefox.com',
  zen: 'zen-browser.app',
  librewolf: 'librewolf.net',
  waterfox: 'waterfox.net',
  floorp: 'floorp.app',
  palemoon: 'palemoon.org',
  safari: 'apple.com/safari',
};

const favicon = (domain: string) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;

const STAGE_LABEL: Record<ImportStage, string> = {
  reading: 'Reading',
  bookmarks: 'Bookmarks',
  history: 'History',
  passwords: 'Passwords',
  extensions: 'Extensions',
  done: 'Done',
};

/**
 * Setup's colours: quiet, slightly dusty tones that sit well behind web
 * pages in light and dark, from neutral to warm.
 */
const PALETTE = [
  { id: 'graphite', name: 'Graphite', hue: 220, sat: 5 },
  { id: 'fog', name: 'Fog', hue: 208, sat: 20 },
  { id: 'sage', name: 'Sage', hue: 92, sat: 30 },
  { id: 'pine', name: 'Pine', hue: 158, sat: 34 },
  { id: 'lagoon', name: 'Lagoon', hue: 186, sat: 44 },
  { id: 'cobalt', name: 'Cobalt', hue: 220, sat: 56 },
  { id: 'iris', name: 'Iris', hue: 252, sat: 42 },
  { id: 'plum', name: 'Plum', hue: 298, sat: 26 },
  { id: 'rose', name: 'Rose', hue: 346, sat: 44 },
  { id: 'clay', name: 'Clay', hue: 16, sat: 46 },
  { id: 'saffron', name: 'Saffron', hue: 40, sat: 62 },
] as const;
const swatchHex = (hue: number, sat: number) => hslToHex(hue, Math.max(8, sat), 52);

/** Where a gradient's three colours sit in the theme (as Theme Studio's own). */
const GRADIENT_POS = [
  { x: 0.3, y: 0.35 },
  { x: 0.7, y: 0.4 },
  { x: 0.5, y: 0.75 },
];

interface Tint extends WheelColor {
  /** 0.2 (faint) to 1 (full). */
  strength: number;
}

/** A site's icon, or its initial on a quiet square when the icon can't load. */
const SiteIcon: React.FC<{ domain: string; name: string }> = ({ domain, name }) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="ob-monogram" aria-hidden="true">
        {name.charAt(0)}
      </span>
    );
  }
  return <img className="ob-icon-img" src={favicon(domain)} alt="" onError={() => setFailed(true)} draggable={false} />;
};

function summary(r: ImportReport): string {
  const parts: string[] = [];
  if (r.bookmarks) parts.push(`${r.bookmarks.toLocaleString()} bookmarks`);
  if (r.history) parts.push(`${r.history.toLocaleString()} pages of history`);
  if (r.passwords) parts.push(`${r.passwords.toLocaleString()} passwords`);
  if (r.extensions?.length) parts.push(`${r.extensions.length} extension${r.extensions.length === 1 ? '' : 's'}`);
  return parts.length ? parts.join(', ') : 'nothing new';
}

interface ImportJob {
  source: ImportSource;
  stage: ImportStage;
  report?: ImportReport;
  error?: string;
  promise: Promise<void>;
}

/** on.png's list: an icon, a word in bold, the rest in the body colour. */
const Points: React.FC<{ items: readonly (readonly [LucideIcon, string, string])[] }> = ({ items }) => (
  <ul className="ob-points">
    {items.map(([Icon, word, rest]) => (
      <li key={word}>
        <Icon className="ob-point-icon" strokeWidth={1.75} aria-hidden="true" />
        <span>
          <strong>{word}</strong> {rest}
        </span>
      </li>
    ))}
  </ul>
);

/** A flat, level slider: label, track, value. */
const Slider: React.FC<{ label: string; value: number; min: number; max: number; dot?: string; onChange: (v: number) => void; tabbable: boolean }> = ({
  label,
  value,
  min,
  max,
  dot,
  onChange,
  tabbable,
}) => (
  <label className="ob-slider">
    <span className="ob-slider-label">
      {dot && <i className="ob-slider-dot" style={{ background: dot }} aria-hidden="true" />}
      {label}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      tabIndex={tabbable ? 0 : -1}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ '--v': (value - min) / (max - min) } as React.CSSProperties}
    />
    <output>{value}%</output>
  </label>
);

export const Onboarding: React.FC = () => {
  const api = window.serica;
  const [intro, setIntro] = useState(true);
  // 'update': the first launch after an update plays the opening, then the
  // release notes; no setup.
  const [mode, setFlowMode] = useState<'setup' | 'update' | null>(null);
  const [version, setVersion] = useState('');
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [leaving, setLeaving] = useState<{ step: Step; dir: 1 | -1 } | null>(null);
  const [finale, setFinale] = useState<'off' | 'in' | 'out'>('off');
  const [ready, setReady] = useState(false);
  const [mutedUi, setMutedUi] = useState(isMuted());
  const step = STEPS[i];
  const nameInputRef = useRef<HTMLInputElement>(null);

  // ---- name
  const [name, setName] = useState('');
  const firstName = name.trim().split(/\s+/)[0] ?? '';

  // ---- import
  const [sources, setSources] = useState<ImportSource[] | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string>('');
  const [what, setWhat] = useState({ bookmarks: true, history: true, passwords: true, extensions: true });
  const [job, setJob] = useState<ImportJob | null>(null);

  // ---- theme
  const osDark = useMemo(() => getOsPrefersDark(), []);
  const [themeMode, setMode] = useState<SpaceThemeMode>('dark');
  const [family, setFamily] = useState<string>('graphite');
  const [customKind, setCustomKind] = useState<'solid' | 'gradient'>('solid');
  const [solid, setSolid] = useState<Tint>({ hue: 212, saturation: 46, strength: 0.6 });
  const [gradient, setGradient] = useState<Tint[]>([
    { hue: 214, saturation: 52, strength: 0.7 },
    { hue: 276, saturation: 40, strength: 0.6 },
    { hue: 336, saturation: 46, strength: 0.5 },
  ]);
  const [handle, setHandle] = useState(0);
  const [spaceIds, setSpaceIds] = useState<string[]>([]);

  // ---- tabs
  const [tabLayout, setTabLayout] = useState<'sidebar' | 'top'>('sidebar');

  // Show the window once this page has painted (no white flash), and pick up
  // what is needed from the backend.
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => void api?.onboardingReady?.()));
    const stopResume = resumeOnInteraction();
    void (api?.onboardingMode?.() ?? Promise.resolve('setup' as const)).catch(() => 'setup' as const).then((m) => setFlowMode(m));
    void api?.getUpdateStatus?.().then((u: any) => setVersion(u?.currentVersion ?? '')).catch(() => {});
    void api?.getState?.().then((s: any) => setSpaceIds(Array.isArray(s?.spaces) ? s.spaces.map((sp: any) => sp.id) : []));
    void api?.importSources?.().then((list) => setSources(list ?? []));
    const off = api?.onImportProgress?.(({ stage }) => setJob((j) => (j ? { ...j, stage } : j)));
    return () => {
      stopResume();
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- theme: build, apply at once, save for every space (debounced)
  const dark = themeMode === 'dark' || (themeMode === 'auto' && osDark);
  const wheelLightness = dark ? 50 : 66;
  const theme: SpaceTheme = useMemo(() => {
    if (family === 'custom' && customKind === 'solid') {
      return familyTheme(solid.hue, solid.saturation, themeMode, solid.strength, dark);
    }
    if (family === 'custom') {
      // Each colour's strength is how far it stands out from the neutral ground.
      const ground = dark ? '#0E0F11' : '#F1F0ED';
      const L = dark ? 22 : 86;
      return {
        mode: themeMode,
        intensity: gradient.reduce((n, g) => n + g.strength, 0) / gradient.length,
        grain: 0,
        points: gradient.map((g, k) => ({ color: mixHex(ground, hslToHex(g.hue, g.saturation, L), g.strength), ...GRADIENT_POS[k] })),
        glow: { ...DEFAULT_SPACE_GLOW, style: 'off', intensity: 0 },
      };
    }
    const f = PALETTE.find((x) => x.id === family) ?? PALETTE[0];
    return familyTheme(f.hue, f.sat, themeMode, 0.58, dark);
  }, [themeMode, family, customKind, solid, gradient, dark]);
  const palette: ThemePalette = useMemo(() => computeThemePalette(theme, osDark), [theme, osDark]);
  const themeTouched = useRef(false);
  useLayoutEffect(() => {
    applySpaceThemeToRoot(theme, osDark);
  }, [theme, osDark]);
  useEffect(() => {
    if (!themeTouched.current) return;
    const t = window.setTimeout(() => {
      const all = Object.fromEntries(spaceIds.map((id) => [id, theme]));
      void api?.updateSettings?.({ spaceThemes: all });
      void api?.setThemeMode?.(themeMode === 'auto' ? 'system' : themeMode);
    }, 220);
    return () => window.clearTimeout(t);
  }, [theme, themeMode, spaceIds, api]);
  const touchTheme = () => {
    themeTouched.current = true;
  };

  // ---- navigation
  const canContinue = step !== 'name' || name.trim().length > 0;
  // One step per transition: a second click or Enter while a step is still
  // leaving is dropped, so it can never skip a step.
  const moving = useRef(false);
  const go = useCallback(
    (d: 1 | -1) => {
      if (moving.current) return;
      if (d === 1 && !canContinue) return;
      const next = i + d;
      if (next < 0) return;
      if (next >= STEPS.length) return;
      moving.current = true;
      setLeaving({ step, dir: d });
      window.setTimeout(() => {
        moving.current = false;
        setLeaving(null);
      }, 220); // .ob-slot.leave's animation
      setDir(d);
      setI(next);
    },
    [i, step, canContinue],
  );

  const saveName = () => {
    const n = name.trim();
    if (!n) return;
    const profile = { name: n, email: null, isGuest: true, theme: 'obsidian', mode: 'minimal' };
    void api?.updateSettings?.({ userProfile: profile });
    try {
      localStorage.setItem('serica_user_profile', JSON.stringify(profile));
    } catch {
      // The settings file keeps it either way.
    }
  };

  const startImport = () => {
    const source = sources?.find((s) => s.id === sourceId);
    if (!source || source.engine === 'none' || job) return;
    const request = {
      source: source.id,
      profile: profileId || source.profiles[0]?.id || '',
      bookmarks: what.bookmarks,
      history: what.history,
      passwords: what.passwords,
      extensions: source.engine === 'chromium' && what.extensions,
      asNewProfile: false,
    };
    const promise = api!
      .importFromBrowser!(request)
      .then((report) => setJob((j) => (j ? { ...j, stage: 'done', report } : j)))
      .catch((e: unknown) => {
        const msg = e === 'browser-not-found' || e === 'profile-not-found' ? `${source.name} isn’t there any more.` : `Some of ${source.name} couldn’t be read. Try again from Settings › General.`;
        setJob((j) => (j ? { ...j, stage: 'done', error: msg } : j));
      });
    setJob({ source, stage: 'reading', promise });
  };

  const next = () => {
    if (moving.current) return;
    if (step === 'name') saveName();
    if (step === 'import' && sourceId && !job) startImport();
    if (step === 'tabs') void api?.updateSettings?.({ tabLayout });
    if (step === 'keys') {
      void finish();
      return;
    }
    go(1);
  };

  // The hand-off: the window fills the screen, the light retracts into the
  // bottom middle leaving black, "Welcome, <name>" fades in; the browser
  // window opens behind it; this window fades away and closes.
  const finish = async () => {
    if (finale !== 'off') return;
    setFinale('in');
    if (mode === 'setup') {
      void api?.onboardingWindow?.('fullscreen');
      // Whatever was picked is saved before the browser window reads it.
      await api?.updateSettings?.({
        tabLayout,
        spaceThemes: Object.fromEntries(spaceIds.map((id) => [id, theme])),
        setupVersion: SETUP_VERSION,
        onboardingCompleted: true,
      });
    }
    // Setup: 1.1s of retracting light, then the welcome holds for about 2s.
    const hold = new Promise((r) => window.setTimeout(r, mode === 'setup' ? 3200 : 200));
    await Promise.all([hold, job?.promise]);
    await api?.onboardingFinish?.().catch(() => undefined);
    setFinale('out');
    window.setTimeout(() => void api?.onboardingWindow?.('close'), 520);
  };

  // Keyboard: Enter continues, Escape/Alt+Left goes back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (intro || finale !== 'off') return;
      if (mode === 'update') {
        if (e.key === 'Enter') {
          e.preventDefault();
          void finish();
        }
        return;
      }
      const t = e.target as HTMLElement;
      // Enter moves on from anywhere except another button (Back, a choice,
      // a swatch), which keeps its own meaning.
      const otherButton = t.closest('button, [role="slider"], input[type="range"]') && !t.closest('.ob-next');
      if (e.key === 'Enter' && !otherButton && !e.repeat) {
        e.preventDefault();
        next();
      } else if ((e.key === 'ArrowLeft' && e.altKey) || (e.key === 'Escape' && i > 0)) {
        e.preventDefault();
        go(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Focus the name field when its step shows.
  useEffect(() => {
    if (!ready || mode !== 'setup') return;
    if (step === 'name' && !leaving) nameInputRef.current?.focus();
  }, [step, ready, mode, leaving]);

  const toggleMute = () => {
    setMuted(!mutedUi);
    setMutedUi(!mutedUi);
  };

  // ------------------------------------------------------------------ pages

  const page = (s: Step): React.ReactNode => {
    switch (s) {
      case 'name':
        return (
          <section className="ob-page" aria-labelledby="ob-h-name">
            <h1 id="ob-h-name" className="ob-title">
              Welcome to Serica
            </h1>
            <p className="ob-sub light">The browser that’s open source, local-first, lightweight and bloat-free.</p>
            <Points
              items={[
                [ShieldCheck, 'Private', 'by default, with trackers and ads blocked by Serica Shields.'],
                [HardDrive, 'Local', `first: history, passwords and settings stay on ${THIS_COMPUTER}.`],
                [Feather, 'Light', 'on memory, with tabs that sleep while you’re away.'],
              ]}
            />
            <label className="ob-field">
              <span className="ob-q">What should we call you?</span>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                maxLength={40}
                spellCheck={false}
                autoComplete="given-name"
                placeholder="Your name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="ob-note">Kept only on {THIS_COMPUTER}. No account needed.</p>
          </section>
        );

      case 'import': {
        const source = sources?.find((x) => x.id === sourceId);
        return (
          <section className="ob-page" aria-labelledby="ob-h-import">
            <h1 id="ob-h-import" className="ob-title">
              {firstName ? `${firstName}, Bring Your Stuff Over` : 'Bring Your Stuff Over'}
            </h1>
            <p className="ob-sub">
              Pick the browser you’ve been using. Serica copies <strong>bookmarks</strong>, <strong>history</strong> and <strong>passwords</strong>; the other browser stays as it is.
            </p>
            {sources === null ? (
              <p className="ob-sub">
                <Loader2 className="ob-spin ob-inline-icon" aria-hidden="true" /> Looking for browsers on {THIS_COMPUTER}…
              </p>
            ) : sources.length === 0 ? (
              <p className="ob-sub">No other browsers on {THIS_COMPUTER}. You can bring a passwords file over later in Settings › General.</p>
            ) : (
              <>
                <div className="ob-choices grid" role="radiogroup" aria-label="Browser to copy from">
                  {sources.map((src) => {
                    const on = src.id === sourceId;
                    const empty = src.engine === 'none';
                    return (
                      <button
                        key={src.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={!!job || empty}
                        className={`ob-choice${on ? ' on' : ''}`}
                        title={empty ? `${src.name} is installed but has nothing to copy yet` : undefined}
                        onClick={() => {
                          setSourceId(on ? null : src.id);
                          setProfileId(src.profiles[0]?.id ?? '');
                        }}
                      >
                        <span className="ob-choice-icon">
                          <SiteIcon domain={BROWSER_SITE[src.id] ?? `${src.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.com`} name={src.name} />
                        </span>
                        <span className="ob-choice-text">
                          <strong>{src.name}</strong>
                          {empty && <span>Nothing to copy yet</span>}
                        </span>
                        <span className="ob-tick" aria-hidden="true">
                          <Check strokeWidth={3} />
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className={`ob-import-opts${source ? ' shown' : ''}`} aria-hidden={!source}>
                  {source && source.profiles.length > 1 && (
                    <label className="ob-profile">
                      <span>Profile</span>
                      <select value={profileId} disabled={!!job} onChange={(e) => setProfileId(e.target.value)}>
                        {source.profiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="ob-chips" role="group" aria-label="What to copy">
                    {(
                      [
                        ['bookmarks', 'Bookmarks'],
                        ['history', 'History'],
                        ['passwords', 'Passwords'],
                        ...(source?.engine === 'chromium' ? ([['extensions', 'Extensions']] as const) : []),
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={what[k]}
                        disabled={!!job}
                        tabIndex={source ? 0 : -1}
                        className={`ob-chip${what[k] ? ' on' : ''}`}
                        onClick={() => setWhat({ ...what, [k]: !what[k] })}
                      >
                        <span className="ob-chip-box" aria-hidden="true">
                          {what[k] && <Check strokeWidth={3} />}
                        </span>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {sources !== null && sources.length > 0 && <p className="ob-sub">Everything is copied on {THIS_COMPUTER}. Nothing is uploaded, and you can bring more over later from Settings › General.</p>}
          </section>
        );
      }

      case 'tabs':
        return (
          <section className="ob-page" aria-labelledby="ob-h-tabs">
            <h1 id="ob-h-tabs" className="ob-title">
              Tabs, As Per Your Taste
            </h1>
            <p className="ob-sub">Pick where your tabs sit. You can switch any time in Settings › Appearance.</p>
            <div className="ob-choices" role="radiogroup" aria-label="Tabs">
              {(
                [
                  ['sidebar', 'Tabs on the side', 'Long titles stay readable, and spaces sit right beside them.', PanelLeft],
                  ['top', 'Tabs on top', 'A row across the top of the window, like most browsers.', PanelTop],
                ] as const
              ).map(([id, label, text, Icon]) => {
                const on = tabLayout === id;
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} className={`ob-choice tall${on ? ' on' : ''}`} onClick={() => setTabLayout(id)}>
                    <span className="ob-choice-icon">
                      <Icon strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="ob-choice-text">
                      <strong>{label}</strong>
                      <span>{text}</span>
                    </span>
                    <span className="ob-tick" aria-hidden="true">
                      <Check strokeWidth={3} />
                    </span>
                  </button>
                );
              })}
            </div>
            <Points
              items={[
                [Layers, 'Spaces', 'keep work and home apart, each with tabs of its own.'],
                [Pin, 'Pinned', 'tabs stay where you put them, across restarts.'],
              ]}
            />
          </section>
        );

      case 'theme': {
        const custom = family === 'custom';
        const tints = customKind === 'solid' ? [solid] : gradient;
        return (
          <section className="ob-page" aria-labelledby="ob-h-theme">
            <h1 id="ob-h-theme" className="ob-title">
              Choose a colour
            </h1>
            <p className="ob-sub">It tints the sidebar and the new tab page. Each space can have a colour of its own later.</p>
            <div className="ob-seg three" role="radiogroup" aria-label="Appearance">
              {(
                [
                  ['dark', 'Dark'],
                  ['light', 'Light'],
                  ['auto', IS_MAC ? 'Match macOS' : 'Match Windows'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={themeMode === m}
                  className={themeMode === m ? 'on' : ''}
                  onClick={() => {
                    touchTheme();
                    setMode(m);
                  }}
                >
                  {label}
                </button>
              ))}
              <span className="ob-seg-pill" style={{ '--i': ['dark', 'light', 'auto'].indexOf(themeMode) } as React.CSSProperties} aria-hidden="true" />
            </div>
            <div className="ob-swatches" role="radiogroup" aria-label="Colour">
              {PALETTE.map((f) => {
                const on = family === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={f.name}
                    title={f.name}
                    className={`ob-swatch${on ? ' on' : ''}`}
                    style={{ '--sw': swatchHex(f.hue, f.sat) } as React.CSSProperties}
                    onClick={() => {
                      touchTheme();
                      setFamily(f.id);
                    }}
                  />
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={custom}
                aria-label="Custom colour"
                title="Custom"
                className={`ob-swatch custom${custom ? ' on' : ''}`}
                onClick={() => {
                  touchTheme();
                  setFamily('custom');
                }}
              />
            </div>
            <div className={`ob-custom${custom ? ' open' : ''}`} aria-hidden={!custom}>
              <div className="ob-custom-inner">
                <ColorWheel
                  colors={tints}
                  active={customKind === 'solid' ? 0 : handle}
                  size={Math.round(80 * 0.68 * Math.min(window.innerWidth / 539, window.innerHeight / 313))}
                  lightness={wheelLightness}
                  onActiveChange={setHandle}
                  onChange={(k, h, sat) => {
                    touchTheme();
                    if (customKind === 'solid') setSolid({ ...solid, hue: h, saturation: sat });
                    else setGradient(gradient.map((g, j) => (j === k ? { ...g, hue: h, saturation: sat } : g)));
                  }}
                />
                <div className="ob-custom-side">
                  <div className="ob-seg two" role="radiogroup" aria-label="Kind of colour">
                    {(
                      [
                        ['solid', 'Solid'],
                        ['gradient', 'Gradient'],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={customKind === k}
                        tabIndex={custom ? 0 : -1}
                        className={customKind === k ? 'on' : ''}
                        onClick={() => {
                          touchTheme();
                          setCustomKind(k);
                          setHandle(0);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <span className="ob-seg-pill" style={{ '--i': customKind === 'solid' ? 0 : 1 } as React.CSSProperties} aria-hidden="true" />
                  </div>
                  <div className="ob-sliders">
                    {customKind === 'solid' ? (
                      <Slider
                        label="Strength"
                        value={Math.round(solid.strength * 100)}
                        min={20}
                        max={100}
                        tabbable={custom}
                        onChange={(v) => {
                          touchTheme();
                          setSolid({ ...solid, strength: v / 100 });
                        }}
                      />
                    ) : (
                      gradient.map((g, k) => (
                        <Slider
                          key={k}
                          label={`Colour ${k + 1}`}
                          dot={hslToHex(g.hue, g.saturation, wheelLightness)}
                          value={Math.round(g.strength * 100)}
                          min={20}
                          max={100}
                          tabbable={custom}
                          onChange={(v) => {
                            touchTheme();
                            setHandle(k);
                            setGradient(gradient.map((x, j) => (j === k ? { ...x, strength: v / 100 } : x)));
                          }}
                        />
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'keys':
        return (
          <section className="ob-page wide" aria-labelledby="ob-h-keys">
            <h1 id="ob-h-keys" className="ob-title">
              A few keys worth learning
            </h1>
            <p className="ob-sub">
              The rest are in <strong>Settings › Keyboard &amp; Mouse</strong>. Press Enter when you’re ready.
            </p>
            <dl className="ob-keys">
              {(
                [
                  [[MOD, 'T'], 'New tab, or search'],
                  [[MOD, 'K'], 'Find an open tab or run a command'],
                  [[MOD, 'W'], 'Close the tab'],
                  [[MOD, '⇧', 'T'], 'Bring back the last closed tab'],
                  [[MOD, 'S'], 'Show or hide the sidebar'],
                  [[MOD, '1–9'], 'Jump to a space'],
                  [[MOD, '⇧', 'A'], 'Ask about the page you’re on'],
                  [[MOD, ','], 'Settings'],
                ] as const
              ).map(([keys, label]) => (
                <div key={label} className="ob-key">
                  <dt>
                    {keys.map((c) => (
                      <kbd key={c}>{c}</kbd>
                    ))}
                  </dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
    }
  };

  const importPill = job && (
    <div className={`ob-job${job.stage === 'done' ? ' done' : ''}${job.error ? ' failed' : ''}`} role="status" aria-live="polite">
      {job.stage === 'done' ? <Check className="ob-inline-icon" strokeWidth={2.4} aria-hidden="true" /> : <Loader2 className="ob-spin ob-inline-icon" aria-hidden="true" />}
      <span>
        {job.error
          ? job.error
          : job.stage === 'done' && job.report
            ? `From ${job.source.name}: ${summary(job.report)}`
            : `Copying from ${job.source.name}: ${STAGE_LABEL[job.stage].toLowerCase()}…`}
      </span>
    </div>
  );

  const nextLabel = mode === 'update' || step === 'keys' ? 'Start browsing' : 'Continue';
  const notes = notesFor(version || '0.6.0');
  const showPreview = mode === 'update' || step !== 'keys';

  return (
    <div className={`ob${IS_MAC ? ' mac' : ' win'}${ready ? ' ready' : ''}${finale !== 'off' ? ` finale-${finale}` : ''}${showPreview ? '' : ' no-preview'}`}>
      <Glow retract={finale !== 'off'} dim={!intro && finale === 'off'} />
      <header
        className="ob-bar"
        onPointerDown={(e) => {
          if (e.button === 0 && !(e.target as HTMLElement).closest('button')) void api?.onboardingWindow?.('drag');
        }}
      >
        {mode === 'setup' && (
          <div className="ob-meter" role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={i + 1}>
            <span style={{ transform: `scaleX(${(i + 1) / STEPS.length})` }} />
          </div>
        )}
        <div className="ob-wctl" role="group" aria-label="Window">
          <button type="button" className="ob-wbtn" aria-pressed={mutedUi} aria-label={mutedUi ? 'Turn sound on' : 'Turn sound off'} title={mutedUi ? 'Sound off' : 'Sound on'} onClick={toggleMute}>
            {mutedUi ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          </button>
          <button type="button" className="ob-wbtn" aria-label="Minimize" title="Minimize" onClick={() => void api?.onboardingWindow?.('minimize')}>
            <Minus aria-hidden="true" />
          </button>
          <button type="button" className="ob-wbtn close" aria-label="Close" title="Close" onClick={() => void api?.onboardingWindow?.('close')}>
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      {mode && (
        <div className="ob-body" aria-hidden={!ready}>
          <main className="ob-stage">
            {mode === 'update' ? (
              <div className="ob-slot">
                <section className="ob-page ob-notes" aria-labelledby="ob-h-notes">
                  <h1 id="ob-h-notes" className="ob-title">
                    What’s new in Serica {notes.version}
                  </h1>
                  <ul className="ob-note-list">
                    {notes.notes.map((n) => (
                      <li key={n.title}>
                        <strong>{n.title}</strong>
                        <p>{n.text}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            ) : (
              <>
                {leaving && (
                  <div key={`leave-${leaving.step}`} className={`ob-slot leave ${leaving.dir > 0 ? 'fwd' : 'back'}`} aria-hidden="true">
                    {page(leaving.step)}
                  </div>
                )}
                {/* The new step mounts once the old one has gone, never over it. */}
                {!leaving && (
                  <div key={step} className={`ob-slot enter ${dir > 0 ? 'fwd' : 'back'}`}>
                    {page(step)}
                  </div>
                )}
              </>
            )}
          </main>
          <footer className="ob-foot">
            <button type="button" className="ob-next" disabled={mode === 'setup' && !canContinue} onClick={() => (mode === 'update' ? void finish() : next())}>
              <span>{nextLabel}</span>
              <CornerDownLeft className="ob-next-icon" strokeWidth={2} aria-hidden="true" />
            </button>
            {mode === 'setup' && i > 0 && (
              <button type="button" className="ob-back" onClick={() => go(-1)}>
                <ArrowLeft className="ob-inline-icon" aria-hidden="true" /> Back
              </button>
            )}
            {mode === 'setup' && importPill}
          </footer>
          <LivePreview
            palette={palette}
            layout={tabLayout}
            focus={mode === 'update' ? 'home' : step}
            shown={showPreview}
          />
        </div>
      )}

      {intro && (
        <Intro
          sound={!mutedUi}
          onLeave={() => setReady(true)}
          onDone={() => {
            setIntro(false);
            setReady(true);
          }}
        />
      )}

      {finale !== 'off' && (
        <div className="ob-finale" aria-live="polite">
          {mode === 'setup' && (
            <p className="ob-finale-word">
              Welcome{name.trim() ? <>, <em>{name.trim()}</em></> : null}
            </p>
          )}
          {job && job.stage !== 'done' && <p className="ob-finale-note">Finishing the copy from {job.source.name}…</p>}
        </div>
      )}
    </div>
  );
};

/**
 * The right-hand pane: Serica as it will look, drawn from the choices on the
 * left (colours, where tabs live, the greeting with your name). The part a
 * step is about is brought forward.
 */
const LivePreview: React.FC<{
  palette: ThemePalette;
  layout: 'sidebar' | 'top';
  focus: Step | 'home';
  shown: boolean;
}> = ({ palette, layout, focus, shown }) => (
  <div
    className={`ob-live ${layout} focus-${focus}${shown ? '' : ' hidden'}`}
    aria-hidden="true"
    style={
      {
        '--pv-bg': palette.bgApp,
        '--pv-side': palette.bgSidebar,
        '--pv-surface': palette.surfaceSolid,
        '--pv-fg': palette.fg,
        '--pv-muted': palette.fgFaint,
        '--pv-line': palette.border,
        '--pv-accent': palette.accent,
      } as React.CSSProperties
    }
  >
    <div className="pv-window">
      <div className="pv-top">
        {/* The platform's window buttons: traffic lights on a Mac, Serica's line on Windows. */}
        {IS_MAC ? (
          <span className="pv-dots">
            <i />
            <i />
            <i />
          </span>
        ) : (
          <span className="pv-wline" />
        )}
        <span className="pv-tabs">
          <b className="on" />
          <b />
          <b />
        </span>
      </div>
      <div className="pv-body">
        <div className="pv-side">
          <span className="pv-url" />
          <i className="on" />
          <i />
          <i />
          <i className="short" />
          <span className="pv-label" />
          <i />
          <i className="short" />
        </div>
        {/* The new tab is an empty canvas in the space's colour (Homescreen). */}
        <div className="pv-page" />
      </div>
    </div>
  </div>
);

export default Onboarding;

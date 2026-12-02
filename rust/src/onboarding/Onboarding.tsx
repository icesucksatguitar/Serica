import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Loader2, Minus, Volume2, VolumeX, X } from 'lucide-react';
import type { ImportReport, ImportSource, ImportStage } from '../adapter/tauriBridge';
import { FAMILIES, familyTheme } from '../components/ThemeStudio';
import { computeThemePalette, hslToHex, type SpaceTheme, type SpaceThemeMode, type ThemePalette } from '../shared/spaceTheme';
import { applySpaceThemeToRoot, getOsPrefersDark } from '../utils/applySpaceTheme';
import { Cinematic } from './Cinematic';
import { ColorWheel } from './ColorWheel';
import { isMuted, playWelcome, resumeOnInteraction, setMuted } from './sound';
import { SETUP_VERSION } from '../shared/settings';
import './onboarding.css';

type Step = 'name' | 'import' | 'theme' | 'tabs' | 'dock' | 'keys';
const STEPS: Step[] = ['name', 'import', 'theme', 'tabs', 'dock', 'keys'];

const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl';
const THIS_COMPUTER = IS_MAC ? 'this Mac' : 'this PC';

const BROWSER_SITE: Record<string, string> = {
  chrome: 'google.com/chrome',
  edge: 'microsoft.com/edge',
  brave: 'brave.com',
  vivaldi: 'vivaldi.com',
  opera: 'opera.com',
  operagx: 'opera.com/gx',
  arc: 'arc.net',
  chromium: 'chromium.org',
  firefox: 'firefox.com',
  zen: 'zen-browser.app',
  librewolf: 'librewolf.net',
  waterfox: 'waterfox.net',
  safari: 'apple.com/safari',
  dia: 'diabrowser.com',
};

const favicon = (domain: string) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;

/** Sites offered for the dock, most common first. */
const DOCK_SITES = [
  { id: 'youtube', title: 'YouTube', url: 'https://www.youtube.com', domain: 'youtube.com' },
  { id: 'gmail', title: 'Gmail', url: 'https://mail.google.com', domain: 'mail.google.com' },
  { id: 'calendar', title: 'Calendar', url: 'https://calendar.google.com', domain: 'calendar.google.com' },
  { id: 'github', title: 'GitHub', url: 'https://github.com', domain: 'github.com' },
  { id: 'notion', title: 'Notion', url: 'https://www.notion.so', domain: 'notion.so' },
  { id: 'slack', title: 'Slack', url: 'https://app.slack.com', domain: 'slack.com' },
  { id: 'claude', title: 'Claude', url: 'https://claude.ai', domain: 'claude.ai' },
  { id: 'chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com', domain: 'chatgpt.com' },
  { id: 'figma', title: 'Figma', url: 'https://www.figma.com', domain: 'figma.com' },
  { id: 'linear', title: 'Linear', url: 'https://linear.app', domain: 'linear.app' },
  { id: 'spotify', title: 'Spotify', url: 'https://open.spotify.com', domain: 'spotify.com' },
  { id: 'x', title: 'X', url: 'https://x.com', domain: 'x.com' },
  { id: 'reddit', title: 'Reddit', url: 'https://www.reddit.com', domain: 'reddit.com' },
  { id: 'whatsapp', title: 'WhatsApp', url: 'https://web.whatsapp.com', domain: 'whatsapp.com' },
  { id: 'drive', title: 'Drive', url: 'https://drive.google.com', domain: 'drive.google.com' },
] as const;
const DOCK_DEFAULT = ['youtube', 'gmail', 'calendar', 'github'];

const STAGE_LABEL: Record<ImportStage, string> = {
  reading: 'Reading',
  bookmarks: 'Bookmarks',
  history: 'History',
  passwords: 'Passwords',
  extensions: 'Extensions',
  done: 'Done',
};

const SWATCH_FAMILIES = ['graphite', 'slate', 'harbor', 'indigo', 'plum', 'rose', 'ember', 'sand', 'pine'];

/** A site's icon, or its initial on a quiet disc when the icon can't load. */
const SiteIcon: React.FC<{ domain: string; name: string; size?: number }> = ({ domain, name, size = 20 }) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="ob-monogram" style={{ width: size, height: size, fontSize: size * 0.5 }} aria-hidden="true">
        {name.charAt(0)}
      </span>
    );
  }
  return <img src={favicon(domain)} alt="" width={size} height={size} onError={() => setFailed(true)} draggable={false} />;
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

export const Onboarding: React.FC = () => {
  const api = window.serica;
  const [intro, setIntro] = useState(true);
  const [introMorph, setIntroMorph] = useState(false);
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [leaving, setLeaving] = useState<{ step: Step; dir: 1 | -1 } | null>(null);
  const [finale, setFinale] = useState<'off' | 'in' | 'out'>('off');
  const [mutedUi, setMutedUi] = useState(isMuted());
  const step = STEPS[i];
  const underlineRef = useRef<HTMLSpanElement>(null);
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
  const [mode, setMode] = useState<SpaceThemeMode>('dark');
  const [family, setFamily] = useState<string>('graphite');
  const [custom, setCustom] = useState({ hue: 212, sat: 46, strength: 0.58, opacity: 0.86 });
  const [spaceIds, setSpaceIds] = useState<string[]>([]);

  // ---- tabs and dock
  const [tabLayout, setTabLayout] = useState<'sidebar' | 'top'>('sidebar');
  const [dockOn, setDockOn] = useState(true);
  const [dockPicks, setDockPicks] = useState<string[]>(DOCK_DEFAULT);

  // Show the window once this page has painted (no white flash), and pick up
  // what is needed from the backend.
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => void api?.onboardingReady?.()));
    const stopResume = resumeOnInteraction();
    void api?.getState?.().then((s: any) => setSpaceIds(Array.isArray(s?.spaces) ? s.spaces.map((sp: any) => sp.id) : []));
    void api?.importSources?.().then((list) => setSources(list ?? []));
    const off = api?.onImportProgress?.(({ stage }) => setJob((j) => (j ? { ...j, stage } : j)));
    return () => {
      stopResume();
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- theme: build, apply here at once, save for every space (debounced)
  const theme: SpaceTheme = useMemo(() => {
    const dark = mode === 'dark' || (mode === 'auto' && osDark);
    if (family === 'custom') {
      return { ...familyTheme(custom.hue, custom.sat, mode, custom.strength, dark), opacity: custom.opacity };
    }
    const f = FAMILIES.find((x) => x.id === family) ?? FAMILIES[0];
    return familyTheme(f.hue, f.sat, mode, 0.58, dark);
  }, [mode, family, custom, osDark]);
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
      void api?.setThemeMode?.(mode === 'auto' ? 'system' : mode);
    }, 220);
    return () => window.clearTimeout(t);
  }, [theme, mode, spaceIds, api]);
  const touchTheme = () => {
    themeTouched.current = true;
  };

  // ---- navigation
  const canContinue = step !== 'name' || name.trim().length > 0;
  const go = useCallback(
    (d: 1 | -1) => {
      if (d === 1 && !canContinue) return;
      const next = i + d;
      if (next < 0) return;
      if (next >= STEPS.length) return;
      setLeaving({ step, dir: d });
      window.setTimeout(() => setLeaving(null), 320);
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
    if (!source || job) return;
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
    if (step === 'name') saveName();
    if (step === 'import' && sourceId && !job) startImport();
    if (step === 'tabs') void api?.updateSettings?.({ tabLayout });
    if (step === 'dock') {
      const pins = DOCK_SITES.filter((s) => dockPicks.includes(s.id)).map((s) => ({ id: `pin-${s.id}`, title: s.title, url: s.url }));
      void api?.updateSettings?.({ rightPinsDockVisible: dockOn, pinnedSites: pins });
    }
    if (step === 'keys') {
      void finish();
      return;
    }
    go(1);
  };

  const finish = async () => {
    if (finale !== 'off') return;
    setFinale('in');
    playWelcome();
    // Whatever was picked is saved before the browser window reads it.
    const pins = DOCK_SITES.filter((s) => dockPicks.includes(s.id)).map((s) => ({ id: `pin-${s.id}`, title: s.title, url: s.url }));
    await api?.updateSettings?.({
      tabLayout,
      rightPinsDockVisible: dockOn,
      pinnedSites: pins,
      spaceThemes: Object.fromEntries(spaceIds.map((id) => [id, theme])),
      setupVersion: SETUP_VERSION,
      onboardingCompleted: true,
    });
    const hold = new Promise((r) => window.setTimeout(r, 2300));
    await Promise.all([hold, job?.promise]);
    setFinale('out');
    window.setTimeout(() => void api?.onboardingFinish?.(), 700);
  };

  // Keyboard: Enter continues, Escape/Alt+Left goes back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (intro || finale !== 'off') return;
      const t = e.target as HTMLElement;
      // Enter moves on from anywhere except another button (Back, a chip, a
      // card), which keeps its own meaning.
      const otherButton = t.closest('button, [role="slider"]') && !t.closest('.ob-btn.primary');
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

  // Focus the first control of each step.
  useEffect(() => {
    if (intro) return;
    if (step === 'name') nameInputRef.current?.focus();
  }, [step, intro]);

  const toggleMute = () => {
    setMuted(!mutedUi);
    setMutedUi(!mutedUi);
  };

  // ------------------------------------------------------------------ pages

  const page = (s: Step): React.ReactNode => {
    switch (s) {
      case 'name':
        return (
          <section className={`ob-page ob-name${intro && !introMorph ? ' is-pre' : ''}`} aria-labelledby="ob-h-name">
            <h1 id="ob-h-name" className="ob-title">
              What should we call you?
            </h1>
            <label className="ob-name-field">
              <span className="sr-only">Your name</span>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                maxLength={40}
                spellCheck={false}
                autoComplete="given-name"
                placeholder="Your first name"
                onChange={(e) => setName(e.target.value)}
              />
              <span ref={underlineRef} className="ob-name-line" aria-hidden="true" />
            </label>
            <p className="ob-sub">Stored only on {THIS_COMPUTER}. No account required.</p>
          </section>
        );

      case 'import': {
        const source = sources?.find((x) => x.id === sourceId);
        return (
          <section className="ob-page" aria-labelledby="ob-h-import">
            <h1 id="ob-h-import" className="ob-title">
              {firstName ? `${firstName}, bring your stuff over` : 'Bring your stuff over'}
            </h1>
            <p className="ob-sub">Pick the browser you’ve been using. Serica copies what you choose; the other browser stays exactly as it is.</p>
            {sources === null ? (
              <p className="ob-quiet">
                <Loader2 size={14} className="ob-spin" aria-hidden="true" /> Looking for browsers on {THIS_COMPUTER}…
              </p>
            ) : sources.length === 0 ? (
              <p className="ob-quiet">No other browsers here. You can bring a passwords file over later in Settings.</p>
            ) : (
              <>
                <div className="ob-sources" role="radiogroup" aria-label="Browser to copy from">
                  {sources.map((src, k) => {
                    const on = src.id === sourceId;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={!!job}
                        className={`ob-source${on ? ' on' : ''}`}
                        style={{ '--k': k } as React.CSSProperties}
                        onClick={() => {
                          setSourceId(on ? null : src.id);
                          setProfileId(src.profiles[0]?.id ?? '');
                        }}
                      >
                        <SiteIcon domain={BROWSER_SITE[src.id] ?? `${src.id}.com`} name={src.name} size={28} />
                        <span>{src.name}</span>
                        <span className="ob-source-check" aria-hidden="true">
                          <Check size={12} strokeWidth={2.6} />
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
                        className={`ob-chip${what[k] ? ' on' : ''}`}
                        onClick={() => {
                          setWhat({ ...what, [k]: !what[k] });
                        }}
                      >
                        {what[k] && <Check size={12} strokeWidth={2.4} aria-hidden="true" />}
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </section>
        );
      }

      case 'theme':
        return (
          <section className="ob-page ob-theme" aria-labelledby="ob-h-theme">
            <div className="ob-theme-text">
              <h1 id="ob-h-theme" className="ob-title">
                Choose a colour
              </h1>
              <p className="ob-sub">Graphite keeps everything neutral. Each space can have a colour of its own later.</p>
              <div className="ob-seg" role="radiogroup" aria-label="Appearance">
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
                    aria-checked={mode === m}
                    className={mode === m ? 'on' : ''}
                    onClick={() => {
                      touchTheme();
                      setMode(m);
                    }}
                  >
                    {label}
                  </button>
                ))}
                <span className="ob-seg-pill" style={{ '--i': ['dark', 'light', 'auto'].indexOf(mode) } as React.CSSProperties} aria-hidden="true" />
              </div>
              <div className="ob-swatches" role="radiogroup" aria-label="Colour">
                {SWATCH_FAMILIES.map((id) => {
                  const f = FAMILIES.find((x) => x.id === id)!;
                  const on = family === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={f.name}
                      title={f.name}
                      className={`ob-swatch${on ? ' on' : ''}`}
                      style={{ '--sw': hslToHex(f.hue, Math.max(8, f.sat), 52) } as React.CSSProperties}
                      onClick={() => {
                        touchTheme();
                        setFamily(id);
                      }}
                    />
                  );
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={family === 'custom'}
                  aria-label="Custom colour"
                  title="Custom"
                  className={`ob-swatch custom${family === 'custom' ? ' on' : ''}`}
                  onClick={() => {
                    touchTheme();
                    setFamily('custom');
                  }}
                />
              </div>
              <div className={`ob-custom${family === 'custom' ? ' open' : ''}`} aria-hidden={family !== 'custom'}>
                <div className="ob-custom-inner">
                  <ColorWheel
                    hue={custom.hue}
                    saturation={custom.sat}
                    size={148}
                    lightness={mode === 'light' || (mode === 'auto' && !osDark) ? 70 : 50}
                    onChange={(h, s) => {
                      touchTheme();
                      setCustom({ ...custom, hue: h, sat: s });
                    }}
                  />
                  <div className="ob-sliders">
                    <label className="ob-slider">
                      <span>
                        Strength <output>{Math.round(custom.strength * 100)}%</output>
                      </span>
                      <input
                        type="range"
                        min={20}
                        max={95}
                        value={Math.round(custom.strength * 100)}
                        tabIndex={family === 'custom' ? 0 : -1}
                        onChange={(e) => {
                          touchTheme();
                          setCustom({ ...custom, strength: Number(e.target.value) / 100 });
                        }}
                        style={{ '--v': (custom.strength * 100 - 20) / 75 } as React.CSSProperties}
                      />
                    </label>
                    <label className="ob-slider">
                      <span>
                        Opacity <output>{Math.round(custom.opacity * 100)}%</output>
                      </span>
                      <input
                        type="range"
                        min={55}
                        max={100}
                        value={Math.round(custom.opacity * 100)}
                        tabIndex={family === 'custom' ? 0 : -1}
                        onChange={(e) => {
                          touchTheme();
                          setCustom({ ...custom, opacity: Number(e.target.value) / 100 });
                        }}
                        style={{ '--v': (custom.opacity * 100 - 55) / 45 } as React.CSSProperties}
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
            <Preview palette={palette} layout={tabLayout} />
          </section>
        );

      case 'tabs':
        return (
          <section className="ob-page" aria-labelledby="ob-h-tabs">
            <h1 id="ob-h-tabs" className="ob-title">
              Where should tabs live?
            </h1>
            <p className="ob-sub">Down the side keeps long titles readable. Across the top is what most browsers do. Switch any time in Settings › Appearance.</p>
            <div className="ob-ways" role="radiogroup" aria-label="Tabs">
              {(
                [
                  ['sidebar', 'Sidebar'],
                  ['top', 'Across the top'],
                ] as const
              ).map(([id, label]) => {
                const on = tabLayout === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`ob-way${on ? ' on' : ''}`}
                    onClick={() => {
                      setTabLayout(id);
                    }}
                  >
                    <Wireframe layout={id} />
                    <span className="ob-way-label">{label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'dock':
        return (
          <section className="ob-page" aria-labelledby="ob-h-dock">
            <h1 id="ob-h-dock" className="ob-title">
              Sites you open all day
            </h1>
            <p className="ob-sub">A small dock on the right edge keeps them one click away. On websites it tucks itself in until you move to the edge.</p>
            <label className="ob-toggle">
              <span>Show the dock</span>
              <button
                type="button"
                role="switch"
                aria-checked={dockOn}
                className={`ob-switch${dockOn ? ' on' : ''}`}
                onClick={() => {
                  setDockOn(!dockOn);
                }}
              >
                <span aria-hidden="true" />
              </button>
            </label>
            <div className={`ob-sites${dockOn ? '' : ' off'}`} role="group" aria-label="Sites in the dock">
              {DOCK_SITES.map((s, k) => {
                const on = dockPicks.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    disabled={!dockOn}
                    className={`ob-site${on ? ' on' : ''}`}
                    style={{ '--k': k } as React.CSSProperties}
                    onClick={() => {
                      setDockPicks(on ? dockPicks.filter((x) => x !== s.id) : [...dockPicks, s.id]);
                    }}
                  >
                    <SiteIcon domain={s.domain} name={s.title} size={18} />
                    <span>{s.title}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'keys':
        return (
          <section className="ob-page ob-page-wide" aria-labelledby="ob-h-keys">
            <h1 id="ob-h-keys" className="ob-title">
              A few keys worth learning
            </h1>
            <p className="ob-sub">The rest are in Settings › Keyboard &amp; Mouse. Press Enter when you’re ready.</p>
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
              ).map(([keys, label], k) => (
                <div key={label} className="ob-key" style={{ '--k': k } as React.CSSProperties}>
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
      {job.stage === 'done' ? <Check size={13} strokeWidth={2.4} aria-hidden="true" /> : <Loader2 size={13} className="ob-spin" aria-hidden="true" />}
      <span>
        {job.error
          ? job.error
          : job.stage === 'done' && job.report
            ? `From ${job.source.name}: ${summary(job.report)}`
            : `Copying from ${job.source.name}: ${STAGE_LABEL[job.stage].toLowerCase()}…`}
      </span>
    </div>
  );

  const continueLabel =
    step === 'import'
      ? sourceId && !job
        ? `Copy from ${sources?.find((s) => s.id === sourceId)?.name ?? ''}`
        : job
          ? 'Continue'
          : 'Skip'
      : step === 'keys'
        ? 'Start browsing'
        : 'Continue';

  return (
    <div className={`ob${IS_MAC ? ' mac' : ' win'}${finale !== 'off' ? ` finale-${finale}` : ''}`}>
      <header
        className="ob-bar"
        onPointerDown={(e) => {
          if (e.button === 0 && !(e.target as HTMLElement).closest('button')) void api?.onboardingWindow?.('drag');
        }}
      >
        <div className="ob-wctl" role="group" aria-label="Window">
          <button type="button" className="ob-wbtn close" aria-label="Close" title="Close" onClick={() => void api?.onboardingWindow?.('close')}>
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
          <button type="button" className="ob-wbtn min" aria-label="Minimize" title="Minimize" onClick={() => void api?.onboardingWindow?.('minimize')}>
            <Minus size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <button type="button" className="ob-mute" aria-pressed={mutedUi} aria-label={mutedUi ? 'Turn sound on' : 'Turn sound off'} title={mutedUi ? 'Sound off' : 'Sound on'} onClick={toggleMute}>
          {mutedUi ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
        </button>
      </header>

      <main className="ob-stage">
        {leaving && (
          <div key={`leave-${leaving.step}`} className={`ob-slot leave ${leaving.dir > 0 ? 'fwd' : 'back'}`} aria-hidden="true">
            {page(leaving.step)}
          </div>
        )}
        <div key={step} className={`ob-slot enter ${dir > 0 ? 'fwd' : 'back'}${intro ? ' first' : ''}`}>
          {page(step)}
        </div>
      </main>

      <footer className={`ob-foot${intro && !introMorph ? ' is-pre' : ''}`}>
        <ol className="ob-progress" aria-label={`Step ${i + 1} of ${STEPS.length}`}>
          {STEPS.map((s, k) => (
            <li key={s} className={k === i ? 'on' : k < i ? 'done' : ''} />
          ))}
        </ol>
        {importPill}
        <span className="ob-spacer" />
        {i > 0 && (
          <button type="button" className="ob-btn quiet" onClick={() => go(-1)}>
            <ArrowLeft size={14} aria-hidden="true" /> Back
          </button>
        )}
        <button type="button" className={`ob-btn ${continueLabel === 'Skip' ? 'quiet strong' : 'primary'}`} disabled={!canContinue} onClick={next}>
          {continueLabel}
        </button>
      </footer>

      <Cinematic
        target={underlineRef}
        playing={intro}
        onMorph={() => setIntroMorph(true)}
        onDone={() => {
          setIntro(false);
          nameInputRef.current?.focus();
        }}
      />

      {finale !== 'off' && (
        <div className="ob-finale" aria-live="polite">
          <p className="ob-finale-word">Welcome to Serica{firstName ? `, ${firstName}` : ''}</p>
          {job && job.stage !== 'done' && <p className="ob-finale-note">Finishing the copy from {job.source.name}…</p>}
        </div>
      )}
    </div>
  );
};

/** A small, restrained preview of the chosen colours: a window with a sidebar and a page. */
const Preview: React.FC<{ palette: ThemePalette; layout: 'sidebar' | 'top' }> = ({ palette, layout }) => (
  <div
    className={`ob-preview ${layout}`}
    aria-hidden="true"
    style={
      {
        '--pv-bg': palette.bgApp,
        '--pv-side': palette.bgSidebar,
        '--pv-surface': palette.surfaceSolid,
        '--pv-fg': palette.fg,
        '--pv-muted': palette.fgFaint,
        '--pv-line': palette.border,
        '--pv-c1': palette.backdropC1,
        '--pv-c2': palette.backdropC2,
      } as React.CSSProperties
    }
  >
    <div className="pv-side">
      <i className="on" />
      <i />
      <i />
      <i />
    </div>
    <div className="pv-page">
      <b />
      <i />
      <i />
      <i className="short" />
    </div>
  </div>
);

/** The two tab layouts as small line drawings. */
const Wireframe: React.FC<{ layout: 'sidebar' | 'top' }> = ({ layout }) => (
  <svg className="ob-wire" viewBox="0 0 240 150" aria-hidden="true">
    <rect className="w-frame" x="0.5" y="0.5" width="239" height="149" rx="10" />
    {layout === 'sidebar' ? (
      <>
        <rect className="w-panel" x="8" y="8" width="58" height="134" rx="6" />
        <rect className="w-on" x="14" y="16" width="46" height="9" rx="3" />
        {[32, 46, 60, 74].map((y) => (
          <rect key={y} className="w-row" x="14" y={y} width={y === 74 ? 30 : 42} height="6" rx="3" />
        ))}
        <rect className="w-page" x="72" y="8" width="160" height="134" rx="6" />
      </>
    ) : (
      <>
        <circle className="w-on" cx="16" cy="15" r="5" />
        <rect className="w-row" x="28" y="11" width="28" height="8" rx="4" />
        <path className="w-tab" d="M62 24 q4 0 4 -4 v-6 q0 -5 5 -5 h52 q5 0 5 5 v6 q0 4 4 4 z" />
        <rect className="w-row" x="140" y="12" width="36" height="6" rx="3" />
        <rect className="w-tool" x="8" y="24" width="224" height="14" rx="0" />
        <rect className="w-page" x="8" y="42" width="224" height="100" rx="6" />
      </>
    )}
  </svg>
);

export default Onboarding;

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, CornerDownLeft, Loader2, Volume2, VolumeX } from 'lucide-react';
import type { ImportReport, ImportSource, ImportStage } from '../adapter/tauriBridge';
import { Stars, stillMotion, useDesignFit } from '../components/Silk';
import { dayPart, type DayPart } from '../shared/greetings';
import { notesFor } from '../shared/releaseNotes';
import { SETUP_VERSION } from '../shared/settings';
import { progressThread, silkNow } from '../shared/silk';
import { DEFAULT_SPACE_GLOW, hexToHsl, hslToHex, type SpaceTheme } from '../shared/spaceTheme';
import { SETUP_COLORS } from '../shared/theme';
import { getOsPrefersDark } from '../utils/applySpaceTheme';
import { Intro } from './Intro';
import { chord, isMuted, pluck, setMuted, wakeOnInteraction } from './sound';
import '../styles/window-controls.css';
import './onboarding.css';

type Appearance = 'dark' | 'light' | 'auto';

/**
 * A space's palette from the picked colour: deep, close tones in dark mode and
 * soft ones in light, so text on the sidebar keeps its contrast either way.
 */
function spaceTheme(hex: string, mode: Appearance, dark: boolean): SpaceTheme {
  const { h, s } = hexToHsl(hex);
  const L = dark ? 22 : 86;
  const step = dark ? 6 : -4;
  const pt = (hue: number, sat: number, l: number, x: number, y: number) => ({ color: hslToHex((hue + 360) % 360, sat, l), x, y });
  return {
    mode,
    intensity: 0.58,
    grain: 0,
    points: [pt(h, s, L, 0.3, 0.35), pt(h + 16, s * 0.9, L + step, 0.7, 0.4), pt(h - 14, s * 0.8, L - step, 0.5, 0.75)],
    glow: { ...DEFAULT_SPACE_GLOW, style: 'off', intensity: 0 },
  };
}

// The email step (newsletter) is on hold: it goes between 'import' and 'keys'.
type Step = 'name' | 'colour' | 'import' | 'keys';
const STEPS: Step[] = ['name', 'colour', 'import', 'keys'];

const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl';
const THIS_COMPUTER = IS_MAC ? 'this Mac' : 'this PC';

/** Each browser's own icon, bundled (sources in browsers/SOURCES.md), by import source id. */
const BROWSER_ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('./browsers/*.{png,svg}', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [
    path.replace(/^.*\/|\.\w+$/g, ''),
    url,
  ]),
);

const STAGE_LABEL: Record<ImportStage, string> = {
  reading: 'Reading',
  bookmarks: 'Bookmarks',
  history: 'History',
  passwords: 'Passwords',
  extensions: 'Extensions',
  done: 'Done',
};

/** One note per colour, rising along the row. */
const COLOR_NOTES = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33, 659.25, 698.46, 783.99];

const PREVIEW_GREETING: Record<DayPart, string> = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Hello' };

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
}

/** The three promises on the first step: icon paths, a word in bold, the rest. */
const FEATURES: readonly (readonly [string[], string, string])[] = [
  [['M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6L12 3Z', 'm9 12 2 2 4-4'], 'Private', 'by default, with trackers and ads blocked by Serica Shields.'],
  [
    ['M5 12h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z', 'M5 12 7.5 6h9L19 12', 'M7 15.5h.01'],
    'Local',
    `first: history, passwords and settings stay on ${THIS_COMPUTER}.`,
  ],
  [['M20 4c-7 0-13 5-13 12v4', 'M7 16c6 0 11-4 13-12', 'M4 20h6'], 'Light', 'on memory, with tabs that sleep while you’re away.'],
];

const KEYS: readonly (readonly [readonly string[], string])[] = [
  [[MOD, 'T'], 'New tab, or search'],
  [[MOD, 'K'], 'Find an open tab or run a command'],
  [[MOD, 'W'], 'Close the tab'],
  [[MOD, '⇧', 'T'], 'Bring back the last closed tab'],
  [[MOD, 'S'], 'Show or hide the sidebar'],
  [[MOD, '1–9'], 'Jump to a space'],
  [[MOD, '⇧', 'A'], 'Ask about the page you’re on'],
  [[MOD, ','], 'Settings'],
];

/** Arrow keys move through a radio group (and pick, as native radios do). */
const radioKeys = (e: React.KeyboardEvent<HTMLElement>) => {
  const d = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
  if (!d || e.altKey) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const next = radios[(radios.indexOf(document.activeElement as HTMLButtonElement) + d + radios.length) % radios.length];
  if (!next) return;
  e.preventDefault();
  next.focus();
  if (next.getAttribute('aria-checked') !== 'true') next.click();
};

/** The line across the top: one segment per step, then a glint running along it. */
const Progress: React.FC<{ step: number }> = ({ step }) => {
  const { d, from } = progressThread(step);
  return (
    <svg className="ob-progress" role="img" aria-label={`Step ${step} of 4`} width="1280" height="110" viewBox="0 0 1280 110">
      <defs>
        <filter id="ob-glow" filterUnits="userSpaceOnUse" x="0" y="30" width="1280" height="80">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <path className="ob-track" d="M64 76H1216" />
      <g key={step} fill="none" strokeLinecap="round" style={{ '--from': from } as React.CSSProperties}>
        <path className="ob-grow" d={d} pathLength={1} strokeWidth="6" opacity="0.45" filter="url(#ob-glow)" />
        <path className="ob-grow" d={d} pathLength={1} strokeWidth="1.8" />
        <path className="ob-glint" d={d} pathLength={1} strokeWidth="2.4" />
      </g>
    </svg>
  );
};

export const Onboarding: React.FC = () => {
  const api = window.serica;
  const [screen, setScreen] = useState<'intro' | 'steps' | 'final'>('intro');
  // 'update': the first launch after an update plays the opening, then the
  // release notes; no setup.
  const [mode, setFlowMode] = useState<'setup' | 'update' | null>(null);
  const [version, setVersion] = useState('');
  const [i, setI] = useState(0);
  const [closing, setClosing] = useState(false);
  const [mutedUi, setMutedUi] = useState(isMuted());
  const [still] = useState(stillMotion);
  const [time] = useState(() => dayPart(silkNow()));
  const step = STEPS[i];
  const rootRef = useRef<HTMLDivElement>(null);
  const { k } = useDesignFit(rootRef);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const [name, setName] = useState('');
  const trimmed = name.trim();
  const cap = trimmed && trimmed.charAt(0).toUpperCase() + trimmed.slice(1);

  // ---- colour
  const osDark = useMemo(() => getOsPrefersDark(), []);
  const [appearance, setAppearance] = useState<Appearance>('dark');
  const [color, setColor] = useState(0);
  const [picked, setPicked] = useState(false);
  const [spaceIds, setSpaceIds] = useState<string[]>([]);
  const accent = SETUP_COLORS[color].hex;

  // ---- import
  const [sources, setSources] = useState<ImportSource[] | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string>('');
  const [what, setWhat] = useState({ bookmarks: true, history: true, passwords: true, extensions: true });
  const [job, setJob] = useState<ImportJob | null>(null);

  // Show the window once this page has painted (no white flash), and pick up
  // what is needed from the backend.
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => void api?.onboardingReady?.()));
    const stopWaking = wakeOnInteraction();
    void (api?.onboardingMode?.() ?? Promise.resolve('setup' as const)).catch(() => 'setup' as const).then((m) => setFlowMode(m));
    void api?.getUpdateStatus?.().then((u: any) => setVersion(u?.currentVersion ?? '')).catch(() => {});
    void api?.getState?.().then((s: any) => setSpaceIds(Array.isArray(s?.spaces) ? s.spaces.map((sp: any) => sp.id) : []));
    void (api?.importSources?.() ?? Promise.resolve([])).catch(() => []).then((list) => setSources(list ?? []));
    const off = api?.onImportProgress?.(({ stage }) => setJob((j) => (j ? { ...j, stage } : j)));
    return () => {
      stopWaking();
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- saving, as each step is completed
  const saveName = () => {
    const profile = { name: trimmed, email: null, isGuest: true, theme: 'obsidian', mode: 'minimal' };
    void api?.updateSettings?.({ userProfile: profile });
    try {
      localStorage.setItem('serica_user_profile', JSON.stringify(profile));
    } catch {
      // The settings file keeps it either way.
    }
  };
  const colourPatch = () => {
    const dark = appearance === 'dark' || (appearance === 'auto' && osDark);
    return {
      themeMode: appearance,
      accentPreset: 'custom' as const,
      accentCustom: accent,
      spaceLooks: {}, // the colour picked here is for every space
      spaceThemes: Object.fromEntries(spaceIds.map((id) => [id, spaceTheme(accent, appearance, dark)])),
    };
  };
  const startImport = () => {
    const source = sources?.find((s) => s.id === sourceId);
    if (!source || source.engine === 'none' || job) return;
    void api!
      .importFromBrowser!({
        source: source.id,
        profile: profileId || source.profiles[0]?.id || '',
        bookmarks: what.bookmarks,
        history: what.history,
        passwords: what.passwords,
        extensions: source.engine === 'chromium' && what.extensions,
        asNewProfile: false,
      })
      .then((report) => setJob((j) => (j ? { ...j, stage: 'done', report } : j)))
      .catch((e: unknown) => {
        const msg = e === 'browser-not-found' || e === 'profile-not-found' ? `${source.name} isn’t there any more.` : `Some of ${source.name} couldn’t be read. Try again from Settings › General.`;
        setJob((j) => (j ? { ...j, stage: 'done', error: msg } : j));
      });
    setJob({ source, stage: 'reading' });
  };

  // ---- navigation
  const canContinue = mode === 'update' || step !== 'name' || !!trimmed;
  const lineDrawn = useRef<() => void>(() => {});
  const finishing = useRef(false);

  // The hand-off: "Welcome, <name>" fills the screen while the browser window
  // opens behind it; once that has drawn its interface (and the line under
  // the name is finished) this window fades away and closes.
  const finish = async () => {
    if (finishing.current) return;
    finishing.current = true;
    if (mode === 'setup') {
      const drawn = new Promise<void>((r) => (lineDrawn.current = r));
      chord([261.63, 329.63, 392, 523.25], 0.1);
      setScreen('final');
      void api?.onboardingWindow?.('fullscreen');
      // Whatever was picked is saved before the browser window reads it.
      await api?.updateSettings?.({ ...colourPatch(), setupVersion: SETUP_VERSION, onboardingCompleted: true });
      // The copy from another browser is not waited for: it runs in the backend
      // (extension downloads can take minutes) and outlives this window.
      await Promise.all([drawn, api?.onboardingFinish?.().catch(() => undefined)]);
    } else {
      await api?.onboardingFinish?.().catch(() => undefined);
    }
    setClosing(true);
    window.setTimeout(() => void api?.onboardingWindow?.('close'), 520); // .ob-root.closing
  };

  const next = () => {
    if (!canContinue) return;
    if (mode === 'update' || step === 'keys') {
      void finish();
      return;
    }
    if (step === 'name') saveName();
    if (step === 'colour') {
      void api?.updateSettings?.(colourPatch());
      void api?.setThemeMode?.(appearance === 'auto' ? 'system' : appearance);
    }
    if (step === 'import') {
      void api?.updateSettings?.({ setupImport: sourceId });
      startImport();
    }
    chord([392, 523.25], 0.1);
    setI(i + 1);
  };
  const back = () => setI(Math.max(0, i - 1));

  // Enter continues from anywhere except another button (Back, a swatch),
  // which keeps its own meaning; Escape and Alt+Left go back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== 'steps' || !mode || e.repeat) return;
      // A radio that is already picked has nothing left to do with Enter, so it continues too.
      const ownEnter = (e.target as HTMLElement).closest('button:not(.ob-primary):not([aria-checked="true"]), select');
      if (e.key === 'Enter' && !ownEnter) {
        e.preventDefault();
        next();
      } else if (mode === 'setup' && ((e.key === 'ArrowLeft' && e.altKey) || e.key === 'Escape')) {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Each step takes focus: the name field, or its heading so it is read out.
  useEffect(() => {
    if (screen === 'steps') (nameInputRef.current ?? titleRef.current)?.focus({ preventScroll: true });
  }, [screen, i, mode]);

  const source = sources?.find((x) => x.id === sourceId);
  const notes = notesFor(version);
  const previewGreeting = PREVIEW_GREETING[time] + (cap ? `, ${cap}` : '');

  const title = (words: string, italic: string) => (
    <h1 ref={titleRef} tabIndex={-1} className="ob-title ob-enter">
      {words} <em className="silk-italic">{italic}</em>
    </h1>
  );

  const page = () => {
    if (mode === 'update') {
      return (
        <section className="ob-page wide">
          {title('What’s new in', `Serica ${notes.version}`)}
          <ul className="ob-notes ob-enter e2">
            {notes.notes.map((n) => (
              <li key={n.title}>
                <strong>{n.title}</strong>
                <p>{n.text}</p>
              </li>
            ))}
          </ul>
        </section>
      );
    }
    switch (step) {
      case 'name':
        return (
          <section className="ob-page">
            {title('Welcome to', 'Serica')}
            <p className="ob-sub ob-enter e2">The browser that’s free, local-first, lightweight and bloat-free.</p>
            <ul className="ob-features ob-enter e3">
              {FEATURES.map(([paths, word, rest]) => (
                <li key={word}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--thread)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    {paths.map((d) => (
                      <path key={d} d={d} />
                    ))}
                  </svg>
                  <span>
                    <strong>{word}</strong> {rest}
                  </span>
                </li>
              ))}
            </ul>
            <label className="ob-label ob-enter e4" htmlFor="ob-name">
              What should we call you?
            </label>
            <input
              ref={nameInputRef}
              id="ob-name"
              className="ob-input ob-enter e4"
              type="text"
              value={name}
              maxLength={40}
              spellCheck={false}
              autoComplete="given-name"
              placeholder="Your name"
              aria-describedby="ob-name-hint"
              onChange={(e) => setName(e.target.value)}
            />
            <p id="ob-name-hint" className="ob-hint ob-enter e5">
              Kept only on {THIS_COMPUTER}. No account needed.
            </p>
          </section>
        );

      case 'colour':
        return (
          <section className="ob-page">
            {title('Choose a', 'colour')}
            <p className="ob-sub ob-enter e2">It tints the sidebar and everything you select. Each space can have a colour of its own later.</p>
            <div className="ob-seg ob-enter e3" role="radiogroup" aria-label="Appearance" onKeyDown={radioKeys}>
              {(
                [
                  ['dark', 'Dark'],
                  ['light', 'Light'],
                  ['auto', 'Match system'],
                ] as const
              ).map(([m, label]) => (
                <button key={m} type="button" role="radio" aria-checked={appearance === m} tabIndex={appearance === m ? 0 : -1} onClick={() => setAppearance(m)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="ob-swatches ob-enter e4" role="radiogroup" aria-label="Colour" onKeyDown={radioKeys}>
              {SETUP_COLORS.map((c, n) => (
                <button
                  key={c.name}
                  type="button"
                  role="radio"
                  aria-checked={color === n}
                  aria-label={c.name}
                  tabIndex={color === n ? 0 : -1}
                  style={{ background: c.fill ?? c.hex }}
                  onClick={() => {
                    setColor(n);
                    setPicked(true);
                    pluck(COLOR_NOTES[n], 0.1);
                  }}
                />
              ))}
            </div>
            <p className="ob-hint ob-swatch-name ob-enter e5">{SETUP_COLORS[color].name}</p>
          </section>
        );

      case 'import':
        return (
          <section className="ob-page">
            {title(cap ? `${cap}, bring your stuff` : 'Now bring your stuff', 'over')}
            <p className="ob-sub ob-enter e2">
              Pick the browser you’ve been using. Serica copies <strong>bookmarks</strong>, <strong>history</strong> and <strong>passwords</strong>; the other browser stays as it is.
            </p>
            {sources === null ? (
              <p className="ob-sub ob-note" role="status">
                Looking for browsers on {THIS_COMPUTER}…
              </p>
            ) : sources.length === 0 ? (
              <p className="ob-sub ob-note">No other browsers on {THIS_COMPUTER}. You can bring a passwords file over later from Settings › General.</p>
            ) : (
              <>
                <div className="ob-browsers ob-enter e3" role="radiogroup" aria-label="Browser to import from" onKeyDown={radioKeys}>
                  {sources.map((src, n) => {
                    const on = src.id === sourceId;
                    const empty = src.engine === 'none';
                    const icon = BROWSER_ICONS[src.id] ?? (src.id.startsWith('opera') ? BROWSER_ICONS.opera : undefined);
                    return (
                      <button
                        key={src.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={on || (!sourceId && n === sources.findIndex((x) => x.engine !== 'none')) ? 0 : -1}
                        disabled={!!job || empty}
                        onClick={() => {
                          setSourceId(on ? null : src.id);
                          setProfileId(src.profiles[0]?.id ?? '');
                        }}
                      >
                        {icon ? (
                          <img src={icon} alt="" width={28} height={28} draggable={false} />
                        ) : (
                          <span className="ob-monogram" aria-hidden="true">
                            {src.name.charAt(0)}
                          </span>
                        )}
                        <span className="ob-browser-name">
                          {src.name}
                          {empty && <small>Nothing to copy yet</small>}
                        </span>
                        {on && <Check className="ob-tick" size={18} strokeWidth={2} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                {source && !job && (
                  <div className="ob-options">
                    {source.profiles.length > 1 && (
                      <label>
                        Profile
                        <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                          {source.profiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {(
                      [
                        ['bookmarks', 'Bookmarks'],
                        ['history', 'History'],
                        ['passwords', 'Passwords'],
                        ...(source.engine === 'chromium' ? ([['extensions', 'Extensions']] as const) : []),
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key}>
                        <input type="checkbox" checked={what[key]} onChange={() => setWhat({ ...what, [key]: !what[key] })} />
                        {label}
                      </label>
                    ))}
                  </div>
                )}
                <p className="ob-sub ob-note ob-enter e4">Everything is copied on {THIS_COMPUTER}. Nothing is uploaded, and you can bring more over later from Settings › General.</p>
              </>
            )}
          </section>
        );

      case 'keys':
        return (
          <section className="ob-page wide">
            {title('A few keys worth', 'learning')}
            <p className="ob-sub ob-enter e2">
              The rest are in <strong>Settings › Keyboard</strong>. Press Enter when you’re ready.
            </p>
            <dl className="ob-keys ob-enter e3">
              {KEYS.map(([combo, label]) => (
                <div key={label}>
                  <dt>
                    {combo.map((c) => (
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

  return (
    <div ref={rootRef} className={`ob-root${closing ? ' closing' : ''}`}>
      {screen === 'steps' && mode && (
        <div
          className={`silk ob${still ? ' is-still' : ''}`}
          data-silk="night"
          style={{ '--silk-k': k, ...(picked ? { '--thread': accent } : {}) } as React.CSSProperties}
        >
          <Stars />
          <div className="silk-stage">
            {mode === 'setup' && <Progress step={i + 1} />}
            <main key={mode === 'setup' ? step : 'notes'}>{page()}</main>
            {mode === 'setup' && step !== 'keys' && <Preview accent={accent} light={appearance === 'light' || (appearance === 'auto' && !osDark)} greeting={previewGreeting} />}
            <footer className="ob-foot">
              <button type="button" className="ob-primary" disabled={!canContinue} onClick={next}>
                {mode === 'update' || step === 'keys' ? 'Start browsing' : 'Continue'}
                <CornerDownLeft size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
              {mode === 'setup' && i > 0 && (
                <button type="button" className="ob-ghost" onClick={back}>
                  <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" />
                  Back
                </button>
              )}
              {mode === 'setup' && job && (
                <p className="ob-job" role="status">
                  {job.stage === 'done' ? <Check size={16} strokeWidth={1.8} aria-hidden="true" /> : <Loader2 size={16} className="ob-spin" aria-hidden="true" />}
                  {job.error ??
                    (job.stage === 'done' && job.report
                      ? `From ${job.source.name}: ${summary(job.report)}`
                      : `Copying from ${job.source.name}: ${STAGE_LABEL[job.stage].toLowerCase()}…`)}
                </p>
              )}
            </footer>
          </div>
        </div>
      )}

      {screen === 'intro' && <Intro lead="Internet starts with" word="you" variant="loop" onDone={() => setScreen('steps')} />}

      {screen === 'final' && (
        <Intro lead="Welcome," word={trimmed} variant="underline" onDrawn={() => lineDrawn.current()} />
      )}

      {/* The window has no title bar: its top edge moves it. */}
      {screen !== 'final' && (
        <div
          className="ob-drag"
          aria-hidden="true"
          onPointerDown={(e) => {
            if (e.button === 0) void api?.onboardingWindow?.('drag');
          }}
        />
      )}

      {screen === 'steps' && (
        <div className="ob-wctl" data-silk="night" role="group" aria-label="Window">
          <button
            type="button"
            aria-label={mutedUi ? 'Turn sound on' : 'Mute sound'}
            onClick={() => {
              setMuted(!mutedUi);
              setMutedUi(!mutedUi);
            }}
          >
            {mutedUi ? <VolumeX size={17} strokeWidth={1.6} aria-hidden="true" /> : <Volume2 size={17} strokeWidth={1.6} aria-hidden="true" />}
          </button>
          {/* macOS keeps its own traffic lights. */}
          {!IS_MAC && (
            <div className="wctl">
              <button type="button" className="wctl-zone minimize" aria-label="Minimize" onClick={() => void api?.onboardingWindow?.('minimize')}>
                <svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true"><path /></svg>
              </button>
              <button type="button" className="wctl-zone close" aria-label="Close" onClick={() => void api?.onboardingWindow?.('close')}>
                <svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true"><path /></svg>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** The right-hand panel: Serica as it will look, in the picked colour and with the name typed so far. */
const Preview: React.FC<{ accent: string; light: boolean; greeting: string }> = ({ accent, light, greeting }) => (
  <div className="ob-preview ob-enter e2" aria-hidden="true">
    <div className={`pv${light ? ' light' : ''}`} style={{ '--pv-accent': accent } as React.CSSProperties}>
      <div className="pv-side">
        <i className="tall" />
        <i className="tall on" />
        <i />
        <i />
        <i className="short" />
        <i className="label" />
        <i />
        <i className="short" />
      </div>
      <div className="pv-page">
        <p>{greeting}</p>
        <span />
      </div>
    </div>
  </div>
);

export default Onboarding;

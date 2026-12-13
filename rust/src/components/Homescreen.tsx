import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryEntry, Space, TabState } from '../types';
import { dayPart } from '../shared/greetings';
import type { SearchEngineId } from '../shared/settings';
import { DESIGN_H, DESIGN_W, SILK_FRAME, homePath, homeY, silkEase, silkNow } from '../shared/silk';
import { homeSuggestions, siteToPin, type HomeSuggestion } from '../utils/homeSearch';
import type { SidebarItemRef } from '../utils/sidebarModel';
import { SafeBoundary } from './SafeBoundary';
import { SiteIcon } from './SiteIcon';
import { Stars, Thread, paintThread, stillMotion, useDesignFit, useFitLine } from './Silk';
import type { SolarStatus } from '../solar/SolarSystem';

// The solar system (three.js and the scene) loads after the new tab has painted.
const SolarBackdrop = lazy(() => import('../solar/SolarBackdrop'));

export interface HomescreenProps {
  tabId: string;
  covered?: boolean;
  spaces: Space[];
  /** The space whose planet the new tab orbits. */
  activeSpaceId?: string;
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
  userName?: string;
  /** The active space's favourites and pinned sites. */
  pins: readonly SidebarItemRef[];
  tabs: readonly TabState[];
  searchEngine: SearchEngineId;
  searchSuggestions: boolean;
  onNavigate: (url: string) => void;
  onSelectTab?: (tabId: string) => void;
  onOpenPin?: (pin: SidebarItemRef) => void;
  onPinSite?: (site: { url: string; title: string }) => void;
  /** Shields' blocks this week; undefined hides the line (Shields off). */
  blockedThisWeek?: number;
  /** §5.8 show the time. */
  clock?: boolean;
  /** Appearance > New tab > Solar system. */
  solar?: boolean;
}

/** The time as the OS formats it (12 or 24 hour), redrawn on each new minute. */
const Clock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(new Date()), 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
    return () => window.clearTimeout(t);
  }, [now]);
  return (
    <time className="home-clock" dateTime={now.toISOString()}>
      {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
    </time>
  );
};

/** New tabs whose entrance has played: coming back to one shows it as it was left. */
const entered = new Set<string>();

const BEADS_X = 830;
// shortcut: beads close up from 64px to 38px, so 10 pins fit; scroll or page them if people pin more.
const MAX_BEADS = 10;

/**
 * The new tab: a greeting in the corner, and a silk thread that is the search field's
 * underline on the left and carries the pinned sites as beads on the right.
 * It waves, leans toward the pointer, and pulls straight while something is
 * typed or a bead is being aimed at. Colours come from the chosen theme.
 */
export const Homescreen: React.FC<HomescreenProps> = ({
  tabId,
  covered = false,
  spaces,
  activeSpaceId,
  insetLeft,
  insetRight,
  insetTop,
  insetBottom,
  userName,
  pins,
  tabs,
  searchEngine,
  searchSuggestions,
  onNavigate,
  onSelectTab,
  onOpenPin,
  onPinSite,
  blockedThisWeek,
  clock,
  solar: solarOn,
}) => {
  const [still] = useState(stillMotion);
  const [entrance] = useState(() => !still && !entered.has(tabId));
  const [part, setPart] = useState(() => dayPart(silkNow()));
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const threadRef = useRef<SVGSVGElement>(null);
  const beadsRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { k, pad } = useDesignFit(boxRef);
  // The thread runs to the window's edges, behind the sidebar too.
  const reach = pad + Math.max(insetLeft, insetRight) / k;
  const name = userName?.trim() ?? '';
  const size = useFitLine(titleRef, 56, 560, `${part} ${name}`);

  const [query, setQuery] = useState('');
  /** The "+" turns the search field into "pin a site" until Enter or Escape. */
  const [pinning, setPinning] = useState(false);
  const isSearching = query !== '' || pinning;
  const searching = useRef(isSearching);
  searching.current = isSearching;
  const pauseThread = useRef(covered);
  pauseThread.current = covered;
  const wakeThread = useRef<() => void>();
  useEffect(() => wakeThread.current?.(), [covered, isSearching]);
  const [picked, setPicked] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  useEffect(() => {
    // Pending new-tab IDs are replaced as soon as the backend replies.
    const live = new Set(tabs.map((t) => t.id));
    for (const id of entered) if (!live.has(id)) entered.delete(id);
    entered.add(tabId);
  }, [tabId]);
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    const t = window.setInterval(() => setPart(dayPart(silkNow())), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // ---- search
  useEffect(() => {
    const q = query.trim();
    if (!q || !searchSuggestions) return setHistory([]);
    let alive = true;
    const t = window.setTimeout(() => {
      void window.serica?.historySuggest?.(q, 8).then((rows) => alive && setHistory(rows ?? [])).catch(() => {});
    }, 60);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query, searchSuggestions]);
  const search = { query, engine: searchEngine, suggest: searchSuggestions, history };
  const toPin = pinning ? siteToPin({ ...search, suggest: true }) : null;
  const rows: HomeSuggestion[] = pinning
    ? toPin
      ? [{ kind: 'site', text: `Pin ${toPin.title}`, hint: '↵', target: toPin.url }]
      : []
    : homeSuggestions({ ...search, tabs, activeTabId: tabId });
  const on = Math.min(picked, rows.length - 1);

  const take = (row: HomeSuggestion | undefined) => {
    if (!row) return;
    if (pinning) {
      if (toPin) onPinSite?.(toPin);
      setPinning(false);
    } else if (row.kind === 'tab') onSelectTab?.(row.target);
    else onNavigate(row.target);
    setQuery('');
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') take(rows[on]);
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) setPicked((on + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    else if (e.key === 'Escape' && (query || pinning)) {
      setQuery('');
      setPinning(false);
    } else return;
    e.preventDefault();
  };

  // ---- the thread
  const beads = pins.slice(0, MAX_BEADS);
  const gap = Math.max(38, Math.min(64, (6 * 64) / Math.max(1, beads.length)));
  useEffect(() => {
    const svg = threadRef.current!;
    const root = boxRef.current!;
    const s = { t: 0, cx: 640, cy: -999, inf: 0 };
    const pointer = { x: 640, y: -999, inside: false };
    let pendingMove: PointerEvent | null = null;
    // Without motion the line simply lies flat, so the beads are always lined up.
    let flat = still ? 1 : 0;
    let last = 0;
    let raf = 0;
    const paint = () => {
      paintThread(svg, [homePath(s, flat, reach)], (s.t * 80) % 2560);
      for (const el of beadsRef.current?.children ?? []) (el as HTMLElement).style.translate = `0 ${homeY(Number((el as HTMLElement).dataset.x), s, flat).toFixed(1)}px`;
    };
    const tick = (now: number) => {
      if (pauseThread.current) return;
      if (pendingMove) {
        const r = stageRef.current!.getBoundingClientRect();
        pointer.x = ((pendingMove.clientX - r.left) * DESIGN_W) / r.width;
        pointer.y = ((pendingMove.clientY - r.top) * DESIGN_H) / r.height;
        pointer.inside = true;
        pendingMove = null;
      }
      const aiming = pointer.inside && pointer.x > 720 && pointer.x < 1240 && Math.abs(pointer.y - 512) < 80;
      const target = aiming || searching.current ? 1 : 0;
      const following = pointer.inside && (Math.abs(pointer.x - s.cx) > 1 || Math.abs(pointer.y - s.cy) > 1);
      const moving = following || Math.abs(Number(pointer.inside) - s.inf) > 0.01 || Math.abs(target - flat) > 0.001;
      // At rest the wave moves less than half a design pixel in 1/30 s.
      // Keep interactive motion at full speed and ease by elapsed time.
      const dt = Math.min(50, now - last);
      if (dt < (moving ? SILK_FRAME : 31)) {
        raf = requestAnimationFrame(tick);
        return;
      }
      s.t += dt / 1000;
      last = now;
      const follow = silkEase(0.12, dt);
      s.cx += (pointer.x - s.cx) * follow;
      s.cy += (pointer.y - s.cy) * follow;
      s.inf += (Number(pointer.inside) - s.inf) * silkEase(0.08, dt);
      flat += (target - flat) * silkEase(0.14, dt);
      if (searching.current && flat > 0.999) flat = 1;
      paint();
      if (!searching.current || flat < 1) raf = requestAnimationFrame(tick);
    };
    // It only moves while someone can be looking at it: shown, in the focused window.
    const run = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (!still && !pauseThread.current && !document.hidden && document.hasFocus()) raf = requestAnimationFrame(tick);
    };
    const onMove = (e: PointerEvent) => {
      pendingMove = e;
    };
    const onLeave = () => {
      pendingMove = null;
      pointer.inside = false;
    };
    paint();
    wakeThread.current = run;
    run();
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    window.addEventListener('focus', run);
    window.addEventListener('blur', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      wakeThread.current = undefined;
      cancelAnimationFrame(raf);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('focus', run);
      window.removeEventListener('blur', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [still, reach, gap, beads.length]);

  // ---- the optional extras (Settings › Appearance › New tab)
  const [solar, setSolar] = useState<SolarStatus>({ state: 'loading' });
  const spaceMode = !!solarOn && solar.state !== 'unsupported';
  // One system per profile: the planets of the spaces beside the active one.
  const systemSpaces = useMemo(() => {
    const profileId = spaces.find((s) => s.id === activeSpaceId)?.profileId;
    return profileId ? spaces.filter((s) => s.profileId === profileId) : spaces;
  }, [spaces, activeSpaceId]);

  const hello = `Good ${part}`;
  return (
    <div
      className={`home-root${spaceMode ? ' is-space' : ''}${entrance ? '' : ' is-still'}`}
      data-silk={spaceMode ? 'night' : 'theme'}
      style={{ '--home-top': `${insetTop}px`, '--home-right': `${insetRight}px`, '--home-bottom': `${insetBottom}px`, '--home-left': `${insetLeft}px` } as React.CSSProperties}
    >
      <div className="silk">
        {spaceMode ? (
          <SafeBoundary onError={() => setSolar({ state: 'unsupported' })}>
            <Suspense fallback={null}>
              <SolarBackdrop spaces={systemSpaces} activeSpaceId={activeSpaceId} onStatus={setSolar} />
            </Suspense>
          </SafeBoundary>
        ) : (
          <Stars top={60} minO={0.1} spanO={0.35} />
        )}
        {/* The design is centred on what the open sidebar would leave free, open or not. */}
        <div ref={boxRef} className="home-fit" style={{ '--silk-k': k } as React.CSSProperties}>
          <div ref={stageRef} className="silk-stage home-stage">
            <h1 ref={titleRef} className="home-title" style={{ fontSize: size }}>
              <span className="silk-word">{name ? `${hello},` : hello}</span>
              {name && ' '}
              {name && <span className="silk-word silk-italic home-name">{name}</span>}
            </h1>
            <Thread ref={threadRef} id="home" strands={1} glow={0.5} glowY={[380, 640]} />
            <div className="home-search home-late">
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label={pinning ? 'Site to pin' : 'Search or type a URL'}
                aria-expanded={rows.length > 0}
                aria-controls="home-suggestions"
                aria-activedescendant={rows.length ? `home-sg-${on}` : undefined}
                aria-autocomplete="list"
                placeholder={pinning ? 'Type a site to pin' : 'Search or type a URL'}
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPicked(0);
                }}
                onKeyDown={onKeyDown}
              />
            </div>
            <div id="home-suggestions" className="home-suggestions" role="listbox" aria-label="Suggestions">
              {rows.map((r, i) => (
                <div
                  key={`${r.kind}${r.target}`}
                  id={`home-sg-${i}`}
                  role="option"
                  aria-selected={i === on}
                  // Keeps the caret in the field.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setPicked(i)}
                  onClick={() => take(r)}
                >
                  <span>{r.text}</span>
                  <small>{r.hint}</small>
                </div>
              ))}
            </div>
            {pinning && query.trim() && !toPin && (
              <p className="home-suggestions home-no-site" role="status">
                Type the site’s address, like example.com
              </p>
            )}
            <nav ref={beadsRef} className="home-beads home-late" aria-label="Pinned sites">
              {beads.map((p, i) => (
                <a
                  key={p.id}
                  className="home-bead"
                  href={p.url}
                  aria-label={p.title || p.url}
                  data-x={BEADS_X + i * gap}
                  style={{ left: BEADS_X + i * gap }}
                  draggable={false}
                  // The link names where it goes; opening is the browser's job, never this page's.
                  onAuxClick={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenPin?.(p);
                  }}
                >
                  <i>
                    <SiteIcon url={p.url} name={p.title || p.url} size={18} fallbackSrc={p.favicon ?? p.tab?.favicon} />
                  </i>
                  <b aria-hidden="true">{p.title || p.url}</b>
                </a>
              ))}
              <button
                type="button"
                className="home-bead home-pin"
                aria-label="Pin a site"
                aria-pressed={pinning}
                data-x={BEADS_X + beads.length * gap}
                style={{ left: BEADS_X + beads.length * gap }}
                onClick={() => {
                  setPinning(!pinning);
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
                <b aria-hidden="true">Pin a site</b>
              </button>
            </nav>
          </div>
        </div>
      </div>
      {clock && <Clock />}
      {(solar.state === 'ready' || solar.state === 'forming') && spaceMode && (
        <p className="home-planet" aria-live="polite">
          <span className="home-planet-space">{solar.spaceName}</span>
          <span className="home-planet-kind">{solar.state === 'ready' ? solar.label : 'A planet is forming…'}</span>
        </p>
      )}
      {blockedThisWeek !== undefined && (
        <button
          type="button"
          className="home-shields"
          onClick={() => window.dispatchEvent(new CustomEvent('serica:open-shields'))}
        >
          Serica Shields · {blockedThisWeek.toLocaleString()} {blockedThisWeek === 1 ? 'tracker' : 'trackers'} blocked this week
        </button>
      )}
    </div>
  );
};

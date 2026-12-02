import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, History, Search, Shield } from 'lucide-react';
import {
  DEFAULT_HOME_BACKGROUND,
  DEFAULT_HOME_WIDGETS,
  DEFAULT_UI_SCALE,
  SEARCH_ENGINES,
  buildSearchUrl,
  homeBackgroundCss,
  homeRow,
  type HomeBackground,
  type HomeWidgets,
  type SearchEngineId,
  type UiScale,
  type WidgetSize,
} from '../shared/settings';
import type { HistoryEntry, TabState } from '../types';
import { rankUrlSuggestions, resolveAddressInput } from '../utils/urlAutocomplete';
import { WidgetView, widgetMeta } from './home/widgets';
import { hexLuminance } from '../shared/spaceTheme';

interface HomescreenProps {
  onNavigate: (url: string) => void;
  onOpenCommandBar?: () => void;
  tabs?: TabState[];
  widgets?: HomeWidgets;
  onUpdateWidgets?: (next: HomeWidgets) => void;
  background?: HomeBackground;
  uiScale?: UiScale;
  /** The website dock is on the right edge: keep widgets clear of it. */
  dockVisible?: boolean;
  /** The name the greeting uses. */
  userName?: string;
  /** Toggle greeting visibility (Settings › Appearance › New tab). */
  showGreeting?: boolean;
  /** Visible canvas insets so the greeting sits dead-center between chrome margins. */
  insetLeft?: number;
  insetRight?: number;
  insetTop?: number;
  insetBottom?: number;
  /** The magnifier that opens into a search field (sidebar layout; top tabs have the address bar). */
  searchTrigger?: boolean;
  /** Trackers Serica Shields has blocked, shown at the bottom centre. */
  shieldsBlocked?: number;
  /**
   * The new tab is a real tab (macOS: Settings › New tab › New tab page):
   * the search field starts open and focused, and what is typed loads here.
   */
  searchBox?: boolean;
  searchEngine?: SearchEngineId;
}

/** The bundled Serica Special artworks (oil-pastel re-paintings of 1789-1794 scenes). */
export const SPECIAL_ART = [
  { src: '/artworks/serica-special-1.avif', thumb: '/artworks/serica-special-1-thumb.webp', title: 'Prise de la Bastille', after: 'after Jean-Pierre Houël, 1789' },
  { src: '/artworks/serica-special-2.avif', thumb: '/artworks/serica-special-2-thumb.webp', title: 'La Bastille, premiers jours de sa démolition', after: 'after Hubert Robert, 1789' },
  { src: '/artworks/serica-special-3.avif', thumb: '/artworks/serica-special-3-thumb.webp', title: 'Fête de l’Être suprême', after: 'after Pierre-Antoine Demachy, 1794' },
];

const BG_URL = (file: string) => `http://sericabg.localhost/${encodeURIComponent(file)}`;

/** Whether text on this background should be light. */
function wantsLightInk(bg: HomeBackground, themeDark: boolean): boolean {
  if (bg.mode === 'image' || bg.mode === 'special') return true;
  if (bg.mode === 'solid') return hexLuminance(bg.solid) < 0.42;
  if (bg.mode === 'gradient') {
    const avg = bg.gradient.stops.reduce((a, s) => a + hexLuminance(s.color), 0) / bg.gradient.stops.length;
    return avg < 0.5;
  }
  return themeDark;
}

/**
 * Serica Special: the three artworks, each held for `seconds`, cross-fading
 * into the next. The next image is decoded before the fade starts; nothing
 * runs while the window is hidden.
 */
const SpecialSlideshow: React.FC<{ seconds: number }> = ({ seconds }) => {
  const [index, setIndex] = useState(() => {
    try {
      const n = (Number(localStorage.getItem('serica_special_index')) + 1) % SPECIAL_ART.length;
      localStorage.setItem('serica_special_index', String(n));
      return Number.isFinite(n) ? n : 0;
    } catch {
      return 0;
    }
  });
  // Two layers: the one shown, and the next fading in over it.
  const [layers, setLayers] = useState<{ a: number; b: number; top: 'a' | 'b' }>({ a: index, b: (index + 1) % SPECIAL_ART.length, top: 'a' });
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const next = () => {
      if (!alive) return;
      if (document.hidden) {
        timer = window.setTimeout(next, 2000);
        return;
      }
      const n = (index + 1) % SPECIAL_ART.length;
      const img = new Image();
      img.src = SPECIAL_ART[n].src;
      void img
        .decode()
        .catch(() => undefined)
        .then(() => {
          if (!alive) return;
          setLayers((l) => (l.top === 'a' ? { ...l, b: n, top: 'b' } : { ...l, a: n, top: 'a' }));
          setIndex(n);
        });
    };
    timer = window.setTimeout(next, seconds * 1000);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [index, seconds]);
  const art = SPECIAL_ART[index];
  return (
    <>
      <img className={`home-art${layers.top === 'a' ? ' on' : ''}`} src={SPECIAL_ART[layers.a].src} alt="" draggable={false} decoding="async" />
      <img className={`home-art${layers.top === 'b' ? ' on' : ''}`} src={SPECIAL_ART[layers.b].src} alt="" draggable={false} decoding="async" />
      <div className="home-art-credit" key={index}>
        <span>{art.title}</span>
        <span className="home-art-after">{art.after} · oil pastel</span>
      </div>
    </>
  );
};

/** What fills the page behind the widgets (Settings › Home). */
export const HomeBackdrop: React.FC<{ bg: HomeBackground }> = ({ bg }) => {
  const css = homeBackgroundCss(bg);
  if (bg.mode === 'theme') return null;
  return (
    <div className={`home-bg mode-${bg.mode}`} aria-hidden="true">
      {css && <div className="home-bg-fill" style={{ background: css }} />}
      {bg.mode === 'image' && bg.image.file && (
        <>
          <div className={`home-bg-image fit-${bg.image.fit}`} style={{ backgroundImage: `url("${BG_URL(bg.image.file)}")` }} />
          <div className="home-bg-dim" style={{ opacity: bg.image.dim }} />
        </>
      )}
      {bg.mode === 'special' && <SpecialSlideshow seconds={bg.special.seconds} />}
      {(bg.mode === 'image' || bg.mode === 'special') && <div className="home-bg-scrim" />}
    </div>
  );
};

function greetingFor(now: Date, name: string | undefined): { part: string; who: string } {
  const h = now.getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return { part, who: name?.trim() ?? '' };
}

/** Re-renders at the next minute boundary, then every minute. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t = 0;
    const next = () => {
      t = window.setTimeout(() => {
        setNow(new Date());
        next();
      }, 60_000 - (Date.now() % 60_000) + 30);
    };
    next();
    const onVis = () => !document.hidden && setNow(new Date());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return now;
}

/**
 * The magnifier under the greeting. Clicking it (or typing anywhere on the
 * page) opens it into a search field: one surface whose clip widens from a
 * circle to the full bar on a spring, so the circle becomes the field rather
 * than being swapped for it. Escape or leaving it empty closes it again.
 */
const HomeSearch: React.FC<{
  onSubmit: (url: string) => void;
  openSignal: number;
  seed: string;
  startOpen?: boolean;
  searchEngine?: SearchEngineId;
  tabs?: TabState[];
}> = ({ onSubmit, openSignal, seed, startOpen = false, searchEngine = 'google', tabs = [] }) => {
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState('');
  const [historyRows, setHistoryRows] = useState<HistoryEntry[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!openSignal) return;
    setOpen(true);
    setText((t) => t + seed);
  }, [openSignal, seed]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, [open]);

  useEffect(() => {
    const q = text.trim();
    if (!open || !q || !window.serica?.historySuggest) {
      setHistoryRows([]);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      void window.serica?.historySuggest?.(q, 6)
        .then((rows) => {
          if (alive && Array.isArray(rows)) setHistoryRows(rows);
        })
        .catch(() => {});
    }, 55);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [open, text]);

  const ranked = useMemo(
    () => rankUrlSuggestions({ query: text, history: historyRows, tabs, limit: 5 }),
    [text, historyRows, tabs],
  );
  const trimmed = text.trim();
  const engineMeta = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.google;
  const rows = useMemo(() => {
    if (!trimmed) return [];
    const list: Array<{ id: string; title: string; subtitle: string; url: string; kind: 'history' | 'tab' | 'site' | 'search' }> =
      ranked.suggestions.map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: s.subtitle,
        url: s.url,
        kind: s.kind,
      }));
    const searchUrl = buildSearchUrl(searchEngine, trimmed);
    if (!list.some((r) => r.url === searchUrl)) {
      list.push({
        id: 'home-search-engine',
        title: `Search "${trimmed}"`,
        subtitle: engineMeta.label,
        url: searchUrl,
        kind: 'search',
      });
    }
    return list;
  }, [trimmed, ranked.suggestions, searchEngine, engineMeta.label]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [text]);

  const close = () => {
    setText('');
    setSelectedIdx(0);
    if (!startOpen) setOpen(false);
  };

  const commit = (overrideUrl?: string) => {
    if (overrideUrl) {
      onSubmit(overrideUrl);
      return;
    }
    if (!trimmed) return;
    const chosen = rows[selectedIdx];
    if (chosen) {
      onSubmit(chosen.url);
      return;
    }
    onSubmit(resolveAddressInput(trimmed, searchEngine, ranked.topCompletionUrl ? `https://${ranked.topCompletionUrl}` : null));
  };

  return (
    <form
      className={`home-search${open ? ' open' : ''}`}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <div className="home-search-surface" aria-hidden="true" />
      <button
        type="button"
        className="home-search-trigger"
        aria-label="Search or enter address"
        aria-expanded={open}
        tabIndex={open ? -1 : 0}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
      >
        <Search size={15} strokeWidth={1.35} aria-hidden="true" />
      </button>
      <div className="home-search-field">
        {open && ranked.ghostSuffix && (
          <div className="home-search-ghost" aria-hidden="true">
            <span className="home-search-ghost-typed">{text}</span>
            <span className="home-search-ghost-fill">{ranked.ghostSuffix}</span>
          </div>
        )}
        <input
          ref={inputRef}
          className="home-search-input"
          type="text"
          value={text}
          tabIndex={open ? 0 : -1}
          placeholder={`Search ${engineMeta.label} or enter address`}
          spellCheck={false}
          autoComplete="off"
          aria-label="Search or enter address"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close();
            } else if (
              (e.key === 'Tab' || (e.key === 'ArrowRight' && e.currentTarget.selectionStart === text.length)) &&
              ranked.ghostSuffix
            ) {
              e.preventDefault();
              setText(ranked.topCompletionUrl ?? text + ranked.ghostSuffix);
            } else if (e.key === 'ArrowDown' && rows.length > 0) {
              e.preventDefault();
              setSelectedIdx((i) => (i + 1) % rows.length);
            } else if (e.key === 'ArrowUp' && rows.length > 0) {
              e.preventDefault();
              setSelectedIdx((i) => (i - 1 + rows.length) % rows.length);
            }
          }}
          onBlur={(e) => {
            const next = e.relatedTarget as HTMLElement | null;
            if (next?.closest('.home-search-suggest')) return;
            if (!text && !startOpen) setOpen(false);
          }}
        />
      </div>
      {open && rows.length > 0 && (
        <div className="home-search-suggest" role="listbox" aria-label="Suggestions">
          {rows.map((r, idx) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected={idx === selectedIdx}
              className={`home-suggest-row${idx === selectedIdx ? ' active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                commit(r.url);
              }}
              onMouseEnter={() => setSelectedIdx(idx)}
            >
              <span className="home-suggest-icon">
                {r.kind === 'history' ? <History size={13} strokeWidth={1.6} /> : r.kind === 'search' ? <Search size={13} strokeWidth={1.6} /> : <Globe size={13} strokeWidth={1.6} />}
              </span>
              <span className="home-suggest-title">{r.title}</span>
              <span className="home-suggest-sub">{r.subtitle}</span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
};

/** Places a widget covers on the new tab's grid, by size: [columns, rows]. */
const PLACE_SPAN: Record<WidgetSize, [number, number]> = { s: [1, 1], m: [2, 1], l: [2, 2], w: [4, 1] };

/** The widgets, each at its own size, packed on a four-column grid (Settings › Appearance › New tab). */
const HomeWidgetRow: React.FC<{ widgets: HomeWidgets; onUpdate: (next: HomeWidgets) => void; onOpen: (url: string) => void; scale: number }> = ({ widgets, onUpdate, onOpen, scale }) => {
  const { shown } = homeRow(widgets.items);
  if (shown.length === 0) return null;
  const openSettings = () => window.dispatchEvent(new CustomEvent('serica:open-settings', { detail: 'appearance' }));
  return (
    <div className="home-widgets" style={{ '--w-scale': scale } as React.CSSProperties}>
      {shown.map((item, k) => {
        const meta = widgetMeta(item.kind);
        // Each widget keeps its own size: small 1×1, medium 2×1, large 2×2,
        // wide 4×1 (in places of the row's grid).
        const drawn: WidgetSize = meta && !meta.sizes.includes(item.size) ? meta.defaultSize : item.size;
        const [cols, rows] = PLACE_SPAN[drawn];
        return (
          <div key={item.id} className={`home-widget size-${drawn}`} style={{ '--k': k, gridColumn: `span ${cols}`, gridRow: `span ${rows}` } as React.CSSProperties}>
            <WidgetView
              hour12={widgets.clock.hour12}
              ctx={{
                item: { ...item, size: drawn },
                setConfig: (patch) => onUpdate({ ...widgets, items: widgets.items.map((it) => (it.id === item.id ? { ...it, config: { ...it.config, ...patch } } : it)) }),
                note: widgets.notes[item.id] ?? '',
                setNote: (t) => onUpdate({ ...widgets, notes: { ...widgets.notes, [item.id]: t } }),
                open: onOpen,
                editing: false,
                edit: openSettings,
              }}
            />
          </div>
        );
      })}
    </div>
  );
};

/**
 * The new tab: a greeting in the middle, the search magnifier under it
 * (sidebar layout), widgets if they are turned on, the date in the
 * bottom-right corner and what Shields has blocked at the bottom centre.
 * Everything about it is set in Settings › Appearance › New tab.
 */
export const Homescreen: React.FC<HomescreenProps> = ({
  onNavigate,
  onOpenCommandBar,
  tabs = [],
  widgets = DEFAULT_HOME_WIDGETS,
  onUpdateWidgets,
  background = DEFAULT_HOME_BACKGROUND,
  uiScale = DEFAULT_UI_SCALE,
  dockVisible = false,
  userName,
  showGreeting = true,
  insetLeft = 0,
  insetRight = 0,
  insetTop = 0,
  insetBottom = 0,
  searchTrigger = true,
  shieldsBlocked,
  searchBox = false,
  searchEngine = 'google',
}) => {
  const showSearch = searchTrigger || searchBox;
  // The greeting, search and widgets rise in once per session. Every later
  // new tab shows them in place: replaying it each time felt like a reload.
  useEffect(() => {
    const root = document.documentElement;
    if (root.hasAttribute('data-home-seen')) return;
    const t = window.setTimeout(() => root.setAttribute('data-home-seen', ''), 1200);
    return () => window.clearTimeout(t);
  }, []);
  const submit = (target: string) => onNavigate(resolveAddressInput(target, searchEngine));
  const now = useMinute();
  const themeDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') !== 'light';
  const lightInk = wantsLightInk(background, themeDark);
  const [openSignal, setOpenSignal] = useState(0);
  const [seed, setSeed] = useState('');

  // Typing anywhere starts a search: in the field under the greeting when
  // there is one, otherwise in the address bar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return;
      if (showSearch) {
        e.preventDefault();
        setSeed(e.key);
        setOpenSignal((n) => n + 1);
      } else onOpenCommandBar?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpenCommandBar, showSearch]);

  const date = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const greeting = greetingFor(now, userName);

  return (
    <div
      className={`home2 home3${dockVisible ? ' with-dock' : ''}`}
      data-ink={lightInk ? 'light' : 'dark'}
      data-bg={background.mode}
      style={
        {
          '--home-l': `${insetLeft}px`,
          '--home-r': `${insetRight}px`,
          '--home-t': `${insetTop}px`,
          '--home-b': `${insetBottom}px`,
        } as React.CSSProperties
      }
    >
      <HomeBackdrop bg={background} />

      {/* Centered strictly within the open canvas bounds; greeting or search sits dead center. */}
      <div className="home-center">
        <div className="home-anchor">
          {showGreeting ? (
            <>
              <h1 className="home-greeting">
                {greeting.part}
                {greeting.who && (
                  <>
                    ,{' '}
                    <span className="home-greeting-name">{greeting.who}</span>
                  </>
                )}
              </h1>
              <div className="home-below">
                {showSearch && (
                  <HomeSearch
                    onSubmit={submit}
                    openSignal={openSignal}
                    seed={seed}
                    startOpen={searchBox}
                    searchEngine={searchEngine}
                    tabs={tabs}
                  />
                )}
                {widgets.enabled && onUpdateWidgets && (
                  <HomeWidgetRow widgets={widgets} onUpdate={onUpdateWidgets} onOpen={onNavigate} scale={uiScale.widgets} />
                )}
              </div>
            </>
          ) : (
            <>
              {showSearch ? (
                <HomeSearch
                  onSubmit={submit}
                  openSignal={openSignal}
                  seed={seed}
                  startOpen={searchBox}
                  searchEngine={searchEngine}
                  tabs={tabs}
                />
              ) : (
                <div className="home-greeting-placeholder" aria-hidden="true" />
              )}
              {widgets.enabled && onUpdateWidgets && (
                <div className="home-below">
                  <HomeWidgetRow widgets={widgets} onUpdate={onUpdateWidgets} onOpen={onNavigate} scale={uiScale.widgets} />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {typeof shieldsBlocked === 'number' && (
        <button type="button" className="home-shields" onClick={() => window.dispatchEvent(new CustomEvent('serica:open-shields'))} title="What Serica Shields blocked">
          <Shield size={13} strokeWidth={2} aria-hidden="true" />
          <span className="tnum">{shieldsBlocked.toLocaleString()}</span>
          <span>{shieldsBlocked === 1 ? 'tracker blocked' : 'trackers blocked'}</span>
        </button>
      )}

      <time className="home-date" dateTime={now.toISOString().slice(0, 10)}>
        {date}
      </time>
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { TabState } from '../types';
import { Slider } from './Slider';

interface MediaEntry {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  title: string;
  artist: string;
  artwork: string;
  hasNext: boolean;
  /** When this state was read (performance.now), to move the seek bar between reads. */
  at: number;
}

const POLL_MS = 2500;

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * §4.4 The sidebar's media section: each tab playing (or paused after
 * playing) with what the page says is on (Media Session), its controls and
 * a seek bar. A tab joins when it plays sound and leaves when it closes,
 * sleeps or no longer has media. Reads only while the sidebar is on screen.
 */
export const SidebarMedia: React.FC<{ tabs: TabState[]; shown: boolean; onSelectTab: (id: string) => void }> = ({ tabs, shown, onSelectTab }) => {
  const tracked = useRef(new Set<string>());
  for (const t of tabs) if (t.hasActiveMedia && !t.isSleeping) tracked.current.add(t.id);
  for (const id of [...tracked.current]) {
    const t = tabs.find((x) => x.id === id);
    if (!t || t.isSleeping) tracked.current.delete(id);
  }
  const trackedKey = [...tracked.current].sort().join(',');

  const [entries, setEntries] = useState<Record<string, MediaEntry>>({});
  const read = useCallback(async (id: string) => {
    const r = await window.serica?.getMediaState?.(id).catch(() => null);
    if (!r) {
      tracked.current.delete(id);
      setEntries((e) => {
        if (!(id in e)) return e;
        const { [id]: _gone, ...rest } = e;
        return rest;
      });
      return;
    }
    setEntries((e) => ({
      ...e,
      [id]: {
        isPlaying: r.isPlaying,
        currentTime: r.currentTime,
        duration: r.duration,
        title: r.title ?? '',
        artist: r.artist ?? '',
        artwork: r.artwork ?? '',
        hasNext: !!r.hasNext,
        at: performance.now(),
      },
    }));
  }, []);

  useEffect(() => {
    if (!shown || !trackedKey) return;
    const all = () => trackedKey.split(',').forEach((id) => void read(id));
    all();
    const t = window.setInterval(all, POLL_MS);
    return () => window.clearInterval(t);
  }, [shown, trackedKey, read]);

  // Moves the seek bars between reads, once a second, only while something plays.
  const ids = trackedKey ? trackedKey.split(',') : [];
  const anyPlaying = ids.some((id) => entries[id]?.isPlaying);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!shown || !anyPlaying) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [shown, anyPlaying]);

  const [seeking, setSeeking] = useState<{ id: string; value: number } | null>(null);
  const send = (id: string, action: string, value?: number) => {
    void window.serica?.mediaControl?.(action, { tabId: id, value }).then(() => window.setTimeout(() => void read(id), 300));
  };
  const commitSeek = () => {
    if (!seeking) return;
    send(seeking.id, 'seek', seeking.value);
    setEntries((e) => (e[seeking.id] ? { ...e, [seeking.id]: { ...e[seeking.id], currentTime: seeking.value, at: performance.now() } } : e));
    setSeeking(null);
  };

  const rows = ids.filter((id) => entries[id]);
  if (!rows.length) return null;
  return (
    <section className="nsb-media" aria-label="Media">
      {rows.map((id) => {
        const m = entries[id];
        const tab = tabs.find((t) => t.id === id);
        const title = m.title || tab?.title || 'Media';
        const by = m.artist || host(tab?.url ?? '');
        const live = !m.duration;
        const pos = seeking?.id === id ? seeking.value : Math.min(m.duration, m.currentTime + (m.isPlaying ? (performance.now() - m.at) / 1000 : 0));
        return (
          <div key={id} className="nsb-media-item">
            <div className="nsb-media-row">
              <span className="nsb-media-art">
                {m.artwork ? <img src={m.artwork} alt="" draggable={false} /> : tab?.favicon ? <img className="fav" src={tab.favicon} alt="" draggable={false} /> : null}
                {m.artwork && tab?.favicon && <img className="badge" src={tab.favicon} alt="" draggable={false} />}
              </span>
              <button type="button" className="nsb-media-text" title={`Go to ${tab?.title || title}`} onClick={() => onSelectTab(id)}>
                <span className="nsb-media-title">{title}</span>
                {by && <span className="nsb-media-by">{by}</span>}
              </button>
              <span className="nsb-media-ctl">
                <button type="button" aria-label="Previous" title="Previous" onClick={() => send(id, 'previous')}>
                  <SkipBack size={13} fill="currentColor" />
                </button>
                <button type="button" className="nsb-media-play" aria-label={m.isPlaying ? 'Pause' : 'Play'} title={m.isPlaying ? 'Pause' : 'Play'} onClick={() => {
                  send(id, m.isPlaying ? 'pause' : 'play');
                  setEntries((e) => ({ ...e, [id]: { ...m, isPlaying: !m.isPlaying, currentTime: pos, at: performance.now() } }));
                }}>
                  {m.isPlaying ? <Pause size={13} fill="currentColor" strokeWidth={0} /> : <Play size={13} fill="currentColor" strokeWidth={0} />}
                </button>
                <button type="button" aria-label="Next" title={m.hasNext ? 'Next' : 'This page has no next track'} disabled={!m.hasNext} onClick={() => send(id, 'next')}>
                  <SkipForward size={13} fill="currentColor" />
                </button>
              </span>
            </div>
            {!live && (
              <div className="nsb-media-seek">
                <span>{clock(pos)}</span>
                <Slider
                  min={0}
                  max={Math.max(1, Math.floor(m.duration))}
                  step={1}
                  value={Math.floor(pos)}
                  aria-label={`Seek ${title}`}
                  onChange={(e) => setSeeking({ id, value: Number(e.currentTarget.value) })}
                  onPointerUp={commitSeek}
                  onKeyUp={commitSeek}
                />
                <span>{clock(m.duration)}</span>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
};

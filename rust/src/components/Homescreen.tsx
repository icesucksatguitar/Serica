import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import type { Space } from '../types';
import { SafeBoundary } from './SafeBoundary';
import type { SolarStatus } from '../solar/SolarSystem';

// The solar system (three.js and the scene) loads after the new tab has painted.
const SolarBackdrop = lazy(() => import('../solar/SolarBackdrop'));

export interface HomescreenProps {
  spaces: Space[];
  /** The space whose planet the new tab orbits. */
  activeSpaceId?: string;
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
  /** Shields' blocks this week; undefined hides the line (Shields off). */
  blockedThisWeek?: number;
  /** §5.8 show the time in the middle. */
  clock?: boolean;
}

/** The time as the OS formats it (12 or 24 hour), redrawn on each new minute. */
const Clock: React.FC<{ style: React.CSSProperties }> = ({ style }) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(new Date()), 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
    return () => window.clearTimeout(t);
  }, [now]);
  return (
    <time className="home-clock" style={style} dateTime={now.toISOString()}>
      {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
    </time>
  );
};

/** The new tab: an empty canvas in the space's own background, with the
 *  Solaris planet backdrop when WebGL is available. Typing goes to
 *  the address bar and the command bar (Ctrl+L, Ctrl+T, Ctrl+K). */
export const Homescreen: React.FC<HomescreenProps> = ({
  spaces,
  activeSpaceId,
  insetLeft,
  insetRight,
  insetTop,
  insetBottom,
  blockedThisWeek,
  clock,
}) => {
  const [solar, setSolar] = useState<SolarStatus>({ state: 'loading' });
  const spaceMode = solar.state !== 'unsupported';

  // One system per profile: the planets of the spaces beside the active one.
  const systemSpaces = useMemo(() => {
    const profileId = spaces.find((s) => s.id === activeSpaceId)?.profileId;
    return profileId ? spaces.filter((s) => s.profileId === profileId) : spaces;
  }, [spaces, activeSpaceId]);

  const centerStyle = { left: `calc(50% + ${(insetRight - insetLeft) / 2}px)` };

  return (
    <div
      className={`home-root${spaceMode ? ' is-space' : ''}`}
      style={{ top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft }}
    >
      {spaceMode && (
        <SafeBoundary onError={() => setSolar({ state: 'unsupported' })}>
          <Suspense fallback={null}>
            <SolarBackdrop spaces={systemSpaces} activeSpaceId={activeSpaceId} onStatus={setSolar} />
          </Suspense>
        </SafeBoundary>
      )}
      {clock && <Clock style={centerStyle} />}
      {(solar.state === 'ready' || solar.state === 'forming') && (
        <p className="home-planet" aria-live="polite">
          <span className="home-planet-space">{solar.spaceName}</span>
          <span className="home-planet-kind">{solar.state === 'ready' ? solar.label : 'A planet is forming…'}</span>
        </p>
      )}
      {blockedThisWeek !== undefined && (
        <button
          type="button"
          className="home-shields"
          // Centred on the window, not the inset area, so it stays put when the sidebar opens or closes.
          style={centerStyle}
          onClick={() => window.dispatchEvent(new CustomEvent('serica:open-shields'))}
        >
          Serica Shields · {blockedThisWeek.toLocaleString()} {blockedThisWeek === 1 ? 'tracker' : 'trackers'} blocked this week
        </button>
      )}
    </div>
  );
};

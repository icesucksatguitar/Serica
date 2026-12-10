import React, { useEffect, useState } from 'react';

export interface HomescreenProps {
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

/** The new tab: an empty canvas in the space's own background. Typing goes to
 *  the address bar and the command bar (Ctrl+L, Ctrl+T, Ctrl+K). */
export const Homescreen: React.FC<HomescreenProps> = ({ insetLeft, insetRight, insetTop, insetBottom, blockedThisWeek, clock }) => (
  <div className="home-root" style={{ top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft }}>
    {clock && <Clock style={{ left: `calc(50% + ${(insetRight - insetLeft) / 2}px)` }} />}
    {blockedThisWeek !== undefined && (
      <button
        type="button"
        className="home-shields"
        // Centred on the window, not the inset area, so it stays put when the sidebar opens or closes.
        style={{ left: `calc(50% + ${(insetRight - insetLeft) / 2}px)` }}
        onClick={() => window.dispatchEvent(new CustomEvent('serica:open-shields'))}>
        Serica Shields · {blockedThisWeek.toLocaleString()} {blockedThisWeek === 1 ? 'tracker' : 'trackers'} blocked this week
      </button>
    )}
  </div>
);

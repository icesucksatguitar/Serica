import React from 'react';

export interface HomescreenProps {
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
  /** Shields' blocks this week; undefined hides the line (Shields off). */
  blockedThisWeek?: number;
}

/** The new tab: an empty canvas in the space's own background. Typing goes to
 *  the address bar and the command bar (Ctrl+L, Ctrl+T, Ctrl+K). */
export const Homescreen: React.FC<HomescreenProps> = ({ insetLeft, insetRight, insetTop, insetBottom, blockedThisWeek }) => (
  <div className="home-root" style={{ top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft }}>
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

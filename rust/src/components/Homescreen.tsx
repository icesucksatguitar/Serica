import React from 'react';

export interface HomescreenProps {
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
}

/** The new tab: an empty canvas in the space's own background. Typing goes to
 *  the address bar and the command bar (Ctrl+L, Ctrl+T, Ctrl+K). */
export const Homescreen: React.FC<HomescreenProps> = ({ insetLeft, insetRight, insetTop, insetBottom }) => (
  <div className="home-root" style={{ top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft }} />
);

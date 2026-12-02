import React, { useEffect, useState } from 'react';

/** One request per host per session; the backend keeps the icon on disk. */
const cache = new Map<string, Promise<string | null>>();

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function iconFor(host: string): Promise<string | null> {
  let p = cache.get(host);
  if (!p) {
    p = (window.serica?.siteIcon?.(host) ?? Promise.reject())
      .then((url) => url)
      .catch(() => {
        // Not cached and not reachable now: try again next session, not on every render.
        return null;
      });
    cache.set(host, p);
  }
  return p;
}

/** A quiet stand-in: the site's first letter on a disc tinted from its name. */
export const Monogram: React.FC<{ name: string; size: number }> = ({ name, size }) => {
  const letter = (name.trim()[0] ?? '?').toUpperCase();
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="site-monogram">
      <circle cx="16" cy="16" r="16" fill={`hsl(${h} 24% 32%)`} />
      <text x="16" y="21.5" textAnchor="middle" fontSize="16" fontWeight="600" fill="#fff" fontFamily="var(--font-ui)">
        {letter}
      </text>
    </svg>
  );
};

/**
 * A site's icon that stays put: cached on disk by the backend, so a restart
 * or a dropped connection never leaves an empty slot. Until it is known (or
 * if the site has none) the site's monogram shows instead.
 */
export const SiteIcon: React.FC<{ url: string; name: string; size?: number; className?: string; fallbackSrc?: string }> = ({ url, name, size = 18, className, fallbackSrc }) => {
  const host = hostOf(url);
  const [src, setSrc] = useState<string | null>(fallbackSrc ?? null);
  useEffect(() => {
    let alive = true;
    if (!host) return;
    void iconFor(host).then((s) => {
      if (alive && s) setSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [host]);
  if (!src) return <Monogram name={name || host} size={size} />;
  return <img src={src} alt="" width={size} height={size} className={className} draggable={false} onError={() => setSrc(null)} />;
};

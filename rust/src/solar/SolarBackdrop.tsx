import React, { useEffect, useMemo, useRef } from 'react';
import { solarSystem, type SolarStatus } from './SolarSystem';

export interface SolarBackdropProps {
  spaces: { id: string; name: string }[];
  activeSpaceId?: string;
  onStatus: (s: SolarStatus) => void;
}

/** The new tab's solar system. Loaded lazily; the scene itself outlives the tab. */
const SolarBackdrop: React.FC<SolarBackdropProps> = ({ spaces, activeSpaceId, onStatus }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    solarSystem.attach(host, (s) => statusRef.current(s));
    return () => solarSystem.detach(host);
  }, []);

  const key = useMemo(() => spaces.map((s) => `${s.id}\u0000${s.name}`).join('\u0001'), [spaces]);
  useEffect(() => {
    solarSystem.setSpaces(spaces.map((s) => ({ id: s.id, name: s.name })), activeSpaceId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, activeSpaceId]);

  return <div ref={hostRef} className="home-solar" aria-hidden="true" />;
};

export default SolarBackdrop;

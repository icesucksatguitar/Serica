import { useSyncExternalStore } from 'react';

/**
 * Features pinned to the Library's rail (VPN, Shields, Passwords...), in the
 * order they were pinned. Kept on this computer and shared by every window.
 */
const KEY = 'serica_library_rail_v1';
const listeners = new Set<() => void>();
let cache: string[] | null = null;

function read(): string[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    cache = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next: string[]) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full: kept for this session */
  }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    cache = null;
    listeners.forEach((l) => l());
  });
}

export function useRailPins(): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
  );
}

export function pinToRail(id: string): void {
  const now = read();
  if (!now.includes(id)) write([...now, id]);
}

export function unpinFromRail(id: string): void {
  write(read().filter((x) => x !== id));
}

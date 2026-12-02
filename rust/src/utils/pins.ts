import { useSyncExternalStore } from 'react';

/**
 * Pins: pages and downloaded files kept at hand in the Library (sidebar) and
 * in the space menu (top bar). Kept on this computer, in this profile's UI
 * storage, and shared by every window through `storage` events.
 */
export type Pin =
  | { id: string; kind: 'page'; url: string; title: string; favicon?: string | null }
  | { id: string; kind: 'file'; downloadId: string; title: string; url: string };

const KEY = 'serica_pins_v1';
const MAX = 50;
const listeners = new Set<() => void>();
let cache: Pin[] | null = null;

function read(): Pin[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    cache = Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && typeof p.title === 'string' && (p.kind === 'page' || p.kind === 'file')) : [];
  } catch {
    cache = [];
  }
  return cache!;
}

function write(next: Pin[]) {
  cache = next.slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage full: the pins still hold for this session */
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

const pageId = (url: string) => `page:${url}`;
const fileId = (downloadId: string) => `file:${downloadId}`;

export function usePins(): Pin[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
  );
}

export const isPagePinned = (pins: Pin[], url: string) => pins.some((p) => p.id === pageId(url));
export const isFilePinned = (pins: Pin[], downloadId: string) => pins.some((p) => p.id === fileId(downloadId));

/** Pins a page (newest first), or unpins it if it is pinned. */
export function togglePagePin(page: { url: string; title?: string; favicon?: string | null }): void {
  const id = pageId(page.url);
  const pins = read();
  if (pins.some((p) => p.id === id)) return write(pins.filter((p) => p.id !== id));
  let title = page.title?.trim() || '';
  if (!title) {
    try {
      title = new URL(page.url).hostname.replace(/^www\./, '');
    } catch {
      title = page.url;
    }
  }
  write([{ id, kind: 'page', url: page.url, title, favicon: page.favicon ?? null }, ...pins]);
}

/** Pins a downloaded file, or unpins it if it is pinned. */
export function toggleFilePin(file: { id: string; filename: string; url: string }): void {
  const id = fileId(file.id);
  const pins = read();
  if (pins.some((p) => p.id === id)) return write(pins.filter((p) => p.id !== id));
  write([{ id, kind: 'file', downloadId: file.id, title: file.filename, url: file.url }, ...pins]);
}

export function unpin(id: string): void {
  write(read().filter((p) => p.id !== id));
}

export const isPinnableUrl = (url: string | undefined): url is string => !!url && /^https?:\/\//i.test(url);

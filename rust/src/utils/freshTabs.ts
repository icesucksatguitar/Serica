/**
 * Which tabs were just opened. Only those play the "grow in" entrance: a tab
 * row that merely re-mounts (the sidebar sliding back in, a space switch, a
 * tab moving between sections) must not replay it, or the whole list
 * flickers in again and the browser feels like it is reloading.
 */
const firstSeen = new Map<string, number>();
let seeded = false;
const FRESH_MS = 450;

/** Records every tab that exists now. The first call marks them all as old. */
export function noteTabs(ids: readonly string[]): void {
  const now = seeded ? performance.now() : -1;
  for (const id of ids) if (!firstSeen.has(id)) firstSeen.set(id, now);
  seeded = true;
}

/** True for a tab opened in the last moment. */
export function isFreshTab(id: string | undefined): boolean {
  if (!id) return false;
  const t = firstSeen.get(id);
  return t !== undefined && t >= 0 && performance.now() - t < FRESH_MS;
}

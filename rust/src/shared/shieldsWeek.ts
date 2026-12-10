/** Local `YYYY-MM-DD`, the key Rust's Shields uses for its per-day counts. */
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Blocks over the last 7 local days, today included. */
export function blockedThisWeek(byDay: Record<string, number> | undefined, now = new Date()): number {
  let n = 0;
  for (let i = 0; i < 7; i++) {
    n += byDay?.[dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i))] ?? 0;
  }
  return n;
}

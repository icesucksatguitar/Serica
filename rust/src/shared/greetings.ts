// Homescreen greetings (prompts/greetings.md). Each is either for any time
// of day or for one part of it; a greeting is picked from the ones that fit
// the hour, and stays the same for the rest of that part of the day.

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

const ANY_TIME = [
  "What's percolating",
  "What's marinating",
  "What's fermenting",
  "What's simmering",
  "What's germinating",
  "What's crystallizing",
  "What's coalescing",
  "What's hatching",
  "What's whirring",
  "What's unfurling",
];

const BY_PART: Record<DayPart, string[]> = {
  morning: ['Early bird tinkering', 'Early bird foraging', 'Early bird scheming'],
  afternoon: ['Afternoon noodling', 'Afternoon puttering', 'Afternoon meandering'],
  evening: ['Evening ruminating', 'Evening lollygagging', 'Evening mulling'],
  night: ['Late night spelunking', 'Late night conjuring', 'Late night rabbit-holing'],
};

/** 5:00-11:59 morning, 12:00-16:59 afternoon, 17:00-20:59 evening, otherwise night. */
export function dayPart(d: Date = new Date()): DayPart {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

/** The greetings that fit this hour: its part of the day's and the any-time ones. */
export function greetingsFor(d: Date = new Date()): string[] {
  return [...BY_PART[dayPart(d)], ...ANY_TIME];
}

/**
 * One greeting for the hour, the same one all through this part of the day
 * (so new tabs agree with each other), a different one tomorrow.
 */
export function greeting(name: string, d: Date = new Date()): string {
  const list = greetingsFor(d);
  const part = dayPart(d);
  // Night after midnight belongs to the evening before it.
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (part === 'night' && d.getHours() < 5 ? 1 : 0));
  const seed = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}-${part}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const line = list[(h >>> 0) % list.length];
  const n = name.trim().split(/\s+/)[0] ?? '';
  return n ? `${line}, ${n}?` : `${line}?`;
}

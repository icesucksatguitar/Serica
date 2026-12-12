// What the new tab's search offers for what is typed: at most one search, one
// site and one open tab, the one Enter takes first.
import { SEARCH_ENGINES, type SearchEngineId } from '../shared/settings';
import type { HistoryEntry, TabState } from '../types';
import { POPULAR_SITES, rankUrlSuggestions, resolveAddressInput } from './urlAutocomplete';

export interface HomeSuggestion {
  kind: 'search' | 'site' | 'tab';
  text: string;
  hint: string;
  /** The address to open, or the tab's id. */
  target: string;
}

interface HomeSearchInput {
  query: string;
  engine: SearchEngineId;
  /** Off (Settings): only what was typed, nothing from history, known sites or tabs. */
  suggest: boolean;
  history?: HistoryEntry[];
  tabs?: readonly TabState[];
  activeTabId?: string;
}

const isSearch = (url: string, q: string, engine: SearchEngineId) => url === `${SEARCH_ENGINES[engine].prefix}${encodeURIComponent(q)}`;
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

export function homeSuggestions({ query, engine, suggest, history = [], tabs = [], activeTabId }: HomeSearchInput): HomeSuggestion[] {
  const q = query.trim();
  if (!q) return [];
  const typed = resolveAddressInput(q, engine);
  const typedSite = !isSearch(typed, q, engine);
  const known = suggest && !typedSite ? rankUrlSuggestions({ query: q, history, limit: 1 }).suggestions[0] : undefined;
  const site = typedSite ? typed : known?.url;
  const search: HomeSuggestion = { kind: 'search', text: `Search for “${q}”`, hint: 'Search', target: `${SEARCH_ENGINES[engine].prefix}${encodeURIComponent(q)}` };
  const rows = site ? [search, { kind: 'site' as const, text: bare(site), hint: 'Go to site', target: site }] : [search];
  if (typedSite) rows.reverse();
  const needle = q.toLowerCase();
  const tab = suggest ? tabs.find((t) => t.id !== activeTabId && /^https?:/i.test(t.url) && `${t.title} ${bare(t.url)}`.toLowerCase().includes(needle)) : undefined;
  if (tab) rows.push({ kind: 'tab', text: tab.title || bare(tab.url), hint: 'Open tab', target: tab.id });
  return rows.map((r, i) => (i ? r : { ...r, hint: '↵' }));
}

/** The site to pin for what is typed (an address, or the best known match), or null. */
export function siteToPin(input: Omit<HomeSearchInput, 'tabs' | 'activeTabId'>): { url: string; title: string } | null {
  const site = homeSuggestions(input).find((s) => s.kind === 'site');
  if (!site || !/^https?:\/\//i.test(site.target)) return null;
  const host = bare(site.target).split('/')[0];
  return { url: site.target, title: POPULAR_SITES.find((p) => p.domain === host)?.title ?? host };
}

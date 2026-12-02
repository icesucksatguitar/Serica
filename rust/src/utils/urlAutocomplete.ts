import { SEARCH_ENGINES, type SearchEngineId } from '../shared/settings';
import type { HistoryEntry, TabState } from '../types';

export interface AutocompleteSuggestion {
  id: string;
  url: string;
  domain: string;
  title: string;
  subtitle: string;
  kind: 'history' | 'tab' | 'site';
  favicon?: string;
  score: number;
}

export const POPULAR_SITES: ReadonlyArray<{ readonly domain: string; readonly title: string }> = [
  { domain: 'youtube.com', title: 'YouTube' },
  { domain: 'music.youtube.com', title: 'YouTube Music' },
  { domain: 'google.com', title: 'Google' },
  { domain: 'perplexity.ai', title: 'Perplexity' },
  { domain: 'kagi.com', title: 'Kagi Search' },
  { domain: 'claude.ai', title: 'Claude' },
  { domain: 'chatgpt.com', title: 'ChatGPT' },
  { domain: 'gemini.google.com', title: 'Gemini' },
  { domain: 'github.com', title: 'GitHub' },
  { domain: 'gitlab.com', title: 'GitLab' },
  { domain: 'stackoverflow.com', title: 'Stack Overflow' },
  { domain: 'developer.mozilla.org', title: 'MDN Web Docs' },
  { domain: 'reddit.com', title: 'Reddit' },
  { domain: 'news.ycombinator.com', title: 'Hacker News' },
  { domain: 'x.com', title: 'X' },
  { domain: 'twitter.com', title: 'Twitter' },
  { domain: 'wikipedia.org', title: 'Wikipedia' },
  { domain: 'gmail.com', title: 'Gmail' },
  { domain: 'mail.google.com', title: 'Gmail' },
  { domain: 'docs.google.com', title: 'Google Docs' },
  { domain: 'drive.google.com', title: 'Google Drive' },
  { domain: 'calendar.google.com', title: 'Google Calendar' },
  { domain: 'meet.google.com', title: 'Google Meet' },
  { domain: 'maps.google.com', title: 'Google Maps' },
  { domain: 'notion.so', title: 'Notion' },
  { domain: 'figma.com', title: 'Figma' },
  { domain: 'linear.app', title: 'Linear' },
  { domain: 'vercel.com', title: 'Vercel' },
  { domain: 'netlify.com', title: 'Netlify' },
  { domain: 'cloudflare.com', title: 'Cloudflare' },
  { domain: 'supabase.com', title: 'Supabase' },
  { domain: 'stripe.com', title: 'Stripe' },
  { domain: 'openai.com', title: 'OpenAI' },
  { domain: 'anthropic.com', title: 'Anthropic' },
  { domain: 'huggingface.co', title: 'Hugging Face' },
  { domain: 'kaggle.com', title: 'Kaggle' },
  { domain: 'arxiv.org', title: 'arXiv' },
  { domain: 'scholar.google.com', title: 'Google Scholar' },
  { domain: 'npmjs.com', title: 'npm' },
  { domain: 'crates.io', title: 'crates.io' },
  { domain: 'pypi.org', title: 'PyPI' },
  { domain: 'react.dev', title: 'React' },
  { domain: 'typescriptlang.org', title: 'TypeScript' },
  { domain: 'rust-lang.org', title: 'Rust' },
  { domain: 'tailwindcss.com', title: 'Tailwind CSS' },
  { domain: 'spotify.com', title: 'Spotify' },
  { domain: 'twitch.tv', title: 'Twitch' },
  { domain: 'netflix.com', title: 'Netflix' },
  { domain: 'primevideo.com', title: 'Prime Video' },
  { domain: 'crunchyroll.com', title: 'Crunchyroll' },
  { domain: 'discord.com', title: 'Discord' },
  { domain: 'slack.com', title: 'Slack' },
  { domain: 'telegram.org', title: 'Telegram' },
  { domain: 'whatsapp.com', title: 'WhatsApp' },
  { domain: 'zoom.us', title: 'Zoom' },
  { domain: 'linkedin.com', title: 'LinkedIn' },
  { domain: 'instagram.com', title: 'Instagram' },
  { domain: 'pinterest.com', title: 'Pinterest' },
  { domain: 'amazon.com', title: 'Amazon' },
  { domain: 'amazon.in', title: 'Amazon India' },
  { domain: 'flipkart.com', title: 'Flipkart' },
  { domain: 'hotstar.com', title: 'JioHotstar' },
  { domain: 'imdb.com', title: 'IMDb' },
  { domain: 'letterboxd.com', title: 'Letterboxd' },
  { domain: 'medium.com', title: 'Medium' },
  { domain: 'substack.com', title: 'Substack' },
  { domain: 'quora.com', title: 'Quora' },
  { domain: 'coursera.org', title: 'Coursera' },
  { domain: 'udemy.com', title: 'Udemy' },
  { domain: 'canva.com', title: 'Canva' },
  { domain: 'excalidraw.com', title: 'Excalidraw' },
  { domain: 'codepen.io', title: 'CodePen' },
  { domain: 'dribbble.com', title: 'Dribbble' },
  { domain: 'dropbox.com', title: 'Dropbox' },
  { domain: 'icloud.com', title: 'iCloud' },
  { domain: 'proton.me', title: 'Proton' },
  { domain: 'duckduckgo.com', title: 'DuckDuckGo' },
  { domain: 'search.brave.com', title: 'Brave Search' },
  { domain: 'startpage.com', title: 'Startpage' },
  { domain: 'ecosia.org', title: 'Ecosia' },
  { domain: 'microsoft.com', title: 'Microsoft' },
  { domain: 'apple.com', title: 'Apple' },
  { domain: 'pw.live', title: 'Physics Wallah' },
];

export const SITE_SHORTCUTS: Readonly<Record<string, { readonly domain: string; readonly title: string }>> = {
  yt: { domain: 'youtube.com', title: 'YouTube' },
  ym: { domain: 'music.youtube.com', title: 'YouTube Music' },
  gh: { domain: 'github.com', title: 'GitHub' },
  gl: { domain: 'gitlab.com', title: 'GitLab' },
  rd: { domain: 'reddit.com', title: 'Reddit' },
  hn: { domain: 'news.ycombinator.com', title: 'Hacker News' },
  tw: { domain: 'twitter.com', title: 'Twitter' },
  fb: { domain: 'facebook.com', title: 'Facebook' },
  ig: { domain: 'instagram.com', title: 'Instagram' },
  sp: { domain: 'spotify.com', title: 'Spotify' },
  nf: { domain: 'netflix.com', title: 'Netflix' },
  gpt: { domain: 'chatgpt.com', title: 'ChatGPT' },
  cl: { domain: 'claude.ai', title: 'Claude' },
  pp: { domain: 'perplexity.ai', title: 'Perplexity' },
  kg: { domain: 'kagi.com', title: 'Kagi Search' },
  gm: { domain: 'gmail.com', title: 'Gmail' },
  gd: { domain: 'drive.google.com', title: 'Google Drive' },
  gdoc: { domain: 'docs.google.com', title: 'Google Docs' },
  so: { domain: 'stackoverflow.com', title: 'Stack Overflow' },
  mdn: { domain: 'developer.mozilla.org', title: 'MDN Web Docs' },
  wk: { domain: 'wikipedia.org', title: 'Wikipedia' },
  li: { domain: 'linkedin.com', title: 'LinkedIn' },
};

function stripUrlPrefix(raw: string): string {
  return raw.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
}

function domainOfUrl(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return stripUrlPrefix(raw).split(/[/?#]/)[0] || raw.toLowerCase();
  }
}

export function computeGhostSuffix(rawQuery: string, target: string | null): string {
  if (!rawQuery || !target) return '';
  const trimmed = rawQuery.trimStart();
  if (!trimmed || trimmed.startsWith('>') || /\s/.test(trimmed)) return '';
  const qNorm = stripUrlPrefix(trimmed).replace(/[-_\\]+$/, '');
  if (!qNorm) return '';
  const tNorm = stripUrlPrefix(target);
  if (tNorm.startsWith(qNorm)) {
    const rest = tNorm.slice(qNorm.length);
    return rest === '/' ? '' : rest.replace(/\/$/, '');
  }
  return '';
}

export interface RankAutocompleteInput {
  query: string;
  history?: HistoryEntry[];
  tabs?: TabState[];
  limit?: number;
}

export interface RankAutocompleteResult {
  suggestions: AutocompleteSuggestion[];
  topDomain: string | null;
  topCompletionUrl: string | null;
  ghostSuffix: string;
}

export function rankUrlSuggestions({ query, history = [], tabs = [], limit = 6 }: RankAutocompleteInput): RankAutocompleteResult {
  const cleanRaw = query.trim();
  const cleanQ = cleanRaw.toLowerCase().replace(/[-_\\]+$/, '');
  if (!cleanQ || cleanQ.startsWith('>')) {
    return { suggestions: [], topDomain: null, topCompletionUrl: null, ghostSuffix: '' };
  }
  const qNorm = stripUrlPrefix(cleanQ);
  const byKey = new Map<string, AutocompleteSuggestion>();

  const upsert = (key: string, candidate: AutocompleteSuggestion) => {
    const existing = byKey.get(key);
    if (!existing || candidate.score > existing.score) {
      byKey.set(key, candidate);
    }
  };

  // 1) Shortcut alias (e.g. "yt", "gh", "cl", "gpt")
  const shortcut = !/\s/.test(qNorm) ? SITE_SHORTCUTS[qNorm] : undefined;
  if (shortcut) {
    upsert(shortcut.domain, {
      id: `shortcut-${shortcut.domain}`,
      url: `https://${shortcut.domain}`,
      domain: shortcut.domain,
      title: shortcut.title,
      subtitle: `https://${shortcut.domain}`,
      kind: 'site',
      score: 140,
    });
  }

  // 2) Visited browser history entries
  for (const h of history) {
    if (!h?.url || !/^https?:\/\//i.test(h.url)) continue;
    const hNorm = stripUrlPrefix(h.url).replace(/\/$/, '');
    const domain = domainOfUrl(h.url);
    const titleLower = (h.title || '').toLowerCase();
    let score = 0;
    if (hNorm.startsWith(qNorm)) score = 135;
    else if (domain.startsWith(qNorm)) score = 128;
    else if (hNorm.includes(qNorm) || titleLower.includes(cleanQ)) score = 88;
    if (score <= 0) continue;
    const visits = Math.min(20, (h.visitCount ?? 1) * 2);
    const displayUrl = hNorm === domain ? `https://${domain}` : h.url;
    upsert(hNorm, {
      id: `hist-${h.id ?? hNorm}`,
      url: displayUrl,
      domain,
      title: h.title?.trim() || domain,
      subtitle: hNorm,
      kind: 'history',
      score: score + visits,
    });
  }

  // 3) Open tabs
  for (const t of tabs) {
    if (!t?.url || !/^https?:\/\//i.test(t.url)) continue;
    const tNorm = stripUrlPrefix(t.url).replace(/\/$/, '');
    const domain = domainOfUrl(t.url);
    const titleLower = (t.title || '').toLowerCase();
    let score = 0;
    if (domain.startsWith(qNorm)) score = 120;
    else if (tNorm.startsWith(qNorm)) score = 116;
    else if (tNorm.includes(qNorm) || titleLower.includes(cleanQ)) score = 80;
    if (score <= 0) continue;
    upsert(tNorm, {
      id: `tab-${t.id}`,
      url: t.url,
      domain,
      title: t.title?.trim() || domain,
      subtitle: tNorm,
      kind: 'tab',
      favicon: t.favicon,
      score,
    });
  }

  // 4) Popular curated domains
  if (!/\s/.test(qNorm)) {
    for (const site of POPULAR_SITES) {
      const hostStem = site.domain.split('.')[0];
      const titleLower = site.title.toLowerCase();
      let score = 0;
      if (site.domain.startsWith(qNorm) || hostStem.startsWith(qNorm)) score = 104;
      else if (titleLower.startsWith(qNorm)) score = 92;
      else if (site.domain.includes(qNorm) || titleLower.includes(cleanQ)) score = 64;
      if (score <= 0) continue;
      upsert(site.domain, {
        id: `site-${site.domain}`,
        url: `https://${site.domain}`,
        domain: site.domain,
        title: site.title,
        subtitle: `https://${site.domain}`,
        kind: 'site',
        score,
      });
    }
  }

  const suggestions = [...byKey.values()]
    .sort((a, b) => b.score - a.score || a.subtitle.length - b.subtitle.length)
    .slice(0, limit);

  // Pick best prefix-compatible URL/domain for inline ghost completion.
  let topCompletionUrl: string | null = null;
  let topDomain: string | null = null;
  if (!/\s/.test(cleanRaw) && !cleanRaw.startsWith('>')) {
    const inlineMatch =
      suggestions.find((s) => stripUrlPrefix(s.url).startsWith(qNorm)) ??
      (shortcut ? suggestions[0] : undefined);
    if (inlineMatch) {
      topCompletionUrl = stripUrlPrefix(inlineMatch.url).replace(/\/$/, '');
      topDomain = inlineMatch.domain;
    }
  }

  const ghostSuffix = computeGhostSuffix(cleanRaw, topCompletionUrl);
  return { suggestions, topDomain, topCompletionUrl, ghostSuffix };
}

export function resolveAddressInput(raw: string, engine: SearchEngineId, autocompleteTarget?: string | null): string {
  const t = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^(about|serica|neutrino):/i.test(t)) return t;
  if (autocompleteTarget && !/\s/.test(t) && /^https?:\/\//i.test(autocompleteTarget)) {
    return autocompleteTarget;
  }
  if (!/\s/.test(t) && (/^[^/]+\.[a-z]{2,}(?::\d+)?(\/.*)?$/i.test(t) || /^localhost(:\d+)?(\/.*)?$/i.test(t))) {
    return `https://${t}`;
  }
  const safeEngine = Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, engine) ? engine : 'google';
  return `${SEARCH_ENGINES[safeEngine].prefix}${encodeURIComponent(t)}`;
}

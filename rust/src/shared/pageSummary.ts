/** Settings › AI: who gets the page, and when (§4.5). */
export const PREFERRED_AIS = ['claude', 'chatgpt', 'gemini', 'deepseek', 'perplexity', 'custom', 'ollama'] as const;
export type PreferredAi = (typeof PREFERRED_AIS)[number];
export type PageSummaryMode = 'off' | 'click' | 'auto';

// shortcut: a host list plus the page's password field (checked after reading), not a full classifier; extend the list when users report misses.
const BANK_HOSTS = [
  'paypal.com', 'venmo.com', 'stripe.com', 'wise.com', 'revolut.com', 'chase.com', 'wellsfargo.com', 'citi.com',
  'capitalone.com', 'americanexpress.com', 'discover.com', 'usaa.com', 'schwab.com', 'fidelity.com', 'vanguard.com',
  'etrade.com', 'robinhood.com', 'coinbase.com', 'binance.com', 'kraken.com', 'hsbc.com', 'barclays.co.uk',
  'natwest.com', 'lloydsbank.com', 'santander.com', 'monzo.com', 'n26.com', 'paytm.com', 'phonepe.com',
  'onlinesbi.sbi', 'sbi.co.in', 'axisbank.com', 'kotak.com', 'zerodha.com', 'groww.in',
];

export function isBankingHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  // A label that is or ends in "bank" (icicibank, my-bank), or netbanking; not "banksy".
  return h.split('.').some((l) => /bank$|^(net)?banking$|^bank-/.test(l)) || BANK_HOSTS.some((b) => h === b || h.endsWith(`.${b}`));
}

/** Pages an automatic summary may read: web pages that are not private and not a bank's. */
export function autoSummaryAllowed(url: string, isPrivate: boolean): boolean {
  if (isPrivate) return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !isBankingHost(u.hostname);
  } catch {
    return false;
  }
}

export const summaryPrompt = (p: { title: string; url: string; text: string; truncated: boolean; selection?: boolean }) =>
  `Summarize this ${p.selection ? 'selection from the page' : 'page'}: "${p.title}" (${p.url})${p.truncated ? ', cut short to fit' : ''}\n\n${p.text}`;

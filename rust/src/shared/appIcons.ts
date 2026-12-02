/** Site favicon lookup used by tool/app drawers. */
export function appIcon(domain: string): string {
  return domain.includes('/')
    ? `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(domain)}&sz=64`
    : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

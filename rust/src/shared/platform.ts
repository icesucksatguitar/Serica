// The one interface runs on Windows (WebView2) and the Mac (WebKit); the few
// places that differ ask here.
export const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);

const MAC_KEYS: Record<string, string> = { Left: '←', Right: '→', Up: '↑', Down: '↓' };

/**
 * Windows wording to Mac wording: `Ctrl+Shift+T` to `⇧⌘T`, "this PC" to
 * "this Mac". The Mac build runs every source string through this (see
 * vite.config.ts), so the interface is written once, for Windows.
 */
export function macText(text: string): string {
  return text
    .replace(/\bAlt\+Left\b/g, '⌘[')
    .replace(/\bAlt\+Right\b/g, '⌘]')
    .replace(/\bAlt\+Home\b/g, '⇧⌘H')
    .replace(/\bCtrl\+Y\b/g, '⇧⌘Z')
    .replace(
      /\b((?:(?:Ctrl|Alt|Shift)[+ ])*(?:Ctrl|Alt)[+ ](?:(?:Ctrl|Alt|Shift)[+ ])*)(Tab|Page(?:Up|Down)|Left|Right|Up|Down|Enter|Esc|Space|[A-Z0-9,=[\]/-](?![a-z]))/g,
      (_, mods: string, key: string) => {
        // Control stays Control where macOS itself uses it: ⌃Tab.
        const control = /^(Tab|Page)/.test(key);
        return (
          (mods.includes('Ctrl') && control ? '⌃' : '') +
          (mods.includes('Alt') ? '⌥' : '') +
          (mods.includes('Shift') ? '⇧' : '') +
          (mods.includes('Ctrl') && !control ? '⌘' : '') +
          (MAC_KEYS[key] ?? key)
        );
      }
    )
    .replace(/this PC\b/g, 'this Mac')
    .replace(/Open with in Windows/g, 'Open With in Finder')
    .replace(/Windows accent colour/g, 'macOS accent colour')
    .replace(/Microsoft WebView2/g, 'Apple WebKit');
}

/** A stored shortcut (`Ctrl+Shift+T`) as this system writes it. */
export const comboLabel = (combo: string): string => (IS_MAC ? macText(combo) : combo);

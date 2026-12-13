import { IS_MAC } from './platform';

export interface ShortcutDef {
  id: string;
  label: string;
  defaultCombo: string;
  altCombo?: string;
}

export const SHORTCUT_DEFS: readonly ShortcutDef[] = Object.freeze([
  { id: 'new-tab', label: 'New tab', defaultCombo: 'Ctrl+T' },
  { id: 'command-bar', label: 'Focus address / command bar', defaultCombo: 'Ctrl+L', altCombo: 'Ctrl+K' },
  { id: 'close-tab', label: 'Close current tab', defaultCombo: 'Ctrl+W' },
  { id: 'reopen-closed', label: 'Reopen last closed tab', defaultCombo: 'Ctrl+Shift+T' },
  { id: 'new-private-tab', label: 'New private tab', defaultCombo: 'Ctrl+Shift+N' },
  { id: 'toggle-sidebar', label: 'Toggle sidebar', defaultCombo: 'Ctrl+E', altCombo: 'Ctrl+S' },
  { id: 'cycle-topbar', label: 'Cycle top bar (Full / Slim / Hidden)', defaultCombo: 'Ctrl+Shift+B' },
  { id: 'open-settings', label: 'Open settings', defaultCombo: 'Ctrl+,' },
  { id: 'history', label: 'Open history', defaultCombo: 'Ctrl+H' },
  { id: 'downloads', label: 'Open downloads', defaultCombo: 'Ctrl+J' },
  { id: 'ai-assistant', label: 'Toggle AI assistant', defaultCombo: 'Ctrl+Shift+A' },
  { id: 'summarize-page', label: 'Summarize page with AI', defaultCombo: 'Ctrl+Shift+S' },
  { id: 'find', label: 'Find in page', defaultCombo: 'Ctrl+F' },
  { id: 'reload', label: 'Reload page', defaultCombo: 'Ctrl+R' },
  { id: 'open-file', label: 'Open local file', defaultCombo: 'Ctrl+O' },
  { id: 'next-tab', label: 'Next tab', defaultCombo: 'Ctrl+Tab' },
  { id: 'prev-tab', label: 'Previous tab', defaultCombo: 'Ctrl+Shift+Tab' },
  { id: 'zoom-in', label: 'Zoom in', defaultCombo: 'Ctrl+=' },
  { id: 'zoom-out', label: 'Zoom out', defaultCombo: 'Ctrl+-' },
  { id: 'zoom-reset', label: 'Reset zoom', defaultCombo: 'Ctrl+0' },
]);

const KEY_ALIASES: Readonly<Record<string, string>> = {
  ' ': 'Space',
  escape: 'Esc',
  arrowleft: 'Left',
  arrowright: 'Right',
  arrowup: 'Up',
  arrowdown: 'Down',
  '+': '=',
};

export function normalizeCombo(combo: string): string {
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = '';

  for (const p of parts) {
    const low = p.toLowerCase();
    if (low === 'ctrl' || low === 'cmd' || low === 'meta' || low === 'mod') ctrl = true;
    else if (low === 'alt' || low === 'option') alt = true;
    else if (low === 'shift') shift = true;
    else {
      const mapped = KEY_ALIASES[low];
      key = mapped ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1).toLowerCase());
    }
  }
  if (!key) return '';
  return [...(ctrl ? ['Ctrl'] : []), ...(alt ? ['Alt'] : []), ...(shift ? ['Shift'] : []), key].join('+');
}

/** On the Mac, Command is the stored `Ctrl`; Control belongs to text editing (⌃A, ⌃K…) except with Tab and Page Up/Down. */
export function formatKeyEventCombo(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, mac = IS_MAC): string | null {
  const raw = e.key;
  if (!raw || ['Control', 'Meta', 'Alt', 'Shift'].includes(raw)) return null;
  if (mac && e.ctrlKey && !e.metaKey && !/^(Tab|Page)/.test(raw)) return null;
  if (!e.ctrlKey && !e.metaKey && !e.altKey) return null;
  const low = raw.toLowerCase();
  const key = KEY_ALIASES[low] ?? (raw.length === 1 ? raw.toUpperCase() : raw[0].toUpperCase() + raw.slice(1).toLowerCase());
  return [
    ...(e.ctrlKey || e.metaKey ? ['Ctrl'] : []),
    ...(e.altKey ? ['Alt'] : []),
    ...(e.shiftKey ? ['Shift'] : []),
    key,
  ].join('+');
}

export function effectiveShortcut(id: string, custom?: Record<string, string>): string {
  const override = custom?.[id];
  if (override) {
    const norm = normalizeCombo(override);
    if (norm) return norm;
  }
  return SHORTCUT_DEFS.find((d) => d.id === id)?.defaultCombo ?? '';
}

export function findShortcutConflict(
  combo: string,
  targetId: string,
  custom?: Record<string, string>
): ShortcutDef | null {
  const norm = normalizeCombo(combo);
  if (!norm) return null;
  for (const def of SHORTCUT_DEFS) {
    if (def.id === targetId) continue;
    const eff = effectiveShortcut(def.id, custom);
    if (eff === norm || (def.altCombo && !custom?.[def.id] && normalizeCombo(def.altCombo) === norm)) {
      return def;
    }
  }
  return null;
}

export function matchesShortcut(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  actionId: string,
  custom?: Record<string, string>
): boolean {
  const pressed = formatKeyEventCombo(e);
  if (!pressed) return false;
  const eff = effectiveShortcut(actionId, custom);
  if (pressed === eff) return true;
  if (!custom?.[actionId]) {
    const def = SHORTCUT_DEFS.find((d) => d.id === actionId);
    if (def?.altCombo && pressed === normalizeCombo(def.altCombo)) return true;
  }
  return false;
}

import React, { useState, useEffect, useRef } from 'react';
import { TabState, Space } from '../types';
import { SEARCH_ENGINES, SearchEngineId, buildSearchUrl } from '../shared/settings';

interface CommandBarProps {
  isOpen: boolean;
  tabs: TabState[];
  spaces: Space[];
  onClose: () => void;
  onNavigate: (url: string) => void;
  /** Opened from the address (Ctrl+L, or the current tab): the page's address, selected. */
  initialQuery?: string;
  onSelectTab: (id: string) => void;
  onCreateTab: (url?: string) => void;
  onToggleShields: () => void;
  onSelectSpace: (spaceId: string) => void;
  onToggleTheme?: () => void;
  onOpenMcp?: () => void;
  onOpenTheme?: () => void;
  onOpenShields?: () => void;
  searchEngine?: SearchEngineId;
  onOpenSettings?: () => void;
  onOpenHistory?: () => void;
  onOpenVpn?: () => void;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onReload?: () => void;
  onCloseActiveTab?: () => void;
  onReopenClosedTab?: () => void;
  onOpenFind?: () => void;
  /** Opens the archive list of the Active_Profile (R16.7). */
  onOpenArchive?: () => void;
}

// Top global and productivity web domains for instant autocompletion
const POPULAR_DOMAINS: string[] = [
  'youtube.com',
  'google.com',
  'github.com',
  'reddit.com',
  'twitter.com',
  'x.com',
  'wikipedia.org',
  'amazon.com',
  'netflix.com',
  'chatgpt.com',
  'claude.ai',
  'instagram.com',
  'facebook.com',
  'linkedin.com',
  'spotify.com',
  'twitch.tv',
  'discord.com',
  'stackoverflow.com',
  'pinterest.com',
  'yahoo.com',
  'microsoft.com',
  'apple.com',
  'duckduckgo.com',
  'notion.so',
  'figma.com',
  'pw.live',
  'gmail.com',
  'maps.google.com',
  'gemini.google.com',
  'openai.com',
  'medium.com',
  'substack.com',
  'quora.com',
  'ebay.com',
  'imdb.com',
  'whatsapp.com',
  'telegram.org',
  'coursera.org',
  'udemy.com',
];

// Common short prefixes & abbreviations
const SHORTCUT_MAP: Record<string, string> = {
  yt: 'youtube.com',
  gh: 'github.com',
  rd: 'reddit.com',
  tw: 'twitter.com',
  fb: 'facebook.com',
  ig: 'instagram.com',
  sp: 'spotify.com',
  nf: 'netflix.com',
  gpt: 'chatgpt.com',
  gm: 'gmail.com',
};

export const CommandBar: React.FC<CommandBarProps> = ({
  isOpen,
  tabs,
  spaces,
  onClose,
  onNavigate,
  initialQuery,
  onSelectTab,
  onCreateTab,
  onToggleShields,
  onSelectSpace,
  onToggleTheme,
  onOpenMcp,
  onOpenTheme,
  onOpenShields,
  searchEngine = 'google',
  onOpenSettings,
  onOpenHistory,
  onOpenVpn,
  onGoBack,
  onGoForward,
  onReload,
  onCloseActiveTab,
  onReopenClosedTab,
  onOpenFind,
  onOpenArchive,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Normalize query for fuzzy and trailing character tolerance (e.g. "you-" -> "you")
  const cleanQ = query.trim().toLowerCase().replace(/[-_/\\]+$/, '');

  // Find best domain autocomplete suggestion
  const matchedDomain = (() => {
    if (!cleanQ || cleanQ.startsWith('>') || cleanQ.includes(' ')) return null;

    // Direct shortcut check
    if (SHORTCUT_MAP[cleanQ]) return SHORTCUT_MAP[cleanQ];

    // Check open tabs domains first
    for (const t of tabs) {
      if (t.url) {
        try {
          const h = new URL(t.url).hostname.replace(/^www\./, '').toLowerCase();
          if (h.startsWith(cleanQ) || h.split('.')[0].startsWith(cleanQ)) {
            return h;
          }
        } catch { }
      }
    }

    // Match popular domains
    for (const d of POPULAR_DOMAINS) {
      const nameWithoutTld = d.split('.')[0];
      if (d.startsWith(cleanQ) || nameWithoutTld.startsWith(cleanQ)) {
        return d;
      }
    }

    return null;
  })();

  // Compute ghost autocomplete suffix (e.g., query="you" matchedDomain="youtube.com" -> suffix="tube.com")
  const ghostSuffix = (() => {
    if (!matchedDomain || !cleanQ) return '';
    const norm = cleanQ.replace(/^https?:\/\//, '').replace(/^www\./, '');
    if (matchedDomain.startsWith(norm)) {
      return matchedDomain.slice(norm.length);
    }
    return '';
  })();

  useEffect(() => {
    if (isOpen) {
      setQuery(initialQuery ?? '');
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
        if (initialQuery) inputRef.current?.select();
      }, 30);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Filter open tabs
  const matchingTabs = tabs.filter(
    (t) =>
      (t.title && t.title.toLowerCase().includes(query.toLowerCase())) ||
      (t.url && t.url.toLowerCase().includes(query.toLowerCase()))
  );

  // Command items prefixed with ">"
  const allCommands: Array<{ id: string; title: string; hint: string; action: () => void }> = [
    {
      id: 'cmd-private-tab',
      title: '> New Private Tab',
      hint: 'Ctrl+Shift+N',
      action: () => {
        void window.serica?.createPrivateTab?.();
        onClose();
      },
    },
    {
      id: 'cmd-back',
      title: '> Go Back',
      hint: 'Alt+Left',
      action: () => {
        onGoBack?.();
        onClose();
      },
    },
    {
      id: 'cmd-forward',
      title: '> Go Forward',
      hint: 'Alt+Right',
      action: () => {
        onGoForward?.();
        onClose();
      },
    },
    {
      id: 'cmd-reload',
      title: '> Reload Current Page',
      hint: 'Ctrl+R',
      action: () => {
        onReload?.();
        onClose();
      },
    },
    {
      id: 'cmd-find',
      title: '> Find in Page',
      hint: 'Ctrl+F',
      action: () => {
        onOpenFind?.();
        onClose();
      },
    },
    {
      id: 'cmd-close-tab',
      title: '> Close Current Tab',
      hint: 'Ctrl+W',
      action: () => {
        onCloseActiveTab?.();
        onClose();
      },
    },
    {
      id: 'cmd-reopen-tab',
      title: '> Reopen Closed Tab',
      hint: 'Ctrl+Shift+T',
      action: () => {
        onReopenClosedTab?.();
        onClose();
      },
    },
    {
      id: 'cmd-open-settings',
      title: '> Open Settings',
      hint: 'Ctrl+,',
      action: () => {
        onOpenSettings?.();
        onClose();
      },
    },
    {
      id: 'cmd-theme',
      title: '> Toggle Dark / Light Theme',
      hint: 'Chrome',
      action: () => onToggleTheme?.(),
    },
    {
      id: 'cmd-new-tab',
      title: '> Open New Tab',
      hint: 'Ctrl+T',
      action: () => onCreateTab(),
    },
    {
      id: 'cmd-toggle-shields',
      title: '> Toggle Tracker & Ad Protection',
      hint: 'Shields',
      action: () => onToggleShields(),
    },
    {
      id: 'cmd-mcp',
      title: '> Open AI Assistants & MCP Tools',
      hint: 'MCP',
      action: () => {
        onOpenMcp?.();
        onClose();
      },
    },
    {
      id: 'cmd-theme-studio',
      title: '> Open Themes & Appearance Studio',
      hint: 'Studio',
      action: () => {
        onOpenTheme?.();
        onClose();
      },
    },
    {
      id: 'cmd-shields-stats',
      title: '> View Shield Protection & Blocked Trackers',
      hint: 'Privacy',
      action: () => {
        onOpenShields?.();
        onClose();
      },
    },
    {
      id: 'cmd-downloads',
      title: '> View Downloads',
      hint: 'Ctrl+J',
      action: () => {
        window.dispatchEvent(new CustomEvent('serica:open-downloads'));
        onClose();
      },
    },
    {
      id: 'cmd-extensions',
      title: '> Manage Extensions',
      hint: 'Extensions',
      action: () => {
        window.dispatchEvent(new CustomEvent('serica:open-extensions'));
        onClose();
      },
    },
    {
      id: 'cmd-web-store',
      title: '> Open Chrome Web Store',
      hint: 'Extensions',
      action: () => {
        onCreateTab('https://chromewebstore.google.com/');
        onClose();
      },
    },
    {
      id: 'cmd-history',
      title: '> View Browsing History',
      hint: 'Ctrl+H',
      action: () => {
        onOpenHistory?.();
        onClose();
      },
    },
    ...(onOpenArchive
      ? [
          {
            id: 'cmd-archive',
            title: '> View Archived Tabs',
            hint: 'Archive',
            action: () => {
              onOpenArchive();
              onClose();
            },
          },
        ]
      : []),
    {
      id: 'cmd-vpn',
      title: '> Open Built-in VPN & Privacy Tunnel',
      hint: 'VPN / DoH',
      action: () => {
        onOpenVpn?.();
        onClose();
      },
    },
  ];

  const commands = allCommands.filter((c) => c.title.toLowerCase().includes(query.toLowerCase()));

  const items: Array<{
    type: 'tab' | 'command' | 'url';
    id: string;
    title: string;
    subline?: string;
    hint?: string;
    favicon?: string;
    action: () => void;
  }> = [];

  // Priority 1: Instant Site Domain Autocomplete (e.g. typing "you-" or "you" -> youtube.com)
  if (matchedDomain) {
    items.push({
      type: 'url',
      id: `autocomplete-${matchedDomain}`,
      title: matchedDomain,
      subline: `https://${matchedDomain}`,
      hint: 'Tab to fill · ↵ to visit',
      action: () => {
        onNavigate(`https://${matchedDomain}`);
        onClose();
      },
    });
  }

  // If user typed something that looks like search/url
  if (query.trim()) {
    const trimmed = query.trim();
    const hasScheme = trimmed.includes('://');
    const looksLikeHost = !hasScheme && trimmed.includes('.') && !trimmed.includes(' ');
    const willSearch = !hasScheme && !looksLikeHost;
    const engineLabel = (SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.google).label;
    items.push({
      type: 'url',
      id: 'item-navigate',
      title: `Navigate to "${trimmed}"`,
      subline: willSearch ? `Search with ${engineLabel}` : 'Go to URL',
      hint: '↵ to go',
      action: () => {
        let target = trimmed;
        if (matchedDomain && (target.toLowerCase() === cleanQ || target.endsWith('-'))) {
          target = 'https://' + matchedDomain;
        } else if (looksLikeHost) {
          target = 'https://' + target;
        } else if (willSearch) {
          target = buildSearchUrl(searchEngine, target);
        }
        onNavigate(target);
        onClose();
      },
    });
  }

  // Add spaces switching items (when query starts with '>' or matches a Space name)
  const matchingSpaces = (spaces || []).filter((sp) => {
    const q = query.trim().toLowerCase().replace(/^>\s*/, '');
    if (!q) return query.trim().startsWith('>');
    return sp.name.toLowerCase().includes(q) || 'space switch'.includes(q);
  });

  // Add tabs
  matchingTabs.forEach((tab) => {
    const spaceName = spaces.find((s) => s.id === tab.spaceId)?.name;
    items.push({
      type: 'tab',
      id: tab.id,
      title: tab.title || 'Untitled Tab',
      subline: tab.url,
      hint: spaceName ? `${spaceName} · Switch to tab` : 'Switch to tab',
      favicon: tab.favicon,
      action: () => {
        onSelectTab(tab.id);
        onClose();
      },
    });
  });

  matchingSpaces.forEach((sp) => {
    items.push({
      type: 'command',
      id: `switch-space-${sp.id}`,
      title: `> Switch Space: ${sp.name}`,
      hint: 'Space',
      action: () => {
        onSelectSpace(sp.id);
        onClose();
      },
    });
  });

  // Add commands
  commands.forEach((c) => {
    items.push({
      type: 'command',
      id: c.id,
      title: c.title,
      hint: c.hint,
      action: () => {
        c.action();
        onClose();
      },
    });
  });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'Tab' || (e.key === 'ArrowRight' && inputRef.current?.selectionStart === query.length)) {
      if (matchedDomain) {
        e.preventDefault();
        setQuery(matchedDomain);
        setSelectedIndex(0);
        return;
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[selectedIndex]) {
        items[selectedIndex].action();
      } else if (matchedDomain) {
        onNavigate(`https://${matchedDomain}`);
        onClose();
      }
    }
  };

  return (
    <div className="command-bar-modal-backdrop" onClick={onClose}>
      <div className="command-bar-card-wrapper" onClick={(e) => e.stopPropagation()}>
        <div className="command-bar-input-strip">
          <svg className="cmd-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <div className="cmd-input-ghost-container">
            <input
              ref={inputRef}
              type="text"
              className="command-bar-raw-input"
              placeholder="Search, enter URL, or type > for commands..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handleKeyDown}
            />
            {ghostSuffix && (
              <span className="cmd-ghost-autocomplete">
                <span className="cmd-ghost-typed">{query}</span>
                <span className="cmd-ghost-fill">{ghostSuffix}</span>
              </span>
            )}
          </div>
          <div className="command-bar-inline-hints">
            {matchedDomain && <span><kbd>Tab</kbd> autofill</span>}
            <span><kbd>↵</kbd> go</span>
          </div>
        </div>

        {items.length > 0 && (
          <div className="command-bar-results-list">
            {items.slice(0, 8).map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  className={`cmd-result-item ${isSelected ? 'selected' : ''}`}
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(idx)}
                >
                  {item.favicon ? (
                    <img src={item.favicon} alt="" className="cmd-favicon" />
                  ) : item.type === 'command' ? (
                    <span className="cmd-symbol">&gt;</span>
                  ) : (
                    <svg className="cmd-default-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10"></circle>
                    </svg>
                  )}

                  <div className="cmd-text-block">
                    <span className="cmd-primary-text">{item.title}</span>
                    {item.subline && <span className="cmd-secondary-text">{item.subline}</span>}
                  </div>

                  {item.hint && <span className="cmd-item-badge">{item.hint}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  ArrowLeft,
  Bot,
  Download,
  EyeOff,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  History,
  KeyRound,
  Layers,
  Lock,
  Music,
  Network,
  Paintbrush,
  Palette,
  Plus,
  Puzzle,
  Search,
  Settings,
  Shield,
  Sparkles,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useDownloads, describeDownload } from '../hooks/useDownloads';
import type { DownloadItem, Space, TabState } from '../types';
import { SiteIcon } from './SiteIcon';
import { useRailPins, pinToRail, unpinFromRail } from '../utils/libraryPins';
import { IS_MAC } from '../shared/platform';

export type LibrarySection = 'downloads' | 'history' | 'media' | 'spaces' | 'ai' | 'extensions';

const SECTIONS: { id: LibrarySection; label: string; icon: LucideIcon }[] = [
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'history', label: 'History', icon: History },
  { id: 'media', label: 'Media', icon: Music },
  { id: 'spaces', label: 'Spaces', icon: Layers },
  { id: 'ai', label: 'AI', icon: Sparkles },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
];

const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

/**
 * Features that can be pinned to the Library's rail, beside Downloads,
 * History and the rest. Each opens its feature directly.
 */
export const RAIL_SHORTCUTS: { id: string; label: string; icon: LucideIcon; run: () => void }[] = [
  // Opens in the sidebar panel's place (B10), not as a page popover.
  { id: 'vpn', label: 'VPN', icon: Network, run: () => emit('serica:open-vpn', { docked: true }) },
  { id: 'shields', label: 'Shields', icon: Shield, run: () => emit('serica:open-shields') },
  { id: 'theme', label: 'Appearance', icon: Palette, run: () => emit('serica:open-theme-studio') },
  { id: 'passwords', label: 'Passwords', icon: KeyRound, run: () => emit('serica:open-settings', IS_MAC ? 'privacy' : 'passwords') },
  { id: 'privacy', label: 'Privacy', icon: Lock, run: () => emit('serica:open-settings', 'privacy') },
  { id: 'appearance', label: 'Appearance', icon: Paintbrush, run: () => emit('serica:open-settings', 'appearance') },
  { id: 'private', label: 'Private tab', icon: EyeOff, run: () => void window.serica?.createPrivateTab?.() },
  { id: 'settings', label: 'Settings', icon: Settings, run: () => emit('serica:open-settings') },
];

function fileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'heic'].includes(ext)) return FileImage;
  if (['mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac'].includes(ext)) return FileAudio;
  if (['mp4', 'mov', 'mkv', 'webm', 'avi'].includes(ext)) return FileVideo;
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return FileArchive;
  if (['exe', 'msi', 'dmg', 'pkg', 'appimage'].includes(ext)) return AppWindow;
  if (['pdf', 'txt', 'md', 'doc', 'docx', 'rtf'].includes(ext)) return FileText;
  return File;
}

function when(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (days === 0) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

interface HistoryRow {
  url: string;
  title?: string;
  timestamp?: number;
  lastVisitTime?: number;
}

/**
 * The Library, inside the sidebar: a rail of sections beside a searchable
 * list. Downloads (open a file, or drag it out to a folder or a page),
 * History, what is playing, Spaces, AI and Extensions. The row at the foot
 * goes back to the tabs, or opens Appearance, Shields and Settings.
 */
export const SidebarLibrary: React.FC<{
  spaces: Space[];
  tabs: TabState[];
  activeSpaceId: string;
  onClose: () => void;
  onSelectTab: (id: string) => void;
  onSelectSpace: (id: string) => void;
  onOpenUrl: (url: string) => void;
}> = ({ spaces, tabs, activeSpaceId, onClose, onSelectTab, onSelectSpace, onOpenUrl }) => {
  const [section, setSection] = useState<LibrarySection>('downloads');
  // Features pinned to the rail, and the menus to add or remove one.
  const railPins = useRailPins();
  const pinned = railPins.map((id) => RAIL_SHORTCUTS.find((x) => x.id === id)).filter((x): x is (typeof RAIL_SHORTCUTS)[number] => !!x);
  const unpinned = RAIL_SHORTCUTS.filter((x) => !railPins.includes(x.id));
  const [railMenu, setRailMenu] = useState<{ kind: 'add' } | { kind: 'remove'; id: string; top: number } | null>(null);
  const railMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!railMenu) return;
    const onDown = (e: PointerEvent) => {
      if (!railMenuRef.current?.contains(e.target as Node)) setRailMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setRailMenu(null);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [railMenu]);
  const [query, setQuery] = useState('');
  const downloads = useDownloads();
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [extensions, setExtensions] = useState<{ id: string; name: string; enabled: boolean; icon?: string | null }[] | null>(null);

  useEffect(() => setQuery(''), [section]);
  useEffect(() => {
    if (section !== 'history') return;
    let alive = true;
    const t = window.setTimeout(() => {
      void window.serica?.getHistory?.({ query: query.trim() || undefined, limit: 200 }).then((rows: HistoryRow[]) => alive && setHistory(rows ?? []));
    }, query ? 150 : 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [section, query]);
  useEffect(() => {
    if (section !== 'extensions' || extensions) return;
    void window.serica?.listExtensions?.().then((list: any[]) => setExtensions(Array.isArray(list) ? list : []));
  }, [section, extensions]);

  const q = query.trim().toLowerCase();
  const fileRows = useMemo(
    () => [...downloads].sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt)).filter((d) => !q || d.filename.toLowerCase().includes(q) || d.url.toLowerCase().includes(q)),
    [downloads, q],
  );
  const playing = tabs.filter((t) => t.hasActiveMedia);

  const list = (() => {
    switch (section) {
      case 'downloads':
        if (!fileRows.length) return <p className="lib-empty">{q ? 'No downloads match.' : 'Files you download appear here.'}</p>;
        return fileRows.map((d: DownloadItem) => {
          const Icon = fileIcon(d.filename);
          const openable = d.state === 'completed' && d.fileExists;
          return (
            <button
              key={d.id}
              type="button"
              className={`lib-row${openable ? '' : ' dim'}`}
              title={openable ? `Open ${d.filename}, or drag it out` : d.url}
              draggable={openable}
              onDragStart={(e) => {
                if (!openable) return;
                e.preventDefault();
                void window.serica?.startDownloadDrag?.([d.id]);
              }}
              onClick={() => {
                if (!openable) return;
                void window.serica?.downloadAction?.(d.id, 'open');
                onClose();
              }}
            >
              <span className="lib-icon">
                <Icon size={18} strokeWidth={1.6} />
              </span>
              <span className="lib-text">
                <span className="lib-title">{d.filename}</span>
                <span className="lib-meta">{d.state === 'completed' ? `${describeDownload(d)} · ${when(d.endedAt ?? d.startedAt)}` : describeDownload(d)}</span>
              </span>
            </button>
          );
        });
      case 'history':
        if (history === null) return <p className="lib-empty">Loading…</p>;
        if (!history.length) return <p className="lib-empty">{q ? 'Nothing in your history matches.' : 'Pages you visit appear here.'}</p>;
        return history.map((h, k) => (
          <button key={`${h.url}-${k}`} type="button" className="lib-row" title={h.url} onClick={() => onOpenUrl(h.url)}>
            <span className="lib-icon">
              <SiteIcon url={h.url} name={h.title || hostOf(h.url)} size={18} />
            </span>
            <span className="lib-text">
              <span className="lib-title">{h.title || hostOf(h.url)}</span>
              <span className="lib-meta">
                {hostOf(h.url)}
                {h.lastVisitTime || h.timestamp ? ` · ${when((h.lastVisitTime ?? h.timestamp)!)}` : ''}
              </span>
            </span>
          </button>
        ));
      case 'media':
        if (!playing.length) return <p className="lib-empty">Tabs playing sound or video appear here.</p>;
        return playing.map((t) => (
          <button key={t.id} type="button" className="lib-row" onClick={() => onSelectTab(t.id)}>
            <span className="lib-icon">
              <SiteIcon url={t.url} name={t.title || hostOf(t.url)} size={18} fallbackSrc={t.favicon ?? undefined} />
            </span>
            <span className="lib-text">
              <span className="lib-title">{t.title || hostOf(t.url)}</span>
              <span className="lib-meta">
                <Volume2 size={11} aria-hidden="true" /> {hostOf(t.url)}
              </span>
            </span>
          </button>
        ));
      case 'spaces':
        return spaces
          .filter((s) => !q || s.name.toLowerCase().includes(q))
          .map((s) => {
            const count = tabs.filter((t) => t.spaceId === s.id).length;
            return (
              <button key={s.id} type="button" className={`lib-row${s.id === activeSpaceId ? ' on' : ''}`} onClick={() => onSelectSpace(s.id)}>
                <span className="lib-icon">
                  <span className="lib-dot" style={{ background: s.color }} />
                </span>
                <span className="lib-text">
                  <span className="lib-title">{s.name}</span>
                  <span className="lib-meta">{count === 1 ? '1 tab' : `${count} tabs`}</span>
                </span>
              </button>
            );
          });
      case 'ai':
        return (
          [
            ['assistants', Bot, 'Assistants', 'Claude, ChatGPT and others, beside the page'],
            ['local', Sparkles, 'Local models', 'Models running on this computer'],
            ['tools', Wrench, 'Tools and MCP', 'Let an assistant use Serica'],
          ] as const
        ).map(([tab, Icon, title, meta]) => (
          <button
            key={tab}
            type="button"
            className="lib-row"
            onClick={() => {
              emit('serica:open-mcp', tab);
              onClose();
            }}
          >
            <span className="lib-icon">
              <Icon size={18} strokeWidth={1.6} />
            </span>
            <span className="lib-text">
              <span className="lib-title">{title}</span>
              <span className="lib-meta">{meta}</span>
            </span>
          </button>
        ));
      case 'extensions':
        if (extensions === null) return <p className="lib-empty">Loading…</p>;
        if (!extensions.length)
          return (
            <button
              type="button"
              className="lib-row"
              onClick={() => {
                emit('serica:open-extensions');
                onClose();
              }}
            >
              <span className="lib-icon">
                <Puzzle size={18} strokeWidth={1.6} />
              </span>
              <span className="lib-text">
                <span className="lib-title">Add an extension</span>
                <span className="lib-meta">From the Chrome Web Store</span>
              </span>
            </button>
          );
        return extensions
          .filter((x) => !q || x.name.toLowerCase().includes(q))
          .map((x) => (
            <button
              key={x.id}
              type="button"
              className={`lib-row${x.enabled ? '' : ' dim'}`}
              onClick={() => {
                emit('serica:open-extensions');
                onClose();
              }}
            >
              <span className="lib-icon">{x.icon ? <img src={x.icon} alt="" width={18} height={18} /> : <Puzzle size={18} strokeWidth={1.6} />}</span>
              <span className="lib-text">
                <span className="lib-title">{x.name}</span>
                <span className="lib-meta">{x.enabled ? 'On' : 'Off'}</span>
              </span>
            </button>
          ));
    }
  })();

  const label = SECTIONS.find((s) => s.id === section)!.label;
  return (
    <div className="lib" role="region" aria-label="Library">
      <nav className="lib-rail" aria-label="Library sections">
        {SECTIONS.map(({ id, label: l, icon: Icon }) => (
          <button key={id} type="button" className={`lib-tab${id === section ? ' on' : ''}`} aria-current={id === section ? 'page' : undefined} onClick={() => setSection(id)}>
            <Icon size={20} strokeWidth={1.6} />
            <span>{l}</span>
          </button>
        ))}
        {pinned.map(({ id, label: l, icon: Icon, run }) => (
          <button
            key={id}
            type="button"
            className="lib-tab lib-tab-pinned"
            title={`${l} (right-click to remove)`}
            onClick={() => {
              run();
              onClose();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const rail = e.currentTarget.parentElement!.getBoundingClientRect();
              setRailMenu({ kind: 'remove', id, top: e.currentTarget.getBoundingClientRect().top - rail.top });
            }}
          >
            <Icon size={20} strokeWidth={1.6} />
            <span>{l}</span>
          </button>
        ))}
        {unpinned.length > 0 && (
          <button
            type="button"
            className={`lib-tab lib-tab-add${railMenu?.kind === 'add' ? ' on' : ''}`}
            title="Pin something here"
            aria-label="Pin something here"
            aria-haspopup="menu"
            aria-expanded={railMenu?.kind === 'add'}
            onClick={() => setRailMenu((m) => (m?.kind === 'add' ? null : { kind: 'add' }))}
          >
            <Plus size={18} strokeWidth={1.6} />
          </button>
        )}
      </nav>
      {railMenu && (
        <div ref={railMenuRef} className={`nsb-menu lib-rail-menu${railMenu.kind === 'add' ? ' add' : ''}`} role="menu" style={railMenu.kind === 'remove' ? { top: railMenu.top } : undefined}>
          {railMenu.kind === 'add' ? (
            <>
              <div className="nsb-menu-label">Pin to the Library</div>
              {unpinned.map(({ id, label: l, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  className="nsb-menu-item"
                  onClick={() => {
                    pinToRail(id);
                    setRailMenu(null);
                  }}
                >
                  <Icon size={14} />
                  <span>{l}</span>
                </button>
              ))}
            </>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="nsb-menu-item"
              onClick={() => {
                unpinFromRail(railMenu.id);
                setRailMenu(null);
              }}
            >
              <span>Remove from the Library</span>
            </button>
          )}
        </div>
      )}
      <div className="lib-main">
        <div className="lib-head">
          <button type="button" className="lib-back-btn" title="Back to sidebar" onClick={onClose}>
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
          <label className="lib-search">
            <Search size={15} aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} spellCheck={false} />
          </label>
        </div>
        <div className="lib-list" key={section}>
          {list}
        </div>
      </div>
      <div className="lib-foot">
        <button type="button" className="lib-foot-btn" title="Back to tabs" aria-label="Back to tabs" onClick={onClose}>
          <ArrowLeft size={16} />
        </button>
        <button
          type="button"
          className="lib-foot-btn"
          title="Appearance"
          aria-label="Appearance"
          onClick={() => {
            emit('serica:open-theme-studio');
            onClose();
          }}
        >
          <Paintbrush size={16} />
        </button>
        <button
          type="button"
          className="lib-foot-btn"
          title="Serica Shields"
          aria-label="Serica Shields"
          onClick={() => {
            emit('serica:open-shields');
            onClose();
          }}
        >
          <Shield size={16} />
        </button>
      </div>
    </div>
  );
};

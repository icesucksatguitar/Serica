import React, { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  ArrowLeft,
  Bot,
  Download,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  History,
  Layers,
  Music,
  Paintbrush,
  Pin as PinIcon,
  PinOff,
  Puzzle,
  Search,
  Shield,
  Sparkles,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useDownloads, describeDownload } from '../hooks/useDownloads';
import type { DownloadItem, Space, TabState } from '../types';
import { SiteIcon } from './SiteIcon';
import { isFilePinned, isPagePinned, isPinnableUrl, toggleFilePin, togglePagePin, unpin, usePins } from '../utils/pins';

export type LibrarySection = 'pinned' | 'downloads' | 'history' | 'media' | 'spaces' | 'ai' | 'extensions';

const SECTIONS: { id: LibrarySection; label: string; icon: LucideIcon }[] = [
  { id: 'pinned', label: 'Pinned', icon: PinIcon },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'history', label: 'History', icon: History },
  { id: 'media', label: 'Media', icon: Music },
  { id: 'spaces', label: 'Spaces', icon: Layers },
  { id: 'ai', label: 'AI', icon: Sparkles },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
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

/** A row's pin button: shown on hover, and always while pinned. */
const PinToggle: React.FC<{ pinned: boolean; label: string; onToggle: () => void }> = ({ pinned, label, onToggle }) => (
  <button
    type="button"
    className={`lib-pin${pinned ? ' on' : ''}`}
    title={pinned ? `Unpin ${label}` : `Pin ${label}`}
    aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
    aria-pressed={pinned}
    onClick={(e) => {
      e.stopPropagation();
      onToggle();
    }}
  >
    {pinned ? <PinOff size={14} strokeWidth={1.8} /> : <PinIcon size={14} strokeWidth={1.8} />}
  </button>
);

/**
 * The Library, inside the sidebar at the sidebar's own width (it never widens
 * it, so the page beside it never moves): a row of sections over a searchable
 * list. Pinned (pages and files kept at hand), Downloads (open a file, or
 * drag it out to a folder or a page), History, what is playing, Spaces, AI
 * and Extensions. The row at the foot goes back to the tabs, or opens Theme
 * Studio and Shields.
 */
export const SidebarLibrary: React.FC<{
  spaces: Space[];
  tabs: TabState[];
  activeSpaceId: string;
  /** The page on screen, which the Pinned section offers to pin. */
  activeTab?: TabState;
  onClose: () => void;
  onSelectTab: (id: string) => void;
  onSelectSpace: (id: string) => void;
  onOpenUrl: (url: string) => void;
}> = ({ spaces, tabs, activeSpaceId, activeTab, onClose, onSelectTab, onSelectSpace, onOpenUrl }) => {
  const [section, setSection] = useState<LibrarySection>('pinned');
  const pins = usePins();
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
  const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

  const list = (() => {
    switch (section) {
      case 'pinned': {
        const page = activeTab && isPinnableUrl(activeTab.url) && !isPagePinned(pins, activeTab.url) ? activeTab : null;
        const shown = pins.filter((p) => !q || p.title.toLowerCase().includes(q) || p.url.toLowerCase().includes(q));
        const add = page && !q && (
          <button key="pin-current" type="button" className="lib-row lib-row-add" onClick={() => togglePagePin({ url: page.url, title: page.title, favicon: page.favicon })}>
            <span className="lib-icon">
              <PinIcon size={16} strokeWidth={1.8} />
            </span>
            <span className="lib-text">
              <span className="lib-title">Pin this page</span>
              <span className="lib-meta">{page.title || hostOf(page.url)}</span>
            </span>
          </button>
        );
        if (!shown.length)
          return (
            <>
              {add}
              <p className="lib-empty">{q ? 'No pins match.' : 'Pin pages and downloads to keep them here. Hover a download or a page in History and press the pin.'}</p>
            </>
          );
        return (
          <>
            {add}
            {shown.map((p) => {
              const file = p.kind === 'file' ? downloads.find((d) => d.id === p.downloadId) : undefined;
              const openable = p.kind === 'page' || (file?.state === 'completed' && file.fileExists);
              const Icon = p.kind === 'file' ? fileIcon(p.title) : null;
              return (
                <div key={p.id} className="lib-row-wrap">
                  <button
                    type="button"
                    className={`lib-row${openable ? '' : ' dim'}`}
                    title={p.kind === 'page' ? p.url : openable ? `Open ${p.title}` : 'File moved or missing'}
                    onClick={() => {
                      if (p.kind === 'page') onOpenUrl(p.url);
                      else if (openable) void window.serica?.downloadAction?.(p.downloadId, 'open');
                    }}
                  >
                    <span className="lib-icon">
                      {Icon ? <Icon size={18} strokeWidth={1.6} /> : <SiteIcon url={p.url} name={p.title} size={18} fallbackSrc={p.kind === 'page' ? p.favicon ?? undefined : undefined} />}
                    </span>
                    <span className="lib-text">
                      <span className="lib-title">{p.title}</span>
                      <span className="lib-meta">{p.kind === 'file' ? (openable ? 'File' : 'File moved or missing') : hostOf(p.url)}</span>
                    </span>
                  </button>
                  <PinToggle pinned label={p.title} onToggle={() => unpin(p.id)} />
                </div>
              );
            })}
          </>
        );
      }
      case 'downloads':
        if (!fileRows.length) return <p className="lib-empty">{q ? 'No downloads match.' : 'Files you download appear here.'}</p>;
        return fileRows.map((d: DownloadItem) => {
          const Icon = fileIcon(d.filename);
          const openable = d.state === 'completed' && d.fileExists;
          return (
            <div key={d.id} className="lib-row-wrap">
            <button
              type="button"
              className={`lib-row${openable ? '' : ' dim'}`}
              title={openable ? `Open ${d.filename}, or drag it out` : d.url}
              draggable={openable}
              onDragStart={(e) => {
                if (!openable) return;
                e.preventDefault();
                void window.serica?.startDownloadDrag?.([d.id]);
              }}
              onClick={() => openable && void window.serica?.downloadAction?.(d.id, 'open')}
            >
              <span className="lib-icon">
                <Icon size={18} strokeWidth={1.6} />
              </span>
              <span className="lib-text">
                <span className="lib-title">{d.filename}</span>
                <span className="lib-meta">{d.state === 'completed' ? `${describeDownload(d)} · ${when(d.endedAt ?? d.startedAt)}` : describeDownload(d)}</span>
              </span>
            </button>
            <PinToggle pinned={isFilePinned(pins, d.id)} label={d.filename} onToggle={() => toggleFilePin(d)} />
            </div>
          );
        });
      case 'history':
        if (history === null) return <p className="lib-empty">Loading…</p>;
        if (!history.length) return <p className="lib-empty">{q ? 'Nothing in your history matches.' : 'Pages you visit appear here.'}</p>;
        return history.map((h, k) => (
          <div key={`${h.url}-${k}`} className="lib-row-wrap">
          <button type="button" className="lib-row" title={h.url} onClick={() => onOpenUrl(h.url)}>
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
          {isPinnableUrl(h.url) && <PinToggle pinned={isPagePinned(pins, h.url)} label={h.title || hostOf(h.url)} onToggle={() => togglePagePin({ url: h.url, title: h.title })} />}
          </div>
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
          <button key={tab} type="button" className="lib-row" onClick={() => emit('serica:open-mcp', tab)}>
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
            <button type="button" className="lib-row" onClick={() => emit('serica:open-extensions')}>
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
            <button key={x.id} type="button" className={`lib-row${x.enabled ? '' : ' dim'}`} onClick={() => emit('serica:open-extensions')}>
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
          <button key={id} type="button" className={`lib-tab${id === section ? ' on' : ''}`} title={l} aria-label={l} aria-current={id === section ? 'page' : undefined} onClick={() => setSection(id)}>
            <Icon size={16} strokeWidth={1.8} />
          </button>
        ))}
      </nav>
      <div className="lib-main">
        <h2 className="lib-heading">{label}</h2>
        <label className="lib-search">
          <Search size={15} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} spellCheck={false} />
        </label>
        <div className="lib-list" key={section}>
          {list}
        </div>
      </div>
      <div className="lib-foot">
        <button type="button" className="lib-foot-btn" title="Back to tabs" aria-label="Back to tabs" onClick={onClose}>
          <ArrowLeft size={16} />
        </button>
        <button type="button" className="lib-foot-btn" title="Theme Studio" aria-label="Theme Studio" onClick={() => emit('serica:open-theme-studio')}>
          <Paintbrush size={16} />
        </button>
        <button type="button" className="lib-foot-btn" title="Serica Shields" aria-label="Serica Shields" onClick={() => emit('serica:open-shields')}>
          <Shield size={16} />
        </button>
      </div>
    </div>
  );
};

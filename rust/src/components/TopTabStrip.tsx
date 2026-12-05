import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flipFromRect } from '../ui/motion';
import { reduceMotion } from '../ui/tokens';
import {
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  Globe,
  History,
  Layers,
  Paintbrush,
  Palette,
  Plus,
  Puzzle,
  Search,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import type { BrowserAppState, MoveOp } from '../types';
import {
  buildSidebarView,
  contextMenuActions,
  moveToSpaceOp,
  pageMenuOptions,
  tabPlacement,
  type SidebarItemRef,
  type SidebarMenuAction,
} from '../utils/sidebarModel';
import { useHoverPreview } from '../hooks/useHoverPreview';
import { liveChrome, useElementHole, useViewportOverlay } from '../hooks/useViewportOverlay';
import { addSettledBlurListener } from '../utils/settledBlur';
import { TabPreviewCard } from './TabPreviewCard';
import { isFreshTab, noteTabs } from '../utils/freshTabs';
import { MENU_ICONS, MENU_LABELS, PlacementMark, SPACE_ICON_NAMES, SpaceIcon, runPageMenuAction } from './Sidebar';
import { SpaceEditor } from './SpaceEditor';
import type { Space } from '../types';
import { favoriteActivation } from '../utils/sidebarModel';

/** The tab commands the strip's right-click menu issues (names match `useBrowser()`). */
export interface TopTabActions {
  pinTab: (tabId: string) => unknown;
  unpinTab: (tabId: string) => unknown;
  addFavorite: (tabId: string) => unknown;
  duplicateTab: (id: string, spaceId?: string) => unknown;
  moveTab: (op: MoveOp) => unknown;
  createTab: (url?: string, spaceId?: string) => unknown;
  createSpace?: (name: string, color?: string) => Promise<Space | null | undefined> | unknown;
  updateSpace?: (spaceId: string, patch: Partial<Space>) => unknown;
}

const MENU_WIDTH = 210;

interface MenuState {
  item: SidebarItemRef;
  x: number;
  y: number;
  showSpaces: boolean;
}

interface TopTabStripProps {
  state: BrowserAppState;
  /** True while a web page is shown (the strip then sits on a solid bar). */
  onWebpage: boolean;
  /** The top bar's page-color tint (CSS variables), so bar and strip read as one. */
  tint?: React.CSSProperties;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onSelectSpace: (spaceId: string) => void;
  onNewTab: () => void;
  /** Right-click menu commands (same menu as the sidebar's tabs). */
  actions: TopTabActions;
  /** Opens tab search (the command bar). */
  onSearchTabs: () => void;
  /** Whether background tabs show thumbnail previews on hover. */
  hoverPreviews?: boolean;
  /** The window's minimize / maximize / close, on the same row as the tabs. */
  windowControls?: React.ReactNode;
}

const Favicon: React.FC<{ src?: string }> = ({ src }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <Globe size={14} className="ttab-favicon-fallback" aria-hidden="true" />;
  return <img src={src} alt="" width={16} height={16} className="ttab-favicon" onError={() => setFailed(true)} />;
};

/** Horizontal tab strip used when Settings → Appearance → Tab layout is "Top tabs". */
export const TopTabStrip: React.FC<TopTabStripProps> = React.memo(({
  state,
  onWebpage,
  tint,
  onSelectTab,
  onCloseTab,
  onSelectSpace,
  onNewTab,
  actions,
  onSearchTabs,
  hoverPreviews = true,
  windowControls,
}) => {
  const view = useMemo(() => buildSidebarView(state), [state]);
  noteTabs(state.tabs.map((t) => t.id));
  const preview = useHoverPreview(!hoverPreviews);
  // The preview card hangs over the native page; freeze the page while it shows.
  useViewportOverlay(Boolean(preview.state) && !liveChrome());
  const scrollRef = useRef<HTMLDivElement>(null);

  const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

  // --- The avatar's menu: tab search, the browser's places and tools, spaces --
  const [switcher, setSwitcher] = useState<{ x: number; y: number } | null>(null);
  // A space just made from the menu: its editor opens so it can be named.
  const [editingSpaceId, setEditingSpaceId] = useState<string | null>(null);
  const editingSpace = editingSpaceId ? state.spaces.find((s) => s.id === editingSpaceId) : undefined;
  const addSpace = async () => {
    const taken = new Set(state.spaces.map((s) => s.name));
    let n = state.spaces.length + 1;
    while (taken.has(`Space ${n}`)) n += 1;
    const created: any = await actions.createSpace?.(`Space ${n}`);
    if (created?.id) setEditingSpaceId(created.id);
  };
  const [switcherEl, setSwitcherEl] = useState<HTMLDivElement | null>(null);
  const switcherReady = useElementHole('top-tab-switcher', switcher ? switcherEl : null);
  const avatarRef = useRef<HTMLButtonElement>(null);
  // Keyboard: focus moves into the menu once it shows, the arrow keys walk
  // its items, and Escape closes it and gives focus back to the avatar.
  useEffect(() => {
    if (!switcher || !switcherReady || !switcherEl) return;
    switcherEl.querySelector<HTMLElement>('[role^="menuitem"]')?.focus({ preventScroll: true });
  }, [switcher, switcherReady, switcherEl]);
  useEffect(() => {
    if (!switcher) return;
    const close = () => setSwitcher(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        avatarRef.current?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = Array.from(switcherEl?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next].focus();
    };
    window.addEventListener('mousedown', close);
    const removeBlur = addSettledBlurListener(close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      removeBlur();
      window.removeEventListener('keydown', onKey);
    };
  }, [switcher, switcherEl]);

  // --- Right-click menu (same actions as the sidebar's) ------------------------
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [menuEl, setMenuEl] = useState<HTMLDivElement | null>(null);
  // The menu drops over the native page: cut it out so it is not hidden under it.
  const menuReady = useElementHole('top-tab-menu', menu ? menuEl : null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', close);
    const removeBlur = addSettledBlurListener(close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      removeBlur();
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  // Close the menu if its tab disappears.
  const menuTabId = menu?.item.id;
  useEffect(() => {
    if (menuTabId && !state.tabs.some((t) => t.id === menuTabId)) setMenu(null);
  }, [menuTabId, state.tabs]);

  const openMenu = (item: SidebarItemRef, x: number, y: number) => {
    preview.hide();
    setMenu({
      item,
      x: Math.max(4, Math.min(x, window.innerWidth - MENU_WIDTH - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - 280)),
      showSpaces: false,
    });
  };

  const runMenuAction = (item: SidebarItemRef, action: SidebarMenuAction) => {
    switch (action) {
      case 'pin':
        actions.pinTab(item.id);
        break;
      case 'unpin':
        actions.unpinTab(item.id);
        break;
      case 'add-favorite':
        actions.addFavorite(item.id);
        break;
      case 'duplicate':
        actions.duplicateTab(item.id);
        break;
      case 'split':
      case 'new-window':
      case 'back-to-window':
        runPageMenuAction(item, action, state.activeTabId);
        break;
      case 'close':
        onCloseTab(item.id);
        break;
      case 'move-to-space':
        setMenu((m) => (m ? { ...m, showSpaces: true } : m));
        return;
      default:
        break;
    }
    setMenu(null);
  };

  // The strip shows no folders, so "Move to folder" stays in the sidebar.
  const menuActions = menu
    ? contextMenuActions(menu.item, { hasFolders: false, ...pageMenuOptions(menu.item, state) }).filter((a) => a !== 'move-to-folder')
    : [];
  const menuSpaces = menu ? view.spaceOrder.filter((s) => s.id !== menu.item.tab?.spaceId) : [];
  const profileCount = view.groups.length;

  // Hide the card if its tab disappears.
  const hidePreview = preview.hide;
  const previewKey = preview.state?.target.key;
  useEffect(() => {
    if (previewKey && !state.tabs.some((t) => t.id === previewKey)) hidePreview();
  }, [previewKey, state.tabs, hidePreview]);

  // Keep the active tab in view.
  useEffect(() => {
    scrollRef.current?.querySelector('.ttab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [state.activeTabId]);

  // FLIP neighboring tabs and the + button whenever tabs open, close or reorder.
  const tabRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const todayOrderKey = view.today.map((t) => t.id).join('|');
  useLayoutEffect(() => {
    const strip = scrollRef.current;
    if (!strip) return;
    const prev = tabRectsRef.current;
    const next = new Map<string, DOMRect>();
    const items = Array.from(strip.querySelectorAll<HTMLElement>('[data-ttab-id], .ttab-new'));
    for (const el of items) {
      const key = el.dataset.ttabId ?? '__new__';
      const rect = el.getBoundingClientRect();
      next.set(key, rect);
      const from = prev.get(key);
      if (from && !el.classList.contains('dragging') && !el.classList.contains('closing')) {
        flipFromRect(from, el, { token: 'base', ease: 'inout' });
      }
    }
    tabRectsRef.current = next;
  }, [todayOrderKey, state.activeSpaceId]);

  // --- Drag to reorder ---------------------------------------------------------
  // Pointer-captured: the tab follows the pointer along the strip (offset from
  // where it was grabbed), its neighbours slide aside, and the drop moves it.
  const dragRef = useRef<{
    id: string;
    section: 'pinned' | 'today';
    pointerId: number;
    startX: number;
    moved: boolean;
    el: HTMLElement;
    /** Other tabs of the section, in order, with their resting centers. */
    others: { id: string; el: HTMLElement; center: number }[];
    width: number;
    /** Resting center of the dragged tab. */
    center0: number;
    fromIndex: number;
    toIndex: number;
  } | null>(null);
  const suppressClick = useRef(false);
  const [pendingOrder, setPendingOrder] = useState<{ section: 'pinned' | 'today'; ids: string[] } | null>(null);
  useEffect(() => setPendingOrder(null), [state]);
  const canDrag = (section: 'pinned' | 'today', item: SidebarItemRef) =>
    section === 'today' || (!item.folderId && !view.pinned.some((p) => p.folderId));

  const onTabPointerDown = (e: React.PointerEvent<HTMLElement>, item: SidebarItemRef, section: 'pinned' | 'today') => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.ttab-close') || !canDrag(section, item)) return;
    const list = section === 'pinned' ? view.pinned : view.today;
    const strip = e.currentTarget.parentElement!;
    const els = list
      .map((it) => ({ id: it.id, el: strip.querySelector<HTMLElement>(`[data-ttab-id="${CSS.escape(it.id)}"]`) }))
      .filter((x): x is { id: string; el: HTMLElement } => !!x.el);
    const fromIndex = els.findIndex((x) => x.id === item.id);
    if (fromIndex < 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      id: item.id,
      section,
      pointerId: e.pointerId,
      startX: e.clientX,
      moved: false,
      el: e.currentTarget,
      others: els.filter((x) => x.id !== item.id).map((x) => {
        const rr = x.el.getBoundingClientRect();
        return { ...x, center: rr.left + rr.width / 2 };
      }),
      width: r.width + 4,
      center0: r.left + r.width / 2,
      fromIndex,
      toIndex: fromIndex,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onTabPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.startX;
    if (!d.moved) {
      if (Math.abs(dx) < 5) return;
      d.moved = true;
      preview.hide();
      d.el.classList.add('dragging');
      for (const o of d.others) o.el.classList.add('shifting');
    }
    d.el.style.transform = `translate3d(${dx}px, 0, 0)`;
    // From the rects taken at the start: no layout reads while dragging.
    const center = d.center0 + dx;
    // Where the dragged tab's center now falls among the others.
    let to = 0;
    for (const o of d.others) if (center > o.center) to++;
    d.toIndex = to;
    d.others.forEach((o, i) => {
      // Others between the old and new slot move one tab width the other way.
      let shift = 0;
      if (i >= d.fromIndex && i < to) shift = -d.width;
      else if (i < d.fromIndex && i >= to) shift = d.width;
      o.el.style.transform = shift ? `translate3d(${shift}px, 0, 0)` : '';
    });
  };

  const endTabDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    dragRef.current = null;
    try {
      if (d.el.hasPointerCapture?.(d.pointerId)) d.el.releasePointerCapture(d.pointerId);
    } catch {}
    const reset = () => {
      d.el.classList.remove('dragging');
      d.el.style.transform = '';
      for (const o of d.others) {
        o.el.classList.remove('shifting');
        o.el.style.transform = '';
      }
    };
    if (!d.moved) {
      reset();
      return;
    }
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 0);
    if (d.toIndex !== d.fromIndex) {
      const ids = d.others.map((o) => o.id);
      ids.splice(d.toIndex, 0, d.id);
      setPendingOrder({ section: d.section, ids });
      void actions.moveTab({ type: 'reorder', section: d.section, id: d.id, toIndex: d.toIndex, ...(d.section === 'pinned' ? { folderId: null } : {}) });
    }
    // The new order renders in the same frame the transforms are dropped.
    requestAnimationFrame(reset);
  };

  const ordered = (section: 'pinned' | 'today', list: SidebarItemRef[]) => {
    if (!pendingOrder || pendingOrder.section !== section) return list;
    const by = new Map(list.map((i) => [i.id, i]));
    const out = pendingOrder.ids.map((id) => by.get(id)).filter((i): i is SidebarItemRef => !!i);
    return out.length === list.length ? out : list;
  };

  /** A pinned app in the pill: icon only, no close button, like a dock. */
  const renderApp = (item: SidebarItemRef) => {
    const isFav = item.kind === 'favorite';
    const tabId = isFav ? item.tab?.id : item.id;
    const active = !!tabId && tabId === state.activeTabId;
    const open = !!item.tab && !item.tab.unloaded;
    const props = isFav ? null : preview.itemProps(item, 'below');
    return (
      <button
        key={item.id}
        type="button"
        data-ttab-id={item.id}
        className={`ttab-app${active ? ' active' : ''}${open ? ' open' : ''}`}
        title={item.title}
        aria-label={item.title || 'Pinned site'}
        aria-pressed={active}
        onPointerMove={isFav ? undefined : onTabPointerMove}
        onPointerUp={isFav ? undefined : endTabDrag}
        onPointerCancel={isFav ? undefined : endTabDrag}
        onLostPointerCapture={isFav ? undefined : endTabDrag}
        {...(props ?? {})}
        onPointerDown={(e) => {
          props?.onPointerDown();
          if (!isFav) onTabPointerDown(e, item, 'pinned');
        }}
        onClick={() => {
          if (suppressClick.current) return;
          if (isFav && item.favorite) {
            const t = favoriteActivation(item.favorite, state.tabs, state.activeSpaceId);
            if (t.type === 'select') onSelectTab(t.tabId);
            else void actions.createTab(t.url, t.spaceId);
          } else onSelectTab(item.id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!isFav) openMenu(item, e.clientX, e.clientY);
        }}
      >
        <Favicon src={item.favicon ?? item.tab?.favicon} />
      </button>
    );
  };

  // Closing plays a short exit (the tab folds down and fades) before the tab
  // is really closed, so it leaves instead of vanishing.
  const [closing, setClosing] = useState<Set<string>>(() => new Set());
  const closeWithExit = (id: string) => {
    if (closing.has(id)) return;
    setClosing((c) => new Set(c).add(id));
    window.setTimeout(() => {
      onCloseTab(id);
      setClosing((c) => {
        const n = new Set(c);
        n.delete(id);
        return n;
      });
    }, reduceMotion() ? 0 : 140);
  };

  const renderTab = (item: SidebarItemRef, pinned: boolean) => {
    const active = item.id === state.activeTabId;
    const place = tabPlacement(item.id, state);
    const partner = !active && !!place.split?.onScreen;
    const props = preview.itemProps(item, 'below');
    const section = pinned ? 'pinned' : 'today';
    return (
      <div
        key={item.id}
        data-ttab-id={item.id}
        role="tab"
        aria-selected={active}
        tabIndex={0}
        className={`ttab${pinned ? ' pinned' : ''}${active ? ' active' : ''}${partner ? ' split-partner' : ''}${closing.has(item.id) ? ' closing' : ''}${isFreshTab(item.tab?.id ?? item.id) ? ' is-new' : ''}`}
        title={pinned ? item.title : undefined}
        onPointerMove={onTabPointerMove}
        onPointerUp={endTabDrag}
        onPointerCancel={endTabDrag}
        onLostPointerCapture={endTabDrag}
        onClick={() => {
          if (suppressClick.current) return;
          // The address bar lives off the row: clicking the tab you are on
          // opens it, floating in the middle of the window.
          if (active) {
            window.dispatchEvent(new CustomEvent('serica:open-command-bar'));
            return;
          }
          onSelectTab(item.id);
        }}
        onAuxClick={(e) => {
          if (e.button === 1 && !pinned) {
            e.preventDefault();
            preview.hide();
            closeWithExit(item.id);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTab(item.id);
          } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            openMenu(item, r.left + 12, r.bottom);
          }
        }}
        {...props}
        onPointerDown={(e) => {
          props.onPointerDown();
          onTabPointerDown(e, item, section);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu(item, e.clientX, e.clientY);
        }}
      >
        <Favicon src={item.favicon ?? item.tab?.favicon} />
        {!pinned && <span className="ttab-title">{item.title || 'New Tab'}</span>}
        {!pinned && <PlacementMark placement={place} />}
        {!pinned && (
          <button
            type="button"
            className="ttab-close"
            aria-label={`Close ${item.title || 'tab'}`}
            onClick={(e) => {
              e.stopPropagation();
              preview.hide();
              closeWithExit(item.id);
            }}
          >
            <X size={12} />
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <div
        className={`top-tab-strip${onWebpage ? ' on-webpage' : ''}${tint ? ' topbar-tinted' : ''}`}
        style={tint}
        role="tablist"
        aria-label="Tabs"
      >
        <div className="ttab-who">
          <button
            ref={avatarRef}
            type="button"
            className="ttab-avatar"
            title={view.activeSpace ? `${view.activeSpace.name}: switch spaces` : 'Spaces'}
            aria-label="Spaces and tab search"
            aria-haspopup="menu"
            aria-expanded={!!switcher}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setSwitcher((v) => (v ? null : { x: r.left, y: r.bottom + 6 }));
            }}
          >
            <span className="ttab-avatar-disc" style={{ '--space-color': view.activeSpace?.color } as React.CSSProperties}>
              {view.activeSpace && <SpaceIcon space={view.activeSpace} size={13} />}
            </span>
            <ChevronDown size={13} strokeWidth={2.2} className="ttab-chevron" aria-hidden="true" />
          </button>
        </div>
        {(view.favorites.length > 0 || view.pinned.length > 0) && (
          <div className="ttab-apps" role="group" aria-label="Pinned sites">
            {view.favorites.map(renderApp)}
            {view.favorites.length > 0 && view.pinned.length > 0 && <span className="ttab-apps-gap" aria-hidden="true" />}
            {ordered('pinned', view.pinned).map(renderApp)}
          </div>
        )}
        <div
          className="ttab-scroll"
          ref={scrollRef}
          onWheel={(e) => {
            if (scrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scrollRef.current.scrollLeft += e.deltaY;
          }}
        >
          {ordered('today', view.today).map((item) => renderTab(item, false))}
          <button type="button" className="ttab-new" onClick={onNewTab} title="New tab (Ctrl+T)" aria-label="New tab">
            <Plus size={16} strokeWidth={2} />
          </button>
        </div>
        <div className="ttab-drag" aria-hidden="true" />
        {windowControls}
      </div>

      {switcher && (
        <div
          ref={setSwitcherEl}
          className="nsb-menu ttab-switcher"
          role="menu"
          style={{ left: switcher.x, top: switcher.y, width: 260, maxHeight: `calc(100vh - ${switcher.y + 12}px)`, overflowY: 'auto', visibility: switcherReady ? 'visible' : 'hidden' }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            className="nsb-menu-item"
            onClick={() => {
              setSwitcher(null);
              onSearchTabs();
            }}
          >
            <Search size={13} />
            <span>Search tabs</span>
            <kbd className="nsb-menu-kbd">Ctrl K</kbd>
          </button>
          {(
            [
              ['new', Plus, 'New tab', 'Ctrl T', onNewTab],
              ['private', EyeOff, 'New private tab', 'Ctrl Shift N', () => void window.serica?.createPrivateTab?.()],
              null,
              ['history', History, 'History', 'Ctrl H', () => emit('serica:open-history')],
              ['downloads', Download, 'Downloads', 'Ctrl J', () => emit('serica:open-downloads')],
              ['extensions', Puzzle, 'Extensions', '', () => emit('serica:open-extensions')],
              null,
              ['ai', Bot, 'AI assistants', 'Ctrl Shift A', () => emit('serica:open-mcp', 'assistants')],
              ['shields', Shield, 'Serica Shields', '', () => emit('serica:open-shields')],
              ['theme', Palette, 'Theme Studio', '', () => emit('serica:open-theme-studio')],
              ['appearance', Paintbrush, 'Appearance', '', () => emit('serica:open-settings', 'appearance')],
              ['settings', Settings, 'Settings', 'Ctrl ,', () => emit('serica:open-settings')],
            ] as const
          ).map((item, k) =>
            item === null ? (
              <div key={`sep-${k}`} className="nsb-menu-sep" role="separator" />
            ) : (
              <button
                key={item[0]}
                type="button"
                role="menuitem"
                className="nsb-menu-item"
                onClick={() => {
                  setSwitcher(null);
                  item[4]();
                }}
              >
                {React.createElement(item[1], { size: 14 })}
                <span>{item[2]}</span>
                {item[3] && <kbd className="nsb-menu-kbd">{item[3]}</kbd>}
              </button>
            ),
          )}
          <div className="nsb-menu-sep" role="separator" />
          <div className="nsb-menu-label">
            <Layers size={12} aria-hidden="true" /> Spaces
          </div>
          {view.groups.map(({ profile, spaces }) => (
            <React.Fragment key={profile.id}>
              {profileCount > 1 && <div className="nsb-menu-label">{profile.name}</div>}
              {spaces.map((sp) => {
                const on = sp.id === state.activeSpaceId;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    className={`nsb-menu-item${on ? ' current' : ''}`}
                    onClick={() => {
                      setSwitcher(null);
                      if (!on) onSelectSpace(sp.id);
                    }}
                  >
                    <SpaceIcon space={sp} size={13} />
                    <span>{sp.name}</span>
                    {on && <span className="nsb-menu-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </React.Fragment>
          ))}
          {actions.createSpace && (
            <button
              type="button"
              role="menuitem"
              className="nsb-menu-item"
              onClick={() => {
                setSwitcher(null);
                void addSpace();
              }}
            >
              <Plus size={14} />
              <span>New space</span>
            </button>
          )}
        </div>
      )}

      {editingSpace && (
        <SpaceEditor
          key={editingSpace.id}
          space={editingSpace}
          icons={SPACE_ICON_NAMES}
          renderIcon={(icon, color) => <SpaceIcon space={{ icon, color, name: editingSpace.name }} size={16} />}
          onUpdate={(patch) => actions.updateSpace?.(editingSpace.id, patch)}
          onOpenTheme={() => window.dispatchEvent(new CustomEvent('serica:open-theme-studio'))}
          onClose={() => setEditingSpaceId(null)}
        />
      )}

      {menu && (
        <div
          ref={setMenuEl}
          className="nsb-menu"
          role="menu"
          style={{ left: menu.x, top: menu.y, width: MENU_WIDTH, visibility: menuReady ? 'visible' : 'hidden' }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {!menu.showSpaces ? (
            menuActions.map((action) => {
              const Icon = MENU_ICONS[action];
              return (
                <button
                  key={action}
                  type="button"
                  role="menuitem"
                  className={`nsb-menu-item ${action === 'close' ? 'danger' : ''}`}
                  disabled={action === 'move-to-space' && menuSpaces.length === 0}
                  onClick={() => runMenuAction(menu.item, action)}
                >
                  <Icon size={13} />
                  <span>{MENU_LABELS[action]}</span>
                  {action === 'move-to-space' && <ChevronRight size={13} className="nsb-menu-more" aria-hidden="true" />}
                </button>
              );
            })
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="nsb-menu-item nsb-menu-back"
                onClick={() => setMenu((m) => (m ? { ...m, showSpaces: false } : m))}
              >
                <ChevronLeft size={13} aria-hidden="true" />
                <span>Move to space</span>
              </button>
              {view.groups.map(({ profile, spaces }) =>
                spaces
                  .filter((s) => menuSpaces.includes(s))
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="menuitem"
                      className="nsb-menu-item"
                      onClick={() => {
                        actions.moveTab(moveToSpaceOp(menu.item, s.id));
                        setMenu(null);
                      }}
                    >
                      <SpaceIcon space={s} size={13} />
                      <span>{s.name}</span>
                      {profileCount > 1 && <span className="nsb-menu-hint">{profile.name}</span>}
                    </button>
                  )),
              )}
            </>
          )}
        </div>
      )}

      {preview.state && (
        <TabPreviewCard
          preview={preview.state}
          onMouseEnter={preview.cardProps.onMouseEnter}
          onMouseLeave={preview.cardProps.onMouseLeave}
        />
      )}
    </>
  );
});

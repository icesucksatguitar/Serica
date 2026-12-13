import { SpaceEditor } from './SpaceEditor';
import { SidebarLibrary } from './SidebarLibrary';
import { SidebarMedia } from './SidebarMedia';
import { isFreshTab, noteTabs } from '../utils/freshTabs';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Briefcase,
  Camera,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  Code,
  Coffee,
  Copy,
  Edit2,
  Folder,
  FolderOpen,
  FolderPlus,
  Flame,
  Gamepad2,
  Globe,
  GraduationCap,
  Heart,
  Home,
  Leaf,
  MoreHorizontal,
  Music,
  PanelLeftClose,
  Library,
  Pin,
  PinOff,
  Plus,
  Rocket,
  Sparkles,
  Star,
  Sun,
  StarOff,
  Ungroup,
  X,
  Columns2,
  AppWindow,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { SIDEBAR_EDGE_PX, sidebarVisibility } from '../shared/layout';
import { useSpaceSwipe } from '../hooks/useSpaceSwipe';
import { useSidebarDrag } from '../hooks/useSidebarDrag';
import { useHoverPreview } from '../hooks/useHoverPreview';
import { TabPreviewCard } from './TabPreviewCard';
import { SPACE_COLORS, SpaceMenu } from './SpaceMenu';
import { GuideTour, type GuideStep } from './GuideTour';
import { addSettledBlurListener } from '../utils/settledBlur';
import { liveChrome, prewarmPageUnderlay, setViewportHole, useElementHole, useViewportCovered, useViewportOverlay, type HoleRect } from '../hooks/useViewportOverlay';
import { layoutStore, useLayoutState } from '../layout/store';
import { SHELL_PAD } from '../layout/computeLayout';
import { bezier } from '../ui/tokens';
import { clampWidth } from '../layout/machine';

/** How long the pointer must be away before the sidebar hides. */
const HIDE_DELAY_MS = 100;
/** A sidebar just revealed stays at least this long (a pass over the edge). */
const MIN_SHOWN_MS = 150;
import {
  buildSidebarView,
  contextMenuActions,
  favoriteActivation,
  pageMenuOptions,
  tabPlacement,
  type TabPlacement,
  moveToSpaceOp,
  type SidebarItemKind,
  type SidebarItemRef,
  type SidebarMenuAction,
  type SidebarSource,
  type SidebarView,
} from '../utils/sidebarModel';
import type { FolderRecord, MoveOp, Profile, SidebarState, Space } from '../types';
import '../styles/sidebar.css';

export type { SidebarItemKind, SidebarItemRef } from '../utils/sidebarModel';

/**
 * Commands the sidebar issues. The names match `useBrowser()` so App can pass
 * `{ ...browser, openCommandBar }` directly.
 */
export interface SidebarActions {
  selectTab: (tabId: string, opts?: { keepUiFocus?: boolean }) => void;
  /** `keepUiFocus`: made from the open sidebar (see `selectSpaceHere`). */
  selectSpace: (spaceId: string, opts?: { keepUiFocus?: boolean }) => void;
  createTab: (url?: string, spaceId?: string) => unknown;
  closeTab: (tabId: string) => void;
  pinTab: (tabId: string) => unknown;
  unpinTab: (tabId: string) => unknown;
  addFavorite: (tabId: string) => unknown;
  removeFavorite: (favoriteId: string) => unknown;
  duplicateTab: (id: string, spaceId?: string) => unknown;
  moveTab: (op: MoveOp) => unknown;
  createFolder?: (spaceId: string, name: string) => unknown;
  updateFolder?: (folderId: string, patch: any) => unknown;
  deleteFolder?: (folderId: string) => unknown;
  moveTabToFolder?: (tabId: string, folderId: string | null) => unknown;
  /** Tab groups: a tab dropped and held on another (they share a new group, or join the target's). */
  groupTabs?: (targetId: string, draggedId: string) => Promise<{ ok: boolean; folder?: FolderRecord } | undefined> | unknown;
  moveFolder?: (folderId: string, toIndex: number) => unknown;
  /** Space management from the sidebar (no trip to Settings). */
  createSpace?: (name: string, color?: string) => Promise<Space | null | undefined> | unknown;
  updateSpace?: (spaceId: string, patch: { name?: string; icon?: string; color?: string }) => unknown;
  deleteSpace?: (spaceId: string) => unknown;
  reorderSpace?: (spaceId: string, toIndex: number) => unknown;
  /** New tab control (R12.8): App opens the Command_Bar, which creates the tab in the active space. */
  openCommandBar: () => void;
}

type ExtraProps = React.HTMLAttributes<HTMLElement> & { draggable?: boolean; [data: `data-${string}`]: unknown };

export interface SidebarProps {
  /** Live browser state (`useBrowser().state`). */
  state: SidebarSource;
  actions: SidebarActions;
  /** `settings.sidebarExpanded`. */
  expanded: boolean;
  /** `settings.sidebarAutoHide`. */
  autoHide: boolean;
  /** Custom sidebar width in px (defaults to 240). */
  sidebarWidth?: number;
  /** Live width change during drag resize. */
  onUpdateSidebarWidth?: (width: number) => void;
  /** Persists through the settings IPC (`useSettings().updateSettings` or `updateSidebarState`). */
  onUpdateSidebarState: (patch: Partial<SidebarState>) => void;

  // Extension points (drag and drop, hover previews). Handlers returned here
  // run before the sidebar's own handlers for the same event; calling
  // `preventDefault()` in one skips the sidebar's handler.
  /** Extra attributes/handlers for each favorite, pinned or Today item. */
  itemProps?: (item: SidebarItemRef) => ExtraProps;
  /** Extra attributes/handlers for each section's list container (drop zones). */
  sectionProps?: (section: SidebarItemKind) => ExtraProps;
  /** Extra attributes/handlers for each Space_Switcher icon (drop onto a space). */
  spaceProps?: (space: Space) => ExtraProps;
  /** Rendered at the end of a section's list (for example a drop indicator). */
  renderSectionExtras?: (section: SidebarItemKind) => React.ReactNode;
  /** Overlays rendered inside the sidebar (for example a hover preview card). */
  children?: React.ReactNode;
  className?: string;
  /** Opened from the toolbar or Ctrl+S: stays open until dismissed. */
  pinnedOpen?: boolean;
  /** Asks App to close a pinned-open sidebar (Esc, click outside, a tab picked). */
  onRequestClose?: () => void;
  /** The active tab is a web page (uses flush webpage chrome styling). */
  onWebpage?: boolean;
  /** A live web page is on screen (a native view the sidebar is cut out of). */
  livePage?: boolean;
  /** Size of the sidebar's contents relative to the default (Settings → Sizes). */
  scale?: number;
  /** Called with whether the sidebar is on screen (auto-hide mode). */
  onShownChange?: (shown: boolean) => void;
  /** Whether background tabs show thumbnail previews on hover. */
  hoverPreviews?: boolean;
  /** Which window edge the sidebar attaches to. */
  side?: 'left' | 'right';
  /** Site controls, when the layout makes the sidebar their host (top bar hidden). */
  siteControls?: React.ReactNode;
}

// ---------------------------------------------------------------------------
// Small helpers

const SPACE_ICONS: Record<string, LucideIcon> = {
  Home,
  Briefcase,
  BookOpen,
  GraduationCap,
  Code,
  Coffee,
  Music,
  Gamepad2,
  Camera,
  Heart,
  Star,
  Sparkles,
  Rocket,
  Compass,
  Globe,
  Leaf,
  Sun,
  Flame,
  Folder,
};
export const SPACE_ICON_NAMES = Object.keys(SPACE_ICONS);

export const SpaceIcon: React.FC<{ space: Pick<Space, 'icon' | 'name' | 'color'>; size?: number }> = ({
  space,
  size = 14,
}) => {
  const Icon = SPACE_ICONS[space.icon];
  return (
    <span className="nsb-space-icon" style={{ color: space.color }} aria-hidden="true">
      {Icon ? <Icon size={size} /> : <span className="nsb-space-letter">{(space.name || '?').charAt(0).toUpperCase()}</span>}
    </span>
  );
};

const Favicon: React.FC<{ src?: string; size?: number }> = ({ src, size = 16 }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <Globe size={size - 2} className="nsb-favicon-fallback" aria-hidden="true" />;
  return <img src={src} alt="" width={size} height={size} className="nsb-favicon" onError={() => setFailed(true)} />;
};


const HANDLER_KEYS = [
  'onClick',
  'onContextMenu',
  'onMouseEnter',
  'onMouseLeave',
  'onPointerDown',
  'onKeyDown',
  'onDragStart',
  'onDragOver',
  'onDragLeave',
  'onDrop',
  'onDragEnd',
] as const;

/** Merges extension props over base props; extension handlers run first, then the base ones. */
function mergeProps<T extends Record<string, any>>(base: T, extra?: ExtraProps): T {
  if (!extra) return base;
  const out: Record<string, any> = { ...base, ...extra };
  for (const key of HANDLER_KEYS) {
    const a = (extra as any)[key];
    const b = (base as any)[key];
    if (typeof a === 'function' && typeof b === 'function') {
      out[key] = (e: React.SyntheticEvent) => {
        a(e);
        if (!e.defaultPrevented) b(e);
      };
    }
  }
  if (base.className || extra.className) out.className = [base.className, extra.className].filter(Boolean).join(' ');
  if (base.style || extra.style) out.style = { ...base.style, ...extra.style };
  return out as T;
}

/** A tab's place outside the plain list: the half of a split it is in, or its own window. */
export const PlacementMark: React.FC<{ placement: TabPlacement }> = ({ placement }) => {
  if (placement.detached) {
    return (
      <span className="nsb-place-mark" title="In its own window" aria-label="In its own window">
        <AppWindow size={12} strokeWidth={2} />
      </span>
    );
  }
  const sp = placement.split;
  if (!sp) return null;
  const label = `Split view, ${sp.side} side, with ${sp.partnerTitle}`;
  return (
    <span className={`nsb-place-mark split${sp.onScreen ? ' on' : ''}`} title={label} aria-label={label}>
      <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
        <rect x="0.75" y="0.75" width="12.5" height="10.5" rx="2.25" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <rect x={sp.side === 'left' ? 2.25 : 7.75} y="2.25" width="4" height="7.5" rx="1" fill="currentColor" />
      </svg>
    </span>
  );
};

/** Split view and own-window actions of a tab's menu (sidebar and top strip). */
export function runPageMenuAction(item: SidebarItemRef, action: 'split' | 'new-window' | 'back-to-window', activeTabId?: string | null): void {
  const id = item.tab?.id ?? item.id;
  const api = window.serica;
  if (action === 'split' && activeTabId) void api?.splitTabs?.(id, activeTabId, false);
  if (action === 'new-window') void api?.detachTab?.(id);
  if (action === 'back-to-window') void api?.reattachTab?.(id);
}

export const MENU_LABELS: Record<SidebarMenuAction, string> = {
  pin: 'Pin',
  unpin: 'Unpin',
  'add-favorite': 'Add to favorites',
  'remove-favorite': 'Remove from favorites',
  'move-to-space': 'Move to space',
  'move-to-folder': 'Move to folder',
  duplicate: 'Duplicate',
  split: 'Open in split view',
  'new-window': 'Move to new window',
  'back-to-window': 'Move back to this window',
  close: 'Close',
};

export const MENU_ICONS: Record<SidebarMenuAction, LucideIcon> = {
  pin: Pin,
  unpin: PinOff,
  'add-favorite': Star,
  'remove-favorite': StarOff,
  'move-to-space': ArrowRightLeft,
  'move-to-folder': Folder,
  duplicate: Copy,
  split: Columns2,
  'new-window': AppWindow,
  'back-to-window': Undo2,
  close: X,
};

interface MenuState {
  item: SidebarItemRef;
  x: number;
  y: number;
  showSpaces: boolean;
  showFolders?: boolean;
}

interface FolderMenuState {
  folder: FolderRecord;
  x: number;
  y: number;
}

interface SpaceMenuState {
  spaceId: string;
  x: number;
  y: number;
}

/** Keeps a menu of `width` x `height` inside the window. */
const clampMenu = (x: number, y: number, width = MENU_WIDTH, height = 300) => ({
  x: Math.max(4, Math.min(x, window.innerWidth - width - 4)),
  y: Math.max(4, Math.min(y, window.innerHeight - height - 4)),
});

const MENU_WIDTH = 210;
/** Width of the sidebar while the Library is open. */
const LIBRARY_WIDTH = 400;

const SIDEBAR_GUIDE: GuideStep[] = [
  {
    // The dots appear once there is more than one space; until then, the
    // sidebar's foot where they will be.
    target: ['.nsb-space-dots', '.nsb-foot'],
    title: 'Your spaces',
    body: 'Each space keeps its own tabs and gets a dot down here. Click a dot to switch, or swipe sideways with two fingers anywhere on the sidebar.',
  },
  {
    target: '.nsb-foot-btn[aria-label="New space"]',
    title: 'Add a space',
    body: 'The + starts a new space and lets you name it straight away.',
  },
  {
    target: '.nsb-header',
    title: 'Space actions',
    body: 'Double-click the name to edit the space: its name, icon, color and theme. The ⋯ button (or a right-click on a space) also moves it, adds a folder or deletes it.',
  },
  {
    target: '.nsb-pinned-section-header',
    title: 'Pinned and folders',
    body: 'Drag a tab up here to keep it. Drop it onto a folder to file it; the folder lights up when it will land there.',
  },
  {
    target: '.nsb-today-section-header',
    title: 'Today',
    body: 'Tabs you open land here (Ctrl+T). Old ones are archived after a while, which you can change in Settings.',
  },
];
const SIDEBAR_GUIDE_KEY = 'serica_sidebar_guide_v1';

// ---------------------------------------------------------------------------

const SidebarImpl: React.FC<SidebarProps> = ({
  state,
  actions,
  expanded,
  autoHide,
  sidebarWidth,
  onUpdateSidebarWidth,
  onUpdateSidebarState,
  itemProps,
  sectionProps,
  spaceProps,
  renderSectionExtras,
  children,
  className,
  pinnedOpen = false,
  onRequestClose,
  onWebpage,
  livePage = false,
  scale = 1,
  onShownChange,
  hoverPreviews = true,
  side = 'left',
  siteControls,
}) => {
  // --- Sidebar Resizing (R12.11) -------------------------------------------
  const [isResizing, setIsResizing] = useState(false);
  const startXRef = useRef(0);
  // The Library opens inside the sidebar, which widens to give its list room
  // (see openLibrary: the page beside it is covered by its capture meanwhile).
  const [libraryOpen, setLibraryOpen] = useState(false);
  const effWidth = libraryOpen ? Math.max(sidebarWidth ?? 240, LIBRARY_WIDTH) : sidebarWidth ?? 240;
  const startWidthRef = useRef(sidebarWidth ?? 240);

  const handleResizeStart = (e: React.MouseEvent) => {
    if (!expanded) return;
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
    startXRef.current = e.clientX;
    startWidthRef.current = sidebarWidth ?? 240;
    layoutStore.send('DRAG_START');
  };

  useEffect(() => {
    if (!isResizing) return;
    document.body.classList.add('sidebar-resizing-active');

    // At most one width update per frame: each one re-renders the app and
    // re-cuts the page's clip, so mouse events faster than the display
    // (high-polling mice) would otherwise queue up work and stutter.
    let frame = 0;
    let pendingWidth: number | null = null;
    const widthAt = (clientX: number) =>
      clampWidth(startWidthRef.current + (side === 'right' ? startXRef.current - clientX : clientX - startXRef.current));

    const onMouseMove = (e: MouseEvent) => {
      pendingWidth = widthAt(e.clientX);
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (pendingWidth !== null) layoutStore.send('DRAG_MOVE', { width: pendingWidth });
        pendingWidth = null;
      });
    };

    const onMouseUp = (e: MouseEvent) => {
      cancelAnimationFrame(frame);
      frame = 0;
      pendingWidth = null;
      setIsResizing(false);
      document.body.classList.remove('sidebar-resizing-active');
      const finalWidth = widthAt(e.clientX);
      layoutStore.send('DRAG_MOVE', { width: finalWidth });
      layoutStore.send('DRAG_END');
      onUpdateSidebarState({ sidebarWidth: finalWidth });
    };

    const cancelResize = () => {
      setIsResizing(false);
      document.body.classList.remove('sidebar-resizing-active');
      layoutStore.send('DRAG_END');
    };
    const onVisibility = () => {
      if (document.hidden) cancelResize();
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', cancelResize);
    window.addEventListener('pointercancel', cancelResize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      layoutStore.send('DRAG_END');
      document.body.classList.remove('sidebar-resizing-active');
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', cancelResize);
      window.removeEventListener('pointercancel', cancelResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isResizing, onUpdateSidebarWidth, onUpdateSidebarState, side]);

  // Drag and drop (R17): renders the optimistic layout while dragging/committing.
  const drag = useSidebarDrag(state, actions.moveTab, (targetId, draggedId) => {
    const wasGrouped = !!state.tabs.find((t) => t.id === targetId)?.folderId;
    void Promise.resolve(actions.groupTabs?.(targetId, draggedId)).then((res) => {
      const folder = (res as { folder?: FolderRecord } | undefined)?.folder;
      // A new group starts with its name ready to type.
      if (folder && !wasGrouped) {
        setRenamingFolderId(folder.id);
        setRenameValue(folder.name);
      }
    });
  });
  // Tab groups move as a unit: their header is dragged among the groups.
  const folderDrag = useRef<{ id: string; y: number; moved: boolean } | null>(null);
  const [folderDrop, setFolderDrop] = useState<{ id: string; index: number } | null>(null);
  const suppressFolderClick = useRef(false);
  const folderHeaderDrag = (folder: FolderRecord, inert: boolean): React.HTMLAttributes<HTMLDivElement> =>
    inert || renamingFolderId === folder.id
      ? {}
      : {
          onPointerDown: (e) => {
            if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
            folderDrag.current = { id: folder.id, y: e.clientY, moved: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          },
          onPointerMove: (e) => {
            const d = folderDrag.current;
            if (!d || (!d.moved && Math.abs(e.clientY - d.y) < 4)) return;
            d.moved = true;
            const others = Array.from(
              e.currentTarget.closest('.nsb-pinned-container')?.querySelectorAll<HTMLElement>(':scope > .nsb-folder[data-folder-id]') ?? [],
            ).filter((el) => el.getAttribute('data-folder-id') !== d.id);
            const index = others.filter((el) => {
              const r = el.getBoundingClientRect();
              return r.top + r.height / 2 < e.clientY;
            }).length;
            setFolderDrop((cur) => (cur?.index === index && cur.id === d.id ? cur : { id: d.id, index }));
          },
          onPointerUp: () => {
            const d = folderDrag.current;
            folderDrag.current = null;
            if (d?.moved) {
              suppressFolderClick.current = true;
              window.setTimeout(() => (suppressFolderClick.current = false), 0);
              if (folderDrop?.id === d.id) actions.moveFolder?.(d.id, folderDrop.index);
            }
            setFolderDrop(null);
          },
          onPointerCancel: () => {
            folderDrag.current = null;
            setFolderDrop(null);
          },
        };
  const view = useMemo(() => buildSidebarView(drag.displayState), [drag.displayState]);
  noteTabs(state.tabs.map((t) => t.id));
  const { activeSpaceId, activeTabId } = state;

  // --- Auto-hide (R12.4) -----------------------------------------------------
  // Only whether the pointer is at the window's active edge matters, so the
  // position is kept as "at the edge" (0) or "elsewhere" (edge + 1): moving
  // the mouse anywhere else no longer re-renders the whole sidebar per event.
  const [pointerX, setPointerXRaw] = useState<number | null>(null);
  const setPointerX = useCallback((x: number | null) => {
    if (x === null) {
      setPointerXRaw(null);
      return;
    }
    const dist = side === 'right' ? window.innerWidth - x : x;
    setPointerXRaw(dist <= SIDEBAR_EDGE_PX ? 0 : SIDEBAR_EDGE_PX + 1);
  }, [side]);
  const [overSidebar, setOverSidebar] = useState(false);
  const [autoHideRevealed, setAutoHideRevealed] = useState(false);
  const revealedRef = useRef(false);
  revealedRef.current = autoHideRevealed;
  const autoHideRevealedAtRef = useRef<number>(0);
  const autoHideTimerRef = useRef<number | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [folderMenu, setFolderMenu] = useState<FolderMenuState | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [spaceMenu, setSpaceMenu] = useState<SpaceMenuState | null>(null);
  const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
  const [spaceNameDraft, setSpaceNameDraft] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);

  const isMenuOrDragOpen = menu !== null || folderMenu !== null || spaceMenu !== null || drag.dragging;

  const revealSidebar = useCallback(() => {
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    autoHideRevealedAtRef.current = Date.now();
    setAutoHideRevealed(true);
  }, []);

  const scheduleHideSidebar = useCallback((delay = HIDE_DELAY_MS) => {
    if (menu !== null || folderMenu !== null || spaceMenu !== null || drag.dragging) return;
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
    }
    // The slide out runs over a snapshot of the page: take it during the delay.
    if (livePage) prewarmPageUnderlay();
    autoHideTimerRef.current = window.setTimeout(() => {
      const elapsed = Date.now() - autoHideRevealedAtRef.current;
      if (elapsed < MIN_SHOWN_MS) {
        autoHideTimerRef.current = window.setTimeout(() => {
          setAutoHideRevealed(false);
          autoHideTimerRef.current = null;
        }, MIN_SHOWN_MS - elapsed);
      } else {
        setAutoHideRevealed(false);
        autoHideTimerRef.current = null;
      }
    }, delay);
  }, [menu, folderMenu, spaceMenu, drag.dragging, livePage]);

  const cancelHideSidebar = useCallback(() => {
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!autoHide) return;
    const targetWidth = (expanded ? (sidebarWidth ?? 240) : 56) + 24;
    const onMove = (e: MouseEvent) => {
      setPointerX(e.clientX);
      const atEdge = side === 'right' ? window.innerWidth - e.clientX <= SIDEBAR_EDGE_PX : e.clientX <= SIDEBAR_EDGE_PX;
      const pastExit = side === 'right' ? e.clientX < window.innerWidth - targetWidth : e.clientX > targetWidth;
      if (atEdge) {
        if (!revealedRef.current) revealSidebar();
      } else if (pastExit && !overSidebar) {
        // Once per exit, not per event: each call also starts a page capture.
        if (revealedRef.current && autoHideTimerRef.current === null) scheduleHideSidebar();
      } else if (autoHideTimerRef.current !== null) {
        cancelHideSidebar();
      }
    };
    const onLeave = () => {
      setPointerX(null);
      scheduleHideSidebar(HIDE_DELAY_MS);
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onLeave);
    const removeBlur = addSettledBlurListener(onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      removeBlur();
      if (autoHideTimerRef.current !== null) {
        window.clearTimeout(autoHideTimerRef.current);
      }
    };
  }, [autoHide, expanded, sidebarWidth, side, overSidebar, setPointerX, revealSidebar, scheduleHideSidebar, cancelHideSidebar]);

  useEffect(() => {
    if (!spaceMenu) return;
    const close = () => setSpaceMenu(null);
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
  }, [spaceMenu]);

  useEffect(() => {
    if (!folderMenu) return;
    const close = () => setFolderMenu(null);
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
  }, [folderMenu]);

  // An open context menu keeps an auto-hidden sidebar visible.
  // An active drag keeps it visible too.
  const isOverOrActive = overSidebar || isResizing || isMenuOrDragOpen || autoHideRevealed || guideOpen;
  const visible = sidebarVisibility(autoHide, pointerX, isOverOrActive);
  // Layout comes from the store (src/layout): open, the sidebar docks
  // beside the page; the pointer at the edge peeks it over a frozen snapshot
  // of the page. Nothing is drawn over a live page (DECISIONS D3, D4).
  const phase = useLayoutState().sidebar.phase;
  useEffect(() => {
    if (!autoHide) return;
    layoutStore.send(visible ? 'HOVER_EDGE' : 'LEAVE');
  }, [autoHide, visible]);
  // A peek or a resize draws the sidebar over the page. With the live
  // interface layer (ui_layer.rs) the page stays live beside it; otherwise
  // the page is frozen meanwhile.
  const live = liveChrome();
  const peeking = phase === 'peeking' || phase === 'resizingPeek';
  useViewportOverlay(Boolean(livePage) && !live && autoHide && (peeking || phase === 'resizing'));
  const pageCovered = useViewportCovered();
  const shown = !autoHide || (phase !== 'closed' && phase !== 'closing' && (!peeking || !livePage || live || pageCovered));
  const webpage = Boolean(onWebpage ?? livePage);
  // The slide (a CSS transform) has finished: the machine settles, and a
  // closed sidebar gives its room back to the page.
  const onSlideEnd = (e: React.TransitionEvent<HTMLElement>) => {
    if (e.target === e.currentTarget && e.propertyName === 'transform') layoutStore.send('ANIMATION_END');
  };

  // Opening or closing the Library changes the sidebar's width, and the page's
  // cut-out has to follow. The strip between the two widths is covered with a
  // capture of the page first, so for the moment the sidebar and the cut-out
  // disagree it shows the page, never the empty (black) page area.
  const openLibrary = async (next: boolean) => {
    setLibraryOpen(next);
  };
  // The Library's first open used to stall a frame (~150 ms) while its code
  // and styles ran for the first time. It is rendered once, hidden and off
  // screen, when the browser is idle after start, so the real first open
  // is as quick as every later one.
  const [libraryWarm, setLibraryWarm] = useState(false);
  useEffect(() => {
    const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
    const start = window.setTimeout(() => {
      if (idle) idle(() => setLibraryWarm(true), { timeout: 4000 });
      else setLibraryWarm(true);
    }, 2500);
    return () => window.clearTimeout(start);
  }, []);
  useEffect(() => {
    if (!libraryWarm) return;
    const t = window.setTimeout(() => setLibraryWarm(false), 600);
    return () => window.clearTimeout(t);
  }, [libraryWarm]);
  // The Library is wider than the sidebar (or opens beside the rail) and
  // covers part of the page: the page is frozen while it's open.
  useViewportOverlay(Boolean(livePage) && !live && libraryOpen && (!autoHide || LIBRARY_WIDTH > (sidebarWidth ?? 240)));
  // When sidebar closes, reset Library so reopening always shows the tabs list.
  useEffect(() => {
    if (!shown && libraryOpen) setLibraryOpen(false);
  }, [shown, libraryOpen]);
  // Escape inside Library returns to tabs before dismissing sidebar.
  useEffect(() => {
    if (!libraryOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        void openLibrary(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [libraryOpen]);

  // The top bar's left buttons (sidebar toggle, back/forward/reload/home,
  // new tab) move into the open sidebar's toolbar row. Clear absorption
  // immediately if switching to the docked collapsed rail (`!autoHide`).
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--sidebar-cover-right', autoHide && side === 'right' && shown ? `${effWidth + SHELL_PAD}px` : '0px');
    root.classList.toggle('sidebar-covering-right', autoHide && side === 'right' && shown);
    if (!autoHide || side === 'right') {
      root.style.removeProperty('--sidebar-cover');
      root.classList.remove('sidebar-covering');
      onShownChange?.(side === 'right' ? shown : false);
      return;
    }
    root.style.setProperty('--sidebar-cover', shown ? `${effWidth}px` : '0px');
    root.classList.toggle('sidebar-covering', shown);
    onShownChange?.(shown);
  }, [autoHide, side, shown, effWidth, onShownChange]);
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty('--sidebar-cover');
      document.documentElement.style.removeProperty('--sidebar-cover-right');
      document.documentElement.classList.remove('sidebar-covering', 'sidebar-covering-right');
    },
    [],
  );

  // --- Hover previews (R18.1, R18.2) -------------------------------------------
  // Nothing shows while dragging, while a context menu is open or while the sidebar is hidden.
  const preview = useHoverPreview(!hoverPreviews || drag.dragging || menu !== null || folderMenu !== null || spaceMenu !== null || !shown);
  // Menus show through the live page too.
  const [menuEl, setMenuEl] = useState<HTMLDivElement | null>(null);
  const [folderMenuEl, setFolderMenuEl] = useState<HTMLDivElement | null>(null);
  const menuReady = useElementHole('sidebar-menu', menu ? menuEl : null);
  const folderMenuReady = useElementHole('sidebar-folder-menu', folderMenu ? folderMenuEl : null);
  const [spaceMenuEl, setSpaceMenuEl] = useState<HTMLDivElement | null>(null);
  const spaceMenuReady = useElementHole('sidebar-space-menu', spaceMenu ? spaceMenuEl : null);

  // Hides the sidebar now (a pick was made or it was dismissed).
  const dismiss = useCallback(() => {
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    setAutoHideRevealed(false);
    setOverSidebar(false);
    setPointerX(null);
    onRequestClose?.();
  }, [onRequestClose]);

  // Over a live page the UI gets no pointer events (the page is a separate
  // native window), so it cannot see the pointer leave the sidebar or click
  // the page. While the sidebar is open there, the OS cursor is polled: once
  // it has been inside the sidebar and then stays outside it (and its menus
  // and hover card) for HIDE_DELAY_MS, the sidebar hides, however it opened.
  // A sidebar opened from the keyboard with the pointer already on the page
  // waits until the pointer has visited it.
  const busyRef = useRef(false);
  busyRef.current = isMenuOrDragOpen || creatingFolder || renamingFolderId !== null || renamingSpaceId !== null || guideOpen;

  // The guide plays the first time the sidebar opens, and on request (Settings).
  useEffect(() => {
    const onGuide = (e: Event) => {
      if ((e as CustomEvent).detail === 'sidebar') setGuideOpen(true);
    };
    window.addEventListener('serica:guide', onGuide);
    return () => window.removeEventListener('serica:guide', onGuide);
  }, []);
  useEffect(() => {
    if (!shown) return;
    // Another tour is on screen (the first-run product tour opens the
    // sidebar in one of its steps): don't start on top of it. The guide
    // stays unplayed and comes up the next time the sidebar opens.
    if (document.querySelector('.guide-layer')) return;
    try {
      if (localStorage.getItem(SIDEBAR_GUIDE_KEY)) return;
      localStorage.setItem(SIDEBAR_GUIDE_KEY, '1');
    } catch {
      return;
    }
    setGuideOpen(true);
  }, [shown]);
  const hidePreview = preview.hide;
  const previewKey = preview.state?.target.key;
  useEffect(() => {
    // The hovered item was closed or moved out of view.
    if (!previewKey) return;
    const present = [view.favorites, view.pinned, view.today].some((list) => list.some((i) => i.id === previewKey));
    if (!present) hidePreview();
  }, [view, previewKey, hidePreview]);
  /** Drag handlers, then preview handlers (both chain; neither prevents default), then extensions. */
  const itemExtraProps = (item: SidebarItemRef): ExtraProps =>
    mergeProps(drag.itemProps(item) as ExtraProps, preview.itemProps(item) as ExtraProps);

  // --- Space switches made here keep focus in the sidebar ---------------------
  // The page a switch brings on screen would otherwise take keyboard focus,
  // and with it the touchpad's scroll and swipe input: the next swipe over
  // the sidebar went to the page instead, until the sidebar was clicked. The
  // backend leaves focus in the UI (`keepUiFocus`) until the sidebar closes,
  // then the page gets it, unless the UI moved on to something with focus of
  // its own (the address bar, say).
  const keptFocusRef = useRef(false);
  const selectSpaceHere = useCallback(
    (spaceId: string) => {
      keptFocusRef.current = true;
      actions.selectSpace(spaceId, { keepUiFocus: true });
    },
    [actions],
  );
  const releaseFocus = useCallback(() => {
    if (!keptFocusRef.current) return;
    keptFocusRef.current = false;
    const el = document.activeElement;
    const uiIdle = !el || el === document.body || el.closest('.nsb') !== null;
    void window.serica?.focusPage?.(uiIdle)?.catch(() => {});
  }, []);
  useEffect(() => {
    if (!shown) releaseFocus();
  }, [shown, releaseFocus]);
  useEffect(() => releaseFocus, [releaseFocus]);

  // --- Swipe between spaces (R13.3) -------------------------------------------
  // Panes: previous, current and next space on a horizontal track. useSpaceSwipe
  // moves the track by ref; the current pane is the only interactive one.
  const rootRef = useRef<HTMLElement>(null);

  // The auto-hidden sidebar over a live page: the interface is uncovered in
  // the sidebar's rectangle, the region sliding along the same curve as the
  // CSS slide. A plain backplate in the sidebar's colour sits under the
  // sliding panel for the whole slide, so where the region and the CSS land
  // on different frames, the region shows the panel's colour, never a gap.
  const overPage = live && Boolean(livePage) && autoHide;
  const [plate, setPlate] = useState(false);
  const holeOpen = useRef(false);
  useEffect(() => {
    if (!overPage) {
      if (holeOpen.current) {
        holeOpen.current = false;
        void setViewportHole('sidebar', [0, 0, 0, 0], { remove: true });
      }
      setPlate(false);
      return;
    }
    const w = effWidth + 1; // its border
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const full: HoleRect = side === 'right' ? [vw - w, 0, w, vh] : [0, 0, w, vh];
    // Where the CSS slide starts and ends: 40px past the edge (sidebar3.css). The same
    // distance, time and curve as the CSS, or the part over the page parts from the rest.
    const gone: HoleRect = side === 'right' ? [vw + 39, 0, -39, vh] : [0, 0, -39, vh];
    if (shown) {
      setPlate(true);
      const first = !holeOpen.current;
      // The panel and its backplate paint first (still under the page).
      let raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          raf = 0;
          holeOpen.current = true;
          void setViewportHole('sidebar', full, first ? { from: gone, ms: 320, ease: [...bezier.out] } : undefined);
        });
      });
      return () => {
        if (raf) cancelAnimationFrame(raf);
      };
    }
    if (!holeOpen.current) {
      setPlate(false);
      return;
    }
    holeOpen.current = false;
    let alive = true;
    void setViewportHole('sidebar', gone, { remove: true, ms: 240, ease: [...bezier.out] }).finally(() => {
      if (alive) setPlate(false);
    });
    return () => {
      alive = false;
    };
  }, [overPage, shown, effWidth, side]);
  useEffect(
    () => () => {
      if (holeOpen.current) void setViewportHole('sidebar', [0, 0, 0, 0], { remove: true });
    },
    [],
  );
  // The docked sidebar's Library is wider than the sidebar and runs over the page.
  useElementHole('sidebar-library', live && livePage && !autoHide && libraryOpen ? rootRef.current : null, 0, String(effWidth));
  const trackRef = useRef<HTMLDivElement>(null);
  const swipeOrder = useMemo(() => view.spaceOrder.map((s) => ({ id: s.id, color: s.color })), [view.spaceOrder]);
  const outgoing = useSpaceSwipe({
    rootRef,
    trackRef,
    order: swipeOrder,
    activeId: activeSpaceId,
    blocked: drag.dragging || menu !== null || folderMenu !== null || spaceMenu !== null || renamingSpaceId !== null,
    onCommit: selectSpaceHere,
    onStart: hidePreview,
  });
  const activeIndex = view.spaceOrder.findIndex((s) => s.id === activeSpaceId);
  const prevId =
    outgoing?.side === 'prev' ? outgoing.id : activeIndex > 0 ? view.spaceOrder[activeIndex - 1].id : undefined;
  const nextId =
    outgoing?.side === 'next'
      ? outgoing.id
      : activeIndex >= 0 && activeIndex < view.spaceOrder.length - 1
        ? view.spaceOrder[activeIndex + 1].id
        : undefined;
  const displayState = drag.displayState;
  // The neighbour panes only matter while the sidebar is on screen (a swipe or
  // a slide between spaces). While it is hidden, every tab update (titles and
  // favicons change constantly while pages load) would otherwise rebuild and
  // re-render three full lists instead of one. `visible` turns true before
  // `shown` (which waits on the page's clip), so they are ready by the slide.
  const withNeighbours = visible || shown;
  const prevView = useMemo(
    () => (withNeighbours && prevId ? buildSidebarView({ ...displayState, activeSpaceId: prevId }) : null),
    [displayState, prevId, withNeighbours],
  );
  const nextView = useMemo(
    () => (withNeighbours && nextId ? buildSidebarView({ ...displayState, activeSpaceId: nextId }) : null),
    [displayState, nextId, withNeighbours],
  );
  // Favorites belong to the profile: static above the track unless a neighbour has another profile.
  const profileOfSpace = new Map(view.groups.flatMap((g) => g.spaces.map((s) => [s.id, g.profile.id] as const)));
  const ownProfile = profileOfSpace.get(activeSpaceId);
  const favoritesInPanes = [prevId, nextId].some((id) => id !== undefined && profileOfSpace.get(id) !== ownProfile);

  // --- Context menu (R12.10) --------------------------------------------------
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

  const openMenu = (item: SidebarItemRef, x: number, y: number) => {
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
      case 'remove-favorite':
        actions.removeFavorite(item.id);
        break;
      case 'duplicate':
        actions.duplicateTab(item.id, item.kind === 'favorite' ? activeSpaceId : undefined);
        break;
      case 'split':
      case 'new-window':
      case 'back-to-window':
        runPageMenuAction(item, action, activeTabId);
        break;
      case 'close':
        if (item.kind === 'favorite') {
          if (item.tab) actions.closeTab(item.tab.id);
        } else {
          actions.closeTab(item.id);
        }
        break;
      case 'move-to-space':
        setMenu((m) => (m ? { ...m, showSpaces: true } : m));
        return;
      case 'move-to-folder':
        setMenu((m) => (m ? { ...m, showFolders: true } : m));
        return;
    }
    setMenu(null);
  };

  // --- Folders and spaces, managed in place ------------------------------------
  /** New folder (optionally holding a tab), named in place right away. */
  const createFolderAndRename = async (tabId?: string) => {
    const res: any = await actions.createFolder?.(activeSpaceId, 'New Folder');
    const folderId: string | undefined = res?.folder?.id ?? res?.id;
    if (!folderId) return;
    if (tabId) await actions.moveTabToFolder?.(tabId, folderId);
    setRenamingFolderId(folderId);
    setRenameValue('New Folder');
  };

  const openSpaceMenu = (spaceId: string, x: number, y: number) => {
    setMenu(null);
    setFolderMenu(null);
    setSpaceMenu({ spaceId, ...clampMenu(x, y, MENU_WIDTH, 320) });
  };

  // The space being edited in its window (double-click the space's name).
  const [editingSpaceId, setEditingSpaceId] = useState<string | null>(null);
  const editingSpace = editingSpaceId ? state.spaces.find((s) => s.id === editingSpaceId) : undefined;

  const startRenameSpace = (space: Space) => {
    setSpaceNameDraft(space.name);
    setRenamingSpaceId(space.id);
  };

  const commitRenameSpace = () => {
    const id = renamingSpaceId;
    setRenamingSpaceId(null);
    if (!id) return;
    const name = spaceNameDraft.trim();
    const current = state.spaces.find((s) => s.id === id);
    if (name && current && name !== current.name) actions.updateSpace?.(id, { name });
  };

  /** "+" in the switcher: a new space, active at once, named in place. */
  const addSpace = async () => {
    const taken = new Set(state.spaces.map((s) => s.name));
    let n = state.spaces.length + 1;
    while (taken.has(`Space ${n}`)) n += 1;
    const created: any = await actions.createSpace?.(`Space ${n}`);
    if (created?.id) {
      setSpaceNameDraft(created.name);
      setRenamingSpaceId(created.id);
    }
  };

  // --- Activation -------------------------------------------------------------
  const activate = (item: SidebarItemRef) => {
    // Keep hover sidebar open until cursor actually leaves it; only hold UI focus when autoHide is active.
    const focusOpt = autoHide ? { keepUiFocus: true } : undefined;
    if (autoHide) keptFocusRef.current = true;
    if (item.kind === 'favorite' && item.favorite) {
      const target = favoriteActivation(item.favorite, state.tabs, activeSpaceId);
      if (target.type === 'select') actions.selectTab(target.tabId, focusOpt);
      else actions.createTab(target.url, target.spaceId);
      return;
    }
    // Unloaded pinned tabs load their saved URL when selected (R15.4).
    actions.selectTab(item.id, focusOpt);
  };

  const itemBaseProps = (item: SidebarItemRef) => ({
    role: 'button',
    tabIndex: 0,
    'data-sidebar-item': item.kind,
    'data-sidebar-id': item.id,
    'data-sidebar-index': item.index,
    // aria-label, not title: a native tooltip would cover the hover preview card.
    'aria-label': item.title || item.url || 'New Tab',
    onClick: () => activate(item),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate(item);
      } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        openMenu(item, r.left + 12, r.bottom);
      }
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      openMenu(item, e.clientX, e.clientY);
    },
  });

  const isActiveItem = (item: SidebarItemRef) =>
    item.tab !== undefined && item.tab.id === activeTabId;

  // Flowing vertical highlight that slides between tabs inside the current space pane.
  const currentPaneRef = useRef<HTMLDivElement>(null);
  const [paneScrollTop, setPaneScrollTop] = useState(0);
  const [paneHeight, setPaneHeight] = useState(720);
  const paneScrollRaf = useRef(0);
  const onPaneScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (paneScrollRaf.current) return;
    paneScrollRaf.current = requestAnimationFrame(() => {
      paneScrollRaf.current = 0;
      setPaneScrollTop(el.scrollTop);
      setPaneHeight(el.clientHeight || 720);
    });
  }, []);
  useEffect(() => () => {
    if (paneScrollRaf.current) cancelAnimationFrame(paneScrollRaf.current);
  }, []);
  const flowSpaceRef = useRef(activeSpaceId);
  const [flowPill, setFlowPill] = useState<{ top: number; height: number; visible: boolean; animate: boolean }>({
    top: 0,
    height: 32,
    visible: false,
    animate: false,
  });
  // Where the pill sits only changes when the active row, the rows above it
  // or the sidebar's shape change; opening and closing the sidebar (shown)
  // or a background tab's title don't move it, so those skip the measuring
  // (a forced layout in the middle of the slide).
  const flowKeyRef = useRef('');
  useLayoutEffect(() => {
    const key = [
      activeTabId,
      activeSpaceId,
      expanded,
      libraryOpen,
      view.favorites.length,
      view.pinned.map((i) => i.id).join(),
      view.today.length,
      view.folders.map((f) => `${f.id}:${f.collapsed ? 1 : 0}`).join(),
    ].join('|');
    if (key === flowKeyRef.current && flowPill.visible) return;
    const pane = currentPaneRef.current;
    const sameSpace = flowSpaceRef.current === activeSpaceId;
    flowSpaceRef.current = activeSpaceId;
    if (!pane) {
      setFlowPill((p) => (p.visible ? { ...p, visible: false } : p));
      return;
    }
    const row = pane.querySelector<HTMLElement>('.nsb-tab.active');
    if (!row || row.offsetParent === null) {
      setFlowPill((p) => (p.visible ? { ...p, visible: false, animate: sameSpace } : p));
      return;
    }
    // Offsets, not client rects: unaffected by the slide's transform.
    let top = 0;
    let el: HTMLElement | null = row;
    while (el && el !== pane && pane.contains(el)) {
      top += el.offsetTop;
      el = el.offsetParent as HTMLElement | null;
    }
    const height = row.offsetHeight || 32;
    flowKeyRef.current = key;
    setFlowPill((prev) => {
      if (prev.top === top && prev.height === height && prev.visible) return prev;
      return { top, height, visible: true, animate: sameSpace && prev.visible };
    });
  }, [activeTabId, activeSpaceId, view, expanded, libraryOpen]);

  // --- Rendering --------------------------------------------------------------
  const renderFavorite = (item: SidebarItemRef, inert = false) => {
    const cls = `nsb-fav ${isActiveItem(item) ? 'active' : ''} ${item.tab ? 'open' : ''}`;
    if (inert) {
      return (
        <div key={item.id} className={cls}>
          <Favicon src={item.favicon} size={18} />
        </div>
      );
    }
    const base = { ...itemBaseProps(item), className: cls };
    return (
      <div key={item.id} {...mergeProps(mergeProps(base, itemExtraProps(item)), itemProps?.(item))}>
        <Favicon src={item.favicon} size={18} />
      </div>
    );
  };
  const renderTabRow = (item: SidebarItemRef, inert = false) => {
    const active = isActiveItem(item);
    const place = tabPlacement(item.tab?.id ?? item.id, state);
    // The other half of the split on screen is on screen too: lit like the active row.
    const partner = !active && !!place.split?.onScreen;
    // Sleeping tabs look like any other: memory is freed in the background.
    const cls = `nsb-tab ${active ? 'active' : ''} ${partner ? 'split-partner' : ''} ${item.tab?.unloaded ? 'unloaded' : ''}${isFreshTab(item.tab?.id) ? ' is-new' : ''}`;
    const content = (
      <>
        <span className="nsb-tab-favicon">
          <Favicon src={item.favicon ?? item.tab?.favicon} />
        </span>
        <span className="nsb-tab-title">{item.title || item.url || 'New Tab'}</span>
        <PlacementMark placement={place} />
      </>
    );
    // Neighbour panes only need to look right: no handlers, no focusable controls.
    if (inert) {
      return (
        <div key={item.id} className={cls}>
          {content}
        </div>
      );
    }
    const base = {
      ...itemBaseProps(item),
      'aria-current': active ? ('page' as const) : undefined,
      className: cls,
    };
    return (
      <div key={item.id} {...mergeProps(mergeProps(base, itemExtraProps(item)), itemProps?.(item))}>
        {content}
        <button
          type="button"
          className="nsb-tab-close"
          title={item.kind === 'pinned' ? 'Close (keeps the pin)' : 'Close tab'}
          aria-label="Close tab"
          onClick={(e) => {
            e.stopPropagation();
            actions.closeTab(item.id);
          }}
        >
          <X size={12} />
        </button>
      </div>
    );
  };
  const section = (kind: SidebarItemKind, body: React.ReactNode, cls: string) => (
    <div {...mergeProps({ className: cls, 'data-sidebar-section': kind }, sectionProps?.(kind))}>
      {body}
      {renderSectionExtras?.(kind)}
    </div>
  );

  const renderPinnedContent = (v: SidebarView, inert: boolean) => {
    const folders = v.folders || [];
    const rootPinned = v.pinned.filter((t) => !t.folderId);
    // A group being dragged: the line shows before the group it would land in (after the last).
    const others = folderDrop ? folders.filter((f) => f.id !== folderDrop.id) : [];
    const dropBefore = folderDrop ? others[folderDrop.index]?.id : undefined;
    const dropAfter = folderDrop && folderDrop.index >= others.length ? others[others.length - 1]?.id : undefined;

    return (
      <div className="nsb-pinned-container">
        {expanded && (
          <div className="nsb-pinned-section-header">
            <span className="nsb-pinned-section-label">Pinned</span>
            {!inert && (
              <button
                type="button"
                className="nsb-folder-add-btn"
                title="New Folder"
                aria-label="New Folder"
                onClick={(e) => {
                  e.stopPropagation();
                  setCreatingFolder(true);
                }}
              >
                <FolderPlus size={12} />
              </button>
            )}
          </div>
        )}
        {!inert && creatingFolder && (
          <form
            className="nsb-folder-create-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (newFolderName.trim()) {
                actions.createFolder?.(activeSpaceId, newFolderName.trim());
              }
              setNewFolderName('');
              setCreatingFolder(false);
            }}
          >
            <Folder size={13} className="nsb-folder-form-icon" />
            <input
              autoFocus
              type="text"
              className="nsb-folder-create-input"
              placeholder="Folder name..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreatingFolder(false);
                  setNewFolderName('');
                }
              }}
              onBlur={() => {
                if (newFolderName.trim()) {
                  actions.createFolder?.(activeSpaceId, newFolderName.trim());
                }
                setNewFolderName('');
                setCreatingFolder(false);
              }}
            />
          </form>
        )}
        {folders.map((folder) => {
          const folderTabs = v.pinned.filter((t) => t.folderId === folder.id);
          return (
            <div
              className={`nsb-folder ${folder.collapsed ? 'collapsed' : 'expanded'}${!inert && drag.dropFolderId === folder.id ? ' drop-target' : ''}${
                !inert && folderDrop?.id === folder.id ? ' is-moving' : ''
              }${!inert && dropBefore === folder.id ? ' drop-before' : ''}${!inert && dropAfter === folder.id ? ' drop-after' : ''}${folder.color ? ' grouped' : ''}`}
              key={folder.id}
              data-folder-id={inert ? undefined : folder.id}
              style={folder.color ? ({ '--group-color': folder.color } as React.CSSProperties) : undefined}
            >
              <div
                className="nsb-folder-header"
                role="button"
                tabIndex={0}
                {...folderHeaderDrag(folder, inert)}
                onClick={() => {
                  if (suppressFolderClick.current) return;
                  if (!inert) actions.updateFolder?.(folder.id, { collapsed: !folder.collapsed });
                }}
                onContextMenu={(e) => {
                  if (inert) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setFolderMenu({
                    folder,
                    x: Math.max(4, Math.min(e.clientX, window.innerWidth - MENU_WIDTH - 4)),
                    y: Math.max(4, Math.min(e.clientY, window.innerHeight - 200)),
                  });
                }}
              >
                <button
                  type="button"
                  className="nsb-folder-chevron-btn"
                  title={folder.collapsed ? 'Expand folder' : 'Collapse folder'}
                  aria-label={folder.collapsed ? 'Expand folder' : 'Collapse folder'}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!inert) actions.updateFolder?.(folder.id, { collapsed: !folder.collapsed });
                  }}
                >
                  <ChevronRight
                    size={11}
                    className={`nsb-folder-chevron ${!folder.collapsed ? 'expanded' : ''}`}
                  />
                </button>
                <span className="nsb-folder-icon">
                  {!folder.collapsed ? <FolderOpen size={13} /> : <Folder size={13} />}
                </span>
                {!inert && renamingFolderId === folder.id ? (
                  <input
                    autoFocus
                    type="text"
                    className="nsb-folder-rename-input"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (renameValue.trim()) {
                          actions.updateFolder?.(folder.id, { name: renameValue.trim() });
                        }
                        setRenamingFolderId(null);
                      } else if (e.key === 'Escape') {
                        setRenamingFolderId(null);
                      }
                    }}
                    onBlur={() => {
                      if (renameValue.trim()) {
                        actions.updateFolder?.(folder.id, { name: renameValue.trim() });
                      }
                      setRenamingFolderId(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span
                    className="nsb-folder-title"
                    onDoubleClick={(e) => {
                      if (inert) return;
                      e.stopPropagation();
                      setRenamingFolderId(folder.id);
                      setRenameValue(folder.name);
                    }}
                  >
                    {folder.name}
                  </span>
                )}
                {folderTabs.length > 0 && (
                  <span className="nsb-folder-badge">{folderTabs.length}</span>
                )}
                {!inert && (
                  <button
                    type="button"
                    className="nsb-folder-menu-trigger"
                    title="Folder actions"
                    aria-label="Folder actions"
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = e.currentTarget.getBoundingClientRect();
                      setFolderMenu({
                        folder,
                        x: Math.max(4, Math.min(r.left, window.innerWidth - MENU_WIDTH - 4)),
                        y: Math.max(4, Math.min(r.bottom + 4, window.innerHeight - 200)),
                      });
                    }}
                  >
                    <MoreHorizontal size={12} />
                  </button>
                )}
              </div>
              {!folder.collapsed && (
                <div className="nsb-folder-children">
                  {folderTabs.length > 0 ? (
                    folderTabs.map((item) => renderTabRow(item, inert))
                  ) : (
                    <div className="nsb-folder-empty-hint">Drop tabs here</div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {rootPinned.map((item) => renderTabRow(item, inert))}
        {expanded && rootPinned.length === 0 && folders.length === 0 && (
          <div className="nsb-section-empty-hint">Drag tabs here to pin them</div>
        )}
      </div>
    );
  };

  /** Window Today tab list when >48 tabs so 50-200 tabs stay responsive without stalling commits. */
  const renderTodayItems = (items: SidebarItemRef[]) => {
    if (items.length <= 48 || drag.draggedId) {
      return items.map((i) => renderTabRow(i));
    }
    const compact = typeof document !== 'undefined' && document.documentElement.dataset.density === 'compact';
    const rowStride = compact ? 27 : 31;
    const overscan = 10;
    const pinnedOffset = Math.max(0, (currentPaneRef.current?.querySelector<HTMLElement>('.nsb-today')?.offsetTop ?? 160));
    const localScroll = Math.max(0, paneScrollTop - pinnedOffset);
    const start = Math.max(0, Math.floor(localScroll / rowStride) - overscan);
    const end = Math.min(items.length, Math.ceil((localScroll + paneHeight) / rowStride) + overscan);
    const topGap = start > 0 ? Math.max(0, start * rowStride - 1) : 0;
    const bottomGap = end < items.length ? Math.max(0, (items.length - end) * rowStride - 1) : 0;
    const activeIdx = items.findIndex((i) => isActiveItem(i));
    const slice = items.slice(start, end);
    const includeActive = activeIdx >= 0 && (activeIdx < start || activeIdx >= end);
    return (
      <>
        {topGap > 0 && <div className="nsb-virtual-spacer" style={{ height: `${topGap}px` }} aria-hidden="true" />}
        {includeActive && activeIdx < start && renderTabRow(items[activeIdx])}
        {slice.map((i) => renderTabRow(i))}
        {includeActive && activeIdx >= end && renderTabRow(items[activeIdx])}
        {bottomGap > 0 && <div className="nsb-virtual-spacer" style={{ height: `${bottomGap}px` }} aria-hidden="true" />}
      </>
    );
  };

  /** Current pane: a real drop-target section. Neighbour panes: plain markup capped on Today. */
  const paneSection = (kind: SidebarItemKind, items: SidebarItemRef[], cls: string, current: boolean, v?: SidebarView) =>
    current ? (
      section(
        kind,
        kind === 'pinned' && v
          ? renderPinnedContent(v, false)
          : kind === 'today'
            ? renderTodayItems(items)
            : items.map((i) => (kind === 'favorite' ? renderFavorite(i) : renderTabRow(i))),
        cls,
      )
    ) : (
      <div className={cls}>
        {kind === 'pinned' && v
          ? renderPinnedContent(v, true)
          : (kind === 'today' ? items.slice(0, 18) : items).map((i) =>
              kind === 'favorite' ? renderFavorite(i, true) : renderTabRow(i, true),
            )}
      </div>
    );
  const renderPane = (id: string | undefined, slot: 'prev' | 'next' | 'current', v: SidebarView | null) => {
    if (!id || !v) return <div key={`empty-${slot}`} className="nsb-pane" aria-hidden="true" />;
    const current = slot === 'current';
    const showPinnedOrToday = v.pinned.length > 0 || v.today.length > 0 || (v.folders && v.folders.length > 0);
    return (
      <div
        key={id}
        ref={current ? currentPaneRef : undefined}
        className={`nsb-pane ${current ? 'current' : 'inert'}`}
        onScroll={current ? onPaneScroll : undefined}
        aria-hidden={current ? undefined : true}
        style={current ? undefined : { pointerEvents: 'none' }}
      >
        {current && flowPill.visible && (
          <span
            className={`nsb-flow-pill${flowPill.animate ? ' animate' : ''}`}
            aria-hidden="true"
            style={{
              transform: `translate3d(0, ${flowPill.top}px, 0)`,
              height: `${flowPill.height}px`,
            }}
          />
        )}
        {favoritesInPanes && (current || v.favorites.length > 0) && paneSection('favorite', v.favorites, 'nsb-favorites', current)}
        {paneSection('pinned', v.pinned, 'nsb-list nsb-pinned', current, v)}
        {showPinnedOrToday && <div className="nsb-divider" role="separator" />}
        {expanded && (
          <div className="nsb-pinned-section-header nsb-today-section-header">
            <span className="nsb-pinned-section-label">Today</span>
          </div>
        )}
        {paneSection('today', v.today, 'nsb-list nsb-today', current)}
      </div>
    );
  };
  const activeSpace = view.activeSpace;
  const activeProfile = view.activeProfile;
  const profileCount = view.groups.length;

  const rootClass = [
    'nsb',
    expanded ? 'expanded' : 'collapsed',
    drag.dragging ? 'dragging' : '',
    autoHide ? 'autohide' : '',
    webpage ? 'on-webpage' : '',
    shown ? 'visible' : 'hidden',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  // Space switcher: one dot per space, grouped by profile. The active
  // space's dot is covered by a pill that slides from dot to dot (transform
  // only), so a switch reads as the dot stretching into place.
  // 24px slots: the dots stay 6px, but each target meets the 24px minimum.
  const DOT_SLOT = 24;
  const PROFILE_GAP = 8;
  const dotSlots: { space: Space; profile: Profile; x: number }[] = [];
  {
    let x = 0;
    view.groups.forEach(({ profile, spaces }, gi) => {
      if (spaces.length === 0) return;
      if (gi > 0 && dotSlots.length > 0) x += PROFILE_GAP;
      for (const sp of spaces) {
        dotSlots.push({ space: sp, profile, x });
        x += DOT_SLOT;
      }
    });
  }
  const activeDot = dotSlots.find((d) => d.space.id === activeSpaceId);
  const dotsWidth = dotSlots.length ? dotSlots[dotSlots.length - 1].x + DOT_SLOT : 0;
  const spaceDot = ({ space, profile, x }: (typeof dotSlots)[number]) => {
    const active = space.id === activeSpaceId;
    const base = {
      type: 'button' as const,
      className: `nsb-dot${active ? ' active' : ''}`,
      'data-space-id': space.id,
      'data-profile-id': profile.id,
      'aria-pressed': active,
      title: profileCount > 1 ? `${space.name} (${profile.name})` : space.name,
      'aria-label': `Space ${space.name}${profileCount > 1 ? `, profile ${profile.name}` : ''}`,
      style: { left: x, '--nsb-btn-color': space.color } as React.CSSProperties,
      onClick: () => selectSpaceHere(space.id),
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        openSpaceMenu(space.id, e.clientX, e.clientY);
      },
    };
    return (
      <button key={space.id} {...mergeProps(mergeProps(base, drag.spaceProps(space.id)), spaceProps?.(space))}>
        <span aria-hidden="true" />
      </button>
    );
  };


  const menuSpaces = menu
    ? view.spaceOrder.filter((s) => menu.item.kind === 'favorite' || s.id !== menu.item.tab?.spaceId)
    : [];

  return (
    <>
      {autoHide && (
        <div
          className="nsb-edge-zone"
          data-side={side}
          aria-hidden="true"
          onMouseEnter={(e) => {
            setPointerX(e.clientX);
            revealSidebar();
          }}
          onMouseMove={(e) => {
            setPointerX(e.clientX);
            revealSidebar();
          }}
        />
      )}
      {plate && <div className="nsb-backplate" data-side={side} aria-hidden="true" style={{ width: effWidth + 1 }} />}
      <aside
        ref={rootRef}
        className={rootClass}
        data-side={side}
        onTransitionEnd={onSlideEnd}
        aria-label="Sidebar"
        aria-hidden={!shown}
        style={{
          '--nsb-width-expanded': `${effWidth}px`,
          '--nsb-space-color': activeSpace?.color ?? 'var(--theme-accent)',
          '--sb-scale': scale,
        } as React.CSSProperties}
        onMouseEnter={() => {
          cancelHideSidebar();
          setOverSidebar(true);
        }}
        onMouseLeave={() => {
          setOverSidebar(false);
          scheduleHideSidebar();
        }}
      >
        {expanded && (
          <div
            className={`nsb-resizer ${isResizing ? 'active' : ''}`}
            onMouseDown={handleResizeStart}
            title="Drag to resize tab holder"
            role="separator"
            aria-orientation="vertical"
          />
        )}
        {/* The toolbar row: the top bar's left controls rest here while the
            left-side sidebar is open (see chrome.css, "absorption"). */}
        {autoHide && <div className="nsb-chrome-row" aria-hidden="true" />}
        {siteControls && <div className="nsb-site-controls">{siteControls}</div>}
        {/* Active space: name, icon and color (R13.6) */}
        <div className="nsb-header">
          {activeSpace && (
            <div
              className="nsb-space-title"
              title={renamingSpaceId === activeSpace.id ? undefined : `${activeSpace.name} (double-click to edit)`}
              onDoubleClick={() => renamingSpaceId !== activeSpace.id && setEditingSpaceId(activeSpace.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                openSpaceMenu(activeSpace.id, e.clientX, e.clientY);
              }}
            >
              <SpaceIcon space={activeSpace} size={15} />
              {renamingSpaceId === activeSpace.id ? (
                <input
                  autoFocus
                  className="nsb-space-rename"
                  aria-label="Space name"
                  value={spaceNameDraft}
                  maxLength={32}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setSpaceNameDraft(e.target.value)}
                  onBlur={commitRenameSpace}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRenameSpace();
                    else if (e.key === 'Escape') {
                      e.stopPropagation();
                      setRenamingSpaceId(null);
                    }
                  }}
                />
              ) : (
                <span className="nsb-space-name">{activeSpace.name}</span>
              )}
              {activeProfile && profileCount > 1 && renamingSpaceId !== activeSpace.id && (
                <span className="nsb-profile-chip" title={`Profile: ${activeProfile.name}`}>
                  {activeProfile.name}
                </span>
              )}
            </div>
          )}
          <div className="nsb-header-actions">
            {activeSpace && (
              <button
                type="button"
                className={`nsb-icon-btn${spaceMenu?.spaceId === activeSpace.id ? ' active' : ''}`}
                title="Space actions"
                aria-label="Space actions"
                aria-haspopup="menu"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  if (spaceMenu) {
                    setSpaceMenu(null);
                    return;
                  }
                  const r = e.currentTarget.getBoundingClientRect();
                  openSpaceMenu(activeSpace.id, r.right - MENU_WIDTH, r.bottom + 4);
                }}
              >
                <MoreHorizontal size={14} />
              </button>
            )}
            <button
              type="button"
              className="nsb-icon-btn"
              title={expanded ? 'Collapse to icon rail' : 'Expand sidebar'}
              aria-label={expanded ? 'Collapse to icon rail' : 'Expand sidebar'}
              onClick={() => onUpdateSidebarState({ sidebarExpanded: !expanded })}
            >
              {expanded ? <ChevronsLeft size={14} /> : <ChevronsRight size={14} />}
            </button>
            {autoHide && (
              <button
                type="button"
                className="nsb-icon-btn"
                title="Hide sidebar (Ctrl+S)"
                aria-label="Hide sidebar"
                onPointerEnter={livePage ? prewarmPageUnderlay : undefined}
                onClick={dismiss}
              >
                <PanelLeftClose size={14} />
              </button>
            )}
          </div>
        </div>

        {!favoritesInPanes && section('favorite', view.favorites.map((f) => renderFavorite(f)), 'nsb-favorites')}
        <div className="nsb-panes">
          <div className="nsb-track" ref={trackRef}>
            {renderPane(prevId, 'prev', prevView)}
            {renderPane(activeSpaceId, 'current', view)}
            {renderPane(nextId, 'next', nextView)}
          </div>
        </div>
        <SidebarMedia
          tabs={state.tabs}
          shown={shown}
          onSelectTab={(id) => {
            if (autoHide) keptFocusRef.current = true;
            actions.selectTab(id, autoHide ? { keepUiFocus: true } : undefined);
          }}
        />
        {/* The foot: the Library, the space dots, and a new space. */}
        <div className="nsb-foot">
          <button type="button" className={`nsb-foot-btn${libraryOpen ? ' active' : ''}`} title="Open Library" aria-label="Library" aria-pressed={libraryOpen} onClick={() => void openLibrary(!libraryOpen)}>
            <Library size={16} strokeWidth={1.8} />
          </button>
          {dotSlots.length > 1 ? (
            <nav className="nsb-space-dots" aria-label="Spaces">
              <div className="nsb-dots-track" style={{ width: dotsWidth }}>
                {activeDot && <span className="nsb-dot-pill" style={{ transform: `translate3d(${activeDot.x}px, 0, 0)` } as React.CSSProperties} aria-hidden="true" />}
                {dotSlots.map(spaceDot)}
              </div>
            </nav>
          ) : (
            <span className="nsb-foot-spacer" />
          )}
          {actions.createSpace && (
            <button type="button" className="nsb-foot-btn" title="New space" aria-label="New space" onClick={() => void addSpace()}>
              <Plus size={16} strokeWidth={1.8} />
            </button>
          )}
        </div>
        {libraryWarm && !libraryOpen && (
          <div className="nsb-library-warm" aria-hidden="true">
            <SidebarLibrary spaces={view.spaceOrder} tabs={state.tabs} activeSpaceId={activeSpaceId} onClose={() => {}} onSelectTab={() => {}} onSelectSpace={() => {}} onOpenUrl={() => {}} />
          </div>
        )}
        {libraryOpen && (
          <SidebarLibrary
            spaces={view.spaceOrder}
            tabs={state.tabs}
            activeSpaceId={activeSpaceId}
            onClose={() => void openLibrary(false)}
            onSelectTab={(id) => {
              if (autoHide) keptFocusRef.current = true;
              actions.selectTab(id, autoHide ? { keepUiFocus: true } : undefined);
              void openLibrary(false);
            }}
            onSelectSpace={(id) => {
              selectSpaceHere(id);
              void openLibrary(false);
            }}
            onOpenUrl={(url) => {
              void actions.createTab(url, activeSpaceId);
              void openLibrary(false);
            }}
          />
        )}
        {children}
      </aside>

      {preview.state && !drag.dragging && (
        <TabPreviewCard
          preview={preview.state}
          onMouseEnter={preview.cardProps.onMouseEnter}
          onMouseLeave={preview.cardProps.onMouseLeave}
        />
      )}

      {drag.ghost && (
        <div
          ref={drag.ghostRef}
          className={`nsb-drag-ghost ${drag.ghost.item.kind === 'favorite' ? 'tile' : ''}`}
          aria-hidden="true"
          style={{ transform: `translate3d(${drag.ghost.x + 12}px, ${drag.ghost.y + 8}px, 0)` }}
        >
          <Favicon src={drag.ghost.item.favicon ?? drag.ghost.item.tab?.favicon} />
          {drag.ghost.item.kind !== 'favorite' && (
            <span className="nsb-tab-title">{drag.ghost.item.title || drag.ghost.item.url || 'New Tab'}</span>
          )}
        </div>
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
          {menu.showFolders ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="nsb-menu-item nsb-menu-back"
                onClick={() => setMenu((m) => (m ? { ...m, showFolders: false } : m))}
              >
                <span>‹ Move to folder</span>
              </button>
              {menu.item.folderId && (
                <button
                  type="button"
                  role="menuitem"
                  className="nsb-menu-item"
                  onClick={() => {
                    actions.moveTabToFolder?.(menu.item.id, null);
                    setMenu(null);
                  }}
                >
                  <Pin size={13} />
                  <span>No folder (Root)</span>
                </button>
              )}
              {view.folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="menuitem"
                  className="nsb-menu-item"
                  disabled={f.id === menu.item.folderId}
                  onClick={() => {
                    actions.moveTabToFolder?.(menu.item.id, f.id);
                    setMenu(null);
                  }}
                >
                  <Folder size={13} />
                  <span>{f.name}</span>
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                className="nsb-menu-item"
                onClick={() => {
                  const tabId = menu.item.id;
                  setMenu(null);
                  void createFolderAndRename(tabId);
                }}
              >
                <FolderPlus size={13} />
                <span>New folder with this tab</span>
              </button>
            </>
          ) : !menu.showSpaces ? (
            contextMenuActions(menu.item, { hasFolders: view.folders.length > 0 || menu.item.kind === 'pinned', ...pageMenuOptions(menu.item, state) }).map((action) => {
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
                  {(action === 'move-to-space' || action === 'move-to-folder') && <ChevronRight size={13} className="nsb-menu-more" aria-hidden="true" />}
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

      {folderMenu && (
        <div
          ref={setFolderMenuEl}
          className="nsb-menu"
          role="menu"
          style={{ left: folderMenu.x, top: folderMenu.y, width: MENU_WIDTH, visibility: folderMenuReady ? 'visible' : 'hidden' }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            role="menuitem"
            className="nsb-menu-item"
            onClick={() => {
              const tabPromise = actions.createTab('serica://newtab', activeSpaceId);
              Promise.resolve(tabPromise).then((newTab: any) => {
                if (newTab?.id) {
                  actions.moveTabToFolder?.(newTab.id, folderMenu.folder.id);
                }
              });
              setFolderMenu(null);
            }}
          >
            <Plus size={13} />
            <span>New Tab Inside</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="nsb-menu-item"
            onClick={() => {
              setRenamingFolderId(folderMenu.folder.id);
              setRenameValue(folderMenu.folder.name);
              setFolderMenu(null);
            }}
          >
            <Edit2 size={13} />
            <span>Rename</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="nsb-menu-item"
            title="The tabs stay pinned, out of the group"
            onClick={() => {
              actions.deleteFolder?.(folderMenu.folder.id);
              setFolderMenu(null);
            }}
          >
            <Ungroup size={13} />
            <span>Ungroup</span>
          </button>
          <div className="nsb-menu-swatches" role="radiogroup" aria-label="Group colour">
            {SPACE_COLORS.map((color) => {
              const on = (folderMenu.folder.color ?? '').toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={color}
                  className={`space-look-swatch${on ? ' selected' : ''}`}
                  style={{ '--swatch': color } as React.CSSProperties}
                  onClick={() => {
                    actions.updateFolder?.(folderMenu.folder.id, { color });
                    setFolderMenu(null);
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {guideOpen && shown && <GuideTour id="sidebar" steps={SIDEBAR_GUIDE} onClose={() => setGuideOpen(false)} />}

      {spaceMenu &&
        (() => {
          const group = view.groups.find((g) => g.spaces.some((s) => s.id === spaceMenu.spaceId));
          const space = group?.spaces.find((s) => s.id === spaceMenu.spaceId);
          if (!group || !space) return null;
          const select = () => {
            if (space.id !== activeSpaceId) selectSpaceHere(space.id);
          };
          return (
            <div
              ref={setSpaceMenuEl}
              className="nsb-menu space-menu"
              role="menu"
              aria-label={`${space.name} actions`}
              style={{ left: spaceMenu.x, top: spaceMenu.y, width: MENU_WIDTH, visibility: spaceMenuReady ? 'visible' : 'hidden' }}
              onMouseDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
            >
              <SpaceMenu
                key={space.id}
                space={space}
                index={group.spaces.indexOf(space)}
                count={group.spaces.length}
                tabCount={state.tabs.filter((t) => t.spaceId === space.id && !t.unloaded).length}
                icons={SPACE_ICON_NAMES}
                renderIcon={(icon, color) => <SpaceIcon space={{ icon, color, name: space.name }} size={15} />}
                onRename={() => {
                  select();
                  startRenameSpace(space);
                }}
                onUpdate={(patch) => actions.updateSpace?.(space.id, patch)}
                onMove={(to) => actions.reorderSpace?.(space.id, to)}
                onNewTab={() => {
                  select();
                  dismiss();
                  actions.openCommandBar();
                }}
                onNewFolder={() => {
                  select();
                  void (async () => {
                    const res: any = await actions.createFolder?.(space.id, 'New Folder');
                    const id = res?.folder?.id ?? res?.id;
                    if (id) {
                      setRenamingFolderId(id);
                      setRenameValue('New Folder');
                    }
                  })();
                }}
                onDelete={() => actions.deleteSpace?.(space.id)}
                onClose={() => setSpaceMenu(null)}
              />
            </div>
          );
        })()}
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
    </>
  );
};

/**
 * Memoized: the app shell re-renders for many reasons unrelated to the
 * sidebar (including the sidebar's own show/hide, reported through
 * `onShownChange`), and re-rendering every row then lands right as the slide
 * starts. Callers pass stable props, so it only re-renders when they change.
 */
export const Sidebar = React.memo(SidebarImpl);

export default Sidebar;

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, PinOff, Puzzle, Settings2 } from 'lucide-react';
import { prewarmPageUnderlay, useElementHole } from '../hooks/useViewportOverlay';

interface Ext {
  id: string;
  name: string;
  enabled: boolean;
  icon?: string | null;
  popup?: string | null;
  panel?: string | null;
  /** "import": came along with a browser import, not added by the user. */
  source?: string;
}

const WIDTH = 240;
const DRAG_PX = 4;

const hasPage = (x: Ext) => x.enabled && Boolean(x.popup || x.panel);

/**
 * Extensions in the top bar: the pinned ones as icons (Settings > Extensions
 * pins them; drag to reorder; right-click to move or unpin), then the puzzle
 * button, whose menu holds the rest. A click opens the extension's popup over
 * the site in the active tab (so it acts on that site, e.g. a speed
 * controller on its video).
 */
export const ExtensionsButton: React.FC<{
  dark: boolean;
  onManage: () => void;
  onPopupChange?: (open: boolean) => void;
  pinned: readonly string[];
  onPinnedChange: (pinned: string[]) => void;
}> = ({ dark, onManage, onPopupChange, pinned, onPinnedChange }) => {
  const [exts, setExts] = useState<Ext[]>([]);
  // The open menu: the puzzle's ('all') or a pinned icon's (its id).
  const [menu, setMenu] = useState<null | 'all' | string>(null);
  const [popupId, setPopupId] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const pinRefs = useRef(new Map<string, HTMLButtonElement>());
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ready = useElementHole('ext-menu', menu ? el : null);
  // While dragging a pinned icon: the order on screen, saved on release.
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const drag = useRef<{ id: string; x: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);

  useEffect(() => {
    let alive = true;
    const set = (list: any[]) => alive && Array.isArray(list) && setExts(list as Ext[]);
    void window.serica?.listExtensions?.().then(set).catch(() => undefined);
    const off = window.serica?.onExtensionsUpdated?.(set);
    const offPopup = window.serica?.onExtensionPopup?.((e: { id: string; open: boolean }) => {
      if (!alive) return;
      setPopupId((cur) => (e.open ? e.id : cur === e.id ? null : cur));
    });
    return () => {
      alive = false;
      off?.();
      offPopup?.();
    };
  }, []);

  // The auto-hiding top bar stays down while a popup hangs from it.
  useEffect(() => {
    onPopupChange?.(!!popupId);
  }, [popupId, onPopupChange]);

  const close = useCallback(() => setMenu(null), []);
  const anchorOf = useCallback(
    (m: null | 'all' | string) => (m === 'all' ? btnRef.current : m ? pinRefs.current.get(m) ?? null : null),
    []
  );

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (el?.contains(t) || anchorOf(menu)?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [menu, el, close, anchorOf]);

  useLayoutEffect(() => {
    const anchor = anchorOf(menu);
    if (!anchor) {
      setPos(null);
      return;
    }
    const r = anchor.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(r.right - WIDTH, window.innerWidth - WIDTH - 4)), top: r.bottom + 6 });
  }, [menu, anchorOf]);


  const byId = new Map(exts.map((x) => [x.id, x]));
  const shownPinned = (dragOrder ?? pinned).map((id) => byId.get(id)).filter((x): x is Ext => !!x && hasPage(x));
  // Nothing in the bar until the user adds or pins one; imported ones wait in Extensions.
  if (shownPinned.length === 0 && exts.every((x) => x.source === 'import')) return null;
  const overflow = exts.filter((x) => hasPage(x) && !pinned.includes(x.id));

  const openPopup = async (x: Ext, from: HTMLElement | null) => {
    setMenu(null);
    // Anchored where the button rests, not where it is drawn this frame: the
    // auto-hiding top bar may still be sliding in, and a popup placed from a
    // mid-slide rect hung detached below or above the bar.
    const r = from?.getBoundingClientRect();
    const bar = from?.closest('.floating-top-chrome-capsule')?.getBoundingClientRect();
    const slide = bar ? bar.top : 0;
    const anchor: [number, number, number, number] | undefined = r ? [r.left, r.top - slide, r.width, r.height] : undefined;
    const shown = await window.serica?.openExtensionPopup?.(x.id, dark, anchor).catch(() => false);
    // No site in this tab (the new tab, a Serica page): open it in a tab instead.
    if (!shown) void window.serica?.openExtensionPage?.(x.id, x.popup ? 'popup' : 'panel');
  };

  // A new order of the icons on screen; pins that are not shown (turned off)
  // keep their place after them.
  const savePinned = (shown: string[]) => onPinnedChange([...shown, ...pinned.filter((id) => !shown.includes(id))]);
  const move = (id: string, by: -1 | 1) => {
    const ids = shownPinned.map((x) => x.id);
    const i = ids.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    savePinned(ids);
  };

  const onPinDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0) return;
    drag.current = { id, x: e.clientX, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPinMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < DRAG_PX)) return;
    d.moved = true;
    const ids = shownPinned.map((x) => x.id);
    // The slot under the pointer: the first icon whose middle is right of it.
    const centers = ids.map((id) => {
      const r = pinRefs.current.get(id)?.getBoundingClientRect();
      return r ? r.left + r.width / 2 : 0;
    });
    let to = centers.findIndex((c) => e.clientX < c);
    if (to < 0) to = ids.length - 1;
    const from = ids.indexOf(d.id);
    if (to === from) return;
    ids.splice(from, 1);
    ids.splice(to, 0, d.id);
    setDragOrder(ids);
  };
  const onPinUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    justDragged.current = true;
    if (dragOrder) savePinned(dragOrder);
    setDragOrder(null);
  };

  const menuExt = menu && menu !== 'all' ? byId.get(menu) : undefined;
  const menuIndex = menuExt ? shownPinned.findIndex((x) => x.id === menuExt.id) : -1;

  return (
    <>
      {shownPinned.map((x) => (
        <button
          key={x.id}
          ref={(b) => {
            if (b) pinRefs.current.set(x.id, b);
            else pinRefs.current.delete(x.id);
          }}
          type="button"
          className={`minimal-icon-btn ext-pin-btn${popupId === x.id || menu === x.id ? ' active' : ''}${dragOrder && drag.current?.id === x.id ? ' dragging' : ''}`}
          onPointerEnter={prewarmPageUnderlay}
          onPointerDown={(e) => onPinDown(e, x.id)}
          onPointerMove={onPinMove}
          onPointerUp={onPinUp}
          onPointerCancel={onPinUp}
          onClick={(e) => {
            if (justDragged.current) {
              justDragged.current = false;
              return;
            }
            void openPopup(x, e.currentTarget);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu(x.id);
          }}
          title={x.name}
          aria-label={x.name}
          aria-haspopup="dialog"
        >
          {x.icon ? <img src={x.icon} alt="" width={16} height={16} draggable={false} /> : <Puzzle size={14} aria-hidden="true" />}
        </button>
      ))}
      <button
        ref={btnRef}
        type="button"
        className={`minimal-icon-btn ext-top-btn${menu === 'all' || (popupId && !pinned.includes(popupId)) ? ' active' : ''}`}
        onPointerEnter={prewarmPageUnderlay}
        onClick={() => setMenu((m) => (m === 'all' ? null : 'all'))}
        title="Extensions"
        aria-label="Extensions"
        aria-haspopup="menu"
        aria-expanded={menu === 'all'}
      >
        <Puzzle size={14} aria-hidden="true" />
      </button>
      {menu && (
        <div
          ref={setEl}
          className="nsb-menu app-context-menu ext-menu"
          role="menu"
          aria-label={menuExt ? menuExt.name : 'Extensions'}
          style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, width: WIDTH, visibility: ready && pos ? 'visible' : 'hidden' }}
        >
          {menu === 'all' ? (
            <>
              {overflow.length === 0 && (
                <div className="ext-menu-empty">
                  {shownPinned.length > 0 ? 'Your extensions are pinned to the bar.' : 'None of your extensions has a popup or side panel.'}
                </div>
              )}
              {overflow.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="menuitem"
                  className={`nsb-menu-item ext-menu-item${popupId === x.id ? ' on' : ''}`}
                  onClick={() => void openPopup(x, btnRef.current)}
                >
                  {x.icon ? <img src={x.icon} alt="" width={16} height={16} /> : <Puzzle size={13} aria-hidden="true" />}
                  <span>{x.name}</span>
                </button>
              ))}
              <div className="app-context-menu-sep" />
              <button
                type="button"
                role="menuitem"
                className="nsb-menu-item"
                onClick={() => {
                  setMenu(null);
                  onManage();
                }}
              >
                <Settings2 size={13} aria-hidden="true" />
                <span>Manage extensions</span>
              </button>
            </>
          ) : menuExt ? (
            <>
              {menuIndex > 0 && (
                <button type="button" role="menuitem" className="nsb-menu-item" onClick={() => { move(menuExt.id, -1); setMenu(null); }}>
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>Move left</span>
                </button>
              )}
              {menuIndex >= 0 && menuIndex < shownPinned.length - 1 && (
                <button type="button" role="menuitem" className="nsb-menu-item" onClick={() => { move(menuExt.id, 1); setMenu(null); }}>
                  <ArrowRight size={13} aria-hidden="true" />
                  <span>Move right</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="nsb-menu-item"
                onClick={() => {
                  onPinnedChange(pinned.filter((id) => id !== menuExt.id));
                  setMenu(null);
                }}
              >
                <PinOff size={13} aria-hidden="true" />
                <span>Unpin from the bar</span>
              </button>
            </>
          ) : null}
        </div>
      )}
    </>
  );
};

export default ExtensionsButton;

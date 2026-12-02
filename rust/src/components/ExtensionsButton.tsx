import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Puzzle, Settings2 } from 'lucide-react';
import { prewarmPageUnderlay, useElementHole } from '../hooks/useViewportOverlay';

interface Ext {
  id: string;
  name: string;
  enabled: boolean;
  icon?: string | null;
  popup?: string | null;
  panel?: string | null;
}

const WIDTH = 240;

/**
 * Extensions in the top bar (the puzzle button): lists the
 * extensions that have a popup or a side panel, and opens one over the site in the active tab
 * (so it acts on that site, e.g. a speed controller on its video).
 */
export const ExtensionsButton: React.FC<{ dark: boolean; onManage: () => void; onPopupChange?: (open: boolean) => void }> = ({ dark, onManage, onPopupChange }) => {
  const [exts, setExts] = useState<Ext[]>([]);
  const [open, setOpen] = useState(false);
  const [popupId, setPopupId] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ready = useElementHole('ext-menu', open ? el : null);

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

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (el?.contains(t) || btnRef.current?.contains(t)) return;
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
  }, [open, el, close]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) {
      setPos(null);
      return;
    }
    const r = btnRef.current.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(r.right - WIDTH, window.innerWidth - WIDTH - 4)), top: r.bottom + 6 });
  }, [open]);

  const withPopup = exts.filter((x) => x.enabled && (x.popup || x.panel));
  if (exts.length === 0) return null;

  const openPopup = async (x: Ext) => {
    setOpen(false);
    // Anchored where the button rests, not where it is drawn this frame: the
    // auto-hiding top bar may still be sliding in, and a popup placed from a
    // mid-slide rect hung detached below or above the bar.
    const r = btnRef.current?.getBoundingClientRect();
    const bar = btnRef.current?.closest('.floating-top-chrome-capsule')?.getBoundingClientRect();
    const slide = bar ? bar.top : 0;
    const anchor: [number, number, number, number] | undefined = r ? [r.left, r.top - slide, r.width, r.height] : undefined;
    const shown = await window.serica?.openExtensionPopup?.(x.id, dark, anchor).catch(() => false);
    // No site in this tab (the new tab, a Serica page): open it in a tab instead.
    if (!shown) void window.serica?.openExtensionPage?.(x.id, x.popup ? 'popup' : 'panel');
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`minimal-icon-btn ext-top-btn${open || popupId ? ' active' : ''}`}
        onPointerEnter={prewarmPageUnderlay}
        onClick={() => setOpen((o) => !o)}
        title="Extensions"
        aria-label="Extensions"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Puzzle size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={setEl}
          className="nsb-menu app-context-menu ext-menu"
          role="menu"
          aria-label="Extensions"
          style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, width: WIDTH, visibility: ready && pos ? 'visible' : 'hidden' }}
        >
          {withPopup.length === 0 && <div className="ext-menu-empty">None of your extensions has a popup or side panel.</div>}
          {withPopup.map((x) => (
            <button
              key={x.id}
              type="button"
              role="menuitem"
              className={`nsb-menu-item ext-menu-item${popupId === x.id ? ' on' : ''}`}
              onClick={() => void openPopup(x)}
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
              setOpen(false);
              onManage();
            }}
          >
            <Settings2 size={13} aria-hidden="true" />
            <span>Manage extensions</span>
          </button>
        </div>
      )}
    </>
  );
};

export default ExtensionsButton;

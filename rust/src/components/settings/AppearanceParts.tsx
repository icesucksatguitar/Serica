import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { HOME_SLOTS, freeSlots, homeRow, widgetSlots, withOrder, type HomeWidgets, type WidgetItem, type WidgetKind, type WidgetSize } from '../../shared/settings';
import { APP_KINDS, BUILTIN_KINDS, widgetMeta } from '../home/widgets';
import { Segmented, WidgetEditor } from '../home/WidgetEditor';
import type { SpaceThemeMode } from '../../shared/spaceTheme';

const IS_MAC = /Mac/i.test(navigator.platform);

/** A small drawing of the window in one look: ground, sidebar and a page. */
const ModeArt: React.FC<{ mode: 'light' | 'dark' | 'auto' }> = ({ mode }) => {
  const half = (m: 'light' | 'dark', clip?: string) => (
    <g clipPath={clip}>
      <rect className={`ma-ground ${m}`} x="0.5" y="0.5" width="139" height="87" rx="8" />
      <rect className={`ma-side ${m}`} x="6" y="6" width="34" height="76" rx="5" />
      <rect className={`ma-line ${m}`} x="11" y="13" width="22" height="4" rx="2" />
      <rect className={`ma-line ${m} faint`} x="11" y="22" width="18" height="4" rx="2" />
      <rect className={`ma-line ${m} faint`} x="11" y="31" width="20" height="4" rx="2" />
      <rect className={`ma-page ${m}`} x="45" y="6" width="89" height="76" rx="5" />
      <rect className={`ma-line ${m}`} x="53" y="15" width="40" height="5" rx="2.5" />
      <rect className={`ma-line ${m} faint`} x="53" y="26" width="70" height="4" rx="2" />
      <rect className={`ma-line ${m} faint`} x="53" y="34" width="58" height="4" rx="2" />
    </g>
  );
  return (
    <svg className="s2-art" viewBox="0 0 140 88" aria-hidden="true">
      {mode === 'auto' ? (
        <>
          <defs>
            <clipPath id="ma-left">
              <rect x="0" y="0" width="70" height="88" />
            </clipPath>
            <clipPath id="ma-right">
              <rect x="70" y="0" width="70" height="88" />
            </clipPath>
          </defs>
          {half('light', 'url(#ma-left)')}
          {half('dark', 'url(#ma-right)')}
        </>
      ) : (
        half(mode)
      )}
      <rect className="ma-frame" x="0.5" y="0.5" width="139" height="87" rx="8" />
    </svg>
  );
};

/** The two tab layouts as small line drawings. */
const LayoutArt: React.FC<{ layout: 'sidebar' | 'top' }> = ({ layout }) => (
  <svg className="s2-art" viewBox="0 0 140 88" aria-hidden="true">
    <rect className="la-ground" x="0.5" y="0.5" width="139" height="87" rx="8" />
    {layout === 'sidebar' ? (
      <>
        <rect className="la-panel" x="6" y="6" width="34" height="76" rx="5" />
        <rect className="la-on" x="11" y="12" width="24" height="6" rx="3" />
        {[23, 32, 41].map((y) => (
          <rect key={y} className="la-row" x="11" y={y} width={y === 41 ? 16 : 22} height="4" rx="2" />
        ))}
        <rect className="la-page" x="45" y="6" width="89" height="76" rx="5" />
      </>
    ) : (
      <>
        <circle className="la-on" cx="11" cy="10" r="3.5" />
        <path className="la-tab" d="M30 18 q3 0 3 -3 v-5 q0 -4 4 -4 h28 q4 0 4 4 v5 q0 3 3 3 z" />
        <rect className="la-row" x="76" y="9" width="22" height="4" rx="2" />
        <rect className="la-tool" x="6" y="18" width="128" height="9" />
        <rect className="la-page" x="6" y="31" width="128" height="51" rx="5" />
      </>
    )}
    <rect className="ma-frame" x="0.5" y="0.5" width="139" height="87" rx="8" />
  </svg>
);

/** Choice cards with a drawing each (Light / Dark / Match, Sidebar / Top). */
export const PreviewCards = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; art: React.ReactNode }[];
  onChange: (v: T) => void;
}) => (
  <div className="s2-cards" role="radiogroup" aria-label={label} style={{ '--n': options.length } as React.CSSProperties}>
    {options.map((o) => {
      const on = o.value === value;
      return (
        <button key={o.value} type="button" role="radio" aria-checked={on} className={`s2-pcard${on ? ' on' : ''}`} onClick={() => onChange(o.value)}>
          {o.art}
          <span className="s2-pcard-label">{o.label}</span>
        </button>
      );
    })}
  </div>
);

export const ModeCards: React.FC<{ value: SpaceThemeMode; onChange: (m: SpaceThemeMode) => void }> = ({ value, onChange }) => (
  <PreviewCards
    label="Appearance"
    value={value}
    onChange={onChange}
    options={[
      { value: 'light', label: 'Light', art: <ModeArt mode="light" /> },
      { value: 'dark', label: 'Dark', art: <ModeArt mode="dark" /> },
      { value: 'auto', label: IS_MAC ? 'Match macOS' : 'Match Windows', art: <ModeArt mode="auto" /> },
    ]}
  />
);

export const LayoutCards: React.FC<{ value: 'sidebar' | 'top'; onChange: (v: 'sidebar' | 'top') => void }> = ({ value, onChange }) => (
  <PreviewCards
    label="Tabs"
    value={value}
    onChange={onChange}
    options={[
      { value: 'sidebar', label: 'Sidebar', art: <LayoutArt layout="sidebar" /> },
      { value: 'top', label: 'Across the top', art: <LayoutArt layout="top" /> },
    ]}
  />
);

/** Theme Studio as one banner: the space's live colours, and a way in. */
export const ThemeBanner: React.FC<{ onOpen: () => void }> = ({ onOpen }) => (
  <button type="button" className="s2-banner" data-setting-id="appearance.studio" onClick={onOpen}>
    <span className="s2-banner-swatch" aria-hidden="true">
      <span style={{ background: 'var(--theme-backdrop-c1)' }} />
      <span style={{ background: 'var(--theme-backdrop-c2)' }} />
      <span style={{ background: 'var(--theme-surface-solid)' }} />
    </span>
    <span className="s2-banner-text">
      <span className="s2-row-title">Theme Studio</span>
      <span className="s2-row-detail">Palettes, your own colour, and how strongly it shows. Each space can have its own.</span>
    </span>
    <span className="s2-banner-go">Open</span>
  </button>
);

const ADDABLE: WidgetKind[] = [...BUILTIN_KINDS, ...APP_KINDS];
let nextId = Date.now();

/**
 * The new tab's widgets: the row in order (move up and down), each one's
 * size (standard or wide), its own settings, and what can still be added in
 * the slots left. Four slots; a wide widget takes two.
 */
export const WidgetManager: React.FC<{ widgets: HomeWidgets; onChange: (w: HomeWidgets) => void }> = ({ widgets: saved, onChange: save }) => {
  const [editing, setEditing] = useState<string | null>(null);
  // A local copy that changes at once: saving goes through the backend, and
  // a second click before it answers must build on the first, not undo it.
  const [widgets, setWidgets] = useState(saved);
  const latest = useRef(saved);
  useEffect(() => {
    latest.current = saved;
    setWidgets(saved);
  }, [saved]);
  const onChange = (next: HomeWidgets) => {
    latest.current = next;
    setWidgets(next);
    save(next);
  };
  const { shown, hidden } = homeRow(widgets.items);
  const free = freeSlots(widgets.items);
  const order = [...shown, ...hidden];
  // Handlers read the latest copy, so several in one go each build on the last.
  const update = (items: WidgetItem[]) => onChange({ ...latest.current, items });
  const currentOrder = () => {
    const r = homeRow(latest.current.items);
    return [...r.shown, ...r.hidden];
  };
  const move = (id: string, d: -1 | 1) => {
    const ids = currentOrder().map((i) => i.id);
    const k = ids.indexOf(id);
    const j = k + d;
    if (j < 0 || j >= ids.length) return;
    [ids[k], ids[j]] = [ids[j], ids[k]];
    update(withOrder(latest.current.items, ids));
  };
  const resize = (id: string, size: WidgetSize) => update(latest.current.items.map((it) => (it.id === id ? { ...it, size } : it)));
  const remove = (id: string) => {
    const w = latest.current;
    const notes = { ...w.notes };
    delete notes[id];
    onChange({ ...w, notes, items: w.items.filter((it) => it.id !== id) });
    setEditing(null);
  };
  const add = (kind: WidgetKind) => {
    const meta = widgetMeta(kind);
    if (!meta) return;
    const room = freeSlots(latest.current.items);
    // Wide when it prefers wide and there is room, otherwise standard if it has one.
    const standard = meta.sizes.includes('s') ? 's' : null;
    const wide = meta.sizes.find((z) => z !== 's') ?? null;
    let size: WidgetSize | null = meta.defaultSize !== 's' && wide && room >= 2 ? wide : standard ?? (room >= 2 ? wide : null);
    if (size && widgetSlots(size) > room) size = standard;
    if (!size || widgetSlots(size) > room) return;
    const ordered = currentOrder();
    const item: WidgetItem = { id: `${kind.replace(/[^a-z0-9]/gi, '')}-${(nextId++).toString(36)}`, kind, size, x: (ordered.length + 1) * 2, y: 0, config: meta.defaultConfig() };
    update([...withOrder(latest.current.items, ordered.map((i) => i.id)), item]);
  };
  const editItem = widgets.items.find((it) => it.id === editing);

  return (
    <div className="wm">
      <div className="wm-meter" aria-label={`${HOME_SLOTS - free} of ${HOME_SLOTS} places used`}>
        {Array.from({ length: HOME_SLOTS }, (_, k) => (
          <span key={k} className={k < HOME_SLOTS - free ? 'used' : ''} />
        ))}
        <span className="wm-meter-text">
          {free === 0 ? 'The row is full' : `${free} of ${HOME_SLOTS} places free`}
        </span>
      </div>
      {order.length > 0 && (
        <ul className="wm-list">
          {order.map((it, k) => {
            const meta = widgetMeta(it.kind);
            if (!meta) return null;
            const off = hidden.includes(it);
            const canWide = meta.sizes.some((z) => z !== 's');
            const canStandard = meta.sizes.includes('s');
            const wideSize = meta.sizes.find((z) => z !== 's') ?? 'w';
            return (
              <li key={it.id} className={`wm-item${off ? ' off' : ''}`}>
                <span className="wm-icon" aria-hidden="true">
                  {meta.icon}
                </span>
                <span className="wm-name">
                  {meta.name}
                  {off && <span className="wm-off">Doesn’t fit</span>}
                </span>
                {canWide && canStandard && (
                  <Segmented
                    label={`${meta.name} size`}
                    value={widgetSlots(it.size) > 1 ? 'wide' : 'standard'}
                    options={[
                      { value: 'standard', label: 'Standard' },
                      { value: 'wide', label: 'Wide', disabled: widgetSlots(it.size) === 1 && free < 1 && !off },
                    ]}
                    onChange={(v) => resize(it.id, v === 'wide' ? wideSize : 's')}
                  />
                )}
                <span className="wm-actions">
                  <button type="button" className="wm-btn" aria-label={`Move ${meta.name} earlier`} title="Earlier" disabled={k === 0} onClick={() => move(it.id, -1)}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="wm-btn" aria-label={`Move ${meta.name} later`} title="Later" disabled={k === order.length - 1} onClick={() => move(it.id, 1)}>
                    <ArrowDown size={14} />
                  </button>
                  {meta.configurable && (
                    <button type="button" className="wm-btn" aria-label={`${meta.name} settings`} title="Settings" onClick={() => setEditing(it.id)}>
                      <SlidersHorizontal size={14} />
                    </button>
                  )}
                  <button type="button" className="wm-btn" aria-label={`Remove ${meta.name}`} title="Remove" onClick={() => remove(it.id)}>
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {free > 0 && (
        <div className="wm-add">
          <span className="wm-add-label">Add</span>
          <div className="wm-add-list">
            {ADDABLE.map((kind) => {
              const meta = widgetMeta(kind);
              if (!meta) return null;
              return (
                <button key={kind} type="button" className="wm-chip" title={meta.description} onClick={() => add(kind)}>
                  <span className="wm-chip-icon" aria-hidden="true">
                    {meta.icon}
                  </span>
                  {meta.name}
                  <Plus size={12} className="wm-chip-plus" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {editItem && (
        <WidgetEditor
          item={editItem}
          canResize={(size) => widgetSlots(size) - widgetSlots(editItem.size) <= free}
          onResize={(size) => resize(editItem.id, size)}
          setConfig={(patch) => update(widgets.items.map((it) => (it.id === editItem.id ? { ...it, config: { ...it.config, ...patch } } : it)))}
          onRemove={() => remove(editItem.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
};

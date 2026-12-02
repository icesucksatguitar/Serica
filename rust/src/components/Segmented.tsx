import React from 'react';

/**
 * Segmented control: one of a few choices, as equal-width options in a
 * recessed track. A pill sits under the chosen one and slides to the next
 * choice on transform only.
 */
export const Segmented = <T extends string | number>({
  value,
  options,
  onChange,
  label,
  disabled,
  columns,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
  columns?: number;
}) => {
  const index = options.findIndex((o) => o.value === value);
  const cols = columns && columns > 0 ? columns : 0;
  const row = cols > 0 && index >= 0 ? Math.floor(index / cols) : 0;
  const col = cols > 0 && index >= 0 ? index % cols : Math.max(0, index);
  const style = cols > 0
    ? ({ '--cols': cols, '--col': col, '--row': row } as React.CSSProperties)
    : ({ '--n': options.length, '--i': Math.max(0, index) } as React.CSSProperties);
  return (
    <div className={`seg seg2${cols > 0 ? ' grid' : ''}`} role="radiogroup" aria-label={label} style={style}>
      {index >= 0 && <span className="seg2-pill" aria-hidden="true" />}
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          disabled={disabled || o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};

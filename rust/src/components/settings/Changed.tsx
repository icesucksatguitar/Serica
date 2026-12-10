import React, { createContext, useContext } from 'react';
import { RotateCcw } from 'lucide-react';

export interface RowResetApi {
  isChanged: (id: string) => boolean;
  /** Resets rows to their defaults and offers Undo; `label` names them in the toast. */
  resetRows: (ids: readonly string[], label: string) => void;
}

export const RowResetContext = createContext<RowResetApi | null>(null);

/** A row's "changed from default" dot; clicking it puts the row back to its default. */
export const Changed: React.FC<{ id: string; label: string }> = ({ id, label }) => {
  const api = useContext(RowResetContext);
  if (!api?.isChanged(id)) return null;
  return (
    <button
      type="button"
      className="set-changed"
      title="Changed from default. Click to reset."
      aria-label={`Reset ${label} to default`}
      onClick={() => api.resetRows([id], label)}
    >
      <span className="set-changed-dot" aria-hidden="true" />
      <RotateCcw size={11} className="set-changed-icon" aria-hidden="true" />
    </button>
  );
};

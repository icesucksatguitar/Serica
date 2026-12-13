import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';

/**
 * Mac: the sign-ins Serica saved for this profile, with a way to forget one.
 * (On Windows WebView2 keeps its own passwords, which can't be listed.)
 */
export const SavedPasswords: React.FC = () => {
  const [items, setItems] = useState<{ id: string; origin: string; username: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    void window.serica?.getPasswordStatus?.().then((st) => setError(st.ok ? null : st.message || 'Passwords aren’t available.')).catch(() => {});
    void window.serica?.listPasswords?.().then(setItems).catch(() => setError('The saved passwords couldn’t be read.'));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  if (error) return <p className="set-state-msg">{error}</p>;
  if (!items) return null;
  if (items.length === 0) return <p className="set-state-msg">None yet. Serica offers to save a password when you sign in to a site.</p>;
  return (
    <ul className="set-token-list">
      {items.map((p) => {
        const site = p.origin.replace(/^https?:\/\//, '');
        const user = p.username || 'No username';
        return (
          <li key={p.id} className="set-token-row">
            <span className="set-mono">{site}</span>
            <span className="set-sub">{user}</span>
            <button
              type="button"
              className="set-icon-btn"
              aria-label={`Delete the password for ${user} on ${site}`}
              onClick={() => void window.serica?.deletePassword?.(p.id).then(load).catch(load)}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
};

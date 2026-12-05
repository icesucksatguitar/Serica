import React from 'react';
import { MessageCircle, Settings } from 'lucide-react';
import { prewarmPageUnderlay } from '../hooks/useViewportOverlay';

/**
 * The top bar's own actions, at its right end: Ask (the AI panel, the only
 * action pinned to the bar) and Settings, which tabs on top leave out: their
 * space menu at the left already has it. Everything else lives in Settings,
 * the command bar (Ctrl+K) and its shortcuts.
 */
import { prewarmSettingsPage } from './BrowserViewport';

const warmAsk = () => {
  prewarmPageUnderlay();
  void window.serica?.assistantPrewarm?.().catch(() => null);
};
const warmSettings = () => {
  prewarmPageUnderlay();
  prewarmSettingsPage();
};

export const TopBarActions: React.FC<{ onAsk: () => void; onSettings: () => void; askOpen?: boolean; showSettings?: boolean }> = ({
  onAsk,
  onSettings,
  askOpen,
  showSettings = true,
}) => (
  <>
    <button type="button" className={`minimal-pill-btn topbar-ask${askOpen ? ' active' : ''}`} onPointerEnter={warmAsk} onClick={onAsk} title="Ask about this page (Ctrl+Shift+A)" aria-pressed={askOpen}>
      <MessageCircle size={14} strokeWidth={2} aria-hidden="true" />
      <span>Ask</span>
    </button>
    {showSettings && (
    <button type="button" className="minimal-icon-btn topbar-settings" onPointerEnter={warmSettings} onClick={onSettings} title="Settings (Ctrl+,)" aria-label="Settings">
      <Settings size={15} strokeWidth={1.9} aria-hidden="true" />
    </button>
    )}
  </>
);

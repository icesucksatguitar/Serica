import './adapter/tauriBridge';
import '@fontsource-variable/inter/opsz.css';
import '@fontsource/jacquard-24';
import '@fontsource/jacquarda-bastarda-9';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { DetachedWindow } from './components/DetachedWindow';
import { clearStaleViewportHoles } from './hooks/useViewportOverlay';
import { installSpringTokens } from './shared/motion';

installSpringTokens();

// A tab in a window of its own loads this bundle for its toolbar.
const params = new URLSearchParams(window.location.search);
const detachedTab = params.get('detached');
// First-run setup has a window of its own (see onboarding.rs).
const onboarding = params.get('onboarding') === '1';

const render = () =>
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      {detachedTab ? <DetachedWindow tabId={detachedTab} /> : <App />}
    </React.StrictMode>
  );

if (onboarding) {
  // The shared stylesheets come in with App's imports above.
  void import('./onboarding/Onboarding').then((m) =>
    ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
      <React.StrictMode>
        <m.Onboarding />
      </React.StrictMode>
    )
  );
} else if (detachedTab) {
  render();
} else {
  // Cut-outs left in the page by the UI before a reload go first, so they
  // are never removed after this UI has made its own (never waits long).
  // While first-run setup is open, the browser window stays hidden and its
  // interface isn't built at all until setup says it is done.
  const setupDone = (window.serica?.onboardingActive?.() ?? Promise.resolve(false))
    .catch(() => false)
    .then((active): Promise<void> | void => {
      if (!active) return;
      return new Promise<void>((resolve) => {
        const off = window.serica?.onOnboardingFinished?.(() => {
          off?.();
          resolve();
        });
      });
    });
  void setupDone
    .then(() => Promise.race([clearStaleViewportHoles(), new Promise((r) => setTimeout(r, 400))]))
    .then(render);
}

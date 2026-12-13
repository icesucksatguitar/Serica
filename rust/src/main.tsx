import './adapter/tauriBridge';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { DetachedWindow } from './components/DetachedWindow';
import { installSpringTokens } from './shared/motion';
import { IS_MAC } from './shared/platform';
import { installWindowDrag } from './shared/windowDrag';

installSpringTokens();
if (IS_MAC) document.documentElement.dataset.platform = 'mac';

// A tab in a window of its own loads this bundle for its toolbar.
const params = new URLSearchParams(window.location.search);
const detachedTab = params.get('detached');
// First-run setup has a window of its own (see onboarding.rs).
const onboarding = params.get('onboarding') === '1';
// The accent colour picker has a window of its own too (accent_window.rs).
const accentPicker = params.get('accent') === '1';
// The browser and detached-tab windows are moved by their chrome.
if (!onboarding) installWindowDrag();

const render = () =>
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      {detachedTab ? <DetachedWindow tabId={detachedTab} /> : <App />}
    </React.StrictMode>
  );

if (accentPicker) {
  void import('./accent/AccentPicker').then((m) =>
    ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
      <React.StrictMode>
        <m.AccentPicker />
      </React.StrictMode>
    )
  );
} else if (onboarding) {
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
  // While first-run setup is open the browser window stays hidden and its
  // interface isn't built until setup says it is done. Once setup has been
  // done on this profile (remembered below), nothing is awaited: the shell
  // renders straight away.
  let known = false;
  try {
    known = localStorage.getItem('serica_setup_seen') === '1';
  } catch {
    // Storage unavailable: ask the backend.
  }
  if (known) {
    render();
  } else {
    void (window.serica?.onboardingActive?.() ?? Promise.resolve(false))
      .catch(() => false)
      .then((active): Promise<void> | void => {
        if (!active) return;
        return new Promise<void>((resolve) => {
          const off = window.serica?.onOnboardingFinished?.((info) => {
            off?.();
            // Setup just finished: the homescreen opens with the tour (App.tsx).
            if (info?.setup) {
              try {
                sessionStorage.setItem('serica_first_tour', '1');
              } catch {
                // No tour this time; it can be started from Settings.
              }
            }
            resolve();
          });
        });
      })
      .then(() => {
        try {
          localStorage.setItem('serica_setup_seen', '1');
        } catch {
          // Next start asks again.
        }
        render();
      });
  }
}

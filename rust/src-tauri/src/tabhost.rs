//! Native tab webviews.
//!
//! Each live tab is a WebView2 child webview of the main window, positioned
//! over the UI's viewport rectangle (reported by the UI in CSS pixels).
//! `reconcile` diffs the store against the existing webviews: it creates the
//! active tab's webview lazily, closes webviews of slept/closed/new-tab tabs,
//! and shows exactly one of them.
//!
//! Native webviews always paint above the HTML UI, so the UI "freezes" the
//! viewport while a modal or popover covers it: the active page is captured
//! to an image, shown by the UI, and the native webview is hidden.

use crate::app::Shared;
#[cfg(not(windows))]
use crate::app::TabEvent;
use crate::model::is_internal_url;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{LogicalPosition, LogicalSize, Manager, Webview, WebviewBuilder, WebviewUrl};

static LABEL_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Split view geometry (UI CSS px; the UI draws the same): the gap between
/// the panes (the divider) and a strip above each pane (focus bar).
pub const SPLIT_GAP: f64 = 10.0;
pub const SPLIT_TOP: f64 = 3.0;

/// One pane of a split in the page area `b` (logical px, zoomed by `z`).
pub fn pane_bounds(b: Bounds, ratio: f64, left: bool, z: f64) -> Bounds {
    let gap = SPLIT_GAP * z;
    let top = (SPLIT_TOP * z).min(b.h);
    let w = (b.w - gap).max(0.0);
    let lw = (w * ratio.clamp(0.2, 0.8)).round();
    if left {
        Bounds { x: b.x, y: b.y + top, w: lw, h: b.h - top }
    } else {
        Bounds { x: b.x + lw + gap, y: b.y + top, w: w - lw, h: b.h - top }
    }
}

pub struct TabView {
    pub webview: Webview,
    pub profile: String,
    pub shown: bool,
    /// When the view was last hidden (drives background suspension).
    pub hidden_at: Option<std::time::Instant>,
    /// The page is in a window of its own (see `detached.rs`): the main
    /// window's reconcile neither shows, hides, clips nor suspends it.
    pub detached: bool,
}

pub struct AssistantView {
    pub webview: Webview,
    pub bounds: Bounds,
    pub profile: String,
    pub shown: bool,
    pub want_shown: bool,
    pub target_host: Option<String>,
    pub loaded: bool,
    pub seq: u64,
}

/// Hidden tabs drop to WebView2's low-memory level after `TRIM_AFTER`, and
/// are frozen after `SUSPEND_AFTER`, unless they play media. With memory to
/// spare they stay fully live much longer, so switching back is instant
/// (a trimmed tab repaints from scratch, a frozen one wakes its scripts);
/// memory grows linearly with the tabs used recently, and Memory saver
/// still frees tabs unused for longer.
const TRIM_AFTER: std::time::Duration = std::time::Duration::from_secs(8);
const SUSPEND_AFTER: std::time::Duration = std::time::Duration::from_secs(10 * 60);
/// The same steps while system memory runs low (`LOW_MEMORY_LOAD`% in use).
const TRIM_AFTER_LOW: std::time::Duration = std::time::Duration::from_secs(3);
const SUSPEND_AFTER_LOW: std::time::Duration = std::time::Duration::from_secs(3 * 60);
const LOW_MEMORY_LOAD: u32 = 75;
/// With Memory saver off, hidden tabs are only wound down above this load.
const CRITICAL_MEMORY_LOAD: u32 = 90;

/// Finds the page's media elements: in the document, in open shadow roots
/// (players built as web components) and in same-origin frames. Players in
/// frames from another site are reached through their own DevTools session
/// (see `webview_win::media_eval`), where this runs again.
const MEDIA_FIND_JS: &str = r#"const __sericaMedia = () => {
  const quick = Array.from(document.querySelectorAll('video, audio'));
  if (quick.length) return quick;
  const out = [], seen = new Set();
  const walk = (root, depth) => {
    if (!root || depth > 5 || seen.has(root)) return;
    seen.add(root);
    let all;
    try { all = root.querySelectorAll('*'); } catch (e) { return; }
    for (const n of all) {
      if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO') out.push(n);
      if (n.shadowRoot) walk(n.shadowRoot, depth + 1);
      if (n.tagName === 'IFRAME' || n.tagName === 'FRAME') { try { if (n.contentDocument) walk(n.contentDocument, depth + 1); } catch (e) {} }
    }
  };
  walk(document, 0);
  return out;
};"#;

/// Moves the largest playing video into a picture-in-picture window (the
/// mini player that keeps playing when its tab is left). Resolves true once
/// this document shows one (false when it has no such video, or the browser
/// refused). Sites that set `disablePictureInPicture` are overridden: the
/// user asked for the mini player.
pub fn pip_enter_js() -> String {
    format!(
        r#"(async () => {{
  {MEDIA_FIND_JS}
  if (document.pictureInPictureElement) return true;
  if (!document.pictureInPictureEnabled) return false;
  const vs = __sericaMedia().filter((v) =>
    v.tagName === 'VIDEO' &&
    !v.paused &&
    !v.ended &&
    v.readyState >= 2 &&
    !v.muted &&
    (v.volume ?? 1) > 0 &&
    !v.loop &&
    (v.duration === Infinity || isNaN(v.duration) || v.duration >= 15)
  );
  if (!vs.length) return false;
  vs.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  const v = vs[0];
  if (v.clientWidth * v.clientHeight < 260 * 146) return false;
  if (v.disablePictureInPicture) v.disablePictureInPicture = false;
  try {{ await v.requestPictureInPicture(); return true; }} catch (e) {{ return false; }}
}})()"#
    )
}

/// Hosts that are dedicated video/streaming/media destinations where
/// auto Picture-in-Picture miniplayer makes sense when leaving an actively playing tab.
pub fn is_media_site(url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(url) else {
        return false;
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = parsed.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };
    let matches_domain = |domain: &str| host == domain || host.ends_with(&format!(".{domain}"));
    const MEDIA_DOMAINS: &[&str] = &[
        "youtube.com",
        "youtu.be",
        "youtube-nocookie.com",
        "twitch.tv",
        "netflix.com",
        "primevideo.com",
        "disneyplus.com",
        "hulu.com",
        "max.com",
        "hbomax.com",
        "crunchyroll.com",
        "vimeo.com",
        "dailymotion.com",
        "bilibili.com",
        "kick.com",
        "rumble.com",
        "nebula.tv",
        "floatplane.com",
        "plex.tv",
        "spotify.com",
        "soundcloud.com",
        "hotstar.com",
        "jiocinema.com",
        "sonyliv.com",
        "zee5.com",
        "peacocktv.com",
        "paramountplus.com",
        "mubi.com",
        "criterionchannel.com",
        "dropout.tv",
        "curiositystream.com",
        "ted.com",
        "loom.com",
        "streamable.com",
        "odysee.com",
        "tubitv.com",
        "pluto.tv",
        "fubo.tv",
        "sling.com",
        "tv.apple.com",
        "music.apple.com",
    ];
    if MEDIA_DOMAINS.iter().any(|d| matches_domain(d)) {
        return true;
    }
    // Amazon Prime Video pages hosted under regional amazon.* domains.
    if host.contains(".amazon.") || host.starts_with("amazon.") {
        let p = parsed.path().to_ascii_lowercase();
        if p.starts_with("/gp/video") || p.starts_with("/prime-video") {
            return true;
        }
    }
    false
}

/// Brings a picture-in-picture video back into its page. Runs right as the tab
/// is shown, so it waits until the document is actually visible. True when
/// this document had one.
pub const PIP_EXIT_JS: &str = r#"(() => {
  if (!document.pictureInPictureElement) return false;
  const exit = () => { if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {}); };
  if (document.visibilityState === 'visible') { exit(); return true; }
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', onVisible);
    exit();
  };
  document.addEventListener('visibilitychange', onVisible);
  return true;
})()"#;

/// Keeps the page's own Media Session handlers (play, pause, next/previous
/// track) where the sidebar's media controls can call them (`__sericaMS`).
/// Every frame: players are often embedded from another site.
pub const MEDIA_SESSION_SCRIPT: &str = r#"(() => {
  const ms = navigator.mediaSession;
  if (!ms || window.__sericaMS) return;
  const handlers = {};
  Object.defineProperty(window, '__sericaMS', { value: handlers });
  const set = ms.setActionHandler.bind(ms);
  ms.setActionHandler = (action, fn) => {
    handlers[action] = fn || undefined;
    return set(action, fn);
  };
})()"#;

/// Calls the page's Media Session handler for `action` (inside a
/// `media_action_js` body); `fallback` runs when there is none or it throws.
fn session_or(action: &str, fallback: &str) -> String {
    format!("{{ const f = window.__sericaMS && window.__sericaMS['{action}']; let done = false; if (f) {{ try {{ f({{ action: '{action}' }}); done = true; }} catch (e) {{}} }} if (!done) {{ {fallback} }} }}")
}

/// Script for a media control action, or None for an unknown action.
/// Play and pause go through the page's Media Session handlers when it set
/// them (its player then keeps its own state), else the element itself.
pub fn media_control_js(action: &str, value: Option<f64>) -> Option<String> {
    Some(match (action, value) {
        ("play", _) => media_action_js(&session_or("play", "m.play();")),
        ("pause", _) => media_action_js(&session_or("pause", "m.pause();")),
        ("toggle", _) => media_action_js(&format!("if (m.paused) {} else {}", session_or("play", "m.play();"), session_or("pause", "m.pause();"))),
        // No next track without the page's own handler: false lets other frames try.
        ("next", _) => media_action_js("const f = window.__sericaMS && window.__sericaMS.nexttrack; if (!f) return false; f({ action: 'nexttrack' });"),
        ("previous", _) => media_action_js(&session_or("previoustrack", "m.currentTime = 0;")),
        ("seek", Some(v)) if v.is_finite() => media_action_js(&format!("m.currentTime = {};", v.max(0.0))),
        ("volume", Some(v)) if v.is_finite() => media_action_js(&format!("m.muted = false; m.volume = {};", v.clamp(0.0, 1.0))),
        _ => return None,
    })
}

/// The playing (or last played) media element's state for the mini player
/// bar, or null when this document has none.
pub fn media_state_js() -> String {
    format!(
        r#"(() => {{
  {MEDIA_FIND_JS}
  const els = __sericaMedia();
  const m = els.find((e) => !e.paused && !e.ended) || els.find((e) => e.currentTime > 0) || null;
  if (!m) return null;
  // What the page says is playing (Media Session), for the sidebar's media section.
  const __sericaMeta = () => {{
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const art = md && md.artwork && md.artwork.length ? String(md.artwork[md.artwork.length - 1].src || '') : '';
    const h = window.__sericaMS || {{}};
    return {{ title: (md && md.title) || '', artist: (md && md.artist) || '', artwork: /^(https?|data):/i.test(art) ? art.slice(0, 4096) : '',
             hasNext: !!h.nexttrack, hasPrevious: !!h.previoustrack }};
  }};
  const d = m.duration;
  const live = d === Infinity || isNaN(d);
  return {{ hasVideo: m.tagName === 'VIDEO', isPlaying: !m.paused && !m.ended, currentTime: m.currentTime || 0,
           duration: live ? 0 : (d || 0), volume: m.muted ? 0 : (m.volume ?? 1), tabTitle: (window.top === window ? document.title : '') || 'Media',
           inPip: !!document.pictureInPictureElement, ...__sericaMeta() }};
}})()"#
    )
}

/// Runs `body` (which uses `m`) on the playing media element; true when this
/// document had one.
pub fn media_action_js(body: &str) -> String {
    format!(
        r#"(() => {{
  {MEDIA_FIND_JS}
  const els = __sericaMedia();
  const m = els.find((e) => !e.paused) || els.find((e) => e.currentTime > 0) || els[0];
  if (!m) return false;
  {body}
  return true;
}})()"#
    )
}

pub struct TabHost {
    pub views: HashMap<String, TabView>,
    pub bounds: Option<Bounds>,
    /// False while a UI overlay covers the viewport.
    pub visible: bool,
    pub active: Option<String>,
    /// The split on screen (the active tab's), if any.
    pub split: Option<crate::model::Split>,
    pub assistant: Option<AssistantView>,
    assistant_creating: bool,
    /// Last page of each assistant (by host), so switching assistants or
    /// closing the panel returns to the same chat instead of its home page.
    assistant_last: HashMap<String, url::Url>,
    /// Incoming tab held hidden while the UI crossfades the outgoing snapshot.
    switch_holding: Option<String>,
    switch_focus_pending: Option<String>,
    switch_hold_seq: u64,
    data_root: PathBuf,
    proxy_port: Option<u16>,
    /// Network setup the current page webviews were created with:
    /// (routed through the local tunnel proxy, WebRTC guard script).
    net: (bool, bool),
    /// Third-party cookies blocked in the current page webviews (a browser
    /// argument, fixed per WebView2 environment).
    block_3pc: bool,
    /// Failed creations in a row (a profile's browser process may still be
    /// shutting down after a network change); creation is retried a few times.
    create_failures: u32,
    /// Tabs whose webview is being built right now (outside the lock).
    pub(crate) creating: std::collections::HashSet<String>,
    /// Profiles whose pages are kept closed for now (their password store is
    /// being written by an import).
    paused: std::collections::HashSet<String>,
    /// While set, pages that come on screen leave keyboard focus in the UI. Set for a space switch made from the open sidebar, where the
    /// pointer is still in use: a focused page takes the touchpad's scroll
    /// and swipe input, so the sidebar could not swipe again until clicked.
    /// The UI hands focus to the page (`focus_page`) once the sidebar closes.
    pub keep_ui_focus: bool,
}

/// The secret a tab's own injected scripts put on their messages to the host
/// (`__serica`), so a page cannot pass its own postMessage off as one of them.
/// A keyed hash of the webview's label: never on `window`, only inside the
/// scripts' closures, and different per tab and per run.
pub fn ipc_secret(label: &str) -> String {
    use std::hash::BuildHasher;
    static KEY: std::sync::OnceLock<std::collections::hash_map::RandomState> = std::sync::OnceLock::new();
    let key = KEY.get_or_init(Default::default);
    format!("{:016x}{:016x}", key.hash_one((label, 0u8)), key.hash_one((label, 1u8)))
}

/// `script` with its `__SERICA_SECRET__` placeholder set to the tab's secret.
pub fn with_ipc_secret(script: &str, label: &str) -> String {
    script.replace("__SERICA_SECRET__", &format!("'{}'", ipc_secret(label)))
}

/// Two-finger horizontal touchpad swipe over a page goes back/forward, when
/// nothing under the pointer can scroll that way. An edge arrow follows the
/// swipe; crossing the threshold navigates (handled natively: `swipe-nav`).
pub const SWIPE_SCRIPT: &str = r#"(() => {
  if (window.top !== window || window.__sericaSwipe) return;
  Object.defineProperty(window, '__sericaSwipe', { value: 1 });
  const __wv = window.chrome && window.chrome.webview, __pm = __wv ? __wv.postMessage.bind(__wv) : () => {}, __js = JSON.stringify;
  const THRESHOLD = 160, GAP = 220;
  let acc = 0, last = 0, state = 'idle', dir = 0, ui = null, arrow = null, hideTimer = 0;
  const scrollsX = (n, dx) => {
    for (; n && n.nodeType === 1; n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null) {
      if (n.scrollWidth <= n.clientWidth + 1) continue;
      const ox = getComputedStyle(n).overflowX;
      const root = n === document.scrollingElement || n === document.documentElement || n === document.body;
      if (root ? ox === 'hidden' || ox === 'clip' : ox !== 'auto' && ox !== 'scroll') continue;
      const left = Math.abs(n.scrollLeft), max = n.scrollWidth - n.clientWidth;
      if (dx < 0 ? left > 1 : left < max - 1) return true;
    }
    return false;
  };
  const show = (p) => {
    if (!ui) {
      ui = document.createElement('serica-swipe');
      ui.style.cssText = 'position:fixed;top:50%;z-index:2147483647;pointer-events:none;width:44px;height:44px;margin-top:-22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:600 22px/1 "Segoe UI",system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25);transition:background .12s,color .12s';
      arrow = document.createElement('span');
      ui.appendChild(arrow);
    }
    if (!ui.isConnected) (document.body || document.documentElement).appendChild(ui);
    const done = p >= 1;
    arrow.textContent = dir < 0 ? '←' : '→';
    ui.style.left = dir < 0 ? '0' : '';
    ui.style.right = dir < 0 ? '' : '0';
    const off = -44 + Math.min(p, 1) * 64;
    ui.style.transform = 'translateX(' + (dir < 0 ? off : -off) + 'px)';
    ui.style.opacity = String(Math.min(1, p * 1.5));
    ui.style.background = done ? '#0b57d0' : 'rgba(60,64,67,.92)';
    ui.style.color = '#fff';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (ui) ui.remove(); }, done ? 260 : GAP + 40);
  };
  addEventListener('wheel', (e) => {
    const now = performance.now();
    if (now - last > GAP) { state = 'idle'; acc = 0; }
    last = now;
    if (state === 'off' || state === 'done') return;
    if (e.ctrlKey || e.shiftKey || e.deltaMode !== 0 || e.defaultPrevented) { state = 'off'; return; }
    if (state === 'idle') {
      if (Math.abs(e.deltaX) < 1 && Math.abs(e.deltaY) < 1) return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.5 || scrollsX(e.target, e.deltaX)) { state = 'off'; return; }
      state = 'track';
      dir = e.deltaX < 0 ? -1 : 1;
    }
    acc += e.deltaX * dir;
    if (acc < -20) { state = 'off'; if (ui) ui.remove(); return; }
    const p = Math.max(0, acc) / THRESHOLD;
    show(p);
    if (p >= 1) {
      state = 'done';
      try { __pm(__js({ __serica: __SERICA_SECRET__, t: 'swipe-nav', dir: dir < 0 ? 'back' : 'forward' })); } catch (err) {}
    }
  }, { passive: true });
})();"#;

/// Pinch to zoom (precision touchpads send it as Ctrl+wheel) and Ctrl+wheel.
/// The engine's own handling turned every tiny pinch event into a full 10%
/// step, so zoom jumped and ran away. Here the gesture sets a target that the
/// page eases toward once per frame (damped, with the change per frame and
/// per event clamped); the host applies it (`zoom` message), and the point
/// under the fingers stays where it was. Pages that handle Ctrl+wheel
/// themselves (maps, design tools) call preventDefault first and keep it.
pub const PINCH_SCRIPT: &str = r#"(() => {
  if (window.top !== window || window.__sericaPinch) return;
  Object.defineProperty(window, '__sericaPinch', { value: 1 });
  const MIN = 0.25, MAX = 5, MAX_STEP = 0.06;
  let zoom = 0, target = 0, raf = 0, anchor = null, idle = 0;
  const __wv = window.chrome && window.chrome.webview, __pm = __wv ? __wv.postMessage.bind(__wv) : () => {}, __js = JSON.stringify;
  const send = (m) => { try { __pm(__js({ ...m, __serica: __SERICA_SECRET__ })); } catch (e) {} };
  const post = (z) => send({ t: 'zoom', z });
  // The host tells the page its zoom (on load and whenever it changes some
  // other way, e.g. Ctrl+0), so a gesture starts from the real value.
  Object.defineProperty(window, '__sericaZoomNow', { value: (z) => { if (!raf) zoom = target = z; } });
  send({ t: 'zoom-query' });
  addEventListener('resize', () => {
    // The new zoom is in: put the anchored point back under the pointer.
    // Screen offsets (CSS px x zoom) don't change with zoom; page points do.
    if (!anchor || !zoom) return;
    scrollTo(anchor.px - anchor.sx / zoom, anchor.py - anchor.sy / zoom);
  });
  const frame = () => {
    raf = 0;
    const diff = target - zoom;
    if (Math.abs(diff) < 0.002) { zoom = target; return; }
    // Damped approach, at most MAX_STEP of the current zoom per frame.
    const step = Math.max(-MAX_STEP * zoom, Math.min(MAX_STEP * zoom, diff * 0.35));
    zoom = Math.round((zoom + step) * 1000) / 1000;
    post(zoom);
    raf = requestAnimationFrame(frame);
  };
  addEventListener('wheel', (e) => {
    if (!e.ctrlKey || e.defaultPrevented) return;
    e.preventDefault();
    if (!zoom) zoom = target = 1;
    const now = performance.now();
    if (now - idle > 400) target = zoom;
    idle = now;
    // A mouse wheel notch (whole lines, or 100px) is one 10% step; a
    // touchpad pinch sends small fractional deltas, used continuously.
    const notch = e.deltaMode !== 0 || (Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
    const d = notch ? Math.sign(e.deltaY) * -0.0953 : Math.max(-0.2, Math.min(0.2, -e.deltaY * 0.01));
    target = Math.max(MIN, Math.min(MAX, target * Math.exp(d)));
    anchor = { px: scrollX + e.clientX, py: scrollY + e.clientY, sx: e.clientX * zoom, sy: e.clientY * zoom };
    if (!raf) raf = requestAnimationFrame(frame);
  }, { passive: false });
})();"#;

/// Runs in every tab's top frame: reports CSS classes/ids for Brave's generic
/// cosmetic filtering. Messages are ignored by Tauri's IPC (not invoke calls).
pub const PAGE_SCRIPT: &str = r#"(() => {
  if (window.top !== window || window.__sericaPage) return;
  Object.defineProperty(window, '__sericaPage', { value: true });
  const __wv = window.chrome && window.chrome.webview, __pm = __wv ? __wv.postMessage.bind(__wv) : () => {}, __js = JSON.stringify;
  const post = (m) => { try { __pm(__js({ ...m, __serica: __SERICA_SECRET__ })); } catch (e) {} };
  // Scrolling settled: the app refreshes its capture of the page, which it
  // draws under panels (sidebar, top bar) sliding over the page.
  let settle = 0;
  addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(() => { if (document.visibilityState === 'visible') post({ t: 'settled' }); }, 300);
  }, { passive: true, capture: true });
  const seenC = new Set(), seenI = new Set();
  let pendC = [], pendI = [], timer = 0;
  const flush = () => { timer = 0; if (pendC.length || pendI.length) { post({ t: 'cosmetic', classes: pendC, ids: pendI }); pendC = []; pendI = []; } };
  const visit = (el) => {
    if (seenC.size > 6000) return;
    const cl = el.classList;
    if (cl) for (const c of cl) if (!seenC.has(c)) { seenC.add(c); pendC.push(c); }
    const id = el.id;
    if (id && typeof id === 'string' && !seenI.has(id)) { seenI.add(id); pendI.push(id); }
  };
  const scan = (root) => {
    if (root.nodeType !== 1) return;
    visit(root);
    const els = root.querySelectorAll('[class],[id]');
    for (let i = 0; i < els.length && i < 4000; i++) visit(els[i]);
    if (!timer && (pendC.length || pendI.length)) timer = setTimeout(flush, 120);
  };
  const start = () => {
    scan(document.documentElement);
    new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) scan(n); })
      .observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();"#;

/// Hover preconnect and optional Speculation Rules prefetch controlled by `settings.preloadMode`.
pub const PRELOAD_SCRIPT: &str = r#"(() => {
  if (window.top !== window || window.__sericaPreloadInstalled) return;
  Object.defineProperty(window, '__sericaPreloadInstalled', { value: true });
  let mode = 'hover';
  let timer = 0;
  let specAdded = false;
  const seen = new Set();
  const warmOrigin = (href) => {
    if (mode === 'off') return;
    let url;
    try { url = new URL(href, location.href); } catch { return; }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === location.origin) return;
    if (seen.has(url.origin)) return;
    if (seen.size >= 24) {
      const oldest = seen.values().next().value;
      if (oldest) seen.delete(oldest);
    }
    seen.add(url.origin);
    const head = document.head || document.documentElement;
    if (!head) return;
    const dns = document.createElement('link');
    dns.rel = 'dns-prefetch';
    dns.href = url.origin;
    const pre = document.createElement('link');
    pre.rel = 'preconnect';
    pre.href = url.origin;
    pre.crossOrigin = 'anonymous';
    head.append(dns, pre);
  };
  const maybeSpeculate = () => {
    if (mode !== 'aggressive' || specAdded) return;
    if (!HTMLScriptElement.supports || !HTMLScriptElement.supports('speculationrules')) return;
    const head = document.head || document.documentElement;
    if (!head) return;
    specAdded = true;
    try {
      const s = document.createElement('script');
      s.type = 'speculationrules';
      s.textContent = JSON.stringify({
        prefetch: [{ source: 'document', where: { href_matches: 'https://*/*' }, eagerness: 'moderate' }],
      });
      head.appendChild(s);
    } catch {}
  };
  document.addEventListener('pointerover', (e) => {
    if (mode === 'off') return;
    const target = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!target) return;
    const href = target.getAttribute('href');
    if (!href) return;
    clearTimeout(timer);
    timer = setTimeout(() => warmOrigin(href), mode === 'aggressive' ? 20 : 65);
  }, { passive: true, capture: true });
  document.addEventListener('pointerout', () => { clearTimeout(timer); }, { passive: true, capture: true });
  Object.defineProperty(window, '__sericaSetPreloadMode', {
    value: (next) => {
      mode = (next === 'off' || next === 'aggressive') ? next : 'hover';
      if (mode === 'off') clearTimeout(timer);
      if (mode === 'aggressive') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', maybeSpeculate, { once: true });
        else maybeSpeculate();
      }
    },
  });
})();"#;

pub fn preload_set_js(mode: &str) -> String {
    let m = match mode {
        "off" | "aggressive" => mode,
        _ => "hover",
    };
    format!("window.__sericaSetPreloadMode?.({m:?});")
}

/// Dark mode for PDFs. WebView2's PDF viewer is a sealed frame that page
/// scripts and Dark Reader can't reach, so a click-through overlay below the
/// viewer's toolbar recolors what is behind it with an SVG filter:
///
/// - Neutral and pastel pixels (paper, text, rules, grey diagrams, light
///   highlights) are inverted with their hue kept, onto a soft dark page:
///   white paper becomes #1c1c1c, black text #e3e3e3.
/// - Vivid pixels (chart colors, colored figures) keep their own color, so a
///   yellow bar stays yellow instead of turning brown. In between, the mix
///   follows the color's strength.
/// - The viewer's own dark backdrop stays dark (told apart from #333 text by
///   shape: an erode + dilate keeps only wide areas).
///
/// Only acts on a top-level PDF document. `pdf_dark_js(on)` switches it.
pub const PDF_DARK_SCRIPT: &str = r#"(() => {
  if (window.top !== window || window.__sericaPdfDark) return;
  let on = false;
  const TOOLBAR = 41;
  // The viewer's backdrop is #333 (0.2). Text can be #333 too, so the backdrop
  // is told apart by shape: only #333 areas wider than a few px survive an
  // erode + dilate (text strokes do not), and those keep their own color.
  const BG_TABLE = Array.from({ length: 101 }, (_, i) => (i >= 19 && i <= 21 ? 1 : 0)).join(' ');
  const FILTER =
    '<svg width="0" height="0" style="position:absolute"><filter id="serica-pdf-dark-f" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">'
    // Inverted luminance with hues kept, squeezed onto a soft dark range.
    + '<feColorMatrix in="SourceGraphic" type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0" result="neg"/>'
    + '<feColorMatrix in="neg" type="hueRotate" values="180" result="negHue"/>'
    + '<feComponentTransfer in="negHue" result="dark">'
    + ['R', 'G', 'B'].map((c) => '<feFunc' + c + ' type="linear" slope="0.78" intercept="0.11"/>').join('')
    + '</feComponentTransfer>'
    // Color mask: (|R-G| + |G-B| + |B-R|) / 2 per pixel (the table below
    // yields 2|d|). Greys and pastel highlights (up to ~0.55, e.g. #ffffc0)
    // are inverted like paper, so their text stays readable; vivid colors
    // (0.8 and up) are kept as they are.
    + '<feColorMatrix in="SourceGraphic" type="matrix" values="1 -1 0 0 0.5 0 1 -1 0 0.5 -1 0 1 0 0.5 0 0 0 0 1" result="diff"/>'
    + '<feComponentTransfer in="diff" result="absdiff">'
    + ['R', 'G', 'B'].map((c) => '<feFunc' + c + ' type="table" tableValues="1 0 1"/>').join('')
    + '</feComponentTransfer>'
    + '<feColorMatrix in="absdiff" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.5 0.5 0.5 0 0" result="satRaw"/>'
    + '<feComponentTransfer in="satRaw" result="mask"><feFuncA type="table" tableValues="0 0 0 0 0 0 0.3 0.65 1 1 1"/></feComponentTransfer>'
    // Colored parts from the original, the rest from the dark version.
    + '<feComposite in="SourceGraphic" in2="mask" operator="in" result="keep"/>'
    + '<feComposite in="dark" in2="mask" operator="out" result="inv"/>'
    + '<feComposite in="keep" in2="inv" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="mixed"/>'
    // The viewer's own backdrop stays as it is.
    + '<feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.299 0.587 0.114 0 0" result="lum"/>'
    + '<feComponentTransfer in="lum" result="bgRaw"><feFuncA type="table" tableValues="' + BG_TABLE + '"/></feComponentTransfer>'
    + '<feMorphology in="bgRaw" operator="erode" radius="4" result="bgCore"/>'
    + '<feMorphology in="bgCore" operator="dilate" radius="4" result="bgMask"/>'
    + '<feComposite in="SourceGraphic" in2="bgMask" operator="in" result="bgKeep"/>'
    + '<feComposite in="mixed" in2="bgMask" operator="out" result="page"/>'
    + '<feComposite in="bgKeep" in2="page" operator="arithmetic" k1="0" k2="1" k3="1" k4="0"/>'
    + '</filter></svg>';
  const apply = () => {
    if (document.contentType !== 'application/pdf') return;
    const root = document.body || document.documentElement;
    if (!root) { document.addEventListener('DOMContentLoaded', apply, { once: true }); return; }
    let el = document.getElementById('serica-pdf-dark');
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('serica-pdf-dark');
    el.id = 'serica-pdf-dark';
    el.innerHTML = FILTER;
    root.appendChild(el);
    // The veil refers to the filter only once the filter is in the document:
    // a reference made in the same frame is not resolved and does nothing.
    const holder = el;
    requestAnimationFrame(() => {
      if (!on || !holder.isConnected) return;
      const veil = document.createElement('div');
      veil.style.cssText = 'position:fixed;left:0;right:0;top:' + TOOLBAR + 'px;bottom:0;pointer-events:none;z-index:2147483647;backdrop-filter:url(#serica-pdf-dark-f);';
      holder.appendChild(veil);
    });
  };
  Object.defineProperty(window, '__sericaPdfDark', { value: (v) => { on = !!v; apply(); } });
  Object.defineProperty(window, '__sericaPdfDarkOn', { get: () => on });
})();"#;

pub fn pdf_dark_js(on: bool) -> String {
    format!("window.__sericaPdfDark && window.__sericaPdfDark({on})")
}

/// A tab webview ready to be built (see `TabHost::prepare`).
pub(crate) struct PendingView {
    window: tauri::Window,
    builder: WebviewBuilder<tauri::Wry>,
    bounds: Bounds,
    url: url::Url,
}

fn sanitize(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect()
}

impl TabHost {
    pub fn new(data_root: PathBuf, proxy_port: Option<u16>, net: (bool, bool), block_3pc: bool) -> Self {
        Self {
            views: HashMap::new(),
            bounds: None,
            visible: true,
            active: None,
            split: None,
            assistant: None,
            assistant_creating: false,
            assistant_last: HashMap::new(),
            switch_holding: None,
            switch_focus_pending: None,
            switch_hold_seq: 0,
            data_root,
            proxy_port,
            net,
            block_3pc,
            create_failures: 0,
            creating: std::collections::HashSet::new(),
            paused: std::collections::HashSet::new(),
            keep_ui_focus: false,
        }
    }

    pub fn profile_dir(&self, profile: &str) -> PathBuf {
        self.data_root.join(sanitize(profile))
    }

    fn browser_args(&self, spare_renderer: bool) -> String {
        // Background services Serica doesn't use: each costs memory, wakeups or network.
        // (Hardware video overlays stay on: nothing is drawn over a live page
        // any more, so there is no window region for them to tear against.)
        let mut args = String::from(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,AutofillServerCommunication,InterestFeedContentSuggestions",
        );
        if !spare_renderer {
            args.push_str(",SpareRendererForSitePerProcess");
        }
        args.push_str(" --no-pings");
        // Thin overlay scrollbars on pages (shown while scrolling), as in Edge
        // and Chrome on Windows 11, instead of the classic always-on track.
        args.push_str(" --enable-features=OverlayScrollbar,msOverlayScrollbarWinStyle:scrollbar_mode/full_mode,msOverlayScrollbarWinStyleAnimation");
        // Pages connect directly unless the VPN needs the tunnel: a proxy turns
        // off HTTP/3 and Chromium's own DNS and connection racing.
        if self.block_3pc {
            args.push_str(" --test-third-party-cookie-phaseout");
        }
        if let (true, Some(p)) = (self.net.0, self.proxy_port) {
            args.push_str(&format!(" --proxy-server=http://127.0.0.1:{p}"));
        }
        args
    }

    pub(crate) fn builder(&self, app: &Shared, label: String, url: url::Url, profile: &str, tab_id: Option<&str>) -> WebviewBuilder<tauri::Wry> {
        let settings = app.settings();
        let label_for_secret = label.clone();
        let mut b = WebviewBuilder::new(label, WebviewUrl::External(url))
            .data_directory(self.profile_dir(profile))
            // The spare renderer (a process kept warm for the next site, ~40 MB)
            // only with Memory saver off and memory to spare (16 GB or more).
            .additional_browser_args(&self.browser_args(
                !settings.zen_sleep_enabled && crate::app::memory_total_bytes().is_some_and(|b| b >= 15 * 1024 * 1024 * 1024),
            ))
            // Tauri's file-drop handler turns WebView2's own drop support off
            // and only reports file paths to the app: pages then could not take
            // dropped files (uploads), links or text, and HTML5 drag and drop
            // inside them broke. Pages handle drops themselves, as in Edge.
            .disable_drag_drop_handler()
            // Not focused when built: `reconcile` gives focus to the page on
            // screen when it should have it. Built focused, a page woken by a
            // space swipe took focus from the sidebar (and with it the
            // touchpad), so the next swipe went to the page.
            .focused(false)
            .background_color(app.page_background())
            .browser_extensions_enabled(true)
            .initialization_script(&with_ipc_secret(PAGE_SCRIPT, &label_for_secret))
            .initialization_script(PRELOAD_SCRIPT)
            .initialization_script(&preload_set_js(&settings.preload_mode))
            .initialization_script(&with_ipc_secret(crate::extensions::WEBSTORE_SCRIPT, &label_for_secret))
            .initialization_script(&with_ipc_secret(SWIPE_SCRIPT, &label_for_secret))
            .initialization_script(&with_ipc_secret(PINCH_SCRIPT, &label_for_secret))
            .initialization_script(PDF_DARK_SCRIPT)
            .initialization_script_for_all_frames(crate::extensions::POPUP_FRAME_SCRIPT)
            .initialization_script_for_all_frames(MEDIA_SESSION_SCRIPT);
        if self.net.1 {
            b = b.initialization_script_for_all_frames(crate::vpn::WEBRTC_GUARD_JS);
        }
        if let Some(tab_id) = tab_id {
            let (a, id) = (app.clone(), tab_id.to_string());
            b = b.on_new_window(move |url, features| {
                // Sized popups (OAuth, payment) keep a real popup so window.opener works.
                if features.size().is_some() {
                    return NewWindowResponse::Allow;
                }
                let target = url.to_string();
                let id2 = id.clone();
                a.mutate(move |s| {
                    let Some(opener) = s.tab(&id2) else { return };
                    s.create_tab(Some(target), Some(opener.space_id.clone()), true, Some(&id2));
                });
                NewWindowResponse::Deny
            });
            // Portable fallbacks; on Windows the native handlers in
            // `webview_win` report the same and more.
            #[cfg(not(windows))]
            {
                let (a, id) = (app.clone(), tab_id.to_string());
                b = b.on_document_title_changed(move |_, title| a.tab_event(&id, TabEvent::Title(title)));
                let (a, id) = (app.clone(), tab_id.to_string());
                b = b.on_page_load(move |_, p| match p.event() {
                    PageLoadEvent::Started => a.tab_event(&id, TabEvent::NavigationStarting(p.url().to_string())),
                    PageLoadEvent::Finished => a.tab_event(&id, TabEvent::Loaded { url: p.url().to_string(), success: true }),
                });
            }
            #[cfg(windows)]
            {
                let _ = PageLoadEvent::Started;
            }
        }
        b
    }

    /// Everything needed to create a tab webview at the current viewport
    /// bounds. Cheap; done under the host lock.
    fn prepare(&self, app: &Shared, tab_id: &str, url: &str, profile: &str, private: bool) -> Option<PendingView> {
        let bounds = self.bounds?;
        let window = app.handle.get_window("main")?;
        self.prepare_in(app, tab_id, url, profile, private, window, bounds)
    }

    /// `prepare` for a page in `window` at `bounds` (a tab's own window).
    pub(crate) fn prepare_in(&self, app: &Shared, tab_id: &str, url: &str, profile: &str, private: bool, window: tauri::Window, bounds: Bounds) -> Option<PendingView> {
        let parsed = url::Url::parse(url).ok()?;
        let label = format!("tab-{}-{}", LABEL_SEQ.fetch_add(1, Ordering::Relaxed), sanitize(tab_id));
        // On Windows the page starts blank so its adblock scripts can be
        // registered before the first load (see `webview_win::attach`).
        #[cfg(windows)]
        let start = url::Url::parse("about:blank").ok()?;
        #[cfg(not(windows))]
        let start = parsed.clone();
        // A private tab is an InPrivate page: its cookies, storage and cache
        // live in memory and are gone once the last private page closes.
        let builder = self.builder(app, label, start, profile, Some(tab_id)).incognito(private);
        Some(PendingView { window, builder, bounds, url: parsed })
    }

    /// Creates the webview. `add_child` blocks until the main thread has
    /// built it, and the main thread takes the host lock in its own callbacks
    /// (preview captures finishing, page events), so this must run without
    /// the host lock held, or both threads wait on each other forever.
    pub(crate) fn build(app: &Shared, tab_id: &str, profile: &str, p: PendingView) -> Option<Webview> {
        let PendingView { window, builder, bounds, url: parsed } = p;
        let _perf = crate::perf::span("build_webview(any thread)");
        match window.add_child(builder, LogicalPosition::new(bounds.x, bounds.y), LogicalSize::new(bounds.w.max(1.0), bounds.h.max(1.0))) {
            Ok(wv) => {
                #[cfg(windows)]
                crate::webview_win::attach(app, tab_id, profile, &wv, Some(parsed.to_string()));
                #[cfg(not(windows))]
                let _ = (app, profile, parsed);
                Some(wv)
            }
            Err(e) => {
                tracing::error!("failed to create webview for {tab_id}: {e}");
                None
            }
        }
    }

    pub(crate) fn apply_bounds(wv: &Webview, b: Bounds) {
        let _ = wv.set_bounds(tauri::Rect {
            position: LogicalPosition::new(b.x, b.y).into(),
            size: LogicalSize::new(b.w.max(1.0), b.h.max(1.0)).into(),
        });
    }

    /// `apply_bounds` for a page inside the main window, with its rounded corners.
    fn place_page(wv: &Webview, b: Bounds) {
        Self::apply_bounds(wv, b);
        crate::ui_layer::round_page(wv, true);
    }

    /// Brings native webviews in line with the store.
    pub fn reconcile(app: &Shared) {
        let _perf = crate::perf::span("reconcile");
        struct Want {
            url: String,
            live: bool,
            profile: String,
            zoom: f64,
            private: bool,
            audible: bool,
        }
        let (wants, active, auto_pip, text_scale, split): (HashMap<String, Want>, Option<String>, bool, f64, Option<crate::model::Split>) = {
            let s = app.store.lock();
            // The active tab's split partner is on screen beside it.
            let split = s.active_tab_id.as_deref().and_then(|a| s.split_of(a)).cloned();
            let wants = s
                .tabs
                .iter()
                .map(|t| {
                    let want = Want {
                        url: t.url.clone(),
                        live: t.wants_webview(),
                        profile: s.space_profile(&t.space_id),
                        private: t.private,
                        audible: t.has_active_media,
                        // Zoom is per site; other pages keep the tab's own.
                        zoom: if crate::settings::zoom_site(&t.url).is_some() {
                            s.settings.zoom_for(&t.url)
                        } else {
                            t.zoom_factor.filter(|z| z.is_finite() && *z > 0.0).unwrap_or(s.settings.text_scale)
                        },
                    };
                    (t.id.clone(), want)
                })
                .collect();
            (wants, s.active_tab_id.clone(), s.settings.auto_picture_in_picture, s.settings.text_scale, split)
        };
        // Both panes need a page: a split whose partner has none shows as a single tab.
        let split = split.filter(|sp| [&sp.left, &sp.right].iter().all(|id| wants.get(*id).is_some_and(|w| w.live && !is_internal_url(&w.url))));
        let on_screen = |id: &str| Some(id) == active.as_deref() || split.as_ref().is_some_and(|s| s.has(id));
        let mut host = app.host.lock();

        // Close webviews whose tab is gone, asleep, unloaded, on an internal
        // page, or moved to another profile (which needs another data dir).
        let stale: Vec<String> = host
            .views
            .iter()
            .filter(|(id, v)| host.paused.contains(&v.profile) || wants.get(*id).map(|w| !w.live || w.profile != v.profile).unwrap_or(true))
            .map(|(id, _)| id.clone())
            .collect();
        // Pages in windows of their own that go too: their window closes.
        let mut windows_to_close = Vec::new();
        for id in stale {
            if let Some(v) = host.views.remove(&id) {
                let _ = v.webview.close();
                #[cfg(windows)]
                crate::webview_win::remove_tab_pid(&id);
                if v.detached {
                    windows_to_close.push(id.clone());
                }
            }
            if !wants.contains_key(&id) {
                app.previews.remove(&id);
            }
        }

        let previous = host.active.clone();
        host.active = active.clone();
        let visible = host.visible;
        let bounds = host.bounds;
        let mut previews_to_capture = Vec::new();
        let mut to_suspend = Vec::new();
        // A page that comes on screen takes keyboard focus, as in other
        // browsers. Without this, closing the focused tab left focus nowhere
        // and shortcuts typed right after (Ctrl+T) were lost.
        let mut focus_page: Option<Webview> = None;
        let active_shown_before = active.as_ref().and_then(|id| host.views.get(id)).is_some_and(|v| v.shown);
        // A page that has painted before (shown now, or hidden since) comes
        // back at once on a switch; only a page that never painted is held
        // until the UI's crossfade ends (finish_tab_switch), so the switch
        // never shows a blank page.
        let incoming_painted = active.as_ref().and_then(|id| host.views.get(id)).is_some_and(|v| v.shown || v.hidden_at.is_some());
        let split_changed = host.split != split;
        host.split = split.clone();

        let split_siblings = split.as_ref().is_some_and(|sp| {
            previous.as_deref().is_some_and(|p| sp.has(p)) && active.as_deref().is_some_and(|a| sp.has(a))
        });
        let incoming_is_web = active.as_deref().and_then(|id| wants.get(id)).is_some_and(|w| w.live && !is_internal_url(&w.url));
        let mut spawn_switch_timeout: Option<u64> = None;
        if visible && previous.is_some() && previous != active {
            if incoming_is_web && !split_siblings && !active_shown_before && !incoming_painted && !app.reduce_motion() {
                host.switch_holding = active.clone();
                host.switch_focus_pending = active.clone();
                host.switch_hold_seq += 1;
                spawn_switch_timeout = Some(host.switch_hold_seq);
            } else {
                host.switch_holding = None;
                host.switch_focus_pending = None;
                host.switch_hold_seq += 1;
            }
        } else if !visible {
            host.switch_holding = None;
            host.switch_hold_seq += 1;
        }
        let pane = |id: &str| -> Option<Bounds> {
            let b = bounds?;
            Some(match &split {
                Some(sp) if sp.has(id) => pane_bounds(b, sp.ratio, sp.left == id, text_scale),
                _ => b,
            })
        };
        // The page with keyboard focus is leaving the screen and no page takes
        // focus after it (a switch that keeps focus in the UI, or one to a
        // page still to be built): the UI takes it first. Otherwise focus
        // stayed in the hidden page, and keys and touchpad swipes went
        // nowhere until the window was clicked.
        if visible {
            let focused = app.focused_page.lock().clone();
            let leaving = focused.as_deref().is_some_and(|f| !on_screen(f) && host.views.get(f).is_some_and(|v| v.shown && !v.detached));
            let next_takes_focus = !host.keep_ui_focus && active.as_ref().is_some_and(|a| host.views.contains_key(a));
            if leaving && !next_takes_focus {
                if let Some(main) = app.handle.get_webview("main") {
                    let _ = main.set_focus();
                }
            }
        }
        // Pass 1: show incoming views before hiding outgoing views so tab switches
        // never expose the underlying empty stage for a split second.
        let held_id = host.switch_holding.clone();
        let focus_pending_id = host.switch_focus_pending.clone();
        let mut focus_resumed_id: Option<String> = None;
        for (id, v) in host.views.iter_mut() {
            if v.detached {
                continue;
            }
            let is_held = held_id.as_deref() == Some(id.as_str());
            let should_show = visible && on_screen(id) && !is_held;
            if should_show {
                // set_bounds handles viewport and radius changes. A title,
                // favicon or audio update doesn't need another window region.
                if !v.shown || split_changed {
                    if let Some(b) = pane(id) {
                        Self::place_page(&v.webview, b);
                    }
                }
                if !v.shown {
                    let was_held = focus_pending_id.as_deref() == Some(id.as_str());
                    if was_held {
                        focus_resumed_id = Some(id.clone());
                    }
                    // Not when the page only comes back from under UI that
                    // covered it (menus, previews): moving focus then blurs the
                    // UI, which closes the auto-hide sidebar.
                    if (previous.as_ref() != Some(id) || v.hidden_at.is_none() || was_held) && active.as_ref() == Some(id) {
                        focus_page = Some(v.webview.clone());
                    }
                    #[cfg(windows)]
                    crate::webview_win::set_background(&v.webview, false);
                    let _ = v.webview.show();
                    v.shown = true;
                    v.hidden_at = None;
                    // Returning to a tab brings its mini-player video back into the page.
                    #[cfg(windows)]
                    crate::webview_win::media_eval(&v.webview, id.clone(), PIP_EXIT_JS.to_string(), false, |_| {});
                }
            }
        }
        if focus_resumed_id.is_some() {
            host.switch_focus_pending = None;
        }
        // Pass 2: trigger miniplayer only on dedicated media sites with active media,
        // snapshot the leaving tab, and hide outgoing views.
        for (id, v) in host.views.iter_mut() {
            if v.detached {
                continue;
            }
            let should_show = visible && on_screen(id);
            #[cfg(windows)]
            if auto_pip
                && previous.as_ref() == Some(id)
                && active.as_ref() != Some(id)
                && !should_show
                && wants.get(id).is_some_and(|w| w.audible && is_media_site(&w.url))
            {
                Self::pip_on_leave(app, id.clone(), v.webview.clone());
            }
            if !should_show && v.shown {
                // Loading and scrolling already refresh the preview. Only
                // capture here if we left before the first one was taken.
                if previous.as_ref() == Some(id) && !app.previews.contains(id) {
                    previews_to_capture.push(id.clone());
                }
                let _ = v.webview.hide();
                v.shown = false;
                let hidden_at = std::time::Instant::now();
                v.hidden_at = Some(hidden_at);
                // Trimmed after a short delay, not now: trimming right away
                // made quick switching back and forth slow.
                to_suspend.push((id.clone(), hidden_at));
            }
        }
        // Switched to a tab without a page on screen (new tab page, or a page
        // still being built): the UI takes focus so its shortcuts work.
        let focus_ui = visible && focus_page.is_none() && !active_shown_before && previous != active;
        // The UI asked to keep focus (see `keep_ui_focus`): pages come on
        // screen without taking it (including one still being built for the
        // switch, shown by a later pass) until the UI calls `focus_page`.
        if host.keep_ui_focus {
            focus_page = None;
        }
        let _ = text_scale;
        drop(host);
        crate::ui_layer::kick();
        if let Some(seq) = spawn_switch_timeout {
            let app2 = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(260)).await;
                let release = {
                    let mut h = app2.host.lock();
                    if h.switch_hold_seq == seq && h.switch_holding.is_some() {
                        h.switch_holding = None;
                        true
                    } else {
                        false
                    }
                };
                if release {
                    let _ = tauri::async_runtime::spawn_blocking(move || Self::reconcile(&app2)).await;
                }
            });
        }
        if !windows_to_close.is_empty() {
            crate::detached::page_gone(app, windows_to_close);
        }
        if let Some(wv) = focus_page {
            let _ = wv.set_focus();
        } else if focus_ui {
            if let Some(main) = app.handle.get_webview("main") {
                let _ = main.set_focus();
            }
        }
        #[cfg(windows)]
        for (id, hidden_at) in to_suspend {
            Self::schedule_suspend(app, id, hidden_at);
        }
        #[cfg(not(windows))]
        let _ = to_suspend;
        #[cfg(windows)]
        if !previews_to_capture.is_empty() {
            // Off the switch's critical path: encoding a full-window JPEG
            // while the incoming page paints made switches stutter. A page
            // that is back on screen by then is not captured.
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let delay = std::time::Duration::from_millis(350);
                tokio::time::sleep(delay).await;
                for id in previews_to_capture {
                    if app.previews.contains(&id) { continue; }
                    let Some(wv) = app.host.lock().views.get(&id)
                        .filter(|v| !v.shown && !v.detached && v.hidden_at.is_some_and(|t| t.elapsed() >= delay))
                        .map(|v| v.webview.clone()) else { continue };
                    let app = app.clone();
                    crate::webview_win::capture(&wv, move |img| {
                        if let Some(img) = img {
                            let url = app.previews.put(&id, img);
                            crate::app::ui_emit(&app.handle, "serica:preview-updated", serde_json::json!({ "tabId": id, "url": url }));
                        }
                    });
                }
            });
        }
        #[cfg(not(windows))]
        let _ = previews_to_capture;

        // Build the active tab's webview last, once the page being left is
        // hidden: building takes a while (a slept tab waking up) and the old
        // page must not stay on screen under the new tab's address meanwhile.
        // The split partner's page too (a woken tab, or one restored at start).
        let partner = split.as_ref().zip(active.as_ref()).and_then(|(sp, a)| sp.partner(a).map(str::to_string));
        for id in active.iter().chain(partner.iter()) {
            if let Some(w) = wants.get(id) {
                if w.live && !is_internal_url(&w.url) && !app.host.lock().paused.contains(&w.profile) {
                    Self::create_active(app, id, w.url.clone(), w.profile.clone(), w.zoom, w.private);
                }
            }
        }
    }

    /// Puts a playing video of a tab just left into the mini player. The
    /// browser now and then refuses while the page is being hidden: then it
    /// tries once more, if the tab is still in the background.
    #[cfg(windows)]
    fn pip_on_leave(app: &Shared, id: String, wv: Webview) {
        let app = app.clone();
        crate::webview_win::media_eval(&wv.clone(), id.clone(), pip_enter_js(), true, move |ok| {
            if ok == Some(serde_json::Value::Bool(true)) {
                return;
            }
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(350)).await;
                if app.store.lock().active_tab_id.as_deref() != Some(id.as_str()) {
                    crate::webview_win::media_eval(&wv, id, pip_enter_js(), true, |_| {});
                }
            });
        });
    }

    /// Builds the active tab's webview, then reconciles again to show it. The
    /// host lock is released while it is built, so another reconcile may be
    /// building it already.
    fn create_active(app: &Shared, id: &str, url: String, profile: String, zoom: f64, private: bool) {
        let mut host = app.host.lock();
        if host.views.contains_key(id) || host.creating.contains(id) {
            return;
        }
        let created = match host.prepare(app, id, &url, &profile, private) {
            Some(p) => {
                host.creating.insert(id.to_string());
                drop(host);
                let wv = Self::build(app, id, &profile, p);
                host = app.host.lock();
                host.creating.remove(id);
                wv
            }
            None => None,
        };
        let Some(wv) = created else {
            if host.create_failures < 20 {
                host.create_failures += 1;
                drop(host);
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
                    let _ = tauri::async_runtime::spawn_blocking(move || Self::reconcile(&app)).await;
                });
            }
            return;
        };
        host.create_failures = 0;
        let _ = wv.hide();
        // Test runs (SERICA_TEST_MUTE=1) never play sound; pages still
        // report that they play audio, so media features work as usual.
        #[cfg(windows)]
        if std::env::var_os("SERICA_TEST_MUTE").is_some() {
            crate::webview_win::set_muted(&wv, true);
        }
        #[cfg(windows)]
        if (zoom - 1.0).abs() > 0.001 {
            crate::webview_win::set_zoom(&wv, zoom);
        }
        #[cfg(not(windows))]
        let _ = zoom;
        if let Some(old) = host.views.insert(id.to_string(), TabView { webview: wv, profile, shown: false, hidden_at: None, detached: false }) {
            let _ = old.webview.close();
        }
        crate::ui_layer::kick();
        // The state was read before the lock was released for the build: a
        // reconcile that ran meanwhile (tab closed, slept or switched away)
        // could not see this view. Start over from fresh state, which shows
        // it (or closes it); the view exists now, so nothing is built again.
        drop(host);
        Self::reconcile(app);
    }

    /// Winds a hidden tab down in two steps, unless it is playing media
    /// (music, calls): after `TRIM_AFTER` WebView2 is asked to keep a low
    /// memory footprint, and after `SUSPEND_AFTER` its scripts are frozen.
    /// Showing the tab again in between cancels both. Neither returns the
    /// GPU process's memory (measured): only sleeping the tab does that.
    #[cfg(windows)]
    fn schedule_suspend(app: &Shared, id: String, hidden_at: std::time::Instant) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            // A return visit invalidates this timer even if the tab is hidden again.
            let still_hidden = || -> Option<Webview> {
                let protect = {
                    let s = app.store.lock();
                    if !s.settings.zen_sleep_enabled && !crate::app::memory_load_percent().is_some_and(|l| l >= CRITICAL_MEMORY_LOAD) {
                        return None;
                    }
                    s.tab(&id).is_none_or(|t| {
                        t.has_active_media
                            || t.private
                            || t.section() == crate::model::Section::Pinned
                            || crate::settings::url_matches_sites(&t.url, &s.settings.never_sleep_sites)
                    })
                };
                if protect {
                    return None;
                }
                let host = app.host.lock();
                host.views
                    .get(&id)
                    .filter(|v| !v.shown && !v.detached && v.hidden_at == Some(hidden_at))
                    .map(|v| v.webview.clone())
            };
            let load = crate::app::memory_load_percent();
            // Memory saver off: tabs stay fully live (switching back is
            // instant) unless memory is about to run out.
            let (enabled, minutes) = {
                let s = app.store.lock();
                (s.settings.zen_sleep_enabled, s.settings.tab_sleep_minutes)
            };
            if !enabled && !load.is_some_and(|l| l >= CRITICAL_MEMORY_LOAD) {
                return;
            }
            let low = load.is_some_and(|l| l >= LOW_MEMORY_LOAD);
            let trim_after = if low { TRIM_AFTER_LOW } else { TRIM_AFTER };
            let configured_suspend = std::time::Duration::from_secs(u64::from(minutes) * 30)
                .clamp(std::time::Duration::from_secs(90), SUSPEND_AFTER);
            let suspend_after = if low { SUSPEND_AFTER_LOW } else { configured_suspend };
            let slack = std::time::Duration::from_millis(500);
            tokio::time::sleep(trim_after + slack).await;
            let Some(wv) = still_hidden() else { return };
            crate::webview_win::set_background(&wv, true);
            drop(wv);
            if suspend_after > trim_after {
                tokio::time::sleep(suspend_after - trim_after).await;
            }
            if let Some(wv) = still_hidden() {
                crate::webview_win::try_suspend(&wv);
            }
        });
    }

    /// Navigates a tab's existing webview. Returns false if it has none yet
    /// (`reconcile` will create it with the tab's URL).
    pub fn navigate(app: &Shared, tab_id: &str, url: &str) -> bool {
        let host = app.host.lock();
        let Some(v) = host.views.get(tab_id) else { return false };
        match url::Url::parse(url) {
            Ok(u) => v.webview.navigate(u).is_ok(),
            Err(_) => false,
        }
    }

    pub fn webview(app: &Shared, tab_id: &str) -> Option<Webview> {
        app.host.lock().views.get(tab_id).map(|v| v.webview.clone())
    }

    pub fn active_webview(app: &Shared) -> Option<Webview> {
        let id = app.store.lock().active_tab_id.clone()?;
        Self::webview(app, &id)
    }

    pub fn set_bounds(app: &Shared, b: Bounds) {
        // An extension's side panel follows the window's height.
        crate::ext_popup::relayout(app);
        let z = app.store.lock().settings.text_scale;
        let mut host = app.host.lock();
        host.bounds = Some(b);
        let first = host.views.is_empty();
        let split = host.split.clone();
        // Always apply (the UI already dedupes): this also repairs a native
        // view that ended up somewhere else, e.g. right after creation.
        for (id, v) in host.views.iter().filter(|(_, v)| v.shown) {
            let r = match &split {
                Some(sp) if sp.has(id) => pane_bounds(b, sp.ratio, &sp.left == id, z),
                _ => b,
            };
            Self::place_page(&v.webview, r);
        }
        drop(host);
        crate::ui_layer::kick();
        if first {
            Self::reconcile(app);
        }
    }

    /// Keeps a profile's pages closed (`true`) or lets them back (`false`).
    /// Closing every page of a profile ends its browser process, which
    /// releases files like its password store.
    pub fn pause_profile(app: &Shared, profile: &str, pause: bool) {
        {
            let mut host = app.host.lock();
            if pause {
                host.paused.insert(profile.to_string());
                if app.store.lock().active_profile_id() == profile {
                    if let Some(a) = host.assistant.take() {
                        let _ = a.webview.close();
                    }
                }
            } else {
                host.paused.remove(profile);
            }
        }
        Self::reconcile(app);
    }

    /// Opens a profile once, hidden, so WebView2 creates its data (password
    /// store, cookies). The caller closes the returned webview.
    pub fn probe_profile(app: &Shared, profile: &str) -> Option<Webview> {
        let (window, builder) = {
            let host = app.host.lock();
            let window = app.handle.get_window("main")?;
            let label = format!("probe-{}", LABEL_SEQ.fetch_add(1, Ordering::Relaxed));
            let builder = host.builder(app, label, url::Url::parse("about:blank").ok()?, profile, None);
            (window, builder)
        };
        // Never hold the host lock across `add_child` (see `TabHost::build`).
        let wv = window.add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0)).ok()?;
        let _ = wv.hide();
        Some(wv)
    }

    /// Recreates page webviews when third-party cookie blocking is switched:
    /// it is a browser argument, fixed per WebView2 environment, so open pages
    /// reload once.
    pub fn sync_cookie_policy(app: &Shared, block: bool) {
        {
            let mut host = app.host.lock();
            if host.block_3pc == block {
                return;
            }
            host.block_3pc = block;
            host.create_failures = 0;
            for (_, v) in host.views.drain() {
                let _ = v.webview.close();
            }
            if let Some(a) = host.assistant.take() {
                let _ = a.webview.close();
            }
        }
        Self::reconcile(app);
    }

    /// A page webview of `profile`, if one is open (cookies are per profile).
    pub fn profile_webview(app: &Shared, profile: &str) -> Option<Webview> {
        app.host.lock().views.values().find(|v| v.profile == profile).map(|v| v.webview.clone())
    }

    /// Every profile with an open page webview, with one of its webviews.
    pub fn profile_webviews(app: &Shared) -> Vec<(String, Webview)> {
        let host = app.host.lock();
        let mut seen = std::collections::HashSet::new();
        host.views.values().filter(|v| seen.insert(v.profile.clone())).map(|v| (v.profile.clone(), v.webview.clone())).collect()
    }

    /// Recreates page webviews when the VPN changes how they must connect
    /// (direct or through the tunnel proxy). Browser arguments are fixed per
    /// WebView2 environment, so open pages reload once.
    pub fn sync_network(app: &Shared) {
        let want = (app.vpn.needs_proxy(), app.vpn.webrtc_guard_active());
        {
            let mut host = app.host.lock();
            if host.net == want {
                return;
            }
            host.net = want;
            host.create_failures = 0;
            for (_, v) in host.views.drain() {
                let _ = v.webview.close();
            }
            if let Some(a) = host.assistant.take() {
                let _ = a.webview.close();
            }
        }
        Self::reconcile(app);
    }

    /// Snapshots a tab for hover previews shortly after its page loads, while
    /// it is on screen. (A tab is hidden the moment it's left, and WebView2
    /// can't capture a hidden view, so the switch itself is too late.)
    #[cfg(windows)]
    pub fn capture_after_load(app: &Shared, tab_id: String) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(900)).await;
            let wv = {
                let host = app.host.lock();
                match host.views.get(&tab_id) {
                    Some(v) if host.visible && v.shown => v.webview.clone(),
                    _ => return,
                }
            };
            let app2 = app.clone();
            crate::webview_win::capture(&wv, move |img| {
                if let Some(img) = img {
                    let url = app2.previews.put(&tab_id, img);
                    crate::app::ui_emit(&app2.handle, "serica:preview-updated", serde_json::json!({ "tabId": tab_id, "url": url }));
                }
            });
        });
    }

    /// Captures the tab immediately if it is currently visible on screen.
    #[cfg(windows)]
    pub fn capture_if_shown(app: &Shared, tab_id: &str) {
        let wv = {
            let host = app.host.lock();
            match host.views.get(tab_id) {
                Some(v) if host.visible && v.shown => v.webview.clone(),
                _ => return,
            }
        };
        let app2 = app.clone();
        let id = tab_id.to_string();
        crate::webview_win::capture(&wv, move |img| {
            if let Some(img) = img {
                let url = app2.previews.put(&id, img);
                crate::app::ui_emit(&app2.handle, "serica:preview-updated", serde_json::json!({ "tabId": id, "url": url }));
            }
        });
    }

    /// Ends the tab-switch hold once the UI crossfade finishes, revealing the
    /// incoming tab's native webview.
    pub fn finish_tab_switch(app: &Shared) {
        let changed = {
            let mut host = app.host.lock();
            host.switch_hold_seq += 1;
            host.switch_holding.take().is_some()
        };
        if changed {
            Self::reconcile(app);
        }
    }

    /// Updates preload policy across already-open page webviews cleanly without reloading.
    pub fn sync_preload_mode(app: &Shared, mode: &str) {
        let js = preload_set_js(mode);
        for (_, v) in app.host.lock().views.iter() {
            let _ = v.webview.eval(&js);
        }
    }

    /// Applies the dark-PDF setting to every open page (no-op on non-PDFs).
    pub fn apply_pdf_dark(app: &Shared) {
        for (tab_id, v) in app.host.lock().views.iter() {
            let _ = v.webview.eval(&pdf_dark_js(app.pdf_dark_for(tab_id)));
        }
    }

    /// The UI is done keeping focus (see `keep_ui_focus`): pages take it as
    /// usual again, and with `focus` the active page, if on screen, gets it now.
    pub fn focus_page(app: &Shared, focus: bool) {
        let active = app.store.lock().active_tab_id.clone();
        let page = {
            let mut host = app.host.lock();
            host.keep_ui_focus = false;
            let visible = host.visible;
            active.as_ref().and_then(|id| host.views.get(id)).filter(|v| visible && v.shown).map(|v| v.webview.clone())
        };
        if let Some(wv) = page.filter(|_| focus) {
            let _ = wv.set_focus();
        }
    }

    pub fn set_visible(app: &Shared, visible: bool) {
        // Only a page that was on screen can hold keyboard focus. Moving focus
        // when the UI already has it makes the UI document blur and refocus,
        // which closes menus and hover cards that listen for window blur.
        let page_was_shown = {
            let active = app.store.lock().active_tab_id.clone();
            let mut host = app.host.lock();
            let shown = host.visible && active.as_ref().and_then(|id| host.views.get(id)).is_some_and(|v| v.shown);
            host.visible = visible;
            shown
        };
        Self::reconcile(app);
        if !visible && page_was_shown {
            // Give keyboard focus back to the UI (command bar, dialogs).
            if let Some(main) = app.handle.get_webview("main") {
                let _ = main.set_focus();
            }
        }
    }

    pub fn close_all(app: &Shared) {
        crate::detached::close_all(app);
        let mut host = app.host.lock();
        for (_, v) in host.views.drain() {
            let _ = v.webview.close();
        }
        if let Some(a) = host.assistant.take() {
            let _ = a.webview.close();
        }
    }

    // ------------------------------------------------------------- assistant

    fn build_assistant(app: &Shared, target: url::Url, profile: &str) -> Result<Webview, String> {
        let window = app.handle.get_window("main").ok_or("no window")?;
        let builder = {
            let host = app.host.lock();
            let label = format!("assistant-{}", LABEL_SEQ.fetch_add(1, Ordering::Relaxed));
            let app_load = app.clone();
            host.builder(app, label, target, profile, None).on_page_load(move |_wv, payload| {
                if !matches!(payload.event(), PageLoadEvent::Finished) {
                    return;
                }
                if payload.url().as_str() == "about:blank" {
                    return;
                }
                let mut host = app_load.host.lock();
                if let Some(a) = host.assistant.as_mut() {
                    if a.target_host.is_some() {
                        a.loaded = true;
                        if a.want_shown && !a.shown {
                            Self::place_page(&a.webview, a.bounds);
                            let _ = a.webview.show();
                            a.shown = true;
                            crate::app::ui_emit(&app_load.handle, "serica:assistant-ready", true);
                        }
                    }
                }
            })
        };
        // Never hold the host lock across `add_child`.
        let wv = window
            .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(440.0, 640.0))
            .map_err(|e| e.to_string())?;
        let _ = wv.hide();
        #[cfg(windows)]
        crate::webview_win::attach_permissions(app, "assistant", &wv);
        #[cfg(windows)]
        crate::webview_win::attach_assistant_keys(app, &wv);
        Ok(wv)
    }

    /// Pre-creates the assistant webview hidden during idle startup so opening
    /// the AI drawer never creates a process or view on demand.
    pub fn assistant_prewarm(app: &Shared) -> Result<(), String> {
        let profile = app.store.lock().active_profile_id();
        {
            let mut host = app.host.lock();
            if host.assistant.is_some() || host.assistant_creating {
                return Ok(());
            }
            host.assistant_creating = true;
        }
        let blank = url::Url::parse("about:blank").map_err(|e| e.to_string())?;
        let built = Self::build_assistant(app, blank, &profile);
        let mut host = app.host.lock();
        host.assistant_creating = false;
        let wv = built?;
        if host.assistant.is_some() {
            let _ = wv.close();
            return Ok(());
        }
        host.assistant = Some(AssistantView {
            webview: wv,
            bounds: Bounds { x: 0.0, y: 0.0, w: 440.0, h: 640.0 },
            profile,
            shown: false,
            want_shown: false,
            target_host: None,
            loaded: false,
            seq: 0,
        });
        Ok(())
    }

    pub fn assistant_open(app: &Shared, url: &str, b: Bounds) -> Result<(), String> {
        let parsed = url::Url::parse(url).map_err(|e| e.to_string())?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("unsupported url".into());
        }
        let profile = app.store.lock().active_profile_id();
        let host_key = parsed.host_str().map(str::to_string);

        // Read existing assistant metadata outside lock before calling `url()`.
        let existing = app.host.lock().assistant.as_ref().map(|a| (a.webview.clone(), a.profile.clone()));
        if let Some((wv, existing_profile)) = existing {
            if existing_profile == profile {
                let current = wv.url().ok();
                let (already_ready, seq, nav_target) = {
                    let mut host = app.host.lock();
                    if let Some(u) = &current {
                        host.assistant_remember(&profile, u);
                    }
                    let resume = host.assistant_resume(&profile, parsed.clone());
                    let Some(a) = host.assistant.as_mut() else {
                        return Ok(());
                    };
                    a.bounds = b;
                    a.want_shown = true;
                    a.seq += 1;
                    Self::place_page(&a.webview, b);
                    if a.target_host == host_key && a.loaded {
                        let _ = a.webview.show();
                        a.shown = true;
                        (true, a.seq, None)
                    } else {
                        let _ = a.webview.hide();
                        a.shown = false;
                        a.loaded = false;
                        a.target_host = host_key;
                        (false, a.seq, Some(resume))
                    }
                };
                if already_ready {
                    crate::app::ui_emit(&app.handle, "serica:assistant-ready", true);
                    return Ok(());
                }
                if let Some(target) = nav_target {
                    let _ = wv.navigate(target);
                }
                Self::assistant_reveal_fallback(app, seq);
                return Ok(());
            }
            if let Some(old) = app.host.lock().assistant.take() {
                let _ = old.webview.close();
            }
        }

        let target = app.host.lock().assistant_resume(&profile, parsed);
        let blank = url::Url::parse("about:blank").map_err(|e| e.to_string())?;
        let wv = Self::build_assistant(app, blank, &profile)?;
        Self::place_page(&wv, b);
        let seq = {
            let mut host = app.host.lock();
            let next_seq = 1;
            if let Some(old) = host.assistant.replace(AssistantView {
                webview: wv.clone(),
                bounds: b,
                profile,
                shown: false,
                want_shown: true,
                target_host: host_key,
                loaded: false,
                seq: next_seq,
            }) {
                let _ = old.webview.close();
            }
            next_seq
        };
        let _ = wv.navigate(target);
        Self::assistant_reveal_fallback(app, seq);
        Ok(())
    }

    /// Failsafe reveal if an assistant site takes long to finish loading.
    fn assistant_reveal_fallback(app: &Shared, seq: u64) {
        let app2 = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(900)).await;
            let mut host = app2.host.lock();
            if let Some(a) = host.assistant.as_mut() {
                if a.seq == seq && a.want_shown && !a.shown {
                    Self::place_page(&a.webview, a.bounds);
                    let _ = a.webview.show();
                    a.shown = true;
                    a.loaded = true;
                    crate::app::ui_emit(&app2.handle, "serica:assistant-ready", true);
                }
            }
        });
    }

    pub fn assistant_bounds(app: &Shared, b: Bounds) {
        let mut host = app.host.lock();
        if let Some(a) = host.assistant.as_mut() {
            a.bounds = b;
            Self::place_page(&a.webview, b);
        }
    }

    pub fn assistant_close(app: &Shared) {
        let wv = {
            let mut host = app.host.lock();
            let Some(a) = host.assistant.as_mut() else { return };
            a.want_shown = false;
            a.shown = false;
            a.seq += 1;
            let _ = a.webview.hide();
            a.webview.clone()
        };
        if let Ok(u) = wv.url() {
            let profile = app.store.lock().active_profile_id();
            app.host.lock().assistant_remember(&profile, &u);
        }
    }

    /// Notes the page an assistant is on, for `assistant_resume`.
    fn assistant_remember(&mut self, profile: &str, u: &url::Url) {
        if matches!(u.scheme(), "http" | "https") {
            if let Some(h) = u.host_str() {
                self.assistant_last.insert(format!("{profile} {h}"), u.clone());
            }
        }
    }

    /// The assistant's last page in this profile, else `url` (its home).
    fn assistant_resume(&self, profile: &str, url: url::Url) -> url::Url {
        url.host_str()
            .and_then(|h| self.assistant_last.get(&format!("{profile} {h}")))
            .cloned()
            .unwrap_or(url)
    }

    pub fn assistant_webview(app: &Shared) -> Option<Webview> {
        app.host.lock().assistant.as_ref().filter(|a| a.want_shown).map(|a| a.webview.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::{is_media_site, media_control_js};

    #[test]
    fn media_controls_prefer_the_pages_session_handlers() {
        let next = media_control_js("next", None).unwrap();
        assert!(next.contains("nexttrack") && next.contains("return false"), "no fallback for next: other frames try");
        let prev = media_control_js("previous", None).unwrap();
        assert!(prev.contains("previoustrack") && prev.contains("m.currentTime = 0"));
        let toggle = media_control_js("toggle", None).unwrap();
        assert!(toggle.contains("'play'") && toggle.contains("m.pause();"));
        assert!(media_control_js("seek", Some(f64::NAN)).is_none());
        assert!(media_control_js("seek", Some(-3.0)).unwrap().contains("m.currentTime = 0;"));
        assert!(media_control_js("bogus", None).is_none());
    }

    #[test]
    fn recognizes_media_sites_and_excludes_general_pages() {
        assert!(is_media_site("https://www.youtube.com/watch?v=kslVCIxyU8Q"));
        assert!(is_media_site("https://music.youtube.com/watch?v=123"));
        assert!(is_media_site("https://www.twitch.tv/shroud"));
        assert!(is_media_site("https://www.netflix.com/watch/12345"));
        assert!(is_media_site("https://www.amazon.com/gp/video/detail/B000"));

        assert!(!is_media_site("https://github.com/features"));
        assert!(!is_media_site("https://stripe.com/"));
        assert!(!is_media_site("https://claude.ai/new"));
        assert!(!is_media_site("https://chatgpt.com/"));
        assert!(!is_media_site("https://www.amazon.com/dp/B000123"));
    }
}

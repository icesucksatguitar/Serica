// Thin typed bridge from the UI to the Rust backend (src-tauri/src/commands.rs).
// Every call is a Tauri `invoke`; every `on*` subscribes to an event the
// backend emits to the main webview. No browser logic lives here.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { GeoPlace, GithubContributions, PageContextMenuRequest, PageDialogRequest, PromptAction, PromptInfo, WeatherNow } from '../types';

type Unsubscribe = () => void;

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'up-to-date' | 'downloading' | 'ready' | 'installing' | 'error' | 'needs-move';
  currentVersion: string;
  newVersion?: string | null;
  notes?: string | null;
  progress?: number | null;
  error?: string | null;
  lastChecked?: number | null;
}

export interface UiPatchStatus {
  /** Build of the UI fix in use (0: the UI built into the app). */
  activeBuild: number;
  /** A newer fix, downloaded and waiting for a reload. */
  readyBuild?: number | null;
  notes?: string | null;
}

/** What the window does: its drag regions and buttons. */
export type WindowAction = 'minimize' | 'maximize' | 'close' | 'drag' | 'titlebar-double-click';

export interface MacWindowInfo {
  fullscreen: boolean;
  trafficLights?: { right?: number; windowWidth?: number } | null;
}

/** Subscribes to a backend event; safe to unsubscribe before `listen` resolves. */
function on<T>(event: string, callback: (payload: T) => void): Unsubscribe {
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen<T>(event, (e) => callback(e.payload)).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

// The browser state, kept whole here. The backend sends it in full when the
// tab list changes and otherwise only what changed (`serica:state-patch`:
// the changed tabs, whole, and the other changed fields). Rebuilding here
// keeps every `onStateUpdate` listener on whole states, and the tab objects
// that didn't change stay the same objects, so memoized UI skips them.
type StatePatch = { tabs: { id: string }[]; set: Record<string, unknown>; ids: string[] };
let stateBase: { tabs: { id: string }[] } | null = null;
const stateListeners = new Set<(state: any) => void>();
let stateSubscribed = false;
function publishState(state: any) {
  if (!state || !Array.isArray(state.tabs)) return;
  stateBase = state;
  for (const l of stateListeners) l(state);
}
function refreshState() {
  void invoke<any>('get_browser_state').then(publishState).catch(() => {});
}
function applyStatePatch(p: StatePatch) {
  const base = stateBase;
  if (!base) return refreshState();
  const byId = new Map<string, { id: string }>(base.tabs.map((t) => [t.id, t]));
  for (const t of p.tabs) byId.set(t.id, t);
  const tabs: { id: string }[] = [];
  for (const id of p.ids) {
    const t = byId.get(id);
    // Out of step with the backend: take a whole state instead.
    if (!t) return refreshState();
    tabs.push(t);
  }
  publishState({ ...base, ...p.set, tabs });
}
function subscribeState(cb: (state: any) => void): Unsubscribe {
  if (!stateSubscribed) {
    stateSubscribed = true;
    on('serica:state-update', publishState);
    on<StatePatch>('serica:state-patch', applyStatePatch);
  }
  stateListeners.add(cb);
  return () => {
    stateListeners.delete(cb);
  };
}

const siteAction = (action: string) => invoke<void>('site_action', { action });

export const tauriBridge = {
  isElectron: false,
  isTauri: true,

  // Navigation
  navigate: (url: string) => invoke<void>('navigate', { url }),
  goBack: () => siteAction('back'),
  goForward: () => siteAction('forward'),
  reload: () => siteAction('reload'),
  hardReload: () => siteAction('hard-reload'),
  stopLoading: () => siteAction('stop'),
  siteAction,
  reopenClosedTab: () => invoke<any>('reopen_closed_tab'),
  reopenClosedEntry: (tabId: string) => invoke<any>('reopen_closed_entry', { tabId }),
  dismissClosedEntry: (tabId: string) => invoke<boolean>('dismiss_closed_entry', { tabId }),
  reopenAllClosed: () => invoke<any[]>('reopen_all_closed'),
  cycleTab: (direction: 1 | -1) => invoke<any>('cycle_tab', { direction }),
  openExternalUrl: (url: string) => invoke<boolean>('open_external_url', { url }),
  answerPageDialog: (id: number, accept: boolean, text?: string) =>
    invoke<void>('answer_page_dialog', { id, accept, text: text ?? null }),
  openDevtools: () => invoke<void>('open_devtools'),

  // Native viewport (tab webviews are positioned over this rectangle)
  setViewport: (x: number, y: number, width: number, height: number, radius?: number) =>
    invoke<void>('set_viewport', { x, y, width, height, radius: radius ?? null }),
  captureViewport: (tabId?: string) => invoke<string | null>('viewport_capture', { tabId: tabId ?? null }),
  // Split view
  splitTabs: (dragged: string, target: string, left: boolean) => invoke<boolean>('split_tabs', { dragged, target, left }),
  unsplitTab: (tabId: string) => invoke<boolean>('unsplit_tab', { tabId }),
  // Tabs in windows of their own
  detachTab: (tabId: string, x?: number, y?: number) => invoke<void>('detach_tab', { tabId, x: x ?? null, y: y ?? null }),
  reattachTab: (tabId: string) => invoke<void>('reattach_tab', { tabId }),
  tabAction: (tabId: string, action: 'back' | 'forward' | 'reload' | 'stop') => invoke<void>('tab_action', { tabId, action }),
  navigateTab: (tabId: string, url: string) => invoke<void>('navigate', { url, tabId }),
  setSplitRatio: (tabId: string, ratio: number, commit = true) => invoke<boolean>('set_split_ratio', { tabId, ratio, commit }),
  uiCursor: () => invoke<[number, number, number] | null>('ui_cursor'),
  freezeViewport: (capture = true) => invoke<string | null>('viewport_freeze', { capture }),
  thawViewport: () => invoke<void>('viewport_thaw'),
  finishTabSwitch: () => invoke<void>('finish_tab_switch'),
  uiHole: (id: string, rect: [number, number, number, number], opts?: { from?: [number, number, number, number]; ms?: number; ease?: [number, number, number, number]; remove?: boolean }) =>
    invoke<void>('ui_hole', { id, rect, from: opts?.from ?? null, ms: opts?.ms ?? null, ease: opts?.ease ?? null, remove: opts?.remove ?? null }),
  findInPage: (query: string | null, options?: { forward?: boolean; findNext?: boolean }) =>
    invoke<void>('find_in_page', { query, forward: options?.forward ?? true, findNext: options?.findNext ?? false }),
  getMediaState: (tabId: string) => invoke<any>('get_media_state', { tabId }),
  mediaControl: (action: string, params?: { tabId?: string; value?: number }) =>
    params?.tabId ? invoke<void>('media_control', { tabId: params.tabId, action, value: params.value ?? null }) : Promise.resolve(),

  // State, tabs & spaces
  getState: () =>
    invoke<any>('get_browser_state').then((state) => {
      if (state && Array.isArray(state.tabs)) stateBase = state;
      return state;
    }),
  createTab: (url?: string, spaceId?: string) => invoke<any>('create_tab', { url: url ?? null, spaceId: spaceId ?? null }),
  /** A private tab: no history, cookies or site data kept once it closes. */
  createPrivateTab: (url?: string) => invoke<any>('create_private_tab', { url: url ?? null }),
  updateTab: (tabId: string, partial: any) => invoke<void>('update_tab', { tabId, partial }),
  closeTab: (tabId: string) => invoke<void>('close_tab', { tabId }),
  selectTab: (tabId: string, keepUiFocus?: boolean) => invoke<void>('select_tab', { tabId, keepUiFocus: keepUiFocus ?? null }),
  togglePinTab: (tabId: string) => invoke<void>('toggle_pin_tab', { tabId }),
  toggleSleepTab: (tabId: string) => invoke<void>('toggle_sleep_tab', { tabId }),
  reorderTabs: (draggedTabId: string, targetTabId: string) => invoke<void>('reorder_tabs', { draggedTabId, targetTabId }),
  /** `keepUiFocus`: made from the open sidebar; the page shown leaves focus in the UI until `focusPage`. */
  selectSpace: (spaceId: string, keepUiFocus?: boolean) => invoke<void>('select_space', { spaceId, keepUiFocus: keepUiFocus ?? null }),
  /** Ends a `keepUiFocus` switch; the page on screen gets focus unless `focus` is false. */
  focusPage: (focus = true) => invoke<void>('focus_page', { focus }),
  createSpace: (name: string, color?: string, profileId?: string) =>
    invoke<any>('create_space', { name, color: color ?? null, profileId: profileId ?? null }),
  deleteSpace: (spaceId: string) => invoke<any>('delete_space', { spaceId }),
  updateSpace: (spaceId: string, patch: any) => invoke<any>('update_space', { spaceId, patch }),
  reorderSpace: (spaceId: string, toIndex: number) => invoke<any>('reorder_space', { spaceId, toIndex }),

  // Profiles
  listProfiles: () => invoke<any>('list_profiles'),
  createProfile: (name?: string) => invoke<any>('create_profile', { name: name ?? null }),
  renameProfile: (profileId: string, name: string) => invoke<any>('rename_profile', { profileId, name }),
  deleteProfile: (profileId: string) => invoke<any>('delete_profile', { profileId }),

  // Sidebar layout
  moveTab: (op: any) => invoke<any>('move_tab', { op }),
  pinTab: (tabId: string) => invoke<any>('pin_tab', { tabId }),
  unpinTab: (tabId: string) => invoke<any>('unpin_tab', { tabId }),
  addPinnedSites: (sites: { url: string; title: string }[], spaceId?: string) =>
    invoke<number>('add_pinned_sites', { sites, spaceId: spaceId ?? null }),
  addFavorite: (tabId: string) => invoke<any>('add_favorite', { tabId }),
  removeFavorite: (favoriteId: string) => invoke<any>('remove_favorite', { favoriteId }),
  duplicateTab: (id: string, spaceId?: string) => invoke<any>('duplicate_tab', { id, spaceId: spaceId ?? null }),
  createFolder: (spaceId: string, name: string) => invoke<any>('create_folder', { spaceId, name }),
  updateFolder: (folderId: string, patch: any) => invoke<any>('update_folder', { folderId, patch }),
  deleteFolder: (folderId: string) => invoke<any>('delete_folder', { folderId }),
  moveTabToFolder: (tabId: string, folderId: string | null) => invoke<any>('move_tab_to_folder', { tabId, folderId }),
  groupTabs: (targetId: string, draggedId: string) => invoke<any>('group_tabs', { targetId, draggedId }),
  moveFolder: (folderId: string, toIndex: number) => invoke<any>('move_folder', { folderId, toIndex }),
  listArchive: () => invoke<any[]>('list_archive'),
  restoreArchivedTab: (archivedId: string) => invoke<any>('restore_archived_tab', { archivedId }),
  updateSidebarState: (patch: any) => invoke<any>('update_settings', { patch }),
  setZoomFactor: (factor: number) => invoke<void>('set_zoom_factor', { factor, tabId: null }),

  // Serica Shields
  toggleShields: () => invoke<boolean>('toggle_shields'),
  toggleSiteWhitelist: (domainOrUrl: string) => invoke<any>('toggle_site_whitelist', { domainOrUrl }),
  resetShieldStats: () => invoke<any>('reset_shield_stats'),
  getShieldStats: () => invoke<any>('get_shield_stats'),
  getShieldsInfo: () => invoke<any>('get_shields_info'),
  updateFilterLists: () => invoke<void>('update_filter_lists'),
  zenOptimize: () => invoke<any>('zen_optimize'),

  // Settings & theme
  getSettings: () => invoke<any>('get_settings'),
  updateSettings: (patch: any) => invoke<any>('update_settings', { patch }),
  getPerformanceStatus: () => invoke<any>('get_performance_status'),
  getSystemAccent: () => invoke<SystemAccentPalette | null>('get_system_accent'),
  /** The accent colour picker, a window of its own (accent_window.rs). */
  openAccentWindow: () => invoke<void>('open_accent_window'),
  accentWindowReady: () => invoke<void>('accent_window_ready'),
  closeAccentWindow: () => invoke<void>('close_accent_window'),
  setThemeMode: (mode: 'dark' | 'light' | 'system') => invoke<any>('set_theme_mode', { mode }),
  windowControl: (action: WindowAction) => invoke<void>('window_control', { action }),
  /** Mac: full screen, and where the traffic lights end. */
  getWindowState: () => invoke<MacWindowInfo>('get_window_state'),
  onWindowState: (cb: () => void) => on('serica:window-state', () => cb()),
  /** Mac: shows or hides the traffic lights (hidden with a hidden top bar). */
  setTrafficLights: (visible: boolean) => invoke<void>('set_traffic_lights', { visible }),

  // Previews
  captureTabPreview: (tabId: string) => invoke<string | null>('capture_tab_preview', { tabId }),
  captureTabPreviewById: (tabId: string) => invoke<string | null>('capture_tab_preview', { tabId }),
  getTabPreview: (tabId: string) => invoke<string | null>('get_tab_preview', { tabId }),

  // History
  getHistory: (options?: any) => invoke<any[]>('get_history', { options: options ?? null }),
  historySuggest: (text: string, limit?: number) => invoke<any[]>('history_suggest', { text, limit: limit ?? null }),
  deleteHistoryEntry: (target: any) => invoke<boolean>('delete_history_entry', { target }),
  clearHistory: (range?: string) => invoke<number>('clear_history', { range: range ?? null }),

  // VPN / privacy tunnel
  getVpnStatus: () => invoke<any>('get_vpn_status'),
  connectVpn: (patch?: any) => invoke<any>('connect_vpn', { patch: patch ?? null }),
  disconnectVpn: () => invoke<any>('disconnect_vpn'),
  updateVpnConfig: (patch: any) => invoke<any>('update_vpn_config', { patch }),
  checkVpnIp: () => invoke<any>('check_vpn_ip'),

  // MCP & assistant drawer
  callMcp: (method: string, params?: any) => invoke<any>('mcp_call', { method, params: params ?? null }),
  getMcpLogs: () => invoke<any[]>('get_mcp_logs'),
  mcpServerStatus: () => invoke<any>('mcp_server_status'),
  mcpRegenerateToken: () => invoke<any>('mcp_regenerate_token'),
  assistantPrewarm: () => invoke<void>('assistant_prewarm'),
  assistantOpen: (url: string, x: number, y: number, width: number, height: number) =>
    invoke<void>('assistant_open', { url, x, y, width, height }),
  assistantBounds: (x: number, y: number, width: number, height: number) =>
    invoke<void>('assistant_bounds', { x, y, width, height }),
  assistantClose: () => invoke<void>('assistant_close'),
  assistantInsertText: (text: string) => invoke<boolean>('assistant_insert_text', { text }),
  /** The text of a tab's page (the active tab by default): its selection, or its main content. */
  readPageText: (tabId?: string) => invoke<PageText>('read_page_text', { tabId }),

  // Downloads
  listDownloads: () => invoke<any[]>('list_downloads'),
  downloadAction: (id: string, action: string) => invoke<boolean>('download_action', { id, action }),
  /** Drags finished downloads out as files (to a folder, the desktop or a page). */
  startDownloadDrag: (ids: string[]) => invoke<boolean>('start_download_drag', { ids }),
  clearDownloads: () => invoke<any[]>('clear_downloads'),
  openDownloadsFolder: () => invoke<void>('open_downloads_folder'),
  getDefaultDownloadsFolder: () => invoke<string>('get_default_downloads_folder'),
  pickDownloadsFolder: () => invoke<string | null>('pick_downloads_folder'),
  relaunchApp: () => invoke<void>('relaunch_app'),
  getBrowserMetrics: () => invoke<any>('get_browser_metrics'),
  endTabProcess: (tabId?: string | null, pid?: number | null) =>
    invoke<boolean>('end_tab_process', { tabId: tabId ?? null, pid: pid ?? null }),
  openFile: () => invoke<void>('open_file'),
  readClipboardText: () => invoke<string | null>('read_clipboard_text'),
  readClipboardOffer: () => invoke<{ text: string; ageMs?: number | null } | null>('read_clipboard_offer'),
  cookieSites: () => invoke<{ ok: boolean; error?: string; sites?: { site: string; count: number }[] }>('cookie_sites'),
  deleteCookies: (site?: string) => invoke<{ ok: boolean; error?: string; deleted?: number }>('delete_cookies', { site: site ?? null }),

  // Extensions (Chrome Web Store)
  listExtensions: () => invoke<any[]>('list_extensions'),
  installExtension: (input: string) => invoke<any>('install_extension', { input }),
  setExtensionEnabled: (id: string, enabled: boolean) => invoke<boolean>('set_extension_enabled', { id, enabled }),
  removeExtension: (id: string) => invoke<boolean>('remove_extension', { id }),
  openExtensionPage: (id: string, page: 'popup' | 'panel' | 'options') => invoke<boolean>('open_extension_page', { id, page }),

  // Passwords (not available in this build; the backend says so)
  getPasswordStatus: () => invoke<any>('passwords_status'),
  listPasswords: () => invoke<any[]>('passwords_list'),
  // Mac: WebKit has no password manager, so Serica saves passwords itself and asks.
  deletePassword: (id: string) => invoke<boolean>('delete_password', { id }).then((ok) => ({ ok })),
  onPasswordPrompt: (cb: (p: PromptInfo) => void) => on('serica:password-prompt', cb),
  onPasswordPromptClosed: (cb: (p: { promptId: string }) => void) => on('serica:password-prompt-closed', cb),
  respondToPasswordPrompt: (promptId: string, action: PromptAction) => invoke<any>('respond_to_password_prompt', { promptId, action }),

  // Updates
  getUpdateStatus: () => invoke<UpdateStatus>('get_update_status'),
  checkForUpdate: () => invoke<UpdateStatus>('check_for_update'),
  installUpdate: () => invoke<void>('install_update'),
  /** Mac: out of the disk image or Downloads, where updates can't install. */
  moveToApplications: () => invoke<void>('move_to_applications'),
  getUiPatchStatus: () => invoke<UiPatchStatus>('get_ui_patch_status'),
  confirmUiPatch: () => invoke<void>('confirm_ui_patch'),
  applyUiPatch: () => invoke<void>('apply_ui_patch'),
  onUiPatch: (cb: (status: UiPatchStatus) => void) => on('serica:ui-patch', cb),

  // Events from the backend
  onStateUpdate: (cb: (state: any) => void) => subscribeState(cb),
  onTrackerBlocked: (cb: (item: any) => void) =>
    on('serica:trackers-blocked', (items: any) => {
      if (Array.isArray(items)) for (const it of items) cb(it);
    }),
  onSettingsUpdated: (cb: (settings: any) => void) => on('serica:settings-updated', cb),
  onPerformanceStatusUpdated: (cb: (status: any) => void) => on('serica:performance-updated', cb),
  onHistoryUpdated: (cb: (entries: any[]) => void) => on('serica:history-updated', cb),
  onVpnStatusUpdated: (cb: (status: any) => void) => on('serica:vpn-status-updated', cb),
  onArchiveUpdated: (cb: (entries: any[]) => void) => on('serica:archive-updated', cb),
  onDownloadStarted: (cb: (item: any) => void) => on('serica:download-started', cb),
  onDownloadUpdated: (cb: (item: any) => void) => on('serica:download-updated', cb),
  onDownloadsChanged: (cb: (list: any[]) => void) => on('serica:downloads-changed', cb),
  onOpenDownloads: (cb: () => void) => on('serica:open-downloads', () => cb()),
  onExtensionsUpdated: (cb: (list: any[]) => void) => on('serica:extensions-updated', cb),
  openExtensionPopup: (id: string, dark: boolean, anchor?: [number, number, number, number]) =>
    invoke<boolean>('open_extension_popup', { id, dark, anchor: anchor ?? null }),
  closeExtensionPopup: () => invoke<void>('close_extension_popup'),
  onExtensionPopup: (cb: (e: { id: string; open: boolean }) => void) => on('serica:ext-popup', cb),
  onExtensionInstalled: (cb: (ext: any) => void) => on('serica:extension-installed', cb),
  onOpenSettings: (cb: (section?: string) => void) => on<string | null>('serica:open-settings', (s) => cb(typeof s === 'string' ? s : undefined)),
  onOpenHistory: (cb: () => void) => on('serica:open-history', () => cb()),
  onOpenCommandBar: (cb: (opts?: { newTab?: boolean }) => void) => on('serica:open-command-bar', cb),
  onToggleTabs: (cb: () => void) => on('serica:toggle-tabs', () => cb()),
  onCycleTopBar: (cb: () => void) => on('serica:cycle-topbar', () => cb()),
  onEscapePressed: (cb: () => void) => on('serica:escape-pressed', () => cb()),
  onSiteAction: (cb: (payload: { action: string; source?: string }) => void) => on('serica:site-action', cb),
  onSpaceSwitched: (cb: (payload: { spaceId: string; spaceName: string }) => void) => on('serica:space-switched', cb),
  onZoomUpdated: (cb: (data: { tabId?: string; zoomFactor: number }) => void) => on('serica:zoom-updated', cb),
  onFindResult: (cb: (r: { tabId: string; activeMatch: number; totalMatches: number }) => void) => on('serica:find-result', cb),
  onPageColor: (cb: (r: { tabId: string; themeColor: string | null }) => void) => on('serica:page-color', cb),
  /** The pointer is nearing a window edge over a live page (`left`, `top` or `right`). */
  onEdgeApproach: (cb: (edge: 'left' | 'top' | 'right') => void) => on('serica:edge-approach', cb),
  /** The page on screen settled after scrolling (tab id). */
  onPageSettled: (cb: (tabId: string) => void) => on('serica:page-settled', cb),
  /** Fresh capture stored for a tab (`sericacap` URL). */
  onPreviewUpdated: (cb: (p: { tabId: string; url: string }) => void) => on('serica:preview-updated', cb),
  /** Assistant webview finished loading and is visible. */
  onAssistantReady: (cb: () => void) => on('serica:assistant-ready', () => cb()),
  widgetGithub: (user: string) => invoke<GithubContributions>('widget_github', { user }),
  widgetGeocode: (query: string) => invoke<GeoPlace>('widget_geocode', { query }),
  widgetWeather: (lat: number, lon: number, fahrenheit: boolean) =>
    invoke<WeatherNow>('widget_weather', { lat, lon, fahrenheit }),
  getPdfDarkTab: (tabId: string) => invoke<{ available: boolean; dark: boolean }>('get_pdf_dark_tab', { tabId }),
  setPdfDarkTab: (tabId: string, dark: boolean) => invoke<void>('set_pdf_dark_tab', { tabId, dark }),
  onPageContextMenu: (cb: (m: PageContextMenuRequest) => void) => on('serica:page-context-menu', cb),
  pageMenuSelect: (id: number, pick: { command?: number; custom?: number; refocus?: boolean }) =>
    invoke<void>('page_menu_select', {
      id,
      command: pick.command ?? null,
      custom: pick.custom ?? null,
      refocus: pick.refocus ?? false,
    }),
  onUpdateStatus: (cb: (status: UpdateStatus) => void) => on('serica:update-status', cb),
  onHtmlFullscreen: (cb: (isFullscreen: boolean) => void) => on('serica:html-fullscreen', cb),
  onPageDialog: (cb: (d: PageDialogRequest) => void) => on('serica:page-dialog', cb),

  // Site permissions (camera, microphone, location...) asked in Serica's prompt
  onPermissionRequest: (cb: (r: PermissionRequest) => void) => on('serica:permission-request', cb),
  answerPermission: (id: number, decision: 'allow' | 'allow-once' | 'block' | 'deny') =>
    invoke<void>('answer_permission', { id, decision }),

  // Drag and drop onto Serica's own interface
  onDrag: (cb: (e: DragEventPayload) => void) => on('serica:drag', cb),
  openDroppedPaths: (paths: string[]) => invoke<number>('open_dropped_paths', { paths }),

  /** Local models, reached from the backend (no origin for Ollama to refuse). */
  localAiScan: () => invoke<LocalAiScan>('local_ai_scan'),
  /** Starts Ollama / LM Studio if installed and not running (waits up to 15 s each). */
  localAiStart: () => invoke<LocalAiStart>('local_ai_start'),
  localAiChat: (id: string, runtime: 'ollama' | 'lmstudio', model: string, messages: { role: 'user' | 'assistant'; content: string }[]) =>
    invoke<void>('local_ai_chat', { id, runtime, model, messages }),
  localAiStop: (id: string) => invoke<void>('local_ai_stop', { id }),
  onLocalAi: (cb: (c: LocalAiChunk) => void) => on('serica:local-ai', cb),

  // New-tab background picture, default browser, importing
  pickBackgroundImage: () => invoke<{ file: string; url: string } | null>('pick_background_image'),
  saveThemeFile: (name: string, json: string) => invoke<boolean>('save_theme_file', { name, json }),
  openThemeFile: () => invoke<string | null>('open_theme_file'),
  defaultBrowserStatus: () => invoke<{ isDefault: boolean; supported: boolean }>('default_browser_status'),
  makeDefaultBrowser: () => invoke<{ isDefault: boolean; supported: boolean }>('make_default_browser'),
  importSources: () => invoke<ImportSource[]>('import_sources'),
  importFromBrowser: (request: ImportRequest) => invoke<ImportReport>('import_from_browser', { request }),
  importPasswordsFile: () => invoke<ImportReport | null>('import_passwords_file'),
  /** Which part of a running import is underway. */
  onImportProgress: (cb: (p: { stage: ImportStage }) => void) => on('serica:import-progress', cb),

  /** A site's icon as a data: URL, cached on disk by the backend. */
  siteIcon: (host: string) => invoke<string>('site_icon', { host }),

  // First-run setup (a window of its own, see onboarding.rs)
  onboardingOpen: () => invoke<void>('onboarding_open'),
  onboardingReady: () => invoke<void>('onboarding_ready'),
  onboardingBrowserReady: () => invoke<void>('onboarding_browser_ready'),
  onboardingActive: () => invoke<boolean>('onboarding_active'),
  onboardingMode: () => invoke<'setup' | 'update'>('onboarding_mode'),
  onboardingFinish: () => invoke<void>('onboarding_finish'),
  onboardingWindow: (action: 'minimize' | 'drag' | 'close' | 'fullscreen') => invoke<void>('onboarding_window', { action }),
  onOnboardingFinished: (cb: (info?: { setup?: boolean }) => void) => on('serica:onboarding-finished', cb),
  /** Ctrl+Shift+A: ask about the page. */
  onOpenAsk: (cb: () => void) => on('serica:open-ask', cb),
  onSummarizePage: (cb: () => void) => on('serica:summarize-page', cb),
};

export type ImportStage = 'reading' | 'bookmarks' | 'history' | 'passwords' | 'extensions' | 'done';

/** One local runtime after `localAiStart`. */
export interface LocalRuntimeStart {
  state: 'running' | 'started' | 'missing' | 'failed';
  detail?: string;
}

export interface LocalAiStart {
  ollama: LocalRuntimeStart;
  lmstudio: LocalRuntimeStart;
}

/** A page's text as `readPageText` returns it; `chars` counts the text before it was cut to fit. */
export interface PageText {
  tabId: string;
  title: string;
  url: string;
  selection: boolean;
  /** The page has a password field (a sign-in or payment form). */
  password: boolean;
  text: string;
  chars: number;
  truncated: boolean;
}

export interface LocalAiScan {
  ollama: boolean;
  lmstudio: boolean;
  models: { name: string; runtime: 'ollama' | 'lmstudio' }[];
}

/** A piece of a local model's reply; `done` ends it (with `error` if it failed). */
export interface LocalAiChunk {
  id: string;
  delta?: string;
  done: boolean;
  error?: string;
}

export interface SystemAccentPalette {
  light: string;
  lightHover: string;
  lightText: string;
  dark: string;
  darkHover: string;
  darkText: string;
  focusRingLight: string;
  focusRingDark: string;
}

export interface ImportSource {
  id: string;
  name: string;
  /** 'none': installed, but with no data to copy yet (never opened). */
  engine: 'chromium' | 'gecko' | 'none';
  profiles: { id: string; name: string }[];
}

export interface ImportRequest {
  source: string;
  profile: string;
  bookmarks: boolean;
  history: boolean;
  passwords: boolean;
  asNewProfile: boolean;
  /** Also install the profile's Chrome Web Store extensions. */
  extensions?: boolean;
}

export interface ImportReport {
  bookmarks: number;
  pinned: number;
  history: number;
  passwords: number;
  passwordsLocked: number;
  primaryPassword: boolean;
  profileId: string | null;
  profileName: string | null;
  /** Extensions installed from the Web Store, by name. */
  extensions: string[];
  extensionsFailed: string[];
  errors: string[];
}

export interface PermissionRequest {
  id: number;
  tabId: string;
  /** `https://host[:port]`: the unit an answer is remembered for. */
  origin: string;
  host: string;
  kind: string;
  userInitiated: boolean;
}

export interface DragEventPayload {
  phase: 'enter' | 'over' | 'leave' | 'drop';
  /** Physical client px of the main window, and its client width (to get CSS px). */
  x: number;
  y: number;
  clientWidth: number;
  data: { kind: 'files' | 'url' | 'text'; paths: string[]; url?: string | null; text?: string | null } | null;
}

export type TauriBridge = typeof tauriBridge;

if (typeof window !== 'undefined') {
  (window as any).serica = tauriBridge;
  (window as any).neutrino = tauriBridge;
}

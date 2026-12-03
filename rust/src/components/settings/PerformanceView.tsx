import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import type { BrowserMetrics, BrowserSettings, PerformanceStatus, ProcessMetric } from '../../types';
import type { PreloadMode, TabSleepMinutes } from '../../shared/settings';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { splitHighlightSegments } from './settingsData';

interface PerformanceViewProps {
  active: boolean;
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  onSleepTab: (tabId: string) => void;
  onRefreshState?: () => void;
  matches?: (id: string) => boolean;
  query?: string;
  isSearching?: boolean;
}

const HighlightText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  if (!query.trim()) return <>{text}</>;
  return (
    <>
      {splitHighlightSegments(text, query).map((s, i) =>
        s.hit ? (
          <mark key={i} className="set-mark">
            {s.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{s.text}</React.Fragment>
        )
      )}
    </>
  );
};

type SortKey = 'name' | 'pid' | 'memoryMb' | 'cpuPct';

const SLEEP_CHOICES: { value: TabSleepMinutes; label: string }[] = [
  { value: 5, label: 'After 5 min' },
  { value: 15, label: 'After 15 min' },
  { value: 60, label: 'After 1 hour' },
  { value: 240, label: 'After 4 hours' },
];

function normalizeDomain(input: string): string | null {
  const t = input.trim().toLowerCase();
  if (!t) return null;
  try {
    const u = new URL(t.includes('://') ? t : `https://${t}`);
    const host = u.hostname.replace(/^www\./, '');
    return /^[a-z0-9.-]+(?:\.[a-z0-9-]+)?$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

export const PerformanceView: React.FC<PerformanceViewProps> = ({
  active,
  settings,
  onUpdateSettings,
  onSleepTab,
  matches = () => true,
  query = '',
  isSearching = false,
}) => {
  const H = (text: string) => <HighlightText text={text} query={query} />;
  const [metrics, setMetrics] = useState<BrowserMetrics | null>(null);
  const [historyMb, setHistoryMb] = useState<number[]>([]);
  const [perfStatus, setPerfStatus] = useState<PerformanceStatus | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>('memoryMb');
  const [sortDesc, setSortDesc] = useState(true);
  const [neverSiteDraft, setNeverSiteDraft] = useState('');
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);
  const [initialSmooth] = useState<boolean>(() => settings.smoothScrolling !== false);

  const visibleRef = useRef(true);

  const pollMetrics = useCallback(async () => {
    if (!visibleRef.current || document.visibilityState === 'hidden') return;
    try {
      const m = await window.serica?.getBrowserMetrics?.();
      if (m) {
        setMetrics(m);
        setHistoryMb((prev) => [...prev.slice(-29), m.totalMemoryMb]);
      }
    } catch {
      // ignore transient IPC error during close
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    visibleRef.current = document.visibilityState !== 'hidden';
    void pollMetrics();
    void window.serica?.getPerformanceStatus?.().then(setPerfStatus).catch(() => {});

    const timer = window.setInterval(() => {
      if (visibleRef.current && document.visibilityState !== 'hidden') {
        void pollMetrics();
      }
    }, 2000);

    const onVis = () => {
      visibleRef.current = document.visibilityState !== 'hidden';
      if (visibleRef.current) {
        void pollMetrics();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      visibleRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active, pollMetrics]);

  const sortedRows = useMemo(() => {
    const list = [...(metrics?.processes ?? [])];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortBy === 'pid') cmp = a.pid - b.pid;
      else if (sortBy === 'memoryMb') cmp = a.memoryMb - b.memoryMb;
      else cmp = a.cpuPct - b.cpuPct;
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [metrics, sortBy, sortDesc]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) setSortDesc((d) => !d);
    else {
      setSortBy(key);
      setSortDesc(key !== 'name');
    }
  };

  const neverSleepList = settings.neverSleepSites ?? [];
  const parsedDraft = normalizeDomain(neverSiteDraft);

  const addNeverSleep = () => {
    if (!parsedDraft || neverSleepList.includes(parsedDraft)) return;
    onUpdateSettings({ neverSleepSites: [...neverSleepList, parsedDraft] });
    setNeverSiteDraft('');
  };

  const removeNeverSleep = (site: string) => {
    onUpdateSettings({ neverSleepSites: neverSleepList.filter((s) => s !== site) });
  };

  const hwNeedsRelaunch =
    perfStatus !== null && (settings.hardwareAcceleration !== false) !== perfStatus.hardwareAcceleration;
  const smoothNeedsRelaunch = (settings.smoothScrolling !== false) !== initialSmooth;

  const sparklinePoints = useMemo(() => {
    if (historyMb.length < 2) return '';
    const w = 200;
    const h = 24;
    const max = Math.max(...historyMb, 1);
    const min = Math.min(...historyMb) * 0.9;
    const span = Math.max(1, max - min);
    return historyMb
      .map((v, i) => {
        const x = (i / (historyMb.length - 1)) * w;
        const y = h - ((v - min) / span) * (h - 4) - 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [historyMb]);

  const sleepVal = (SLEEP_CHOICES.find((c) => c.value === settings.tabSleepMinutes)?.value ?? 60) as TabSleepMinutes;

  const handleEndProcess = async (row: ProcessMetric) => {
    setConfirmEndId(null);
    await window.serica?.endTabProcess?.(row.tabId ?? null, row.pid || null).catch(() => false);
    window.setTimeout(() => void pollMetrics(), 250);
  };

  const showEngineGroup =
    matches('performance.hwAccel') ||
    matches('performance.preload') ||
    matches('performance.smoothScroll') ||
    matches('performance.fpsOverlay');

  return (
    <>
      {matches('performance.memorySaver') && (
        <div className="set-group">
          <h2 className="set-group-title">Memory saver</h2>
          <div className="set-row">
            <div className="set-row-text">
              <div className="set-row-label">{H('Memory saver')}</div>
              <div className="set-row-desc">
                {H('Free RAM from inactive background tabs while sparing pinned, media, and protected sites')}
              </div>
            </div>
            <div className="set-row-control">
              <Switch
                checked={settings.zenSleepEnabled}
                label="Memory saver"
                onChange={(zenSleepEnabled) => onUpdateSettings({ zenSleepEnabled })}
              />
            </div>
          </div>

          {settings.zenSleepEnabled && (
            <div className="set-row">
              <div className="set-row-text">
                <div className="set-row-label">Put inactive tabs to sleep</div>
                <div className="set-row-desc">Tabs keep their preview and reload automatically when you return</div>
              </div>
              <div className="set-row-control">
                <Segmented
                  label="Sleep inactive tabs after"
                  value={sleepVal}
                  options={SLEEP_CHOICES}
                  onChange={(tabSleepMinutes) => onUpdateSettings({ tabSleepMinutes })}
                />
              </div>
            </div>
          )}

          <div className="set-row set-row-col">
            <div className="set-row-head">
              <div className="set-row-text">
                <div className="set-row-label">Never put these sites to sleep</div>
                <div className="set-row-desc">Tabs on these domains stay awake regardless of idle time</div>
              </div>
              <div className="set-inline-add">
                <input
                  type="text"
                  className="set-input"
                  value={neverSiteDraft}
                  placeholder="meet.google.com"
                  aria-label="Add site to never sleep"
                  onChange={(e) => setNeverSiteDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addNeverSleep()}
                />
                <button
                  type="button"
                  className="set-btn"
                  disabled={!parsedDraft || neverSleepList.includes(parsedDraft)}
                  onClick={addNeverSleep}
                >
                  Add
                </button>
              </div>
            </div>
            {neverSleepList.length > 0 && (
              <ul className="set-token-list" aria-label="Always awake sites">
                {neverSleepList.map((site) => (
                  <li key={site} className="set-token-row">
                    <span className="set-mono">{site}</span>
                    <button
                      type="button"
                      className="set-icon-btn"
                      aria-label={`Remove ${site}`}
                      onClick={() => removeNeverSleep(site)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {matches('performance.live') && (
        <div className="set-group">
          <h2 className="set-group-title">Live browser activity</h2>
          <div className="set-row set-row-col">
            <div className="set-metrics-bar">
              <div className="set-metric-summary">
                <span>
                  Total memory:{' '}
                  <strong className="set-mono">{metrics ? `${metrics.totalMemoryMb.toFixed(1)} MB` : '—'}</strong>
                </span>
                <span className="set-sep" aria-hidden="true">·</span>
                <span>
                  CPU:{' '}
                  <strong className="set-mono">{metrics ? `${metrics.totalCpuPct.toFixed(1)}%` : '—'}</strong>
                </span>
              </div>
              {sparklinePoints && (
                <svg className="set-sparkline" viewBox="0 0 200 24" width={200} height={24} aria-hidden="true">
                  <polyline fill="none" stroke="var(--accent)" strokeWidth="1.5" points={sparklinePoints} />
                </svg>
              )}
            </div>

            <div className="set-table-wrap">
              <table className="set-table">
                <thead>
                  <tr>
                    <th>
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('name')}>
                        Process / Tab {sortBy === 'name' ? (sortDesc ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('pid')}>
                        PID {sortBy === 'pid' ? (sortDesc ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('memoryMb')}>
                        Memory {sortBy === 'memoryMb' ? (sortDesc ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('cpuPct')}>
                        CPU {sortBy === 'cpuPct' ? (sortDesc ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="act">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="set-table-empty">
                        Sampling browser processes…
                      </td>
                    </tr>
                  ) : (
                    sortedRows.map((row) => (
                      <tr key={row.id}>
                        <td className="set-td-name" title={row.tabUrl || row.name}>
                          <span>{row.name}</span>
                          {row.isSleeping && <span className="set-sub"> · Sleeping</span>}
                        </td>
                        <td className="num set-mono">{row.pid > 0 ? row.pid : '—'}</td>
                        <td className="num set-mono">{row.memoryMb > 0 ? `${row.memoryMb.toFixed(1)} MB` : '—'}</td>
                        <td className="num set-mono">{row.pid > 0 ? `${row.cpuPct.toFixed(1)}%` : '—'}</td>
                        <td className="act">
                          {confirmEndId === row.id ? (
                            <span className="set-inline-confirm">
                              <button
                                type="button"
                                className="set-btn danger"
                                onClick={() => void handleEndProcess(row)}
                              >
                                End
                              </button>
                              <button
                                type="button"
                                className="set-btn"
                                onClick={() => setConfirmEndId(null)}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <span className="set-row-actions">
                              {row.canSleep && row.tabId && (
                                <button
                                  type="button"
                                  className="set-btn"
                                  onClick={() => {
                                    onSleepTab(row.tabId!);
                                    window.setTimeout(() => void pollMetrics(), 200);
                                  }}
                                >
                                  Sleep
                                </button>
                              )}
                              {row.canEnd && (
                                <button
                                  type="button"
                                  className="set-btn"
                                  onClick={() => setConfirmEndId(row.id)}
                                >
                                  End process
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {showEngineGroup && (
        <div className="set-group">
          <h2 className="set-group-title">Engine & diagnostics</h2>
          {matches('performance.hwAccel') && (
        <div className="set-row">
          <div className="set-row-text">
            <div className="set-row-label">{H('Use hardware acceleration when available')}</div>
            <div className="set-row-desc">
              {hwNeedsRelaunch ? 'Changes apply after relaunching Serica' : H('Offloads compositing and video decode to the GPU')}
            </div>
          </div>
          <div className="set-row-control">
            {hwNeedsRelaunch && (
              <button
                type="button"
                className="set-btn primary"
                onClick={() => void window.serica?.relaunchApp?.()}
              >
                <RotateCcw size={13} aria-hidden="true" /> Relaunch
              </button>
            )}
            <Switch
              checked={settings.hardwareAcceleration !== false}
              label="Hardware acceleration"
              onChange={(hardwareAcceleration) => onUpdateSettings({ hardwareAcceleration })}
            />
          </div>
        </div>
      )}

      {matches('performance.preload') && (
        <div className="set-row">
          <div className="set-row-text">
            <div className="set-row-label">{H('Preload pages')}</div>
            <div className="set-row-desc">{H('Preconnect or warm likely links for faster opening')}</div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Preload pages"
              value={(settings.preloadMode ?? 'hover') as PreloadMode}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'hover', label: 'On hover' },
                { value: 'aggressive', label: 'Hover & likely' },
              ]}
              onChange={(preloadMode) => onUpdateSettings({ preloadMode })}
            />
          </div>
        </div>
      )}

      {matches('performance.smoothScroll') && (
        <div className="set-row">
          <div className="set-row-text">
            <div className="set-row-label">{H('Smooth scrolling')}</div>
            <div className="set-row-desc">
              {smoothNeedsRelaunch ? 'Changes apply after relaunching Serica' : H('Smooth scroll wheel transitions on web pages')}
            </div>
          </div>
          <div className="set-row-control">
            {smoothNeedsRelaunch && (
              <button
                type="button"
                className="set-btn primary"
                onClick={() => void window.serica?.relaunchApp?.()}
              >
                <RotateCcw size={13} aria-hidden="true" /> Relaunch
              </button>
            )}
            <Switch
              checked={settings.smoothScrolling !== false}
              label="Smooth scrolling"
              onChange={(smoothScrolling) => onUpdateSettings({ smoothScrolling })}
            />
          </div>
        </div>
      )}

      {!isSearching && (
        <div className="set-row">
          <div className="set-row-text">
            <div className="set-row-label">Reduce motion</div>
            <div className="set-row-desc">Mirrors Appearance → Reduce motion across the entire interface</div>
          </div>
          <div className="set-row-control">
            <Switch
              checked={Boolean(settings.reduceMotion)}
              label="Reduce motion"
              onChange={(reduceMotion) => onUpdateSettings({ reduceMotion })}
            />
          </div>
        </div>
      )}

      {matches('performance.fpsOverlay') && (
        <div className="set-row">
          <div className="set-row-text">
            <div className="set-row-label">{H('Frame-rate & long-task overlay')}</div>
            <div className="set-row-desc">{H('Developer HUD showing FPS and tasks over 50ms in the corner of the chrome')}</div>
          </div>
          <div className="set-row-control">
            <Switch
              checked={Boolean(settings.fpsOverlay)}
              label="Frame-rate overlay"
              onChange={(fpsOverlay) => onUpdateSettings({ fpsOverlay })}
            />
          </div>
        </div>
      )}
        </div>
      )}
    </>
  );
};

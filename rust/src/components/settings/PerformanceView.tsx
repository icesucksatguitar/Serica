import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, Trash2 } from 'lucide-react';
import type { BrowserMetrics, BrowserSettings, PerformanceStatus, ProcessMetric } from '../../types';
import { Changed } from './Changed';
import type { PreloadMode, ReducedEffectsMode, TabSleepMinutes } from '../../shared/settings';
import { motionPatch } from '../../shared/settings';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { splitHighlightSegments } from './settingsData';
import { ActivityChart, getHistory, pushSample, toSample, type ActivitySample } from './ActivityChart';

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
  const [samples, setSamples] = useState<ActivitySample[]>(getHistory);
  const [perfStatus, setPerfStatus] = useState<PerformanceStatus | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>('memoryMb');
  const [sortDesc, setSortDesc] = useState(true);
  const [neverSiteDraft, setNeverSiteDraft] = useState('');
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);
  const [freeResult, setFreeResult] = useState<string | null>(null);
  const [freeing, setFreeing] = useState(false);
  const [initialSmooth] = useState<boolean>(() => settings.smoothScrolling !== false);

  const visibleRef = useRef(true);

  const pollMetrics = useCallback(async () => {
    if (!visibleRef.current || document.visibilityState === 'hidden') return;
    try {
      const m = await window.serica?.getBrowserMetrics?.();
      if (m) {
        setMetrics(m);
        setSamples(pushSample(toSample(m, Date.now())));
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

  const sleepVal = (SLEEP_CHOICES.find((c) => c.value === settings.tabSleepMinutes)?.value ?? 60) as TabSleepMinutes;

  const handleEndProcess = async (row: ProcessMetric) => {
    setConfirmEndId(null);
    await window.serica?.endTabProcess?.(row.tabId ?? null, row.pid || null).catch(() => false);
    window.setTimeout(() => void pollMetrics(), 250);
  };

  const showEngineGroup =
    matches('performance.hwAccel') ||
    matches('performance.preload') ||
    matches('performance.reduceEffects') ||
    matches('performance.smoothScroll');

  return (
    <>
      {matches('performance.memorySaver') && (
        <div className="set-group" data-setting="performance.memorySaver">
          <h2 className="set-group-title">Memory saver</h2>
          <div className="set-row">
            <div className="set-row-text">
              <div className="set-row-label">{H('Memory saver')}<Changed id="performance.memorySaver" label="Memory saver" /></div>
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
            <div className="set-row" data-setting="performance.sleepAfter">
              <div className="set-row-text">
                <div className="set-row-label">Put inactive tabs to sleep<Changed id="performance.sleepAfter" label="Put inactive tabs to sleep" /></div>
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

          <div className="set-row set-row-col" data-setting="performance.neverSleep">
            <div className="set-row-head">
              <div className="set-row-text">
                <div className="set-row-label">Never put these sites to sleep<Changed id="performance.neverSleep" label="Never put these sites to sleep" /></div>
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
          <div className="set-row">
            <div className="set-row-text">
              <div className="set-row-label">Free memory now</div>
              <div className="set-row-desc">
                {freeResult ?? 'Puts every background tab to sleep right away. Pinned tabs, tabs playing media and the sites above stay awake.'}
              </div>
            </div>
            <div className="set-row-control">
              <button
                type="button"
                className="set-btn"
                disabled={freeing}
                onClick={async () => {
                  setFreeing(true);
                  try {
                    const r = await window.serica?.zenOptimize?.();
                    const n = Number(r?.sleepingCount ?? 0);
                    setFreeResult(
                      n > 0
                        ? `Put ${n} tab${n === 1 ? '' : 's'} to sleep, about ${Math.round(Number(r?.memorySavedMb ?? 0))} MB freed.`
                        : 'Nothing to free: no background tab could sleep.'
                    );
                    window.setTimeout(() => void pollMetrics(), 600);
                  } finally {
                    setFreeing(false);
                  }
                }}
              >
                {freeing ? 'Freeing…' : 'Free memory'}
              </button>
            </div>
          </div>
        </div>
      )}

      {matches('performance.live') && (
        <div className="set-group" data-setting="performance.live">
          <h2 className="set-group-title">Live browser activity</h2>
          <div className="set-row set-row-col">
            <ActivityChart samples={samples} />

            <div className="set-table-wrap">
              <table className="set-table">
                <thead>
                  <tr>
                    <th>
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('name')}>
                        Process / Tab {sortBy === 'name' && (sortDesc ? <ArrowDown size={11} aria-hidden="true" /> : <ArrowUp size={11} aria-hidden="true" />)}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('pid')}>
                        PID {sortBy === 'pid' && (sortDesc ? <ArrowDown size={11} aria-hidden="true" /> : <ArrowUp size={11} aria-hidden="true" />)}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('memoryMb')}>
                        Memory {sortBy === 'memoryMb' && (sortDesc ? <ArrowDown size={11} aria-hidden="true" /> : <ArrowUp size={11} aria-hidden="true" />)}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="set-th-btn" onClick={() => toggleSort('cpuPct')}>
                        CPU {sortBy === 'cpuPct' && (sortDesc ? <ArrowDown size={11} aria-hidden="true" /> : <ArrowUp size={11} aria-hidden="true" />)}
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
        <div className="set-row" data-setting="performance.hwAccel">
          <div className="set-row-text">
            <div className="set-row-label">{H('Use hardware acceleration when available')}<Changed id="performance.hwAccel" label="Use hardware acceleration when available" /></div>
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

      {matches('performance.reduceEffects') && (
        <div className="set-row" data-setting="performance.reduceEffects">
          <div className="set-row-text">
            <div className="set-row-label">{H('Reduce effects')}<Changed id="performance.reduceEffects" label="Reduce effects" /></div>
            <div className="set-row-desc">
              {H('No blur, a shorter glow and 30 fps canvases.')}{' '}
              {perfStatus ? `Auto: ${perfStatus.perfTier === 'low' ? 'on' : 'off'} for this computer.` : ''}
            </div>
          </div>
          <div className="set-row-control">
            <Segmented
              label="Reduce effects"
              value={(settings.reducedEffectsMode ?? 'auto') as ReducedEffectsMode}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'on', label: 'On' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={(reducedEffectsMode) => onUpdateSettings({ reducedEffectsMode })}
            />
          </div>
        </div>
      )}

      {matches('performance.preload') && (
        <div className="set-row" data-setting="performance.preload">
          <div className="set-row-text">
            <div className="set-row-label">{H('Preload pages')}<Changed id="performance.preload" label="Preload pages" /></div>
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
        <div className="set-row" data-setting="performance.smoothScroll">
          <div className="set-row-text">
            <div className="set-row-label">{H('Smooth scrolling')}<Changed id="performance.smoothScroll" label="Smooth scrolling" /></div>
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
            <div className="set-row-label">Reduce motion<Changed id="appearance.reduceMotion" label="Reduce motion" /></div>
            <div className="set-row-desc">Mirrors Appearance → Reduce motion across the entire interface</div>
          </div>
          <div className="set-row-control">
            <Switch
              checked={Boolean(settings.reduceMotion)}
              label="Reduce motion"
              onChange={(on) => onUpdateSettings(motionPatch(on ? 'reduced' : 'full'))}
            />
          </div>
        </div>
      )}

        </div>
      )}
    </>
  );
};

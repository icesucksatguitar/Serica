import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, X, EyeOff, Lock, Database, Globe, RotateCcw } from 'lucide-react';
import { ShieldStats, BlockedTrackerItem } from '../types';

interface ShieldModalProps {
  isOpen: boolean;
  onClose: () => void;
  stats: ShieldStats;
  blockedItems: BlockedTrackerItem[];
  onToggleShields: () => void;
  /** Whether shields are on. Defaults to true until App.tsx passes the saved `adblockEnabled` state. */
  enabled?: boolean;
  activeUrl?: string;
  whitelist?: string[];
  onToggleSiteWhitelist?: (domainOrUrl: string) => void;
  onResetStats?: () => void;
}

function getHttpHost(urlStr?: string): string {
  if (!urlStr) return '';
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.hostname.toLowerCase();
  } catch {
    return '';
  }
}

function matchesWhitelist(host: string, whitelist: string[]): boolean {
  if (!host || whitelist.length === 0) return false;
  return whitelist.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

let cachedShieldEngineInfo: { engine: string; lists: string[]; updating: boolean } | null = null;

export const ShieldModal: React.FC<ShieldModalProps> = ({
  isOpen,
  onClose,
  stats,
  blockedItems,
  onToggleShields,
  enabled = true,
  activeUrl,
  whitelist = [],
  onToggleSiteWhitelist,
  onResetStats,
}) => {
  // Filter-list status of the Shields engine in the Rust backend.
  const [engineInfo, setEngineInfo] = useState<{ engine: string; lists: string[]; updating: boolean } | null>(() => cachedShieldEngineInfo);
  useEffect(() => {
    if (!isOpen) return;
    void window.serica?.getShieldsInfo?.().then((i) => {
      cachedShieldEngineInfo = i;
      setEngineInfo(i);
    }).catch(() => setEngineInfo(cachedShieldEngineInfo));
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);
  if (!isOpen) return null;

  const siteHost = getHttpHost(activeUrl);
  const siteWhitelisted = matchesWhitelist(siteHost, whitelist);
  const siteProtected = enabled && !siteWhitelisted;

  return (
    <div className="modal-overlay shield-overlay" onClick={onClose}>
      <div
        className="modal-content-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shield-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" id="shield-modal-title">
              {
                siteProtected?(
              <ShieldCheck size={20} style={{ color: 'var(--shield-green)' }} />
            ) : (
              <ShieldAlert size={20} style={{ color: 'var(--text-muted)' }} />
            )}
            <span>Serica Shields</span>
          </div>
            <button type="button" className="close-btn" onClick={onClose} aria-label="Close Shields">
              <X size={16} />
            </button>
        </div>

        {/* Master Toggle Card */}
        <div style={{
          backgroundColor: 'var(--bg-input)',
          borderRadius: 'var(--radius-md)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          border: '1px solid var(--border-subtle)',
        }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: '13.5px' }}>
              {enabled ? 'Serica Shields is on' : 'Serica Shields is paused'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {enabled
                  ? 'Ads, trackers and fingerprinting scripts are blocked on every site'
                  : 'Trackers and ads are not being blocked'}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleShields}
            aria-pressed={enabled}
            aria-label={enabled ? 'Shields on, click to turn off' : 'Shields off, click to turn on'}
            style={{
              backgroundColor: enabled ? 'var(--shield-green)' : 'var(--bg-subtle)',
              color: enabled ? 'var(--accent-text)' : 'var(--text-muted)',
              border: enabled ? 'none' : '1px solid var(--border-subtle)',
              padding: '6px 14px',
              borderRadius: '16px',
              fontWeight: 600,
              fontSize: '11.5px',
              cursor: 'pointer',
            }}
          >
            {enabled ? 'Active' : 'Off'}
          </button>
        </div>

        {/* Per-site Whitelist Control */}
        {siteHost && onToggleSiteWhitelist && (
          <div style={{
            backgroundColor: 'var(--bg-input)',
            borderRadius: 'var(--radius-md)',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            border: '1px solid var(--border-subtle)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <Globe size={15} style={{ color: siteWhitelisted ? 'var(--warning)' : 'var(--shield-green)', flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {siteHost}
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                  {!enabled
                    ? 'Paused globally'
                    : siteWhitelisted
                      ? 'Site whitelisted (ads allowed)'
                      : 'Shields enforcing on this site'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onToggleSiteWhitelist(siteHost)}
              aria-pressed={siteWhitelisted}
              style={{
                backgroundColor: siteWhitelisted ? 'color-mix(in srgb, var(--warning) 16%, transparent)' : 'var(--bg-subtle)',
                color: siteWhitelisted ? 'var(--warning)' : 'var(--text-main)',
                border: `1px solid ${siteWhitelisted ? 'color-mix(in srgb, var(--warning) 35%, transparent)' : 'var(--border-subtle)'}`,
                padding: '5px 11px',
                borderRadius: '14px',
                fontWeight: 600,
                fontSize: '11px',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {siteWhitelisted ? 'Resume site' : 'Allow site'}
            </button>
          </div>
        )}

        {/* Stats Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <div style={{
            backgroundColor: 'var(--bg-input)',
            borderRadius: 'var(--radius-sm)',
            padding: '10px',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <EyeOff size={16} style={{ color: 'var(--danger)' }} />
            <div>
              <div style={{ fontSize: '16px', fontWeight: 600 }}>{stats.totalBlocked}</div>
              <div style={{ fontSize: '10.5px', color: 'var(--text-dim)' }}>Trackers blocked</div>
            </div>
          </div>

          <div style={{
            backgroundColor: 'var(--bg-input)',
            borderRadius: 'var(--radius-sm)',
            padding: '10px',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <Database size={16} style={{ color: 'var(--shield-green)' }} />
            <div>
              <div style={{ fontSize: '16px', fontWeight: 600 }}>{Math.round(stats.dataSavedKb / 1024 * 10) / 10} MB</div>
              <div style={{ fontSize: '10.5px', color: 'var(--text-dim)' }}>Bandwidth saved</div>
            </div>
          </div>

          <div style={{
            backgroundColor: 'var(--bg-input)',
            borderRadius: 'var(--radius-sm)',
            padding: '10px',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            <Lock size={16} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: '16px', fontWeight: 600 }}>
                {engineInfo?.updating ? 'Updating' : engineInfo?.engine === 'full' ? `${engineInfo.lists.length} lists` : 'Built-in'}
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--text-dim)' }}>Filter lists</div>
            </div>
          </div>
        </div>

        {/* Whitelisted Domains Pills */}
        {whitelist.length > 0 && onToggleSiteWhitelist && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <span style={{ fontSize: '10.5px', color: 'var(--text-dim)', fontWeight: 600 }}>Allowed sites:</span>
            {whitelist.map((domain) => (
              <button
                key={domain}
                type="button"
                onClick={() => onToggleSiteWhitelist(domain)}
                title={`Remove ${domain} from whitelist`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '10.5px',
                  padding: '2px 8px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-input)',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                }}
              >
                <span>{domain}</span>
                <X size={10} />
              </button>
            ))}
          </div>
        )}

        {/* Live Blocked Log */}
        <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>
                Recent interceptions
              </div>
              {onResetStats && (stats.totalBlocked > 0 || blockedItems.length > 0) && (
                <button
                  type="button"
                  onClick={onResetStats}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '10.5px',
                    color: 'var(--text-dim)',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                  title="Clear blocked log"
                >
                  <RotateCcw size={11} />
                  <span>Clear</span>
                </button>
              )}
            </div>
            <div style={{
              maxHeight: '140px',
              overflowY: 'auto',
              backgroundColor: 'var(--bg-input)',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              padding: '6px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              fontSize: '11px',
            }}>
              {blockedItems.length === 0 ? (
                <div style={{ color: 'var(--text-dim)', textAlign: 'center', padding: '12px' }}>
                  No trackers detected on active page
                </div>
              ) : (
                blockedItems.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '5px 8px',
                      borderRadius: '4px',
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{item.domain}</span>
                    <span style={{
                      fontSize: '9.5px',
                      fontWeight: 600,
                      padding: '1px 5px',
                      borderRadius: '3px',
                      backgroundColor: 'color-mix(in srgb, var(--danger) 15%, transparent)',
                      color: 'var(--danger)',
                    }}>
                      {item.category || 'Blocked'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      );
};


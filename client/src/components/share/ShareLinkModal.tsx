import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { ShareLinkMeta } from '../../../../shared/types';
import {
  buildShareUrl,
  createOrUpdateShareLink,
  getActiveShareLink,
  revokeShareLink,
} from '../../api/share';
import { RingCheckbox, TextMorph, useEdgeGlow } from '../ui/MotionPrimitives';

interface ShareLinkModalProps {
  open: boolean;
  onClose: () => void;
  reportId: string;
  reportTitle: string;
  isCloudMode: boolean;
  onNotify: (msg: string) => void;
}

const EXPIRY_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 0, label: 'No expiry' },
];

function inferExpiryDays(expiresAt: string | null): number {
  if (!expiresAt) return 0;
  const diffDays = Math.round((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 10) return 7;
  if (diffDays <= 45) return 30;
  return 90;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Never';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const ShareLinkModal: React.FC<ShareLinkModalProps> = ({
  open,
  onClose,
  reportId,
  reportTitle,
  isCloudMode,
  onNotify,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [share, setShare] = useState<ShareLinkMeta | null>(null);
  const [hideFinance, setHideFinance] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modalGlow = useEdgeGlow<HTMLDivElement>();

  useEffect(() => {
    if (!open || !isCloudMode || !reportId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getActiveShareLink(reportId)
      .then((res) => {
        if (cancelled) return;
        setShare(res);
        if (res) {
          setHideFinance(res.hideFinance);
          setExpiresInDays(inferExpiryDays(res.expiresAt));
        } else {
          setHideFinance(false);
          setExpiresInDays(30);
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || 'Could not load share status.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, isCloudMode, reportId]);

  if (!open) return null;

  const shareUrl = share?.token ? buildShareUrl(share.token) : '';

  const handleCreateOrUpdate = async (rotate = false, overrideHideFinance?: boolean, overrideDays?: number) => {
    setSaving(true);
    setError(null);
    try {
      const next = await createOrUpdateShareLink({
        reportId,
        hideFinance: overrideHideFinance ?? hideFinance,
        expiresInDays: overrideDays ?? expiresInDays,
        rotate,
      });
      setShare(next);
      setHideFinance(next.hideFinance);
      onNotify(rotate ? 'Generated a brand-new share link. Previous link revoked.' : share ? 'Share link settings updated.' : 'Shareable link created!');
    } catch (err) {
      setError((err as Error).message || 'Failed to update share link.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async () => {
    setSaving(true);
    setError(null);
    try {
      await revokeShareLink(reportId);
      setShare(null);
      onNotify('Share link revoked immediately.');
    } catch (err) {
      setError((err as Error).message || 'Failed to revoke share link.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify('Share link copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('Copy failed — please select and copy the URL manually.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={modalGlow.ref}
        className="modal share-modal"
        style={{ maxWidth: 540, width: '94vw' }}
        onPointerEnter={modalGlow.onPointerEnter}
        onPointerMove={modalGlow.onPointerMove}
        onPointerLeave={modalGlow.onPointerLeave}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Share Report Link"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <span className="share-modal-icon">
              <Link2 size={16} />
            </span>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Share Report</h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 1 }}>
                {reportTitle || 'Untitled Report'}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!isCloudMode ? (
            <div className="share-info-banner">
              <ShieldCheck size={16} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 1 }} />
              <div style={{ fontSize: 13, lineHeight: 1.5 }}>
                <strong>Cloud Workspace required:</strong> Shareable links work when signed into the hosted Shared Club Workspace (Neon cloud storage).
              </div>
            </div>
          ) : (
            <>
              <div className="share-info-banner">
                <ShieldCheck size={16} style={{ color: 'var(--success)', flexShrink: 0, marginTop: 1 }} />
                <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Smart access:</strong> Guests without a club login see a{' '}
                  <strong>read-only preview</strong> of the report details. Signed-in club members open the{' '}
                  <strong>full editor</strong> directly.
                </div>
              </div>

              {error && (
                <div className="share-error-box">
                  {error}
                </div>
              )}

              {loading ? (
                <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  Checking active share link...
                </div>
              ) : (
                <>
                  {/* Security & Privacy Settings */}
                  <div className="share-settings-card">
                    <label className="share-toggle-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {hideFinance ? (
                          <EyeOff size={15} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                        ) : (
                          <Eye size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        )}
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>Hide Section 04 Finance from guests</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            Strips income &amp; expense amounts server-side for non-members
                          </div>
                        </div>
                      </div>
                      <RingCheckbox
                        checked={hideFinance}
                        disabled={saving}
                        ariaLabel="Hide Section 04 Finance from guests"
                        onChange={(val) => {
                          setHideFinance(val);
                          if (share) {
                            void handleCreateOrUpdate(false, val, expiresInDays);
                          }
                        }}
                      />
                    </label>

                    <div className="share-expiry-row">
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        Link expiration
                      </span>
                      <div className="share-expiry-pills">
                        {EXPIRY_OPTIONS.map((opt) => (
                          <button
                            key={opt.days}
                            type="button"
                            disabled={saving}
                            className={`share-expiry-pill${expiresInDays === opt.days ? ' active' : ''}`}
                            onClick={() => {
                              setExpiresInDays(opt.days);
                              if (share) {
                                void handleCreateOrUpdate(false, hideFinance, opt.days);
                              }
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {share && shareUrl ? (
                    <div className="share-active-box">
                      <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--success)', marginBottom: 6 }}>
                        Active Shareable Link
                      </div>
                      <div className="share-url-row">
                        <input
                          type="text"
                          className="input share-url-input"
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label="Shareable report URL"
                        />
                        <button
                          type="button"
                          className={`btn btn-primary btn-sm${copied ? ' btn-ping-pulse' : ''}`}
                          onClick={() => void handleCopy()}
                        >
                          {copied ? <Check size={14} /> : <Copy size={14} />}
                          <TextMorph text={copied ? 'Copied' : 'Copy'} />
                        </button>
                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-sm"
                          title="Open link in new tab"
                        >
                          <ExternalLink size={14} />
                        </a>
                      </div>

                      <div className="share-meta-strip">
                        <span><strong>{share.viewCount}</strong> guest {share.viewCount === 1 ? 'view' : 'views'}</span>
                        <span>•</span>
                        <span>Expires: <strong>{formatShortDate(share.expiresAt)}</strong></span>
                        <span>•</span>
                        <span>By <strong>{share.createdBy}</strong></span>
                      </div>

                      <div className="share-manage-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={saving}
                          onClick={() => void handleCreateOrUpdate(true)}
                          title="Invalidate current link and generate a brand-new URL"
                        >
                          <RefreshCw size={13} className={saving ? 'anim-spin' : ''} />
                          <span>Rotate Link</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={saving}
                          onClick={() => void handleRevoke()}
                        >
                          <Trash2 size={13} />
                          <span>Revoke Access</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={saving}
                        onClick={() => void handleCreateOrUpdate(false)}
                        style={{ justifyContent: 'center', height: 40 }}
                      >
                        <Link2 size={15} />
                        <span>{saving ? 'Generating secure link...' : 'Create Secure Share Link'}</span>
                      </button>
                    </div>
                  )}

                  <div className="share-security-footer">
                    <ShieldCheck size={12.5} />
                    <span>
                      256-bit random token · Hashed &amp; AES-GCM encrypted at rest · Rate-limited · Hidden from search engines
                    </span>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

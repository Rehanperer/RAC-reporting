import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Lock,
  LogIn,
  MapPin,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  computeReportTotals,
  createEmptyReport,
  type PhotoGroup,
  type PublicReportPreview,
  type ReportData,
  type TemplateMetadata,
} from '../../../../shared/types';
import { hasRichContent } from '../../../../shared/richText';
import type { ShareResolveResult } from '../../api/share';
import type { SessionInfo } from '../../api/cloud';
import { ClubLoginScreen } from '../auth/ClubLoginScreen';
import { RichTextView } from '../ui/RichTextEditor';
import { TopActivityBar, WorkspaceLoader } from '../ui/MotionEffects';

const PreviewPane = lazy(() =>
  import('../preview/PreviewPane').then((m) => ({ default: m.PreviewPane }))
);

interface SharedReportViewProps {
  loading: boolean;
  result: ShareResolveResult | null;
  metadata: TemplateMetadata | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticatedFromShare: (session: SessionInfo) => void;
}

const PHOTO_GROUP_LABELS: Record<PhotoGroup, string> = {
  pre: 'Pre-Event',
  during: 'During Event',
  post: 'Post-Event',
};

function formatCurrencyAmount(amount: number, currency: string): string {
  try {
    return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  } catch {
    return `${currency} ${amount}`;
  }
}

function previewToReadOnlyReport(p: PublicReportPreview): ReportData {
  const base = createEmptyReport('shared_preview', p.title);
  return {
    ...base,
    title: p.title,
    projectName: p.projectName,
    projectType: p.projectType,
    clubs: p.clubs,
    projectDate: p.projectDate,
    projectInitiatedDate: p.projectInitiatedDate,
    venue: p.venue,
    avenue: p.avenue,
    secondaryAvenue: p.secondaryAvenue,
    currency: p.currency,
    projectDescription: p.projectDescription,
    focusArea1: p.focusArea1,
    focusArea2: p.focusArea2,
    focusArea3: p.focusArea3,
    overallGoalsAndTakeaways: p.overallGoalsAndTakeaways,
    objective1: p.objective1,
    objective2: p.objective2,
    objective3: p.objective3,
    howObjective1Met: p.howObjective1Met,
    howObjective2Met: p.howObjective2Met,
    howObjective3Met: p.howObjective3Met,
    sdgSelections: p.sdgSelections,
    rotaryFocusAreas: p.rotaryFocusAreas,
    otherGoals: p.otherGoals,
    chairs: p.chairs,
    committee: p.committee,
    rotaractAttendance: p.rotaractAttendance,
    dscAttendance: p.dscAttendance,
    otherAttendance: p.otherAttendance,
    incomes: p.hideFinance ? [] : p.incomes,
    expenses: p.hideFinance ? [] : p.expenses,
    projectPlanning: p.projectPlanning,
    prPlanTimeline: p.prPlanTimeline,
    prLinks: p.prLinks,
    beneficiaries: p.beneficiaries,
    partners: p.partners,
    shortTermOutcomes: p.shortTermOutcomes,
    longTermOutcomes: p.longTermOutcomes,
    scopeForImprovement: p.scopeForImprovement,
    photoLayoutMode: p.photoLayoutMode,
    photoPreset: p.photoPreset,
    photos: p.photos,
    annualSummary: p.annualSummary,
    design: p.design || base.design,
    updatedAt: p.updatedAt,
  };
}

export const SharedReportView: React.FC<SharedReportViewProps> = ({
  loading,
  result,
  metadata,
  theme,
  onToggleTheme,
  onAuthenticatedFromShare,
}) => {
  const [viewMode, setViewMode] = useState<'details' | 'document'>('details');
  const [showSignIn, setShowSignIn] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<{ src: string; caption?: string } | null>(null);

  // Enforce noindex/nofollow meta tag while viewing a shared report so search engines never index it
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow, noarchive';
    document.head.appendChild(meta);
    return () => {
      document.head.removeChild(meta);
    };
  }, []);

  const preview = result && result.ok && result.mode === 'preview' ? result.preview : null;

  const syntheticReport = useMemo(
    () => (preview ? previewToReadOnlyReport(preview) : null),
    [preview]
  );

  const totals = useMemo(
    () => (syntheticReport ? computeReportTotals(syntheticReport) : null),
    [syntheticReport]
  );

  if (showSignIn) {
    return (
      <div style={{ position: 'relative' }}>
        {preview && (
          <button
            type="button"
            className="btn btn-sm share-back-preview-btn"
            onClick={() => setShowSignIn(false)}
          >
            <ArrowLeft size={14} />
            <span>Back to Read-Only Preview</span>
          </button>
        )}
        <ClubLoginScreen onAuthenticated={onAuthenticatedFromShare} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="login-shell">
        <TopActivityBar active />
        <WorkspaceLoader label="Opening shared report preview..." />
      </div>
    );
  }

  if (!result || !result.ok || result.mode !== 'preview' || !preview || !syntheticReport || !totals) {
    const errMsg =
      result && !result.ok
        ? result.error
        : 'This share link is invalid, expired, or has been revoked.';
    return (
      <div className="login-shell">
        <div className="share-error-card">
          <div className="share-error-icon">
            <AlertTriangle size={24} />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Link Unavailable</h2>
          <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {errMsg}
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowSignIn(true)}
            >
              <LogIn size={14} />
              <span>Club Member Sign In</span>
            </button>
            <a href="/" className="btn">
              Go to Home
            </a>
          </div>
        </div>
      </div>
    );
  }

  const sdgEntries = Object.entries(preview.sdgSelections || {}).filter(([, val]) => Boolean(val?.trim()));
  const rotaryAreas = (preview.rotaryFocusAreas || []).filter((v) => Boolean(v?.trim()));
  const chairs = (preview.chairs || []).filter((v) => Boolean(v?.trim()));
  const committee = (preview.committee || []).filter((c) => c.name?.trim() || c.role?.trim());
  const rotaractAtt = (preview.rotaractAttendance || []).filter((a) => a.clubName?.trim() || Number(a.count) > 0);
  const otherAtt = (preview.otherAttendance || []).filter((a) => a.clubName?.trim() || Number(a.count) > 0);
  const prLinks = (preview.prLinks || []).filter((l) => l.url?.trim());
  const timeline = (preview.prPlanTimeline || []).filter((t) => t?.trim());
  const beneficiaries = (preview.beneficiaries || []).filter((b) => b?.trim());
  const partners = (preview.partners || []).filter((p) => p?.trim());
  const objectives = [
    { idx: 1, obj: preview.objective1, met: preview.howObjective1Met },
    { idx: 2, obj: preview.objective2, met: preview.howObjective2Met },
    { idx: 3, obj: preview.objective3, met: preview.howObjective3Met },
  ].filter((o) => hasRichContent(o.obj) || hasRichContent(o.met));
  const focusAreas = [preview.focusArea1, preview.focusArea2, preview.focusArea3].filter((f) =>
    hasRichContent(f)
  );
  const photosByGroup: Array<{ group: PhotoGroup; items: typeof preview.photos }> = (
    ['pre', 'during', 'post'] as PhotoGroup[]
  )
    .map((group) => ({
      group,
      items: (preview.photos || []).filter((p) => p.group === group),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="shared-page-shell">
      <header className="shared-topbar">
        <div className="shared-topbar-left">
          <span className="brand-dot" />
          <span className="shared-brand-name">Rotaract Report Studio</span>
          <span className="shared-readonly-pill">
            <Eye size={12} />
            <span>Read-Only Preview</span>
          </span>
        </div>

        <div className="shared-topbar-center">
          <div className="mode-toggle" role="tablist" aria-label="Preview view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'details'}
              className={viewMode === 'details' ? 'active' : ''}
              onClick={() => setViewMode('details')}
            >
              <FileText size={13} />
              <span>Details</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'document'}
              className={viewMode === 'document' ? 'active' : ''}
              onClick={() => setViewMode('document')}
            >
              <Eye size={13} />
              <span>Document</span>
            </button>
          </div>
        </div>

        <div className="shared-topbar-right">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onToggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowSignIn(true)}
          >
            <LogIn size={13.5} />
            <span>Sign In to Edit</span>
          </button>
        </div>
      </header>

      {viewMode === 'document' ? (
        <div className="shared-doc-pane">
          <Suspense fallback={<WorkspaceLoader label="Rendering document preview..." compact />}>
            <PreviewPane
              report={syntheticReport}
              metadata={metadata}
              activeSection="cover"
              initialMode="live"
              allowExpand={false}
              allowWordViewer={false}
            />
          </Suspense>
        </div>
      ) : (
        <main className="shared-details-scroll">
          <div className="shared-details-container">
            {/* Hero Overview Card */}
            <section className="shared-hero-card">
              <div className="shared-hero-badges">
                {preview.avenue && <span className="shared-badge accent">{preview.avenue}</span>}
                {preview.secondaryAvenue && (
                  <span className="shared-badge">{preview.secondaryAvenue}</span>
                )}
                {preview.projectType && <span className="shared-badge">{preview.projectType}</span>}
              </div>

              <h1 className="shared-hero-title">
                {preview.projectName || preview.title || 'Untitled Project Report'}
              </h1>

              <div className="shared-meta-grid">
                {preview.projectDate && (
                  <div className="shared-meta-item">
                    <Calendar size={14} />
                    <span>
                      <strong>Project Date:</strong> {preview.projectDate}
                    </span>
                  </div>
                )}
                {preview.venue && (
                  <div className="shared-meta-item">
                    <MapPin size={14} />
                    <span>
                      <strong>Venue:</strong> {preview.venue}
                    </span>
                  </div>
                )}
                {preview.clubs && (
                  <div className="shared-meta-item">
                    <Users size={14} />
                    <span>
                      <strong>Club(s):</strong> {preview.clubs}
                    </span>
                  </div>
                )}
                {preview.projectInitiatedDate && (
                  <div className="shared-meta-item">
                    <Clock size={14} />
                    <span>
                      <strong>Initiated:</strong> {preview.projectInitiatedDate}
                    </span>
                  </div>
                )}
              </div>

              {/* Impact KPIs */}
              <div className="shared-kpi-grid">
                <div className="shared-kpi">
                  <Users size={15} style={{ color: '#3b82f6' }} />
                  <div className="shared-kpi-val">{totals.totalParticipants}</div>
                  <div className="shared-kpi-label">Total Participants</div>
                </div>
                <div className="shared-kpi">
                  <Clock size={15} style={{ color: '#8b5cf6' }} />
                  <div className="shared-kpi-val">{totals.totalVolunteerHours}h</div>
                  <div className="shared-kpi-label">Volunteer Hours</div>
                </div>
                <div className="shared-kpi">
                  <Globe size={15} style={{ color: '#ec4899' }} />
                  <div className="shared-kpi-val">{totals.sdgsMetCount}</div>
                  <div className="shared-kpi-label">SDGs Addressed</div>
                </div>
                <div className="shared-kpi">
                  {preview.hideFinance ? (
                    <>
                      <Camera size={15} style={{ color: '#10b981' }} />
                      <div className="shared-kpi-val">{preview.photos.length}</div>
                      <div className="shared-kpi-label">Photographs</div>
                    </>
                  ) : (
                    <>
                      <Wallet size={15} style={{ color: '#10b981' }} />
                      <div className="shared-kpi-val">
                        {formatCurrencyAmount(totals.netBalance, preview.currency)}
                      </div>
                      <div className="shared-kpi-label">Net Balance</div>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* 02 Description & Objectives */}
            {(hasRichContent(preview.projectDescription) ||
              focusAreas.length > 0 ||
              hasRichContent(preview.overallGoalsAndTakeaways) ||
              objectives.length > 0 ||
              sdgEntries.length > 0 ||
              rotaryAreas.length > 0) && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">02 · Project Description &amp; Goals</h2>

                {hasRichContent(preview.projectDescription) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Project Description</div>
                    <RichTextView value={preview.projectDescription} className="shared-rich-body" />
                  </div>
                )}

                {focusAreas.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Focus Areas</div>
                    <div className="shared-stack-list">
                      {focusAreas.map((fa, i) => (
                        <div key={i} className="shared-sub-card">
                          <span className="shared-sub-idx">Focus {i + 1}</span>
                          <RichTextView value={fa} className="shared-rich-body" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {hasRichContent(preview.overallGoalsAndTakeaways) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Overall Goals &amp; Takeaways</div>
                    <RichTextView value={preview.overallGoalsAndTakeaways} className="shared-rich-body" />
                  </div>
                )}

                {objectives.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Objectives &amp; How They Were Met</div>
                    <div className="shared-stack-list">
                      {objectives.map((o) => (
                        <div key={o.idx} className="shared-sub-card">
                          <span className="shared-sub-idx">Objective {o.idx}</span>
                          {hasRichContent(o.obj) && (
                            <RichTextView value={o.obj} className="shared-rich-body" />
                          )}
                          {hasRichContent(o.met) && (
                            <div className="shared-met-box">
                              <CheckCircle2 size={13} style={{ color: 'var(--success)', flexShrink: 0, marginTop: 2 }} />
                              <RichTextView value={o.met} className="shared-rich-body" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {sdgEntries.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">UN Sustainable Development Goals</div>
                    <div className="shared-chip-wrap">
                      {sdgEntries.map(([num, text]) => (
                        <span key={num} className="shared-tag-chip sdg">
                          <strong>SDG {num}:</strong> {text}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {rotaryAreas.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Rotary Areas of Focus</div>
                    <div className="shared-chip-wrap">
                      {rotaryAreas.map((area, i) => (
                        <span key={i} className="shared-tag-chip rotary">
                          {area}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {hasRichContent(preview.otherGoals) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Other Goals</div>
                    <RichTextView value={preview.otherGoals} className="shared-rich-body" />
                  </div>
                )}
              </section>
            )}

            {/* 03 Committee & Attendance */}
            {(chairs.length > 0 || committee.length > 0 || rotaractAtt.length > 0 || otherAtt.length > 0 || Number(preview.dscAttendance) > 0) && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">03 · Committee &amp; Attendance</h2>

                {chairs.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Project Chairs</div>
                    <div className="shared-chip-wrap">
                      {chairs.map((c, i) => (
                        <span key={i} className="shared-tag-chip">{c}</span>
                      ))}
                    </div>
                  </div>
                )}

                {committee.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">
                      Organizing Committee ({committee.length} members · {totals.totalVolunteerHours}h)
                    </div>
                    <div className="shared-table-wrap">
                      <table className="shared-table">
                        <thead>
                          <tr>
                            <th>Name</th>
                            <th>Role</th>
                            <th style={{ textAlign: 'right' }}>Hours</th>
                          </tr>
                        </thead>
                        <tbody>
                          {committee.map((m) => (
                            <tr key={m.id}>
                              <td>{m.name || '—'}</td>
                              <td>{m.role || '—'}</td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {m.volunteerHours || '0'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {(rotaractAtt.length > 0 || otherAtt.length > 0 || Number(preview.dscAttendance) > 0) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">
                      Attendance Breakdown (Total: {totals.totalParticipants})
                    </div>
                    <div className="shared-table-wrap">
                      <table className="shared-table">
                        <thead>
                          <tr>
                            <th>Club / Group</th>
                            <th>Category</th>
                            <th style={{ textAlign: 'right' }}>Count</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rotaractAtt.map((a) => (
                            <tr key={a.id}>
                              <td>{a.clubName || 'Rotaract Club'}</td>
                              <td>Rotaract</td>
                              <td style={{ textAlign: 'right' }}>{a.count || '0'}</td>
                            </tr>
                          ))}
                          {Number(preview.dscAttendance) > 0 && (
                            <tr>
                              <td>District Steering Committee</td>
                              <td>DSC</td>
                              <td style={{ textAlign: 'right' }}>{preview.dscAttendance}</td>
                            </tr>
                          )}
                          {otherAtt.map((a) => (
                            <tr key={a.id}>
                              <td>{a.clubName || 'Other'}</td>
                              <td>Other</td>
                              <td style={{ textAlign: 'right' }}>{a.count || '0'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 04 Finance */}
            <section className="shared-section-card">
              <h2 className="shared-section-title">04 · Finance</h2>
              {preview.hideFinance ? (
                <div className="shared-restricted-note">
                  <Lock size={14} />
                  <span>Financial details are restricted to signed-in club members.</span>
                </div>
              ) : preview.incomes.length === 0 && preview.expenses.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No financial entries recorded.</div>
              ) : (
                <div className="shared-finance-grid">
                  <div>
                    <div className="shared-field-label">
                      Incomes ({formatCurrencyAmount(totals.totalIncome, preview.currency)})
                    </div>
                    <div className="shared-table-wrap">
                      <table className="shared-table">
                        <thead>
                          <tr>
                            <th>Particulars</th>
                            <th>Date</th>
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.incomes.length === 0 ? (
                            <tr><td colSpan={3} style={{ color: 'var(--text-muted)' }}>None</td></tr>
                          ) : (
                            preview.incomes.map((i) => (
                              <tr key={i.id}>
                                <td>{i.what || '—'}</td>
                                <td>{i.date || '—'}</td>
                                <td style={{ textAlign: 'right' }}>{i.amount || '0'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div>
                    <div className="shared-field-label">
                      Expenses ({formatCurrencyAmount(totals.totalExpense, preview.currency)})
                    </div>
                    <div className="shared-table-wrap">
                      <table className="shared-table">
                        <thead>
                          <tr>
                            <th>Particulars</th>
                            <th>Date</th>
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.expenses.length === 0 ? (
                            <tr><td colSpan={3} style={{ color: 'var(--text-muted)' }}>None</td></tr>
                          ) : (
                            preview.expenses.map((e) => (
                              <tr key={e.id}>
                                <td>{e.what || '—'}</td>
                                <td>{e.date || '—'}</td>
                                <td style={{ textAlign: 'right' }}>{e.amount || '0'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 05 Planning & PR */}
            {(hasRichContent(preview.projectPlanning) || timeline.length > 0 || prLinks.length > 0) && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">05 · Planning &amp; Public Relations</h2>
                {hasRichContent(preview.projectPlanning) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Project Plan</div>
                    <RichTextView value={preview.projectPlanning} className="shared-rich-body" />
                  </div>
                )}
                {timeline.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">PR Plan &amp; Timeline</div>
                    <ol className="shared-ordered-list">
                      {timeline.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {prLinks.length > 0 && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">PR Links</div>
                    <div className="shared-pr-links">
                      {prLinks.map((l) => (
                        <a
                          key={l.id}
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shared-pr-link-row"
                        >
                          <ExternalLink size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span className="shared-pr-url">{l.url}</span>
                          {l.phase && <span className="shared-badge">{l.phase}</span>}
                          {l.paid && <span className="shared-badge">Paid: {l.paid}</span>}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 06 Stakeholders */}
            {(beneficiaries.length > 0 || partners.length > 0) && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">06 · Stakeholders</h2>
                <div className="shared-two-col">
                  {beneficiaries.length > 0 && (
                    <div>
                      <div className="shared-field-label">Beneficiaries</div>
                      <div className="shared-chip-wrap">
                        {beneficiaries.map((b, i) => (
                          <span key={i} className="shared-tag-chip">{b}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {partners.length > 0 && (
                    <div>
                      <div className="shared-field-label">Partners</div>
                      <div className="shared-chip-wrap">
                        {partners.map((p, i) => (
                          <span key={i} className="shared-tag-chip">{p}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 07 Outcomes & Scope */}
            {(hasRichContent(preview.shortTermOutcomes) ||
              hasRichContent(preview.longTermOutcomes) ||
              hasRichContent(preview.scopeForImprovement)) && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">07 · Outcomes &amp; Scope for Improvement</h2>
                {hasRichContent(preview.shortTermOutcomes) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Short-Term Outcomes</div>
                    <RichTextView value={preview.shortTermOutcomes} className="shared-rich-body" />
                  </div>
                )}
                {hasRichContent(preview.longTermOutcomes) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Long-Term Outcomes</div>
                    <RichTextView value={preview.longTermOutcomes} className="shared-rich-body" />
                  </div>
                )}
                {hasRichContent(preview.scopeForImprovement) && (
                  <div className="shared-field-block">
                    <div className="shared-field-label">Scope for Improvement</div>
                    <RichTextView value={preview.scopeForImprovement} className="shared-rich-body" />
                  </div>
                )}
              </section>
            )}

            {/* 08 Photographs */}
            {photosByGroup.length > 0 && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">08 · Photographs ({preview.photos.length})</h2>
                {photosByGroup.map(({ group, items }) => (
                  <div key={group} className="shared-field-block">
                    <div className="shared-field-label">{PHOTO_GROUP_LABELS[group]}</div>
                    <div className="shared-photo-grid">
                      {items.map((photo) => (
                        <figure
                          key={photo.id}
                          className="shared-photo-card"
                          onClick={() => setLightboxUrl({ src: photo.dataUrl, caption: photo.caption })}
                        >
                          <img src={photo.dataUrl} alt={photo.caption || 'Project photograph'} loading="lazy" />
                          {photo.caption && <figcaption>{photo.caption}</figcaption>}
                        </figure>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* Annual Report Summary */}
            {hasRichContent(preview.annualSummary?.shortDescription) && (
              <section className="shared-section-card">
                <h2 className="shared-section-title">Annual Report Summary</h2>
                <RichTextView value={preview.annualSummary.shortDescription} className="shared-rich-body" />
              </section>
            )}

            <footer className="shared-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={14} style={{ color: 'var(--success)' }} />
                <span>Shared read-only preview · Rotaract Report Studio</span>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowSignIn(true)}
              >
                <LogIn size={13} />
                <span>Club Member? Sign In to Edit</span>
              </button>
            </footer>
          </div>
        </main>
      )}

      {lightboxUrl && (
        <div className="modal-backdrop" onClick={() => setLightboxUrl(null)} style={{ zIndex: 140 }}>
          <div className="shared-lightbox" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn btn-sm shared-lightbox-close"
              onClick={() => setLightboxUrl(null)}
              aria-label="Close image"
            >
              <X size={16} />
            </button>
            <img src={lightboxUrl.src} alt={lightboxUrl.caption || 'Preview'} />
            {lightboxUrl.caption && <div className="shared-lightbox-cap">{lightboxUrl.caption}</div>}
          </div>
        </div>
      )}
    </div>
  );
};

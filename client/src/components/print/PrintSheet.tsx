import React from 'react';
import {
  DEFAULT_SECTION_PAGE_BREAKS,
  computeReportTotals,
  type DesignPageKey,
  type PageBreakKey,
  type PhotoGroup,
  type ReportData,
  type TemplateMetadata,
} from '../../../../shared/types';
import { hasRichContent, richTextToPlainText } from '../../../../shared/richText';
import { RichTextView } from '../ui/RichTextEditor';

interface PrintSheetProps {
  report: ReportData;
  metadata: TemplateMetadata | null;
}

const PHOTO_GROUP_LABELS: Record<PhotoGroup, string> = {
  pre: 'Pre-Event Photographs',
  during: 'During Event Photographs',
  post: 'Post-Event Photographs',
};

/**
 * Dedicated hidden-on-screen / visible-on-print US Letter document sheet for One-Click Print / Save as PDF.
 * Works 100% client-side (local & Vercel) honoring Design Mode styling, page breaks, clean export, and ALL photos.
 */
const PrintSheetInner: React.FC<PrintSheetProps> = ({ report, metadata }) => {
  const design = report.design;
  const totals = computeReportTotals(report);
  const stripHints = design.removeTemplateInstructions !== false;
  const pageBreaks: Record<PageBreakKey, boolean> = {
    ...DEFAULT_SECTION_PAGE_BREAKS,
    ...(design.sectionPageBreaks ?? {}),
  };

  const marginTopIn = design.enabled ? design.marginTopIn : 1;
  const marginBottomIn = design.enabled ? design.marginBottomIn : 1;
  const marginLeftIn = design.enabled ? design.marginLeftIn : 1;
  const marginRightIn = design.enabled ? design.marginRightIn : 1;

  const headingColor = design.enabled ? design.headingColor : '#7030A0';
  const tableHeaderColor = design.enabled ? design.tableHeaderColor : '#7030A0';
  const bannerColor = design.enabled ? design.headerBannerColor : '#1B365D';
  const bannerTitle = design.enabled ? design.headerBannerTitle : 'PROJECT REPORT';
  const bodyFont = design.enabled && design.bodyFont ? design.bodyFont : 'Montserrat';
  const headingFont = design.enabled && design.headingFont ? design.headingFont : bodyFont;
  const borderColor = design.enabled ? design.pageBorderColor || '#222222' : '#222222';
  const showBorder = !design.enabled || design.pageBorderVisible !== false;

  const coverLogoSrc =
    (design.enabled && design.coverLogo.replacementDataUrl) || metadata?.media.coverLogoDataUrl || '';
  const headerLogoSrc =
    (design.enabled && design.headerLogo.replacementDataUrl) || metadata?.media.headerLogoDataUrl || '';
  const headerStarsSrc =
    (design.enabled && design.headerStars.replacementDataUrl) || metadata?.media.headerStarsDataUrl || '';

  const secHeadingStyle: React.CSSProperties = {
    color: headingColor,
    fontFamily: headingFont,
    fontSize: `${(design.enabled && design.headingSizePt) || 16}pt`,
    fontWeight: 700,
    textDecoration: 'underline',
    textAlign: (design.enabled && design.headingAlign) || 'left',
    margin: '0 0 10px',
    breakAfter: 'avoid',
  };

  const boxStyle: React.CSSProperties = {
    border: '1px solid #111111',
    padding: '7px 9px',
    minHeight: `${(design.boxMinHeightIn ?? 0.75) * 96}px`,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: '10.5pt',
    marginBottom: 12,
  };

  const tblStyle: React.CSSProperties = {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '10pt',
    marginBottom: 12,
  };

  const thStyle: React.CSSProperties = {
    background: tableHeaderColor,
    color: '#ffffff',
    padding: '5px 8px',
    border: '1px solid #333333',
    textAlign: 'left',
  };

  const tdStyle: React.CSSProperties = {
    padding: '5px 8px',
    border: '1px solid #777777',
    verticalAlign: 'top',
    wordBreak: 'break-word',
  };

  const fmtMoney = (n: number) =>
    `${report.currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const renderHeader = () => (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 16,
      }}
    >
      <div
        style={{
          background: bannerColor,
          color: '#ffffff',
          padding: '8px 24px 8px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 380,
          fontWeight: 800,
          fontSize: 20,
        }}
      >
        {(!design.enabled || design.headerStars.visible) && headerStarsSrc && (
          <img
            src={headerStarsSrc}
            alt=""
            style={{ height: 26 * (design.enabled ? design.headerStars.scale : 1) }}
          />
        )}
        <span>{bannerTitle}</span>
      </div>
      {(!design.enabled || design.headerLogo.visible) && headerLogoSrc && (
        <img
          src={headerLogoSrc}
          alt=""
          style={{ height: 42 * (design.enabled ? design.headerLogo.scale : 1), objectFit: 'contain' }}
        />
      )}
    </div>
  );

  const renderFloating = (pageKey: Exclude<DesignPageKey, 'header'>) => {
    const boxes = (design.enabled ? design.addedTextBoxes : []).filter((b) => b.page === pageKey);
    const imgs = (design.enabled ? design.addedImages : []).filter((i) => i.page === pageKey);
    if (boxes.length === 0 && imgs.length === 0) return null;
    return (
      <div
        style={{
          position: 'absolute',
          top: `${marginTopIn}in`,
          left: `${marginLeftIn}in`,
          right: `${marginRightIn}in`,
          bottom: `${marginBottomIn}in`,
          pointerEvents: 'none',
        }}
      >
        {boxes.map((tb) => (
          <div
            key={tb.id}
            style={{
              position: 'absolute',
              left: `${tb.xIn}in`,
              top: `${tb.yIn}in`,
              width: `${tb.widthIn}in`,
              height: `${tb.heightIn}in`,
              fontFamily: tb.fontFamily || bodyFont,
              fontSize: `${tb.fontSizePt}pt`,
              fontWeight: tb.bold ? 700 : 400,
              fontStyle: tb.italic ? 'italic' : 'normal',
              textDecoration: tb.underline ? 'underline' : 'none',
              textAlign: tb.align || 'left',
              color: tb.colorHex,
              background: tb.fillColorHex && tb.fillColorHex !== 'transparent' ? tb.fillColorHex : 'transparent',
              border:
                (tb.borderWidthPt ?? 0.75) > 0 && tb.borderColorHex !== 'transparent'
                  ? `${tb.borderWidthPt ?? 0.75}pt solid ${tb.borderColorHex}`
                  : 'none',
              padding: '3px 6px',
              whiteSpace: 'pre-wrap',
            }}
          >
            {tb.text}
          </div>
        ))}
        {imgs.map((im) => (
          <img
            key={im.id}
            src={im.dataUrl}
            alt=""
            style={{
              position: 'absolute',
              left: `${im.xIn}in`,
              top: `${im.yIn}in`,
              width: `${im.widthIn}in`,
              height: `${im.heightIn}in`,
              objectFit: 'fill',
            }}
          />
        ))}
      </div>
    );
  };

  const renderCustomBlocks = (pageKey: Exclude<DesignPageKey, 'header'>) => {
    const blocks = (design.enabled ? design.customBlocks ?? [] : []).filter((b) => b.page === pageKey);
    return blocks.map((b) => (
      <p
        key={b.id}
        style={{
          fontFamily: b.fontFamily || bodyFont,
          fontSize: `${b.fontSizePt}pt`,
          fontWeight: b.bold ? 700 : 400,
          fontStyle: b.italic ? 'italic' : 'normal',
          textDecoration: b.underline ? 'underline' : 'none',
          textAlign: b.align || 'left',
          color: b.colorHex,
          whiteSpace: 'pre-wrap',
          margin: '6px 0',
        }}
      >
        {b.text}
      </p>
    ));
  };

  const selectedSdgs = (metadata?.sdgs ?? []).map((sdg) => ({
    ...sdg,
    chosen: report.sdgSelections[sdg.number] || '',
  }));

  const pageShellStyle: React.CSSProperties = {
    width: '8.5in',
    minHeight: '11in',
    padding: `${marginTopIn}in ${marginRightIn}in ${marginBottomIn}in ${marginLeftIn}in`,
    position: 'relative',
    background: '#ffffff',
    color: '#111111',
    fontFamily: `'${bodyFont}', 'Noto Sans Sinhala', 'Noto Sans Tamil', sans-serif`,
    boxSizing: 'border-box',
  };

  return (
    <div id="print-sheet-root" aria-hidden="true">
      {/* COVER PAGE */}
      <div
        className="print-page"
        style={{
          ...pageShellStyle,
          height: '11in',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 34,
          breakAfter: 'page',
        }}
      >
        {showBorder && (
          <div style={{ position: 'absolute', inset: '0.35in', border: `1px solid ${borderColor}` }} />
        )}
        {(!design.enabled || design.coverLogo.visible) && coverLogoSrc && (
          <img
            src={coverLogoSrc}
            alt="Club Logo"
            style={{ maxWidth: `${3.9 * (design.enabled ? design.coverLogo.scale : 1)}in` }}
          />
        )}
        <div
          style={{
            fontSize: `${(design.enabled && design.coverTitleSizePt) || 54}pt`,
            fontWeight: 500,
            color: (design.enabled && design.coverTitleColor) || '#000000',
            fontFamily: (design.enabled && design.coverTitleFont) || bodyFont,
          }}
        >
          {design.enabled && design.coverTitleText !== undefined ? design.coverTitleText : 'Project Report'}
        </div>
        {(!design.enabled || design.coverDividerVisible !== false) && (
          <div
            style={{
              width: '82%',
              height: 2,
              background: (design.enabled && design.coverDividerColor) || '#5B9BD5',
            }}
          />
        )}
        <div style={{ fontSize: '30pt', fontWeight: 500, maxWidth: '88%', wordBreak: 'break-word' }}>
          “{report.projectName.trim() || 'PROJECT NAME'}”
        </div>
        {renderCustomBlocks('cover')}
        {renderFloating('cover')}
      </div>

      {/* BODY CONTENT WITH USER PAGE BREAKS */}
      <div className="print-body-flow" style={pageShellStyle}>
        {renderHeader()}

        {/* SECTION 01 */}
        <section style={{ position: 'relative' }}>
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec01']) || 'Section 01: Initial'}
          </h2>
          <table style={tblStyle}>
            <tbody>
              {[
                ['Project Name', report.projectName],
                ['Project Type', report.projectType],
                ['Clubs', report.clubs],
                ['Project Date', report.projectDate],
                ['Project Initiated Date', report.projectInitiatedDate],
                ['Venue', report.venue],
                ['Avenue', report.avenue],
                ['Secondary Avenue', report.secondaryAvenue],
              ].map(([k, v], i) => (
                <tr key={k} style={{ background: i % 2 === 0 ? '#ffffff' : '#f3f4f6' }}>
                  <td style={{ ...tdStyle, width: '36%', fontWeight: 700 }}>{k}</td>
                  <td style={tdStyle}>{v || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {renderCustomBlocks('sec01')}
          {renderFloating('sec01')}
        </section>

        {/* SECTION 02 */}
        <section style={{ breakBefore: pageBreaks.sec02 ? 'page' : 'auto', marginTop: pageBreaks.sec02 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec02 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec02']) || 'Section 02: Description'}
          </h2>
          {renderCustomBlocks('sec02')}
          <div style={{ fontWeight: 700, marginBottom: 3 }}>Project Description</div>
          <RichTextView value={report.projectDescription} style={boxStyle} />
          <div style={{ fontWeight: 700, marginBottom: 3 }}>1. Focus Area 1</div>
          <RichTextView value={report.focusArea1} style={boxStyle} />
          {hasRichContent(report.focusArea2) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>2. Focus Area 2</div>
              <RichTextView value={report.focusArea2} style={boxStyle} />
            </>
          )}
          {hasRichContent(report.focusArea3) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>3. Focus Area 3</div>
              <RichTextView value={report.focusArea3} style={boxStyle} />
            </>
          )}
          <div style={{ fontWeight: 700, marginBottom: 3 }}>Overall Goals and Takeaways</div>
          <RichTextView value={report.overallGoalsAndTakeaways} style={boxStyle} />

          <div style={{ fontWeight: 700, marginBottom: 3 }}>Objective 1</div>
          <RichTextView value={report.objective1} style={boxStyle} />
          {hasRichContent(report.objective2) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>Objective 2</div>
              <RichTextView value={report.objective2} style={boxStyle} />
            </>
          )}
          {hasRichContent(report.objective3) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>Objective 3</div>
              <RichTextView value={report.objective3} style={boxStyle} />
            </>
          )}

          <div style={{ fontWeight: 700, marginBottom: 3 }}>How Objective 1 was met</div>
          <RichTextView value={report.howObjective1Met} style={boxStyle} />
          {hasRichContent(report.howObjective2Met) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>How Objective 2 was met</div>
              <RichTextView value={report.howObjective2Met} style={boxStyle} />
            </>
          )}
          {hasRichContent(report.howObjective3Met) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>How Objective 3 was met</div>
              <RichTextView value={report.howObjective3Met} style={boxStyle} />
            </>
          )}

          <div style={{ breakBefore: pageBreaks.sdgs ? 'page' : 'auto', marginTop: 10 }}>
            <div style={{ fontWeight: 700, fontSize: '12pt', marginBottom: 6 }}>Sustainable Development Goals</div>
            <table style={tblStyle}>
              <thead>
                <tr>
                  <th style={{ ...thStyle, width: 70 }}>SDG</th>
                  <th style={{ ...thStyle, width: 200 }}>Main Goal</th>
                  <th style={thStyle}>Sub-Goal</th>
                </tr>
              </thead>
              <tbody>
                {selectedSdgs.map((s) => (
                  <tr key={s.number}>
                    <td style={tdStyle}>{s.label}</td>
                    <td style={tdStyle}>{s.mainGoal}</td>
                    <td style={tdStyle}>{s.chosen || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ breakBefore: pageBreaks.rotary ? 'page' : 'auto', marginTop: 10 }}>
            <div style={{ fontWeight: 700, fontSize: '12pt', marginBottom: 6 }}>Rotary Focus Areas</div>
            <table style={{ ...tblStyle, width: '70%' }}>
              <thead>
                <tr>
                  <th style={{ ...thStyle, width: 70 }}>No.</th>
                  <th style={thStyle}>Rotary Focus Area</th>
                </tr>
              </thead>
              <tbody>
                {report.rotaryFocusAreas.map((fa, idx) => (
                  <tr key={idx}>
                    <td style={tdStyle}>{idx + 1}</td>
                    <td style={tdStyle}>{fa || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {hasRichContent(report.otherGoals) && (
            <>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>Other Goals</div>
              <RichTextView value={report.otherGoals} style={boxStyle} />
            </>
          )}
          {renderFloating('sec02')}
        </section>

        {/* SECTION 03 */}
        <section style={{ breakBefore: pageBreaks.sec03 ? 'page' : 'auto', marginTop: pageBreaks.sec03 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec03 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec03']) || 'Section 03: Committee & Attendance'}
          </h2>
          {renderCustomBlocks('sec03')}
          <table style={tblStyle}>
            <tbody>
              {[0, 1, 2].map((i) => (
                <tr key={i}>
                  <td style={{ ...tdStyle, width: '32%', fontWeight: 700 }}>Project Chair 0{i + 1}</td>
                  <td style={tdStyle}>{report.chairs[i] || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ fontWeight: 700, marginBottom: 6 }}>Project Committee</div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Name</th>
                <th style={thStyle}>Job Role</th>
                <th style={{ ...thStyle, width: 110, textAlign: 'right' }}>Volunteer Hours</th>
              </tr>
            </thead>
            <tbody>
              {report.committee
                .filter((m) => m.name.trim() || m.role.trim() || m.volunteerHours.trim())
                .map((m) => (
                  <tr key={m.id}>
                    <td style={tdStyle}>{m.name}</td>
                    <td style={tdStyle}>{m.role}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{m.volunteerHours}</td>
                  </tr>
                ))}
              <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                <td style={tdStyle}>Total Volunteer Hours</td>
                <td style={tdStyle} />
                <td style={{ ...tdStyle, textAlign: 'right' }}>{totals.totalVolunteerHours}</td>
              </tr>
            </tbody>
          </table>

          <div style={{ breakBefore: pageBreaks.attendance ? 'page' : 'auto', marginTop: 10 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              Project Attendance (Total: {totals.totalParticipants})
            </div>
            <table style={tblStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>Club / Group</th>
                  <th style={{ ...thStyle, width: 130, textAlign: 'right' }}>No. of Attendance</th>
                </tr>
              </thead>
              <tbody>
                {report.rotaractAttendance
                  .filter((r) => r.clubName.trim() || r.count.trim())
                  .map((r) => (
                    <tr key={r.id}>
                      <td style={tdStyle}>{r.clubName}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{r.count}</td>
                    </tr>
                  ))}
                <tr>
                  <td style={tdStyle}>District Steering Committee Attendance</td>
                  <td style={{ ...tdStyle, textAlign: 'right' }}>{report.dscAttendance || '0'}</td>
                </tr>
                {report.otherAttendance
                  .filter((o) => o.clubName.trim() || o.count.trim())
                  .map((o) => (
                    <tr key={o.id}>
                      <td style={tdStyle}>{o.clubName}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{o.count}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {renderFloating('sec03')}
        </section>

        {/* SECTION 04 */}
        <section style={{ breakBefore: pageBreaks.sec04 ? 'page' : 'auto', marginTop: pageBreaks.sec04 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec04 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec04']) || 'Section 04: Finance'}
          </h2>
          {renderCustomBlocks('sec04')}
          <div style={{ fontWeight: 700, marginBottom: 5 }}>Incomes</div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>What?</th>
                <th style={{ ...thStyle, width: 130 }}>Received Date</th>
                <th style={{ ...thStyle, width: 140, textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {report.incomes
                .filter((i) => i.what.trim() || i.amount.trim())
                .map((inc) => (
                  <tr key={inc.id}>
                    <td style={tdStyle}>{inc.what}</td>
                    <td style={tdStyle}>{inc.date}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{inc.amount}</td>
                  </tr>
                ))}
              <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                <td style={tdStyle}>Total Income</td>
                <td style={tdStyle} />
                <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtMoney(totals.totalIncome)}</td>
              </tr>
            </tbody>
          </table>

          <div style={{ fontWeight: 700, marginBottom: 5 }}>Expenses</div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>What?</th>
                <th style={{ ...thStyle, width: 130 }}>Paid Date</th>
                <th style={{ ...thStyle, width: 140, textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {report.expenses
                .filter((e) => e.what.trim() || e.amount.trim())
                .map((exp) => (
                  <tr key={exp.id}>
                    <td style={tdStyle}>{exp.what}</td>
                    <td style={tdStyle}>{exp.date}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{exp.amount}</td>
                  </tr>
                ))}
              <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                <td style={tdStyle}>Total Expenses</td>
                <td style={tdStyle} />
                <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtMoney(totals.totalExpense)}</td>
              </tr>
            </tbody>
          </table>
          {renderFloating('sec04')}
        </section>

        {/* SECTION 05 */}
        <section style={{ breakBefore: pageBreaks.sec05 ? 'page' : 'auto', marginTop: pageBreaks.sec05 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec05 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec05']) || 'Section 05: Planning'}
          </h2>
          {renderCustomBlocks('sec05')}
          <div style={{ fontWeight: 700, marginBottom: 3 }}>Project Planning</div>
          <RichTextView value={report.projectPlanning} style={boxStyle} />

          <div style={{ breakBefore: pageBreaks.prPlan ? 'page' : 'auto', marginTop: 10 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>PR Content Timeline</div>
            <ol style={{ margin: '0 0 12px 20px', padding: 0, fontSize: '10.5pt' }}>
              {report.prPlanTimeline.filter((t) => t.trim()).map((t, i) => (
                <li key={i} style={{ marginBottom: 3 }}>{t}</li>
              ))}
            </ol>
            <div style={{ fontWeight: 700, marginBottom: 5 }}>Public Relations Links</div>
            <table style={tblStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>URL</th>
                  <th style={{ ...thStyle, width: 130 }}>Phase</th>
                  <th style={{ ...thStyle, width: 70 }}>Paid</th>
                </tr>
              </thead>
              <tbody>
                {report.prLinks
                  .filter((l) => l.url.trim() || l.phase || l.paid)
                  .map((l) => (
                    <tr key={l.id}>
                      <td style={tdStyle}>{l.url}</td>
                      <td style={tdStyle}>{l.phase || '—'}</td>
                      <td style={tdStyle}>{l.paid || '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {renderFloating('sec05')}
        </section>

        {/* SECTION 06 */}
        <section style={{ breakBefore: pageBreaks.sec06 ? 'page' : 'auto', marginTop: pageBreaks.sec06 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec06 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec06']) || 'Section 06: Stakeholders'}
          </h2>
          {renderCustomBlocks('sec06')}
          <table style={{ ...tblStyle, width: '65%' }}>
            <thead><tr><th style={thStyle}>Beneficiaries</th></tr></thead>
            <tbody>
              {report.beneficiaries.filter((b) => b.trim()).map((b, i) => (
                <tr key={i}><td style={tdStyle}>{b}</td></tr>
              ))}
            </tbody>
          </table>
          <table style={{ ...tblStyle, width: '65%' }}>
            <thead><tr><th style={thStyle}>Partners</th></tr></thead>
            <tbody>
              {report.partners.filter((p) => p.trim()).map((p, i) => (
                <tr key={i}><td style={tdStyle}>{p}</td></tr>
              ))}
            </tbody>
          </table>
          {renderFloating('sec06')}
        </section>

        {/* SECTION 07 */}
        <section style={{ breakBefore: pageBreaks.sec07 ? 'page' : 'auto', marginTop: pageBreaks.sec07 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec07 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec07']) || 'Section 07: Outcomes & Scope'}
          </h2>
          {renderCustomBlocks('sec07')}
          <div style={{ fontWeight: 700, marginBottom: 3 }}>Project Outcomes: Short term</div>
          <RichTextView value={report.shortTermOutcomes} style={boxStyle} />
          <div style={{ fontWeight: 700, marginBottom: 3 }}>Project Outcomes: Long term</div>
          <RichTextView value={report.longTermOutcomes} style={boxStyle} />
          <div style={{ fontWeight: 700, marginBottom: 3 }}>Scope for Improvement</div>
          <RichTextView value={report.scopeForImprovement} style={boxStyle} />
          {renderFloating('sec07')}
        </section>

        {/* SECTION 08: ALL PHOTOGRAPHS */}
        <section style={{ breakBefore: pageBreaks.sec08 ? 'page' : 'auto', marginTop: pageBreaks.sec08 ? 0 : 18, position: 'relative' }}>
          {pageBreaks.sec08 && renderHeader()}
          <h2 style={secHeadingStyle}>
            {(design.enabled && design.headingOverrides['sec08']) || 'Section 08: Photographs'}
          </h2>
          {renderCustomBlocks('sec08')}
          {report.photos.length === 0 ? (
            <p style={{ fontSize: '10pt', color: '#6b7280', fontStyle: 'italic' }}>No photographs attached.</p>
          ) : report.photoLayoutMode === 'free' ? (
            (() => {
              const byPage = new Map<number, typeof report.photos>();
              report.photos.forEach((ph, idx) => {
                const pi = ph.freeLayout?.pageIndex ?? Math.floor(idx / 2);
                if (!byPage.has(pi)) byPage.set(pi, []);
                byPage.get(pi)!.push(ph);
              });
              return Array.from(byPage.entries())
                .sort((a, b) => a[0] - b[0])
                .map(([pIdx, items], idx) => (
                  <div
                    key={pIdx}
                    style={{
                      position: 'relative',
                      width: '6.5in',
                      height: '8.6in',
                      breakBefore: idx > 0 ? 'page' : 'auto',
                    }}
                  >
                    {items.map((ph) => {
                      const fl = ph.freeLayout ?? { pageIndex: pIdx, xIn: 0.25, yIn: 0.25, widthIn: 3, heightIn: 2.25, zIndex: 1 };
                      return (
                        <img
                          key={ph.id}
                          src={ph.dataUrl}
                          alt={ph.caption || ph.fileName}
                          style={{
                            position: 'absolute',
                            left: `${fl.xIn}in`,
                            top: `${fl.yIn}in`,
                            width: `${fl.widthIn}in`,
                            height: `${fl.heightIn}in`,
                            objectFit: 'fill',
                          }}
                        />
                      );
                    })}
                  </div>
                ));
            })()
          ) : (
            (['pre', 'during', 'post'] as PhotoGroup[]).map((grp) => {
              const items = report.photos.filter((p) => p.group === grp);
              if (items.length === 0) return null;
              const cols = report.photoPreset >= 4 ? 2 : 1;
              const maxH =
                report.photoPreset === 1 ? '6.2in' : report.photoPreset === 2 ? '3.3in' : report.photoPreset === 4 ? '2.8in' : '2.0in';
              return (
                <div key={grp} style={{ marginBottom: 14 }}>
                  <h3 style={{ fontSize: '11.5pt', color: '#1B365D', margin: '8px 0', breakAfter: 'avoid' }}>
                    {PHOTO_GROUP_LABELS[grp]}
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 12 }}>
                    {items.map((ph) => (
                      <div key={ph.id} style={{ textAlign: 'center', breakInside: 'avoid' }}>
                        <img
                          src={ph.dataUrl}
                          alt={ph.caption || ph.fileName}
                          style={{ maxWidth: '100%', maxHeight: maxH, objectFit: 'contain' }}
                        />
                        {ph.caption && (
                          <div style={{ fontSize: '9pt', fontStyle: 'italic', marginTop: 3 }}>{ph.caption}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
          {renderFloating('sec08')}
        </section>

        {/* ANNUAL REPORT SUMMARY */}
        <section style={{ breakBefore: pageBreaks.summary ? 'page' : 'auto', marginTop: pageBreaks.summary ? 0 : 18, position: 'relative' }}>
          {pageBreaks.summary && renderHeader()}
          <h2 style={{ textAlign: 'center', fontSize: '16pt', fontWeight: 700, textDecoration: 'underline', marginBottom: 14 }}>
            {(design.enabled && design.headingOverrides['summary']) || 'ANNUAL REPORT SUMMARY'}
          </h2>
          {renderCustomBlocks('summary')}
          {!stripHints && report.annualSummary.keepInstructions && (
            <div style={{ marginBottom: 14, fontSize: '10.5pt' }}>
              <div style={{ fontWeight: 700 }}>WHAT NEEDS TO BE INCLUDED:</div>
              <ul style={{ margin: '4px 0 0 20px' }}>
                <li>The project chairs.</li>
                <li>The total number of participants.</li>
                <li>The total number of volunteer hours.</li>
                <li>The sustainable development goals met.</li>
                <li>Overall description of the project (small paragraph)</li>
              </ul>
            </div>
          )}
          <div style={{ fontSize: '11pt', lineHeight: 1.7 }}>
            <div>
              <strong>Project Chairs:</strong>{' '}
              {report.annualSummary.chairsOverride ?? (report.chairs.filter(Boolean).join(', ') || '—')}
            </div>
            <div>
              <strong>Total Participants:</strong>{' '}
              {report.annualSummary.totalParticipantsOverride ?? totals.totalParticipants}
            </div>
            <div>
              <strong>Total Volunteer Hours:</strong>{' '}
              {report.annualSummary.totalVolunteerHoursOverride ?? totals.totalVolunteerHours}
            </div>
            <div>
              <strong>Sustainable Development Goals Met:</strong>{' '}
              {report.annualSummary.sdgsMetOverride ?? (totals.sdgsMetSummary || 'None selected')}
            </div>
            <div style={{ marginTop: 10 }}>
              <strong>Overall Description:</strong>
              <RichTextView
                value={
                  hasRichContent(report.annualSummary.shortDescription)
                    ? report.annualSummary.shortDescription
                    : richTextToPlainText(report.projectDescription).slice(0, 400)
                }
                emptyFallback="—"
                style={{ marginTop: 4 }}
              />
            </div>
          </div>
          {renderFloating('summary')}
        </section>
      </div>
    </div>
  );
};

export const PrintSheet = React.memo(PrintSheetInner);

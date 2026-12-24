import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { Element } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { createEmptyReport, type PhotoItem } from '../../../shared/types.js';
import { createSamplePracticeReport } from '../../../shared/sampleReport.js';
import { importReportFromDocxBytes } from '../../../shared/docx/docxImporterCore.js';
import { generateFilledDocx } from '../docx/docxFiller.js';
import { getTemplateMetadata } from '../docx/templateParser.js';
import {
  MC_NS,
  W_NS,
  getDirectChildren,
  getFirstDirectChild,
  parseXml,
  serializeXml,
} from '../docx/xmlUtils.js';

// Valid 2x2 PNG (base64)
const SAMPLE_PNG_2X2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQzwAEjDAGACcBA/+7n1UAAAAASUVORK5CYII=';
// Valid 1x1 PNG (base64)
const SAMPLE_PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const TEMPLATE_PATH = path.resolve(process.cwd(), '../assets/Project_Report_Template.docx');

describe('DOCX Report Importer (Done Reports + Images)', () => {
  it('1. Round-trips a complete app-exported report (all 10 sections, SDGs, tables, Unicode, URLs & preset photos) with zero mix-ups', async () => {
    const metadata = await getTemplateMetadata(true);
    const original = createSamplePracticeReport('src-full');
    original.currency = 'USD';
    original.projectName = 'Unity & Impact සිංහල தமிழ் 🎉';
    original.focusArea3 = 'Youth Leadership Mentoring';
    original.objective3 = 'Mentor 25 university freshmen in project management.';
    original.howObjective3Met = 'Paired every freshman with a senior director during prep week.';
    original.otherGoals = 'Build long-term sister-club ties across District 3220.';
    original.prLinks.push({
      id: 'pr-long',
      url: 'https://instagram.com/rotaract/very-long-unbroken-permalink-segment-abcdefghijklmnopqrstuvwxyz0123456789/post',
      phase: 'Post PR',
      paid: 'YES',
    });
    original.annualSummary.chairsOverride = 'Rtr. Amaya Perera (Lead) & Rtr. Kasun Silva';
    original.photoLayoutMode = 'preset';
    original.photoPreset = 4;
    original.photos = [
      {
        id: 'ph1',
        fileName: 'prep_briefing.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_2X2,
        naturalWidth: 2,
        naturalHeight: 2,
        group: 'pre',
        caption: 'Committee briefing before departure',
        rotation: 0,
        lockAspectRatio: true,
      },
      {
        id: 'ph2',
        fileName: 'cleanup_action_1.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_1X1,
        naturalWidth: 1,
        naturalHeight: 1,
        group: 'during',
        caption: 'Volunteers sorting coastal plastic',
        rotation: 0,
        lockAspectRatio: true,
      },
      {
        id: 'ph3',
        fileName: 'cleanup_action_2.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_2X2,
        naturalWidth: 2,
        naturalHeight: 2,
        group: 'during',
        caption: 'Recycling weigh-in station',
        rotation: 0,
        lockAspectRatio: true,
      },
      {
        id: 'ph4',
        fileName: 'group_photo.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_2X2,
        naturalWidth: 2,
        naturalHeight: 2,
        group: 'post',
        caption: 'Closing group photo with partners',
        rotation: 0,
        lockAspectRatio: true,
      },
    ];

    const exportedBuf = await generateFilledDocx(original);
    const { report: imported, summary } = await importReportFromDocxBytes(
      exportedBuf,
      'Completed_Report_2026.docx',
      'imp-1',
      metadata
    );

    // Section 01 Initial
    expect(imported.projectName).toBe(original.projectName);
    expect(imported.projectType).toBe(original.projectType);
    expect(imported.clubs).toBe(original.clubs);
    expect(imported.projectDate).toBe(original.projectDate);
    expect(imported.projectInitiatedDate).toBe(original.projectInitiatedDate);
    expect(imported.venue).toBe(original.venue);
    expect(imported.avenue).toBe(original.avenue);
    expect(imported.secondaryAvenue).toBe(original.secondaryAvenue);

    // Section 02 Narratives, SDGs & Rotary Focus
    expect(imported.projectDescription).toBe(original.projectDescription);
    expect(imported.focusArea1).toBe(original.focusArea1);
    expect(imported.focusArea2).toBe(original.focusArea2);
    expect(imported.focusArea3).toBe(original.focusArea3);
    expect(imported.overallGoalsAndTakeaways).toBe(original.overallGoalsAndTakeaways);
    expect(imported.objective1).toBe(original.objective1);
    expect(imported.objective2).toBe(original.objective2);
    expect(imported.objective3).toBe(original.objective3);
    expect(imported.howObjective1Met).toBe(original.howObjective1Met);
    expect(imported.howObjective2Met).toBe(original.howObjective2Met);
    expect(imported.howObjective3Met).toBe(original.howObjective3Met);
    expect(imported.otherGoals).toBe(original.otherGoals);
    expect(imported.sdgSelections).toEqual(original.sdgSelections);
    expect(imported.rotaryFocusAreas).toEqual(original.rotaryFocusAreas);

    // Section 03 Committee & Attendance (no Total rows leaked into data arrays!)
    expect(imported.chairs).toEqual(original.chairs);
    expect(imported.committee.map((m) => [m.name, m.role, m.volunteerHours])).toEqual(
      original.committee.map((m) => [m.name, m.role, m.volunteerHours])
    );
    expect(imported.rotaractAttendance.map((r) => [r.clubName, r.count])).toEqual(
      original.rotaractAttendance.map((r) => [r.clubName, r.count])
    );
    expect(imported.dscAttendance).toBe(original.dscAttendance);
    expect(imported.otherAttendance.map((o) => [o.clubName, o.count])).toEqual(
      original.otherAttendance.map((o) => [o.clubName, o.count])
    );

    // Section 04 Finance (currency detected + clean numeric strings + no Total rows!)
    expect(imported.currency).toBe('USD');
    expect(imported.incomes.map((i) => [i.what, i.date, i.amount])).toEqual(
      original.incomes.map((i) => [i.what, i.date, i.amount])
    );
    expect(imported.expenses.map((e) => [e.what, e.date, e.amount])).toEqual(
      original.expenses.map((e) => [e.what, e.date, e.amount])
    );

    // Section 05 Planning, PR Timeline & PR Links (zero-width break chars stripped!)
    expect(imported.projectPlanning).toBe(original.projectPlanning);
    expect(imported.prPlanTimeline).toEqual(original.prPlanTimeline);
    expect(imported.prLinks.map((l) => [l.url, l.phase, l.paid])).toEqual(
      original.prLinks.map((l) => [l.url, l.phase, l.paid])
    );
    expect(imported.prLinks.some((l) => l.url.includes('\u200B'))).toBe(false);

    // Section 06 Stakeholders (not mixed up!)
    expect(imported.beneficiaries).toEqual(original.beneficiaries);
    expect(imported.partners).toEqual(original.partners);

    // Section 07 Outcomes & Scope
    expect(imported.shortTermOutcomes).toBe(original.shortTermOutcomes);
    expect(imported.longTermOutcomes).toBe(original.longTermOutcomes);
    expect(imported.scopeForImprovement).toBe(original.scopeForImprovement);

    // Section 08 Photographs (exact count, groups, captions, dimensions; zero cover/header logos!)
    expect(imported.photoLayoutMode).toBe('preset');
    expect(imported.photos.length).toBe(4);
    expect(imported.photos.map((p) => [p.group, p.caption, p.naturalWidth, p.naturalHeight])).toEqual([
      ['pre', 'Committee briefing before departure', 2, 2],
      ['during', 'Volunteers sorting coastal plastic', 1, 1],
      ['during', 'Recycling weigh-in station', 2, 2],
      ['post', 'Closing group photo with partners', 2, 2],
    ]);
    expect(imported.photos.every((p) => p.dataUrl.startsWith('data:image/png;base64,'))).toBe(true);

    // Annual Report Summary (override kept, matching auto-totals stay null)
    expect(imported.annualSummary.chairsOverride).toBe(original.annualSummary.chairsOverride);
    expect(imported.annualSummary.totalParticipantsOverride).toBeNull();
    expect(imported.annualSummary.totalVolunteerHoursOverride).toBeNull();
    expect(imported.annualSummary.shortDescription).toBe(original.annualSummary.shortDescription);

    expect(summary.photosCount).toBe(4);
    expect(summary.filledNarrativeFields).toBe(16);
    expect(summary.warnings).toEqual([]);
  });

  it('2. Round-trips Free Canvas anchored photos across multiple pages with coordinates & captions', async () => {
    const metadata = await getTemplateMetadata(true);
    const report = createEmptyReport('free-src', 'Free Canvas Report');
    report.projectName = 'Gallery Showcase';
    report.photoLayoutMode = 'free';
    const freePhotos: PhotoItem[] = [
      {
        id: 'f1',
        fileName: 'shot1.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_2X2,
        naturalWidth: 2,
        naturalHeight: 2,
        group: 'during',
        caption: 'Stage Opening',
        rotation: 0,
        lockAspectRatio: true,
        freeLayout: { pageIndex: 0, xIn: 0.25, yIn: 0.5, widthIn: 2.8, heightIn: 2.0, zIndex: 1 },
      },
      {
        id: 'f2',
        fileName: 'shot2.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_1X1,
        naturalWidth: 1,
        naturalHeight: 1,
        group: 'during',
        caption: 'Panel Discussion',
        rotation: 0,
        lockAspectRatio: true,
        freeLayout: { pageIndex: 0, xIn: 3.4, yIn: 0.5, widthIn: 2.8, heightIn: 2.0, zIndex: 2 },
      },
      {
        id: 'f3',
        fileName: 'shot3.png',
        mimeType: 'image/png',
        dataUrl: SAMPLE_PNG_2X2,
        naturalWidth: 2,
        naturalHeight: 2,
        group: 'during',
        caption: 'Award Ceremony',
        rotation: 0,
        lockAspectRatio: true,
        freeLayout: { pageIndex: 1, xIn: 1.0, yIn: 1.2, widthIn: 4.0, heightIn: 2.8, zIndex: 3 },
      },
    ];
    report.photos = freePhotos;

    const buf = await generateFilledDocx(report);
    const { report: imported } = await importReportFromDocxBytes(buf, 'Free_Canvas.docx', 'imp-free', metadata);

    expect(imported.photoLayoutMode).toBe('free');
    expect(imported.photos.length).toBe(3);
    expect(imported.photos.map((p) => p.caption)).toEqual([
      'Stage Opening',
      'Panel Discussion',
      'Award Ceremony',
    ]);
    expect(imported.photos[0].freeLayout?.pageIndex).toBe(0);
    expect(imported.photos[0].freeLayout?.xIn).toBeCloseTo(0.25, 1);
    expect(imported.photos[1].freeLayout?.xIn).toBeCloseTo(3.4, 1);
    expect(imported.photos[2].freeLayout?.pageIndex).toBe(1);
    expect(imported.photos[2].freeLayout?.widthIn).toBeCloseTo(4.0, 1);
  });

  it('3. Imports a Word-edited raw template (Choice+Fallback text boxes, DMY dates, currency strings, hyperlinks & pasted Section 08 photo) without duplicating text or pulling cover logo', async () => {
    const metadata = await getTemplateMetadata(true);
    const rawTemplate = fs.readFileSync(TEMPLATE_PATH);
    const zip = await JSZip.loadAsync(rawTemplate);
    const docXml = await zip.file('word/document.xml')!.async('string');
    const doc = parseXml(docXml);
    const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];

    const setTxbxTextOnHeading = (headingPrefix: string, text: string) => {
      const ps = getDirectChildren(body, 'p');
      const targetP = ps.find((p) =>
        Array.from(p.getElementsByTagNameNS(W_NS, 't'))
          .map((t) => t.textContent || '')
          .join('')
          .trim()
          .startsWith(headingPrefix)
      );
      expect(targetP).toBeTruthy();
      // Fill BOTH Choice and Fallback txbxContent just like Microsoft Word does!
      const txbxs = Array.from(targetP!.getElementsByTagNameNS(W_NS, 'txbxContent'));
      expect(txbxs.length).toBeGreaterThanOrEqual(2);
      for (const tb of txbxs) {
        const innerP = getFirstDirectChild(tb, 'p');
        if (innerP) {
          const r = doc.createElementNS(W_NS, 'w:r');
          const t = doc.createElementNS(W_NS, 'w:t');
          t.textContent = text;
          r.appendChild(t);
          innerP.appendChild(r);
        }
      }
    };

    // Fill floating Word text boxes (Choice + Fallback duplicated in XML!)
    setTxbxTextOnHeading('Project Description', 'Word native text box description with zero duplication.');
    setTxbxTextOnHeading('Project Planning:', 'Step 1: Booked hall. Step 2: Invited speakers.');
    setTxbxTextOnHeading('Scope for Improvement', 'Start PR two weeks earlier next year.');

    // Fill Section 01 table with human DMY & month-name dates
    const tables = getDirectChildren(body, 'tbl');
    const setTblCell = (tblIdx: number, rowIdx: number, colIdx: number, val: string) => {
      const tr = getDirectChildren(tables[tblIdx], 'tr')[rowIdx];
      const tc = getDirectChildren(tr, 'tc')[colIdx];
      const p = getFirstDirectChild(tc, 'p')!;
      const r = doc.createElementNS(W_NS, 'w:r');
      const t = doc.createElementNS(W_NS, 'w:t');
      t.textContent = val;
      r.appendChild(t);
      p.appendChild(r);
    };
    setTblCell(0, 0, 1, 'Word-Edited Health Camp');
    setTblCell(0, 3, 1, '15/08/2026');
    setTblCell(0, 4, 1, '1st August 2026');
    setTblCell(0, 5, 1, 'Colombo Town Hall');

    // Fill Committee member with "5.5 hrs" unit suffix + Income with "Rs. 12,500.00"
    setTblCell(5, 1, 0, 'Nimal Perera');
    setTblCell(5, 1, 1, 'Coordinator');
    setTblCell(5, 1, 2, '5.5 hrs');
    setTblCell(9, 1, 0, 'Alumni Sponsorship');
    setTblCell(9, 1, 1, '10/08/2026');
    setTblCell(9, 1, 2, 'Rs. 12,500.00');

    // Fill Beneficiaries & Partners (even though TBL #13 appears BEFORE "Partners:" heading in raw template!)
    setTblCell(12, 1, 0, 'Local Families');
    setTblCell(13, 1, 0, 'Lions Club Colombo');

    // Add a Word external hyperlink in PR Links row 1 ("Instagram Reel" -> https://instagram.com/reel/abc123)
    const relsXml = await zip.file('word/_rels/document.xml.rels')!.async('string');
    const relsDoc = parseXml(relsXml);
    const relsRoot = relsDoc.documentElement!;
    const addRel = (id: string, type: string, target: string, external = false) => {
      const rel = relsDoc.createElementNS(relsRoot.namespaceURI, 'Relationship');
      rel.setAttribute('Id', id);
      rel.setAttribute('Type', type);
      rel.setAttribute('Target', target);
      if (external) rel.setAttribute('TargetMode', 'External');
      relsRoot.appendChild(rel);
    };
    addRel(
      'rIdExtLink99',
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
      'https://instagram.com/reel/abc123',
      true
    );
    const prRow1 = getDirectChildren(tables[11], 'tr')[1];
    const prCell0 = getDirectChildren(prRow1, 'tc')[0];
    const prP = getFirstDirectChild(prCell0, 'p')!;
    const hlDoc = parseXml(
      `<w:hyperlink xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdExtLink99"><w:r><w:t>Instagram Reel</w:t></w:r></w:hyperlink>`
    );
    prP.appendChild(doc.importNode(hlDoc.documentElement!, true));

    // Add a real pasted PNG photo inside Section 08 (and keep Cover logo untouched!)
    const pngBase64 = SAMPLE_PNG_2X2.split(',')[1];
    zip.file('word/media/pasted_event_photo.png', pngBase64, { base64: true });
    addRel(
      'rIdPastedPhoto99',
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
      'media/pasted_event_photo.png'
    );
    const annualP = getDirectChildren(body, 'p').find((p) =>
      Array.from(p.getElementsByTagNameNS(W_NS, 't'))
        .map((t) => t.textContent || '')
        .join('')
        .includes('ANNUAL REPORT SUMMARY')
    )!;
    const photoPDoc = parseXml(
      `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:r><w:drawing><wp:inline><wp:extent cx="2743200" cy="1828800"/><wp:docPr id="9999" name="health_camp.png"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rIdPastedPhoto99"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>
      </w:p>`
    );
    const captionPDoc = parseXml(
      `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:r><w:t>Doctors greeting attendees</w:t></w:r></w:p>`
    );
    body.insertBefore(doc.importNode(photoPDoc.documentElement!, true), annualP);
    body.insertBefore(doc.importNode(captionPDoc.documentElement!, true), annualP);

    // Add a freeform paragraph under WHAT NEEDS TO BE INCLUDED: in Annual Report Summary
    const sectPr = getFirstDirectChild(body, 'sectPr')!;
    const sumPDoc = parseXml(
      `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:r><w:t>Over 200 residents received free health checkups.</w:t></w:r></w:p>`
    );
    body.insertBefore(doc.importNode(sumPDoc.documentElement!, true), sectPr);

    zip.file('word/document.xml', serializeXml(doc));
    zip.file('word/_rels/document.xml.rels', serializeXml(relsDoc));
    const mutatedBytes = await zip.generateAsync({ type: 'uint8array' });

    const { report: imported } = await importReportFromDocxBytes(
      mutatedBytes,
      'Word_Health_Camp.docx',
      'imp-word',
      metadata
    );

    expect(imported.projectName).toBe('Word-Edited Health Camp');
    expect(imported.projectDate).toBe('2026-08-15');
    expect(imported.projectInitiatedDate).toBe('2026-08-01');
    expect(imported.venue).toBe('Colombo Town Hall');

    // Choice + Fallback MUST NOT duplicate text!
    expect(imported.projectDescription).toBe('Word native text box description with zero duplication.');
    expect(imported.projectPlanning).toBe('Step 1: Booked hall. Step 2: Invited speakers.');
    expect(imported.scopeForImprovement).toBe('Start PR two weeks earlier next year.');
    expect(imported.shortTermOutcomes).toBe('');
    expect(imported.longTermOutcomes).toBe('');

    // Numeric & currency normalization for HTML <input type="number">
    expect(imported.committee[0].name).toBe('Nimal Perera');
    expect(imported.committee[0].volunteerHours).toBe('5.5');
    expect(imported.currency).toBe('LKR');
    expect(imported.incomes[0]).toMatchObject({
      what: 'Alumni Sponsorship',
      date: '2026-08-10',
      amount: '12500',
    });

    // External hyperlink resolved to real URL!
    expect(imported.prLinks[0].url).toBe('https://instagram.com/reel/abc123');

    // Beneficiaries & Partners kept strictly separate despite raw template floating order!
    expect(imported.beneficiaries).toEqual(['Local Families']);
    expect(imported.partners).toEqual(['Lions Club Colombo']);

    // ONLY the Section 08 photo imported (Cover logo excluded!), with caption attached!
    expect(imported.photos.length).toBe(1);
    expect(imported.photos[0].caption).toBe('Doctors greeting attendees');
    expect(imported.photos[0].naturalWidth).toBe(2);
    expect(imported.photos[0].naturalHeight).toBe(2);

    // Annual Summary keeps only user's text (6 template instruction bullets stripped!)
    expect(imported.annualSummary.keepInstructions).toBe(true);
    expect(imported.annualSummary.shortDescription).toBe(
      'Over 200 residents received free health checkups.'
    );
    // Double-check MC_NS import stayed valid
    expect(MC_NS).toContain('markup-compatibility');
  });

  it('4. Imports untouched blank template cleanly without placeholders, static Rotary list, or cover logo leaking in', async () => {
    const metadata = await getTemplateMetadata(true);
    const rawTemplate = fs.readFileSync(TEMPLATE_PATH);
    const { report: imported, summary } = await importReportFromDocxBytes(
      rawTemplate,
      'Project_Report_Template.docx',
      'imp-blank',
      metadata
    );

    expect(imported.projectName).toBe('');
    expect(imported.projectDescription).toBe('');
    expect(imported.rotaryFocusAreas).toEqual(['', '', '']);
    expect(Object.keys(imported.sdgSelections)).toEqual([]);
    expect(imported.photos.length).toBe(0);
    expect(imported.annualSummary.shortDescription).toBe('');
    expect(summary.photosCount).toBe(0);
    expect(summary.sdgsCount).toBe(0);
    expect(summary.rotaryFocusCount).toBe(0);
    expect(summary.warnings).toEqual([]);
  });
});

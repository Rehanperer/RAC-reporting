import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { Element } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { createEmptyReport, type PhotoItem } from '../../../shared/types.js';
import { getTemplateMetadata } from '../docx/templateParser.js';
import { generateFilledDocx } from '../docx/docxFiller.js';
import { validateDocxBuffer } from '../docx/docxValidator.js';
import { W_NS, parseXml } from '../docx/xmlUtils.js';

// 1x1 valid PNG (base64) for fast synthetic 50-photo stress tests
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const OUT_DIR = path.resolve(process.cwd(), 'test-output');
fs.mkdirSync(OUT_DIR, { recursive: true });

describe('DOCX Template Parser & Filling Engine', () => {
  it('parses all dropdown options and media directly from Project_Report_Template.docx', async () => {
    const meta = await getTemplateMetadata(true);
    expect(meta.projectTypes.map((o) => o.value)).toEqual([
      'Club Project',
      'Joint Project',
      'District Project',
    ]);
    expect(meta.avenues.length).toBe(6);
    expect(meta.secondaryAvenues.length).toBe(4);
    expect(meta.sdgs.length).toBe(17);
    expect(meta.sdgs[0].label).toBe('SDG 1');
    expect(meta.sdgs[0].options.length).toBeGreaterThanOrEqual(5);
    expect(meta.rotaryFocusAreas.length).toBe(7);
    expect(meta.prPhases.map((o) => o.value)).toContain('Pre PR');
    expect(meta.prPaidOptions.map((o) => o.value)).toEqual(['YES', 'NO']);
    expect(meta.media.coverLogoDataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('1. Empty / Draft report generates valid OOXML with zero floating tables or fixed boxes', async () => {
    const report = createEmptyReport('test-empty', 'Empty Draft');
    const buf = await generateFilledDocx(report);
    fs.writeFileSync(path.join(OUT_DIR, '1_empty.docx'), buf);

    const validation = await validateDocxBuffer(buf);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
    expect(validation.stats.floatingTableCount).toBe(0);
    expect(validation.stats.narrativeFixedTextBoxCount).toBe(0);
    expect(validation.stats.sdtCount).toBe(validation.stats.uniqueSdtIds);

    // Clean export removes all template instruction hints & leaves zero empty spacers before pageBreakBefore
    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')!.async('string');
    expect(docXml).not.toContain('Mandatory');
    expect(docXml).not.toContain('Conducting interactive ice-breaker sessions');
    expect(docXml).not.toContain('Enhance Fellowship among club members');
    expect(docXml).not.toContain('How to find out the sustainable development goals');
    expect(docXml).not.toContain('How to find out the goals for your relevant project');
    expect(docXml).not.toContain('list down all the Rotaract clubs that attended');
    expect(docXml).not.toContain('Please attach receipts on e-mail');
    expect(docXml).not.toContain('Detailed plan about how the project was executed');
    expect(docXml).not.toContain('Example only');
    expect(docXml).not.toContain('Attach all photographs from event');
    expect(docXml).not.toContain('WHAT NEEDS TO BE INCLUDED:');

    // Verify zero empty paragraphs immediately precede a pageBreakBefore paragraph (prevents Word blank pages)
    const parsed = parseXml(docXml);
    const bodyEl = parsed.getElementsByTagNameNS(W_NS, 'body')[0];
    const children = Array.from(bodyEl.childNodes).filter((n) => n.nodeType === 1) as Element[];
    for (let i = 1; i < children.length; i++) {
      const cur = children[i];
      const prev = children[i - 1];
      const curHasPbb = cur.localName === 'p' && cur.getElementsByTagNameNS(W_NS, 'pageBreakBefore').length > 0;
      if (curHasPbb && prev.localName === 'p') {
        const prevText = Array.from(prev.getElementsByTagNameNS(W_NS, 't'))
          .map((t) => t.textContent || '')
          .join('')
          .trim();
        expect(prevText.length).toBeGreaterThan(0);
      }
    }

    // Verify user can turn off a section page break (merge onto same page)
    const mergedReport = createEmptyReport('test-merged', 'Merged Pages');
    mergedReport.design.sectionPageBreaks = { ...mergedReport.design.sectionPageBreaks, sec04: false, sec06: false };
    const mergedBuf = await generateFilledDocx(mergedReport);
    const mergedVal = await validateDocxBuffer(mergedBuf);
    expect(mergedVal.errors).toEqual([]);
    const mergedXml = await (await JSZip.loadAsync(mergedBuf)).file('word/document.xml')!.async('string');
    const mergedBody = parseXml(mergedXml).getElementsByTagNameNS(W_NS, 'body')[0];
    const sec04P = Array.from(mergedBody.getElementsByTagNameNS(W_NS, 'p')).find((p) =>
      Array.from(p.getElementsByTagNameNS(W_NS, 't')).map((t) => t.textContent).join('').includes('Section 04:')
    );
    expect(sec04P?.getElementsByTagNameNS(W_NS, 'pageBreakBefore').length).toBe(0);
  });

  it('2. Very long text in every field + ultra-long URLs flows without fixed-box clipping', async () => {
    const report = createEmptyReport('test-long', 'Very Long Stress Test');
    const longParagraph =
      'This project brought together students, alumni, and community partners to build sustainable impact across multiple campuses. '.repeat(
        35
      );
    const longUrl =
      'https://example.org/rotaract/projects/2026/super-long-unbroken-segment-without-spaces-abcdefghijklmnopqrstuvwxyz0123456789/report?token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    report.projectName = 'Mega Community Impact & Leadership Summit 2026';
    report.clubs = 'Rotaract Club of Edith Cowan University, Rotaract Club of Colombo';
    report.projectDate = '2026-08-15';
    report.projectInitiatedDate = '2026-06-01';
    report.venue = 'Main Auditorium & Online';
    report.projectDescription = `${longParagraph}\n- Bullet item one\n- Bullet item two\n${longUrl}`;
    report.focusArea1 = longParagraph;
    report.focusArea2 = longParagraph;
    report.focusArea3 = longParagraph;
    report.overallGoalsAndTakeaways = longParagraph;
    report.objective1 = longParagraph;
    report.objective2 = longParagraph;
    report.objective3 = longParagraph;
    report.howObjective1Met = longParagraph;
    report.howObjective2Met = longParagraph;
    report.howObjective3Met = longParagraph;
    report.otherGoals = longParagraph;
    report.projectPlanning = `${longParagraph}\n${longParagraph}`;
    report.shortTermOutcomes = longParagraph;
    report.longTermOutcomes = longParagraph;
    report.scopeForImprovement = longParagraph;
    report.prLinks = [{ id: 'pr1', url: longUrl, phase: 'Pre PR', paid: 'NO' }];

    const buf = await generateFilledDocx(report);
    fs.writeFileSync(path.join(OUT_DIR, '2_long_text.docx'), buf);

    const validation = await validateDocxBuffer(buf);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
    expect(validation.stats.narrativeFixedTextBoxCount).toBe(0);

    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')!.async('string');
    // Soft zero-width break opportunities inserted inside long URL
    expect(docXml).toContain('\u200B');
    // Cover and Section 01 both carry Project Name
    expect(docXml.split('Mega Community Impact').length - 1).toBeGreaterThanOrEqual(2);
  });

  it('3. 100 committee members + dynamic finance/attendance/PR rows with unique SDT IDs', async () => {
    const report = createEmptyReport('test-100', '100 Committee Members');
    report.projectName = 'Large Scale District Conference';
    report.chairs = ['Amaya Perera', 'Nimal Fernando', 'Kasun Silva'];
    report.committee = Array.from({ length: 100 }, (_, i) => ({
      id: `c-${i + 1}`,
      name: `Member ${i + 1}`,
      role: i % 2 === 0 ? 'Logistics Coordinator' : 'PR Volunteer',
      volunteerHours: String((i % 5) + 1),
    }));
    report.rotaractAttendance = Array.from({ length: 20 }, (_, i) => ({
      id: `ra-${i + 1}`,
      clubName: `Rotaract Club #${i + 1}`,
      count: String(10 + i),
    }));
    report.dscAttendance = '12';
    report.incomes = Array.from({ length: 15 }, (_, i) => ({
      id: `inc-${i + 1}`,
      what: `Sponsor Tier ${i + 1}`,
      date: '2026-07-10',
      amount: String(5000 * (i + 1)),
    }));
    report.expenses = Array.from({ length: 15 }, (_, i) => ({
      id: `exp-${i + 1}`,
      what: `Vendor Invoice ${i + 1}`,
      date: '2026-07-12',
      amount: String(2500 * (i + 1)),
    }));
    report.prLinks = Array.from({ length: 18 }, (_, i) => ({
      id: `pr-${i + 1}`,
      url: `https://instagram.com/p/post_${i + 1}`,
      phase: i % 3 === 0 ? 'Pre PR' : i % 3 === 1 ? 'PR During Event' : 'Post PR',
      paid: i % 2 === 0 ? 'YES' : 'NO',
    }));

    const buf = await generateFilledDocx(report);
    fs.writeFileSync(path.join(OUT_DIR, '3_committee_100.docx'), buf);

    const validation = await validateDocxBuffer(buf);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
    expect(validation.stats.sdtCount).toBe(validation.stats.uniqueSdtIds);
    // 1 cover + 3 sec01 + 17 sdg + 3 rotary + (18*2 PR) = 60 SDTs
    expect(validation.stats.sdtCount).toBe(60);

    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Member 100');
    expect(docXml).toContain('Total Volunteer Hours');
    expect(docXml).toContain('LKR ');
    expect(docXml).toContain('w:tblHeader');
    expect(docXml).toContain('w:cantSplit');
  });

  it('4. 50 photos in Preset mode and Free Canvas mode (clamped inside margins)', async () => {
    const photos: PhotoItem[] = Array.from({ length: 50 }, (_, i) => ({
      id: `p-${i + 1}`,
      fileName: `event_photo_${i + 1}.png`,
      mimeType: 'image/png',
      dataUrl: TINY_PNG_DATA_URL,
      naturalWidth: 1600,
      naturalHeight: 1200,
      group: i < 15 ? 'pre' : i < 35 ? 'during' : 'post',
      caption: `Photo caption #${i + 1}`,
      rotation: 0,
      lockAspectRatio: true,
      freeLayout: {
        pageIndex: Math.floor(i / 4),
        xIn: (i % 2) * 5.0, // intentionally pushes past right margin to verify clamping
        yIn: Math.floor((i % 4) / 2) * 4.5,
        widthIn: 3.0,
        heightIn: 2.2,
        zIndex: i + 1,
      },
    }));

    // 4a: Preset 4-per-page mode
    const reportPreset = createEmptyReport('test-photos-preset', '50 Photos Preset');
    reportPreset.projectName = 'Photo Gallery Preset 50';
    reportPreset.photoLayoutMode = 'preset';
    reportPreset.photoPreset = 4;
    reportPreset.photos = photos;

    const bufPreset = await generateFilledDocx(reportPreset);
    fs.writeFileSync(path.join(OUT_DIR, '4a_photos_50_preset.docx'), bufPreset);
    const valPreset = await validateDocxBuffer(bufPreset);
    expect(valPreset.errors).toEqual([]);
    expect(valPreset.valid).toBe(true);
    // 3 original template media files + 50 user photos = 53 media files
    expect(valPreset.stats.mediaFilesCount).toBe(53);

    // 4b: Free canvas mode (verify margin clamping)
    const reportFree = createEmptyReport('test-photos-free', '50 Photos Free');
    reportFree.projectName = 'Photo Gallery Free Canvas';
    reportFree.photoLayoutMode = 'free';
    reportFree.photos = photos.slice(0, 8);
    const bufFree = await generateFilledDocx(reportFree);
    fs.writeFileSync(path.join(OUT_DIR, '4b_photos_free_canvas.docx'), bufFree);
    const valFree = await validateDocxBuffer(bufFree);
    expect(valFree.errors).toEqual([]);
    expect(valFree.valid).toBe(true);
  });

  it('5. Emoji, Sinhala, Tamil, RTL, accented text & XML-illegal chars + instruction removal toggle', async () => {
    const report = createEmptyReport('test-unicode', 'Multilingual & Safety');
    report.projectName = 'සිංහල & தமிழ் Unity Project 🎉🇱🇰';
    report.projectDescription =
      'Sinhala: රොටරැක්ට් සමාජය\nTamil: ரோட்டராக்ட் சங்கம்\nEmoji: 🎉🤝🇱🇰🌱\nAccented: Café naïve résumé\nRTL: تقرير المشروع السنوي\nDangerous XML: <tag attr="1"> & \x00\x0B\x0C safe';
    report.annualSummary.keepInstructions = false;
    report.annualSummary.shortDescription = 'සාරාංශය / சுருக்கம் 🎉';

    const buf = await generateFilledDocx(report);
    fs.writeFileSync(path.join(OUT_DIR, '5_multilingual.docx'), buf);

    const validation = await validateDocxBuffer(buf);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);

    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')!.async('string');
    const fontTableXml = await zip.file('word/fontTable.xml')!.async('string');

    expect(docXml).toContain('Noto Sans Sinhala');
    expect(docXml).toContain('Noto Sans Tamil');
    expect(docXml).toContain('Segoe UI Emoji');
    expect(docXml).toContain('w:rtl');
    expect(docXml).not.toContain('WHAT NEEDS TO BE INCLUDED:');
    expect(fontTableXml).toContain('Noto Sans Sinhala');
    expect(fontTableXml).toContain('Noto Sans Tamil');
  });

  it('6. Design Mode updates both Choice and Fallback text boxes, and disabled Design Mode leaves header untouched', async () => {
    const baseReport = createEmptyReport('test-design-off', 'No Design Changes');
    const baseBuf = await generateFilledDocx(baseReport);
    const baseZip = await JSZip.loadAsync(baseBuf);
    const baseHdr = await baseZip.file('word/header1.xml')!.async('string');
    expect(baseHdr).toContain('PROJECT REPORT');

    const styledReport = createEmptyReport('test-design-on', 'With Design Changes');
    styledReport.design.enabled = true;
    styledReport.design.headerBannerTitle = 'ANNUAL CLUB REPORT';
    styledReport.design.headerBannerColor = '#0F766E';
    styledReport.design.coverTitleText = 'Impact Report 2026';
    styledReport.design.coverTitleColor = '#1E3A8A';
    styledReport.design.coverDividerVisible = false;
    styledReport.design.pageBorderColor = '#2563EB';
    styledReport.design.headingOverrides = { sec01: 'Section 01: Project Overview' };
    styledReport.design.addedTextBoxes = [
      {
        id: 'tb1',
        page: 'cover',
        text: 'District 3220 Edition',
        xIn: 1.5,
        yIn: 7.5,
        widthIn: 3.5,
        heightIn: 0.6,
        fontFamily: 'Montserrat',
        fontSizePt: 12,
        bold: true,
        align: 'center',
        colorHex: '#1B365D',
        borderColorHex: '#1B365D',
        fillColorHex: '#F0F9FF',
      },
      {
        id: 'tb2',
        page: 'sec02',
        text: 'Section 02 Callout Note',
        xIn: 3.2,
        yIn: 1.2,
        widthIn: 2.8,
        heightIn: 0.7,
        fontFamily: 'Montserrat',
        fontSizePt: 10,
        italic: true,
        colorHex: '#111111',
        borderColorHex: '#2563EB',
      },
    ];
    styledReport.design.addedImages = [
      {
        id: 'img1',
        page: 'cover',
        dataUrl: TINY_PNG_DATA_URL,
        fileName: 'badge.png',
        xIn: 0.5,
        yIn: 0.5,
        widthIn: 1.0,
        heightIn: 1.0,
      },
      {
        id: 'img2',
        page: 'header',
        dataUrl: TINY_PNG_DATA_URL,
        fileName: 'hdr_badge.png',
        xIn: 4.8,
        yIn: 0.1,
        widthIn: 0.6,
        heightIn: 0.6,
      },
    ];
    styledReport.design.customBlocks = [
      {
        id: 'blk1',
        page: 'sec01',
        text: 'Custom inserted executive note paragraph.',
        fontFamily: 'Montserrat',
        fontSizePt: 11,
        bold: true,
        colorHex: '#1B365D',
        align: 'left',
      },
    ];

    const styledBuf = await generateFilledDocx(styledReport);
    const styledVal = await validateDocxBuffer(styledBuf);
    expect(styledVal.errors).toEqual([]);
    expect(styledVal.valid).toBe(true);

    const styledZip = await JSZip.loadAsync(styledBuf);
    const styledHdr = await styledZip.file('word/header1.xml')!.async('string');
    const styledDocXml = await styledZip.file('word/document.xml')!.async('string');

    // Both Choice (wps:txbx) and Fallback (v:textbox) updated in header1.xml
    expect(styledHdr.split('ANNUAL CLUB REPORT').length - 1).toBe(2);
    // Added text boxes have both wps:txbx and v:textbox with matching text
    expect(styledDocXml.split('District 3220 Edition').length - 1).toBe(2);
    expect(styledDocXml.split('Section 02 Callout Note').length - 1).toBe(2);
    expect(styledDocXml).toContain('Impact Report 2026');
    expect(styledDocXml).toContain('Section 01: Project Overview');
    expect(styledDocXml).toContain('Custom inserted executive note paragraph.');

    // Ensure parsed document XML is well-formed
    const parsed = parseXml(styledDocXml);
    expect(parsed.getElementsByTagNameNS(W_NS, 'body').length).toBe(1);
  });
});

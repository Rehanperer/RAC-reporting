import JSZip from 'jszip';
import type { Document, Element, Node } from '@xmldom/xmldom';
import {
  DEFAULT_SECTION_PAGE_BREAKS,
  computeReportTotals,
  parseNumericValue,
  type PageBreakKey,
  type ReportData,
} from '../types.js';
import { hasRichContent, richTextToPlainText } from '../richText.js';
import {
  DEFAULT_CONTENT_WIDTH_TWIPS,
  MC_NS,
  W_NS,
  WP_NS,
  appendScriptAwareRuns,
  buildTextParagraphs,
  createIdGenerator,
  createWElement,
  ensureChild,
  getDirectChildren,
  getElementText,
  getFirstDirectChild,
  parseXml,
  removeDirectChildren,
  sanitizeXmlText,
  serializeXml,
  setKeepNext,
  setPageBreakBefore,
  setRowCantSplit,
  setRowHeader,
} from './xmlUtils.js';
import { createMediaRegistry, emuToTwips, injectPhotosSection } from './photoInjector.js';
import { applyDesignOverrides } from './designPatcher.js';

function formatCurrency(amount: number, currency: string): string {
  return `${currency} ${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatMoneyInput(raw: string, currency: string): string {
  const trimmed = sanitizeXmlText(raw).trim();
  if (!trimmed) return '';
  const num = parseNumericValue(trimmed);
  // If the user typed a valid number (or number with commas), format cleanly with currency
  if (/^[+-]?[\d,]+(\.\d+)?$/.test(trimmed)) {
    return formatCurrency(num, currency);
  }
  return trimmed;
}

/**
 * Ensures fallback fonts for Sinhala, Tamil, and Emoji are declared in word/fontTable.xml.
 */
async function ensureUnicodeFontsInFontTable(zip: JSZip): Promise<void> {
  const ftFile = zip.file('word/fontTable.xml');
  if (!ftFile) return;
  const ftXml = await ftFile.async('string');
  const ftDoc = parseXml(ftXml);
  const root = ftDoc.documentElement!;

  const existing = new Set<string>();
  const fonts = root.getElementsByTagNameNS(W_NS, 'font');
  for (let i = 0; i < fonts.length; i++) {
    const name = fonts[i].getAttributeNS(W_NS, 'name') || fonts[i].getAttribute('w:name');
    if (name) existing.add(name.toLowerCase());
  }

  const requiredFonts = [
    { name: 'Noto Sans Sinhala', family: 'swiss' },
    { name: 'Iskoola Pota', family: 'swiss' },
    { name: 'Noto Sans Tamil', family: 'swiss' },
    { name: 'Latha', family: 'swiss' },
    { name: 'Segoe UI Emoji', family: 'swiss' },
  ];

  let added = false;
  for (const f of requiredFonts) {
    if (existing.has(f.name.toLowerCase())) continue;
    const fontEl = createWElement(ftDoc, 'font', { name: f.name });
    fontEl.appendChild(createWElement(ftDoc, 'charset', { val: '00' }));
    fontEl.appendChild(createWElement(ftDoc, 'family', { val: f.family }));
    fontEl.appendChild(createWElement(ftDoc, 'pitch', { val: 'variable' }));
    root.appendChild(fontEl);
    added = true;
  }

  if (added) {
    zip.file('word/fontTable.xml', serializeXml(ftDoc));
  }
}

/**
 * Updates a Word dropdown content control (w:sdt) while keeping it a real interactive Word dropdown.
 */
function setDropdownSdtValue(doc: Document, sdt: Element, selectedValue: string, bodyFont?: string): void {
  const sdtPr = getFirstDirectChild(sdt, 'sdtPr');
  const sdtContent = getFirstDirectChild(sdt, 'sdtContent');
  if (!sdtContent) return;

  const ddList = sdtPr?.getElementsByTagNameNS(W_NS, 'dropDownList')[0];
  let displayText = sanitizeXmlText(selectedValue).trim();

  if (ddList && displayText) {
    const items = ddList.getElementsByTagNameNS(W_NS, 'listItem');
    let matched = false;
    for (let i = 0; i < items.length; i++) {
      const val = items[i].getAttributeNS(W_NS, 'value') || items[i].getAttribute('w:value') || '';
      const disp = items[i].getAttributeNS(W_NS, 'displayText') || items[i].getAttribute('w:displayText') || val;
      if (val === displayText || disp === displayText) {
        displayText = disp || val;
        matched = true;
        break;
      }
    }
    // If user typed a custom value (e.g., custom Project Type), register it in the dropdown list so Word preserves it cleanly
    if (!matched) {
      ddList.appendChild(createWElement(doc, 'listItem', { displayText, value: displayText }));
    }
  }

  // If a real option is selected, remove showingPlcHdr so Word shows it as selected text, not grey placeholder
  if (sdtPr && displayText) {
    removeDirectChildren(sdtPr, 'showingPlcHdr');
  }

  // Find target paragraph inside sdtContent (may be direct w:p or inside w:tc > w:p)
  const targetP = sdtContent.getElementsByTagNameNS(W_NS, 'p')[0];
  if (!targetP) return;

  // Capture existing run styling if any
  const existingRPr = targetP.getElementsByTagNameNS(W_NS, 'rPr')[0]?.cloneNode(true) as Element | undefined;
  // Remove placeholder style if present
  if (existingRPr && displayText) {
    const rStyle = getFirstDirectChild(existingRPr, 'rStyle');
    if (rStyle) {
      const sval = rStyle.getAttributeNS(W_NS, 'val') || rStyle.getAttribute('w:val') || '';
      if (/placeholder/i.test(sval)) {
        existingRPr.removeChild(rStyle);
      }
    }
  }

  // Remove old runs in targetP, keeping pPr
  removeDirectChildren(targetP, 'r');

  const textToWrite = displayText || 'Choose an item.';
  appendScriptAwareRuns(doc, targetP, textToWrite, {
    baseRPr: existingRPr || null,
    fontFamily: bodyFont || undefined,
  });
}

/**
 * Sets plain/multi-line text inside a table cell while preserving tcPr and base paragraph/run styling.
 */
function setCellText(
  doc: Document,
  tc: Element,
  text: string,
  opts: { bold?: boolean; fontFamily?: string; align?: 'left' | 'right' | 'center' } = {}
): void {
  const existingP = getFirstDirectChild(tc, 'p');
  const existingRPr = existingP?.getElementsByTagNameNS(W_NS, 'rPr')[0]?.cloneNode(true) as Element | undefined;

  // Remove all existing paragraphs in cell
  const oldPs = getDirectChildren(tc, 'p');
  for (const p of oldPs) tc.removeChild(p);

  const newPs = buildTextParagraphs(doc, text, {
    baseRPr: existingRPr || null,
    bold: opts.bold,
    fontFamily: opts.fontFamily,
    spacingAfter: 40,
    line: 240,
  });

  if (opts.align) {
    for (const p of newPs) {
      const pPr = ensureChild(doc, p, 'pPr', true);
      pPr.appendChild(createWElement(doc, 'jc', { val: opts.align }));
    }
  }

  for (const p of newPs) tc.appendChild(p);
}

/**
 * Removes w:tblpPr (floating positioning) from a table and clamps its total column width
 * proportionally to maxWidthTwips so it never overflows margins or collides with other sections.
 */
function normalizeTableFlow(doc: Document, tbl: Element, maxWidthTwips = DEFAULT_CONTENT_WIDTH_TWIPS): void {
  const tblPr = ensureChild(doc, tbl, 'tblPr', true);
  removeDirectChildren(tblPr, 'tblpPr');

  // Ensure table width fits inside margins
  const tblGrid = getFirstDirectChild(tbl, 'tblGrid');
  if (tblGrid) {
    const cols = getDirectChildren(tblGrid, 'gridCol');
    const widths = cols.map((c) => Number(c.getAttributeNS(W_NS, 'w') || c.getAttribute('w:w') || '0'));
    const total = widths.reduce((a, b) => a + b, 0);
    if (total > maxWidthTwips && total > 0) {
      const scale = maxWidthTwips / total;
      const scaled = widths.map((w) => Math.max(400, Math.floor(w * scale)));
      cols.forEach((c, idx) => c.setAttributeNS(W_NS, 'w:w', String(scaled[idx])));

      // Scale tblW if present
      const tblW = getFirstDirectChild(tblPr, 'tblW');
      if (tblW && (tblW.getAttributeNS(W_NS, 'type') || tblW.getAttribute('w:type')) === 'dxa') {
        tblW.setAttributeNS(W_NS, 'w:w', String(maxWidthTwips));
      }

      // Scale each cell tcW proportionally
      const rows = getDirectChildren(tbl, 'tr');
      for (const tr of rows) {
        const tcs = Array.from(tr.getElementsByTagNameNS(W_NS, 'tc'));
        // Only direct cells or SDT-wrapped direct cells
        let colIdx = 0;
        for (const tc of tcs) {
          if (tc.parentNode !== tr && tc.parentNode?.parentNode?.parentNode !== tr) continue;
          const tcPr = getFirstDirectChild(tc, 'tcPr');
          const tcW = tcPr ? getFirstDirectChild(tcPr, 'tcW') : null;
          if (tcW && colIdx < scaled.length) {
            tcW.setAttributeNS(W_NS, 'w:w', String(scaled[colIdx]));
          }
          colIdx++;
        }
      }
    }
  }

  // Mark row 0 as header row and prevent data rows from splitting mid-row
  const rows = getDirectChildren(tbl, 'tr');
  if (rows.length >= 2) {
    setRowHeader(doc, rows[0]);
    for (let i = 1; i < rows.length; i++) {
      setRowCantSplit(doc, rows[i]);
    }
  }
}

/**
 * Replaces an anchored fixed-size narrative text box inside a heading paragraph
 * with a visually identical inline single-cell bordered container (w:tbl) that grows
 * and splits cleanly across pages with zero clipping or overlap.
 */
function replaceFloatingTextBoxWithFlowContainer(
  doc: Document,
  body: Element,
  headingP: Element,
  text: string,
  maxWidthTwips: number,
  bodyFont?: string,
  preferredMinHeightTwips = 1080
): void {
  const acs = Array.from(headingP.getElementsByTagNameNS(MC_NS, 'AlternateContent'));
  let widthTwips = Math.min(9360, maxWidthTwips);
  let minHeightTwips = preferredMinHeightTwips;

  if (acs.length > 0) {
    const ext = acs[0].getElementsByTagNameNS(WP_NS, 'extent')[0];
    if (ext) {
      const cx = Number(ext.getAttribute('cx') || '0');
      const cy = Number(ext.getAttribute('cy') || '0');
      if (cx > 0) widthTwips = Math.min(emuToTwips(cx), maxWidthTwips);
      if (cy > 0) minHeightTwips = Math.max(600, Math.min(emuToTwips(cy), preferredMinHeightTwips));
    }
    // Remove the run(s) holding the AlternateContent from the heading paragraph
    for (const ac of acs) {
      const runParent = ac.parentNode;
      if (runParent && (runParent as Element).localName === 'r' && runParent.parentNode === headingP) {
        headingP.removeChild(runParent);
      } else if (ac.parentNode) {
        ac.parentNode.removeChild(ac);
      }
    }
  }

  // Remove any stray trailing line/page breaks inside headingP that were only there to clear the floating box
  const runs = getDirectChildren(headingP, 'r');
  for (const r of runs) {
    const brs = getDirectChildren(r, 'br');
    const ts = getDirectChildren(r, 't');
    if (brs.length > 0 && ts.length === 0) {
      headingP.removeChild(r);
    }
  }

  // Keep heading with its bordered box
  setKeepNext(doc, headingP);

  // Build visually identical single-cell bordered table
  const tbl = createWElement(doc, 'tbl');
  const tblPr = createWElement(doc, 'tblPr');
  tblPr.appendChild(createWElement(doc, 'tblW', { w: String(widthTwips), type: 'dxa' }));
  tblPr.appendChild(createWElement(doc, 'jc', { val: 'left' }));
  const tblBorders = createWElement(doc, 'tblBorders');
  for (const side of ['top', 'left', 'bottom', 'right']) {
    tblBorders.appendChild(
      createWElement(doc, side, { val: 'single', sz: '6', space: '0', color: '000000' })
    );
  }
  tblPr.appendChild(tblBorders);
  const tblCellMar = createWElement(doc, 'tblCellMar');
  tblCellMar.appendChild(createWElement(doc, 'top', { w: '100', type: 'dxa' }));
  tblCellMar.appendChild(createWElement(doc, 'bottom', { w: '100', type: 'dxa' }));
  tblCellMar.appendChild(createWElement(doc, 'left', { w: '140', type: 'dxa' }));
  tblCellMar.appendChild(createWElement(doc, 'right', { w: '140', type: 'dxa' }));
  tblPr.appendChild(tblCellMar);
  tbl.appendChild(tblPr);

  const tblGrid = createWElement(doc, 'tblGrid');
  tblGrid.appendChild(createWElement(doc, 'gridCol', { w: String(widthTwips) }));
  tbl.appendChild(tblGrid);

  const tr = createWElement(doc, 'tr');
  const trPr = createWElement(doc, 'trPr');
  // hRule="atLeast" preserves template visual box height when short, and expands seamlessly when long!
  // Intentionally NO cantSplit so multi-page essays flow across pages without leaving half-empty pages.
  trPr.appendChild(createWElement(doc, 'trHeight', { val: String(minHeightTwips), hRule: 'atLeast' }));
  tr.appendChild(trPr);

  const tc = createWElement(doc, 'tc');
  const tcPr = createWElement(doc, 'tcPr');
  tcPr.appendChild(createWElement(doc, 'tcW', { w: String(widthTwips), type: 'dxa' }));
  tc.appendChild(tcPr);

  const contentParas = buildTextParagraphs(doc, text, {
    fontFamily: bodyFont || 'Montserrat',
    fontSizeHalfPt: 22,
    spacingAfter: 80,
    line: 260,
  });
  for (const p of contentParas) tc.appendChild(p);

  tr.appendChild(tc);
  tbl.appendChild(tr);

  // Insert box right after headingP, plus a small spacer paragraph after the box
  const spacer = createWElement(doc, 'p');
  const spPPr = createWElement(doc, 'pPr');
  spPPr.appendChild(createWElement(doc, 'spacing', { before: '0', after: '120', line: '200', lineRule: 'auto' }));
  spacer.appendChild(spPPr);

  const nextSib = headingP.nextSibling;
  body.insertBefore(tbl, nextSib);
  body.insertBefore(spacer, tbl.nextSibling);
}

/**
 * Dynamically populates a repeating-row table by cloning the template's styled data row(s)
 * (preserving alternating shading/borders) and removing unused template rows.
 */
function populateDynamicTable(
  doc: Document,
  tbl: Element,
  rowsData: string[][],
  opts: {
    fontFamily?: string;
    totalRow?: string[];
    rightAlignCols?: number[];
  } = {}
): void {
  const allRows = getDirectChildren(tbl, 'tr');
  if (allRows.length < 2) return;

  const headerRow = allRows[0];
  setRowHeader(doc, headerRow);

  // Capture up to 2 prototype data rows to preserve alternating zebra shading if the template uses it
  const protoEven = allRows[1].cloneNode(true) as Element;
  const protoOdd = (allRows[2] ?? allRows[1]).cloneNode(true) as Element;

  // Remove all existing data rows
  for (let i = 1; i < allRows.length; i++) {
    tbl.removeChild(allRows[i]);
  }

  const effectiveRows = rowsData.length > 0 ? rowsData : [new Array(getDirectChildren(protoEven, 'tc').length).fill('')];

  effectiveRows.forEach((vals, idx) => {
    const tr = (idx % 2 === 0 ? protoEven : protoOdd).cloneNode(true) as Element;
    setRowCantSplit(doc, tr);
    const tcs = getDirectChildren(tr, 'tc');
    for (let c = 0; c < tcs.length; c++) {
      setCellText(doc, tcs[c], vals[c] ?? '', {
        fontFamily: opts.fontFamily,
        align: opts.rightAlignCols?.includes(c) ? 'right' : undefined,
      });
    }
    tbl.appendChild(tr);
  });

  if (opts.totalRow && rowsData.length > 0) {
    const tr = protoEven.cloneNode(true) as Element;
    setRowCantSplit(doc, tr);
    const tcs = getDirectChildren(tr, 'tc');
    for (let c = 0; c < tcs.length; c++) {
      setCellText(doc, tcs[c], opts.totalRow[c] ?? '', {
        bold: true,
        fontFamily: opts.fontFamily,
        align: opts.rightAlignCols?.includes(c) ? 'right' : undefined,
      });
    }
    tbl.appendChild(tr);
  }
}

function moveNodeAfter(parent: Element, node: Node, afterNode: Node): void {
  if (node === afterNode) return;
  if (afterNode.nextSibling === node) return;
  if (node.parentNode) {
    node.parentNode.removeChild(node);
  }
  parent.insertBefore(node, afterNode.nextSibling);
}

/**
 * Generates filled DOCX bytes (Uint8Array) by mutating a fresh copy of Project_Report_Template.docx.
 * Runs identically in Node.js and modern browsers (zero Node-only globals).
 */
export async function generateFilledDocxFromBytes(
  templateBytes: Uint8Array | ArrayBuffer,
  report: ReportData
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(templateBytes);

  await ensureUnicodeFontsInFontTable(zip);

  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('word/document.xml missing in template');
  const doc = parseXml(docXml);
  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];

  // Collect all existing SDT IDs and docPr IDs so newly cloned/added elements never collide
  const existingSdtIds = new Set<number>();
  const sdtIdEls = doc.getElementsByTagNameNS(W_NS, 'id');
  for (let i = 0; i < sdtIdEls.length; i++) {
    const v = Number(sdtIdEls[i].getAttributeNS(W_NS, 'val') || sdtIdEls[i].getAttribute('w:val'));
    if (Number.isFinite(v)) existingSdtIds.add(v);
  }
  const nextSdtId = createIdGenerator(existingSdtIds, 50000000);

  const existingDocPrIds = new Set<number>();
  const docPrEls = doc.getElementsByTagNameNS(WP_NS, 'docPr');
  for (let i = 0; i < docPrEls.length; i++) {
    const v = Number(docPrEls[i].getAttribute('id'));
    if (Number.isFinite(v)) existingDocPrIds.add(v);
  }
  const nextDocPrId = createIdGenerator(existingDocPrIds, 10000);

  const bodyFont = report.design?.enabled && report.design.bodyFont ? report.design.bodyFont : undefined;
  const stripTemplateHints = report.design?.removeTemplateInstructions !== false;
  const boxMinHeightTwips = Math.round(
    Math.max(0.4, Math.min(3.0, report.design?.boxMinHeightIn ?? 0.75)) * 1440
  );
  const pageBreaks: Record<PageBreakKey, boolean> = {
    ...DEFAULT_SECTION_PAGE_BREAKS,
    ...(report.design?.sectionPageBreaks ?? {}),
  };

  const maxWidthTwips =
    report.design?.enabled
      ? Math.max(
          5000,
          12240 -
            Math.round((report.design.marginLeftIn + report.design.marginRightIn) * 1440)
        )
      : DEFAULT_CONTENT_WIDTH_TWIPS;

  const totals = computeReportTotals(report);

  /**
   * Helper: removes matching instructional/hint text fragments from a paragraph's runs,
   * preserving the heading's own runs and formatting cleanly.
   */
  const cleanParagraphHeading = (p: Element | null, cleanText: string) => {
    if (!p) return;
    const runs = getDirectChildren(p, 'r');
    // Keep the first text-bearing run's formatting and replace its text with cleanText, removing trailing hint runs
    let keptFirst = false;
    for (const r of runs) {
      const t = getElementText(r);
      if (!keptFirst && t.trim().length > 0) {
        const ts = r.getElementsByTagNameNS(W_NS, 't');
        if (ts[0]) {
          ts[0].textContent = cleanText;
          for (let i = 1; i < ts.length; i++) ts[i].textContent = '';
        }
        // Remove any <w:br/> inside this run
        for (const br of getDirectChildren(r, 'br')) r.removeChild(br);
        keptFirst = true;
      } else {
        // Keep drawings/AlternateContent if not yet processed, remove hint runs / symbol runs / stray breaks
        const hasDrawing =
          r.getElementsByTagNameNS(W_NS, 'drawing').length > 0 ||
          r.getElementsByTagNameNS(MC_NS, 'AlternateContent').length > 0;
        if (!hasDrawing) {
          p.removeChild(r);
        }
      }
    }
  };

  // Snapshot original direct tables (0..13) and paragraphs by text markers BEFORE structural mutations
  const originalTables = getDirectChildren(body, 'tbl');
  const findParaByPrefix = (prefix: string): Element | null => {
    const ps = getDirectChildren(body, 'p');
    return ps.find((p) => getElementText(p).trim().startsWith(prefix)) ?? null;
  };

  // =========================================================================
  // 0. COVER PAGE (Top-level SDT #01)
  // =========================================================================
  const coverSdt = getDirectChildren(body, 'sdt')[0];
  if (coverSdt) {
    const coverPs = Array.from(coverSdt.getElementsByTagNameNS(W_NS, 'p'));
    for (const p of coverPs) {
      if (getElementText(p).includes('PROJECT NAME')) {
        const displayTitle = report.projectName.trim()
          ? `“${sanitizeXmlText(report.projectName.trim())}”`
          : '“PROJECT NAME”';
        const runs = getDirectChildren(p, 'r');
        // Keep page break run, replace PROJECT NAME run with script-aware runs preserving 48pt styling
        let targetRPr: Element | null = null;
        let pageBreakRun: Element | null = null;
        for (const r of runs) {
          if (r.getElementsByTagNameNS(W_NS, 'br').length > 0) {
            const br = r.getElementsByTagNameNS(W_NS, 'br')[0];
            if ((br.getAttributeNS(W_NS, 'type') || br.getAttribute('w:type')) === 'page') {
              pageBreakRun = r;
              continue;
            }
          }
          if (getElementText(r).includes('PROJECT NAME')) {
            targetRPr = r.getElementsByTagNameNS(W_NS, 'rPr')[0]?.cloneNode(true) as Element | null;
            p.removeChild(r);
          }
        }
        // Insert new runs before pageBreakRun
        const tempP = createWElement(doc, 'p');
        appendScriptAwareRuns(doc, tempP, displayTitle, { baseRPr: targetRPr, fontFamily: bodyFont });
        for (const nr of getDirectChildren(tempP, 'r')) {
          p.insertBefore(nr, pageBreakRun);
        }
        break;
      }
    }
  }

  // =========================================================================
  // 1. SECTION 01: INITIAL (TBL #01)
  // =========================================================================
  if (stripTemplateHints) {
    cleanParagraphHeading(findParaByPrefix('Section 01:'), 'Section 01: Initial');
  }
  const tbl1 = originalTables[0];
  if (tbl1) {
    normalizeTableFlow(doc, tbl1, maxWidthTwips);
    const rows = getDirectChildren(tbl1, 'tr');
    const setRowVal = (rowIdx: number, val: string) => {
      if (!rows[rowIdx]) return;
      const tcs = getDirectChildren(rows[rowIdx], 'tc');
      if (tcs[1]) setCellText(doc, tcs[1], val, { fontFamily: bodyFont });
    };
    setRowVal(0, report.projectName);
    const tbl1Sdts = Array.from(tbl1.getElementsByTagNameNS(W_NS, 'sdt'));
    if (tbl1Sdts[0]) setDropdownSdtValue(doc, tbl1Sdts[0], report.projectType, bodyFont);
    setRowVal(2, report.clubs);
    setRowVal(3, report.projectDate);
    setRowVal(4, report.projectInitiatedDate);
    setRowVal(5, report.venue);
    if (tbl1Sdts[1]) setDropdownSdtValue(doc, tbl1Sdts[1], report.avenue, bodyFont);
    if (tbl1Sdts[2]) setDropdownSdtValue(doc, tbl1Sdts[2], report.secondaryAvenue, bodyFont);
  }

  // =========================================================================
  // 2. SECTION 02: DESCRIPTION (11 text boxes + SDGs + Rotary Focus + Other Goals)
  // =========================================================================
  const sec02BoxMappings: Array<[string, string]> = [
    ['Project Description', report.projectDescription],
    ['Focus Area 1', report.focusArea1],
    ['Focus Area 2', report.focusArea2],
    ['Focus Area 3', report.focusArea3],
    ['Overall Goals and Takeaways', report.overallGoalsAndTakeaways],
    ['Objective 1', report.objective1],
    ['Objective 2', report.objective2],
    ['Objective 3', report.objective3],
    ['How Objective 1 was met', report.howObjective1Met],
    ['How Objective 2 was met', report.howObjective2Met],
    ['How Objective 3 was met', report.howObjective3Met],
  ];

  for (const [prefix, val] of sec02BoxMappings) {
    const p = findParaByPrefix(prefix);
    if (p) {
      replaceFloatingTextBoxWithFlowContainer(doc, body, p, val, maxWidthTwips, bodyFont, boxMinHeightTwips);
    }
  }

  if (stripTemplateHints) {
    cleanParagraphHeading(findParaByPrefix('Objective 1'), 'Objective 1');
    cleanParagraphHeading(findParaByPrefix('How Objective 1 was met'), 'How Objective 1 was met');
  }

  // Keep subheadings attached to their content
  const projObjH = findParaByPrefix('Project Objectives');
  if (projObjH) setKeepNext(doc, projObjH);
  const howObjH = findParaByPrefix('How Objectives Were Met');
  if (howObjH) setKeepNext(doc, howObjH);

  // De-float & fix ordering of SDG table (#2) and Rotary Focus Areas (#3)
  const tbl2Sdg = originalTables[1];
  const tbl3Rotary = originalTables[2];
  const sdgHeading = findParaByPrefix('Sustainable Development Goals');
  const sdgHint = findParaByPrefix('How to find out the sustainable development goals');
  const rotaryHeading = findParaByPrefix('Rotary Focus Areas');
  const rotaryHint = findParaByPrefix('How to find out the goals for your relevant project');

  if (tbl2Sdg) {
    normalizeTableFlow(doc, tbl2Sdg, maxWidthTwips);
    if (stripTemplateHints && sdgHint && sdgHint.parentNode) {
      sdgHint.parentNode.removeChild(sdgHint);
      if (sdgHeading) {
        setKeepNext(doc, sdgHeading);
        moveNodeAfter(body, tbl2Sdg, sdgHeading);
      }
    } else if (sdgHeading && sdgHint) {
      setKeepNext(doc, sdgHeading);
      setKeepNext(doc, sdgHint);
      moveNodeAfter(body, sdgHint, sdgHeading);
      moveNodeAfter(body, tbl2Sdg, sdgHint);
    }
    const sdgRows = getDirectChildren(tbl2Sdg, 'tr').slice(1);
    sdgRows.forEach((row, idx) => {
      const sdt = row.getElementsByTagNameNS(W_NS, 'sdt')[0];
      const chosen = report.sdgSelections[idx + 1] || '';
      if (sdt) setDropdownSdtValue(doc, sdt, chosen, bodyFont);
    });
  }

  if (tbl3Rotary) {
    normalizeTableFlow(doc, tbl3Rotary, maxWidthTwips);
    if (rotaryHeading) setKeepNext(doc, rotaryHeading);
    if (stripTemplateHints && rotaryHint && rotaryHint.parentNode) {
      rotaryHint.parentNode.removeChild(rotaryHint);
      if (rotaryHeading) {
        moveNodeAfter(body, tbl3Rotary, rotaryHeading);
      }
    } else if (rotaryHint) {
      setKeepNext(doc, rotaryHint);
      moveNodeAfter(body, tbl3Rotary, rotaryHint);
    }
    const rotarySdts = Array.from(tbl3Rotary.getElementsByTagNameNS(W_NS, 'sdt'));
    rotarySdts.forEach((sdt, idx) => {
      setDropdownSdtValue(doc, sdt, report.rotaryFocusAreas[idx] || '', bodyFont);
    });
  }

  // Other Goals (Optional)
  const otherGoalsP = findParaByPrefix('Other Goals');
  if (otherGoalsP) {
    // Strip embedded page break from Other Goals heading (Section 03 will use pageBreakBefore)
    for (const r of getDirectChildren(otherGoalsP, 'r')) {
      const brs = getDirectChildren(r, 'br');
      if (brs.length > 0 && getDirectChildren(r, 't').length === 0) {
        otherGoalsP.removeChild(r);
      }
    }
    if (hasRichContent(report.otherGoals)) {
      setKeepNext(doc, otherGoalsP);
      const otherPs = buildTextParagraphs(doc, report.otherGoals, {
        fontFamily: bodyFont || 'Montserrat',
        fontSizeHalfPt: 22,
        spacingAfter: 100,
      });
      let anchor: Node = otherGoalsP;
      for (const np of otherPs) {
        body.insertBefore(np, anchor.nextSibling);
        anchor = np;
      }
    }
  }

  // =========================================================================
  // 3. SECTION 03: COMMITTEE & ATTENDANCE (TBL #5, #6, #7, #8, #9)
  // =========================================================================
  const tbl5Chairs = originalTables[4];
  if (tbl5Chairs) {
    normalizeTableFlow(doc, tbl5Chairs, maxWidthTwips);
    const rows = getDirectChildren(tbl5Chairs, 'tr');
    for (let i = 0; i < 3; i++) {
      if (rows[i]) {
        const tcs = getDirectChildren(rows[i], 'tc');
        if (tcs[1]) setCellText(doc, tcs[1], report.chairs[i] || '', { fontFamily: bodyFont });
      }
    }
  }

  const tbl6Committee = originalTables[5];
  if (tbl6Committee) {
    normalizeTableFlow(doc, tbl6Committee, maxWidthTwips);
    const committeeRows = report.committee
      .filter((m) => m.name.trim() || m.role.trim() || m.volunteerHours.trim())
      .map((m) => [m.name, m.role, m.volunteerHours]);
    populateDynamicTable(doc, tbl6Committee, committeeRows, {
      fontFamily: bodyFont,
      rightAlignCols: [2],
      totalRow:
        committeeRows.length > 0
          ? ['Total Volunteer Hours', '', `${totals.totalVolunteerHours}`]
          : undefined,
    });
  }

  // Attendance tables (#7 Rotaract, #8 DSC, #9 Other) — de-float and place in logical order
  const tbl7Rotaract = originalTables[6];
  const tbl8Dsc = originalTables[7];
  const tbl9Other = originalTables[8];

  const rotaractP = findParaByPrefix('Rotaract Clubs:');
  const dscP = findParaByPrefix('District Steering Committee Attendance:');
  const otherAttP = findParaByPrefix('Other Project Attendance:');

  if (tbl7Rotaract) {
    normalizeTableFlow(doc, tbl7Rotaract, maxWidthTwips);
    if (rotaractP) {
      if (stripTemplateHints) {
        cleanParagraphHeading(rotaractP, 'Rotaract Clubs:');
      }
      setKeepNext(doc, rotaractP);
      moveNodeAfter(body, tbl7Rotaract, rotaractP);
    }
    const raRows = report.rotaractAttendance
      .filter((r) => r.clubName.trim() || r.count.trim())
      .map((r) => [r.clubName, r.count]);
    populateDynamicTable(doc, tbl7Rotaract, raRows, {
      fontFamily: bodyFont,
      rightAlignCols: [1],
      totalRow: raRows.length > 0 ? ['Total Rotaract Attendance', String(totals.rotaractParticipants)] : undefined,
    });
  }

  if (tbl8Dsc) {
    normalizeTableFlow(doc, tbl8Dsc, maxWidthTwips);
    if (dscP) {
      setKeepNext(doc, dscP);
      moveNodeAfter(body, tbl8Dsc, dscP);
    }
    const rows = getDirectChildren(tbl8Dsc, 'tr');
    if (rows[1]) {
      const tcs = getDirectChildren(rows[1], 'tc');
      if (tcs[0]) setCellText(doc, tcs[0], report.dscAttendance || '0', { fontFamily: bodyFont });
    }
  }

  if (tbl9Other) {
    normalizeTableFlow(doc, tbl9Other, maxWidthTwips);
    if (otherAttP) {
      setKeepNext(doc, otherAttP);
      moveNodeAfter(body, tbl9Other, otherAttP);
    }
    const oaRows = report.otherAttendance
      .filter((r) => r.clubName.trim() || r.count.trim())
      .map((r) => [r.clubName, r.count]);
    populateDynamicTable(doc, tbl9Other, oaRows, {
      fontFamily: bodyFont,
      rightAlignCols: [1],
      totalRow: oaRows.length > 0 ? ['Total Other Attendance', String(totals.otherParticipants)] : undefined,
    });
  }

  // =========================================================================
  // 4. SECTION 04: FINANCE (TBL #10 Incomes, TBL #11 Expenses)
  // =========================================================================
  if (stripTemplateHints) {
    for (const p of getDirectChildren(body, 'p')) {
      if (getElementText(p).includes('Please attach receipts on e-mail')) {
        body.removeChild(p);
      }
    }
  }
  const tbl10Income = originalTables[9];
  if (tbl10Income) {
    normalizeTableFlow(doc, tbl10Income, maxWidthTwips);
    const incRows = report.incomes
      .filter((i) => i.what.trim() || i.date.trim() || i.amount.trim())
      .map((i) => [i.what, i.date, formatMoneyInput(i.amount, report.currency)]);
    populateDynamicTable(doc, tbl10Income, incRows, {
      fontFamily: bodyFont,
      rightAlignCols: [2],
      totalRow:
        incRows.length > 0
          ? ['Total Income', '', formatCurrency(totals.totalIncome, report.currency)]
          : undefined,
    });
  }

  const tbl11Expense = originalTables[10];
  if (tbl11Expense) {
    normalizeTableFlow(doc, tbl11Expense, maxWidthTwips);
    const expRows = report.expenses
      .filter((e) => e.what.trim() || e.date.trim() || e.amount.trim())
      .map((e) => [e.what, e.date, formatMoneyInput(e.amount, report.currency)]);
    populateDynamicTable(doc, tbl11Expense, expRows, {
      fontFamily: bodyFont,
      rightAlignCols: [2],
      totalRow:
        expRows.length > 0
          ? ['Total Expenses', '', formatCurrency(totals.totalExpense, report.currency)]
          : undefined,
    });
  }

  // =========================================================================
  // 5. SECTION 05: PLANNING, PR TIMELINE & PR LINKS (TBL #12)
  // =========================================================================
  const projPlanP = findParaByPrefix('Project Planning:');
  if (projPlanP) {
    replaceFloatingTextBoxWithFlowContainer(doc, body, projPlanP, report.projectPlanning, maxWidthTwips, bodyFont, boxMinHeightTwips);
    if (stripTemplateHints) {
      cleanParagraphHeading(projPlanP, 'Project Planning:');
    }
  }

  // Update PR Content Timeline numbered list paragraphs
  const prTimelineHeader = findParaByPrefix('PR Content Timeline');
  const prLinksHeader = findParaByPrefix('Public Relations Links:');
  if (prTimelineHeader && prLinksHeader) {
    if (stripTemplateHints) {
      cleanParagraphHeading(prTimelineHeader, 'PR Content Timeline');
    }
    setKeepNext(doc, prTimelineHeader);
    // Collect existing list paragraphs between prTimelineHeader and prLinksHeader
    const existingTimelinePs: Element[] = [];
    let cur = prTimelineHeader.nextSibling;
    while (cur && cur !== prLinksHeader) {
      if (cur.nodeType === 1 && (cur as Element).localName === 'p') {
        existingTimelinePs.push(cur as Element);
      }
      cur = cur.nextSibling;
    }
    const protoListP = existingTimelinePs.find((p) => getElementText(p).trim().length > 0)?.cloneNode(true) as
      | Element
      | undefined;

    for (const p of existingTimelinePs) body.removeChild(p);

    const timelineItems = report.prPlanTimeline.filter((t) => t.trim().length > 0);
    const itemsToWrite = timelineItems.length > 0 ? timelineItems : [''];
    for (const itemText of itemsToWrite) {
      const p = protoListP ? (protoListP.cloneNode(true) as Element) : createWElement(doc, 'p');
      const baseRPr = p.getElementsByTagNameNS(W_NS, 'rPr')[0]?.cloneNode(true) as Element | null;
      removeDirectChildren(p, 'r');
      appendScriptAwareRuns(doc, p, itemText, { baseRPr, fontFamily: bodyFont });
      body.insertBefore(p, prLinksHeader);
    }
  }

  // PR Links Table (#12) — dynamically clone rows with UNIQUE w:sdt w:id values!
  const tbl12PrLinks = originalTables[11];
  if (tbl12PrLinks) {
    normalizeTableFlow(doc, tbl12PrLinks, maxWidthTwips);
    const rows = getDirectChildren(tbl12PrLinks, 'tr');
    if (rows.length >= 2) {
      const protoRow = rows[1].cloneNode(true) as Element;
      for (let i = 1; i < rows.length; i++) tbl12PrLinks.removeChild(rows[i]);

      const activeLinks = report.prLinks.filter((l) => l.url.trim() || l.phase.trim() || l.paid.trim());
      const rowsToRender = activeLinks.length > 0 ? activeLinks : [{ id: 'empty', url: '', phase: '', paid: '' }];

      for (const link of rowsToRender) {
        const tr = protoRow.cloneNode(true) as Element;
        setRowCantSplit(doc, tr);

        // Assign fresh unique IDs to every cloned w:sdt inside this row
        const sdts = Array.from(tr.getElementsByTagNameNS(W_NS, 'sdt'));
        for (const sdt of sdts) {
          const idEl = sdt.getElementsByTagNameNS(W_NS, 'id')[0];
          if (idEl) {
            idEl.setAttributeNS(W_NS, 'w:val', String(nextSdtId()));
          }
        }

        const firstTc = getDirectChildren(tr, 'tc')[0];
        if (firstTc) setCellText(doc, firstTc, link.url, { fontFamily: bodyFont });
        if (sdts[0]) setDropdownSdtValue(doc, sdts[0], link.phase, bodyFont);
        if (sdts[1]) setDropdownSdtValue(doc, sdts[1], link.paid, bodyFont);

        tbl12PrLinks.appendChild(tr);
      }
    }
  }

  // =========================================================================
  // 6. SECTION 06: STAKEHOLDERS (TBL #13 Beneficiaries, TBL #14 Partners)
  // =========================================================================
  const tbl13Ben = originalTables[12];
  if (tbl13Ben) {
    normalizeTableFlow(doc, tbl13Ben, maxWidthTwips);
    const benRows = report.beneficiaries.filter((b) => b.trim()).map((b) => [b]);
    populateDynamicTable(doc, tbl13Ben, benRows, { fontFamily: bodyFont });
  }

  const tbl14Partners = originalTables[13];
  const partnersP = findParaByPrefix('Partners:');
  if (tbl14Partners) {
    normalizeTableFlow(doc, tbl14Partners, maxWidthTwips);
    if (partnersP) {
      setKeepNext(doc, partnersP);
      moveNodeAfter(body, tbl14Partners, partnersP);
    }
    const partRows = report.partners.filter((p) => p.trim()).map((p) => [p]);
    populateDynamicTable(doc, tbl14Partners, partRows, { fontFamily: bodyFont });
  }

  // =========================================================================
  // 7. SECTION 07: OUTCOMES & SCOPE (3 text boxes)
  // =========================================================================
  const sec07Mappings: Array<[string, string]> = [
    ['Project Outcomes: Short term', report.shortTermOutcomes],
    ['Project Outcomes: Long term', report.longTermOutcomes],
    ['Scope for Improvement', report.scopeForImprovement],
  ];
  for (const [prefix, val] of sec07Mappings) {
    const p = findParaByPrefix(prefix);
    if (p) {
      replaceFloatingTextBoxWithFlowContainer(doc, body, p, val, maxWidthTwips, bodyFont, boxMinHeightTwips);
    }
  }

  // =========================================================================
  // 8. SECTION 08: PHOTOGRAPHS
  // =========================================================================
  const sec08Hint = findParaByPrefix('Attach all photographs from event');
  const annualSummaryHeading = findParaByPrefix('ANNUAL REPORT SUMMARY');

  if (sec08Hint && annualSummaryHeading) {
    // Strip the 23 empty spacer paragraphs between sec08Hint and annualSummaryHeading
    let cur = sec08Hint.nextSibling;
    while (cur && cur !== annualSummaryHeading) {
      const next = cur.nextSibling;
      if (cur.nodeType === 1 && (cur as Element).localName === 'p' && !getElementText(cur).trim()) {
        body.removeChild(cur);
      }
      cur = next;
    }

    if (stripTemplateHints && sec08Hint.parentNode) {
      sec08Hint.parentNode.removeChild(sec08Hint);
    }

    if (report.photos && report.photos.length > 0) {
      const mediaRegistry = await createMediaRegistry(zip, 'word/_rels/document.xml.rels', 'photo_');
      const contentHeightIn =
        report.design?.enabled
          ? Math.max(4, 11 - report.design.marginTopIn - report.design.marginBottomIn - 0.5)
          : 8.6;
      await injectPhotosSection(
        doc,
        body,
        annualSummaryHeading,
        report.photos,
        report.photoLayoutMode,
        report.photoPreset,
        mediaRegistry,
        nextDocPrId,
        maxWidthTwips,
        contentHeightIn
      );
      mediaRegistry.finalize();
    }
  }

  // =========================================================================
  // 9. ANNUAL REPORT SUMMARY
  // =========================================================================
  if (annualSummaryHeading) {
    setKeepNext(doc, annualSummaryHeading);

    const whatNeedsP = findParaByPrefix('WHAT NEEDS TO BE INCLUDED:');
    const sectPr = getFirstDirectChild(body, 'sectPr');

    const shouldRemoveAnnualInstructions =
      stripTemplateHints || !report.annualSummary.keepInstructions;

    if (shouldRemoveAnnualInstructions && whatNeedsP) {
      // Remove "WHAT NEEDS TO BE INCLUDED:" and its 5 bullet instruction paragraphs
      let cur: Node | null = whatNeedsP;
      let removedCount = 0;
      while (cur && cur !== sectPr && removedCount < 8) {
        const next: Node | null = cur.nextSibling;
        const txt = getElementText(cur).trim();
        if (
          txt === 'WHAT NEEDS TO BE INCLUDED:' ||
          txt === 'The project chairs.' ||
          txt === 'The total number of participants.' ||
          txt === 'The total number of volunteer hours.' ||
          txt === 'The sustainable development goals met.' ||
          txt === 'Overall description of the project (small paragraph)'
        ) {
          body.removeChild(cur);
          removedCount++;
        }
        cur = next;
      }
    }

    // Build auto-filled (or overridden) summary block
    const activeChairs = report.chairs.filter((c) => c.trim()).join(', ');
    const chairsText = report.annualSummary.chairsOverride ?? (activeChairs || '—');
    const participantsText =
      report.annualSummary.totalParticipantsOverride ?? String(totals.totalParticipants);
    const hoursText =
      report.annualSummary.totalVolunteerHoursOverride ?? String(totals.totalVolunteerHours);
    const sdgsText =
      report.annualSummary.sdgsMetOverride ?? (totals.sdgsMetSummary || 'None selected');
    const shortDesc = hasRichContent(report.annualSummary.shortDescription)
      ? report.annualSummary.shortDescription.trim()
      : richTextToPlainText(report.projectDescription).trim().slice(0, 400);

    const summaryEntries: Array<[string, string]> = [
      ['Project Chairs: ', chairsText],
      ['Total Participants: ', participantsText],
      ['Total Volunteer Hours: ', hoursText],
      ['Sustainable Development Goals Met: ', sdgsText],
    ];

    const dividerP = createWElement(doc, 'p');
    const divPPr = createWElement(doc, 'pPr');
    divPPr.appendChild(createWElement(doc, 'spacing', { before: '200', after: '120' }));
    dividerP.appendChild(divPPr);
    body.insertBefore(dividerP, sectPr);

    for (const [label, value] of summaryEntries) {
      const p = createWElement(doc, 'p');
      const pPr = createWElement(doc, 'pPr');
      pPr.appendChild(createWElement(doc, 'spacing', { before: '60', after: '80', line: '260', lineRule: 'auto' }));
      p.appendChild(pPr);
      appendScriptAwareRuns(doc, p, label, {
        fontFamily: bodyFont || 'Montserrat',
        fontSizeHalfPt: 22,
        bold: true,
      });
      appendScriptAwareRuns(doc, p, value, {
        fontFamily: bodyFont || 'Montserrat',
        fontSizeHalfPt: 22,
      });
      body.insertBefore(p, sectPr);
    }

    if (shortDesc) {
      const descLabelP = createWElement(doc, 'p');
      const dlPPr = createWElement(doc, 'pPr');
      dlPPr.appendChild(createWElement(doc, 'spacing', { before: '120', after: '60' }));
      descLabelP.appendChild(dlPPr);
      setKeepNext(doc, descLabelP);
      appendScriptAwareRuns(doc, descLabelP, 'Overall Description:', {
        fontFamily: bodyFont || 'Montserrat',
        fontSizeHalfPt: 22,
        bold: true,
      });
      body.insertBefore(descLabelP, sectPr);

      const descPs = buildTextParagraphs(doc, shortDesc, {
        fontFamily: bodyFont || 'Montserrat',
        fontSizeHalfPt: 22,
        spacingAfter: 80,
      });
      for (const dp of descPs) body.insertBefore(dp, sectPr);
    }
  }

  // =========================================================================
  // 10. PAGINATION, USER PAGE BREAKS & BLANK-PAGE ELIMINATION
  // =========================================================================
  const breakPrefixMap: Array<[string, PageBreakKey]> = [
    ['Section 02: Description', 'sec02'],
    ['Sustainable Development Goals', 'sdgs'],
    ['Rotary Focus Areas', 'rotary'],
    ['Section 03: Committee & Attendance', 'sec03'],
    ['Project Attendance:', 'attendance'],
    ['Section 04: Finance', 'sec04'],
    ['Section 05: Planning', 'sec05'],
    ['Public Relations Plan:', 'prPlan'],
    ['Section 06: Stakeholders', 'sec06'],
    ['Section 07: Outcomes & Scope', 'sec07'],
    ['Section 08: Photographs', 'sec08'],
    ['ANNUAL REPORT SUMMARY', 'summary'],
  ];

  // Pass 1: Remove standalone page breaks, strip stray line breaks inside headings, apply user-chosen pageBreakBefore
  const finalBodyChildren = Array.from(body.childNodes);
  for (const node of finalBodyChildren) {
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (el.localName !== 'p') continue;

    const txt = getElementText(el).trim();
    const hasDrawing =
      el.getElementsByTagNameNS(W_NS, 'drawing').length > 0 ||
      el.getElementsByTagNameNS(MC_NS, 'AlternateContent').length > 0;

    const brs = Array.from(el.getElementsByTagNameNS(W_NS, 'br'));
    const hasPageBreak = brs.some(
      (b) => (b.getAttributeNS(W_NS, 'type') || b.getAttribute('w:type')) === 'page'
    );

    if (!txt && !hasDrawing && hasPageBreak) {
      body.removeChild(el);
      continue;
    }

    if (txt && hasPageBreak) {
      for (const b of brs) {
        if ((b.getAttributeNS(W_NS, 'type') || b.getAttribute('w:type')) === 'page') {
          const rParent = b.parentNode;
          if (rParent && rParent.parentNode === el && getElementText(rParent).trim() === '') {
            el.removeChild(rParent);
          } else if (b.parentNode) {
            b.parentNode.removeChild(b);
          }
        }
      }
    }

    // Apply pageBreakBefore according to user's Design Mode page-break config
    const matchedBreak = breakPrefixMap.find(([pref]) => txt.startsWith(pref));
    if (matchedBreak) {
      const [, key] = matchedBreak;
      const pPr = ensureChild(doc, el, 'pPr', true);
      if (pageBreaks[key]) {
        setPageBreakBefore(doc, el);
      } else {
        removeDirectChildren(pPr, 'pageBreakBefore');
      }
      setKeepNext(doc, el);
    } else if (/^(Section 01:|Incomes:|Expenses:|Public Relations Links:|Project Committee|Beneficiaries:|Partners:)/.test(txt)) {
      setKeepNext(doc, el);
    }
  }

  // Pass 2: Eliminate EVERY empty paragraph immediately before a pageBreakBefore heading,
  // immediately after a section heading, immediately before sectPr, or consecutive empty paragraphs.
  // This prevents Word from pushing a lonely empty paragraph onto a blank page before a pageBreakBefore!
  const isEmptySpacerP = (node: Node | null): boolean => {
    if (!node || node.nodeType !== 1) return false;
    const el = node as Element;
    if (el.localName !== 'p') return false;
    const hasDrawing =
      el.getElementsByTagNameNS(W_NS, 'drawing').length > 0 ||
      el.getElementsByTagNameNS(MC_NS, 'AlternateContent').length > 0;
    return !hasDrawing && getElementText(el).trim() === '';
  };

  const hasPageBreakBeforeAttr = (node: Node | null): boolean => {
    if (!node || node.nodeType !== 1) return false;
    const el = node as Element;
    if (el.localName !== 'p') return false;
    const pPr = getFirstDirectChild(el, 'pPr');
    return Boolean(pPr && getFirstDirectChild(pPr, 'pageBreakBefore'));
  };

  const pass2Nodes = Array.from(body.childNodes);
  let prevWasEmpty = false;
  let prevWasHeading = false;

  for (let i = 0; i < pass2Nodes.length; i++) {
    const node = pass2Nodes[i];
    if (node.nodeType !== 1) continue;
    const el = node as Element;

    if (isEmptySpacerP(el)) {
      // Look ahead past any consecutive empty spacers and bookmark markers to the next meaningful element
      let nextMeaningful: Element | null = null;
      for (let j = i + 1; j < pass2Nodes.length; j++) {
        const cand = pass2Nodes[j];
        if (cand.nodeType !== 1) continue;
        const candEl = cand as Element;
        if (
          isEmptySpacerP(candEl) ||
          candEl.localName === 'bookmarkEnd' ||
          candEl.localName === 'bookmarkStart'
        ) {
          continue;
        }
        nextMeaningful = candEl;
        break;
      }
      // Remove empty spacer if:
      // 1) next meaningful element starts on a new page (prevents blank page in Word!)
      // 2) next meaningful element is sectPr (prevents trailing blank page!)
      // 3) previous element was already an empty spacer
      // 4) previous element was a section heading (keep heading tight with its table/box)
      if (
        !nextMeaningful ||
        nextMeaningful.localName === 'sectPr' ||
        hasPageBreakBeforeAttr(nextMeaningful) ||
        prevWasEmpty ||
        prevWasHeading
      ) {
        body.removeChild(el);
        continue;
      }
      prevWasEmpty = true;
      prevWasHeading = false;
    } else {
      prevWasEmpty = false;
      const txt = el.localName === 'p' ? getElementText(el).trim() : '';
      prevWasHeading =
        el.localName === 'p' &&
        (breakPrefixMap.some(([pref]) => txt.startsWith(pref)) || txt.startsWith('Section 01:'));
    }
  }

  // =========================================================================
  // 11. DESIGN MODE OVERRIDES (No-op when design.enabled === false)
  // =========================================================================
  await applyDesignOverrides(zip, doc, report.design, nextDocPrId);

  // Serialize updated word/document.xml back into ZIP
  zip.file('word/document.xml', serializeXml(doc));

  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return outBytes;
}

import JSZip from 'jszip';
import type { Element, Node } from '@xmldom/xmldom';
import {
  computeReportTotals,
  createEmptyReport,
  type AttendanceEntry,
  type CommitteeMember,
  type CurrencyCode,
  type DropdownOption,
  type FinanceEntry,
  type PhotoGroup,
  type PhotoItem,
  type PhotoLayoutMode,
  type PhotoPreset,
  type PrLinkEntry,
  type ReportData,
  type TemplateMetadata,
} from '../types.js';
import {
  blocksToSafeHtml,
  type RichAlign,
  type RichBlock,
  type RichRun,
} from '../richText.js';
import {
  A_NS,
  EMU_PER_INCH,
  MC_NS,
  R_NS,
  V_NS,
  W_NS,
  WP_NS,
  getDirectChildren,
  getFirstDirectChild,
  parseXml,
} from './xmlUtils.js';

export interface ImportedDocxSummary {
  fileName: string;
  projectName: string;
  filledNarrativeFields: number;
  totalNarrativeFields: number;
  sdgsCount: number;
  rotaryFocusCount: number;
  committeeCount: number;
  attendanceCount: number;
  incomesCount: number;
  expensesCount: number;
  prLinksCount: number;
  beneficiariesCount: number;
  partnersCount: number;
  photosCount: number;
  detectedLayoutMode: PhotoLayoutMode;
  warnings: string[];
  unmappedNotes: string[];
}

export interface ImportedDocxResult {
  report: ReportData;
  summary: ImportedDocxSummary;
}

type MajorSection =
  | 'cover'
  | 'sec01'
  | 'sec02'
  | 'sec03'
  | 'sec04'
  | 'sec05'
  | 'sec06'
  | 'sec07'
  | 'sec08'
  | 'summary';

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const KNOWN_TEMPLATE_HINTS = [
  /^\*\s*[→\-–>]?\s*mandatory$/i,
  /^how to find out the sustainable development goals/i,
  /^how to find out the goals for your relevant project/i,
  /^\(?\s*please attach receipts on e-?mail\s*\)?$/i,
  /^attach all photographs from event/i,
  /^\(?\s*list down all the rotaract clubs that attended/i,
  /^\(?\s*example only\s*[–-]\s*explain in detail/i,
  /^\*?\s*\(?\s*detailed plan about how the project was executed\s*\)?$/i,
  /^what needs to be included:?$/i,
  /^the project chairs\.?$/i,
  /^the total number of participants\.?$/i,
  /^the total number of volunteer hours\.?$/i,
  /^the sustainable development goals met\.?$/i,
  /^overall description of the project\s*\(small paragraph\)?\.?$/i,
];

function uid(prefix: string, idx: number): string {
  return `${prefix}_imp_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Cleans imported XML text: removes exporter soft-break \u200B & BOM while preserving
 * ZWJ (\u200D) and ZWNJ (\u200C) needed for Sinhala, Tamil, and Emoji sequences.
 */
function cleanText(raw: string): string {
  return raw
    .replace(/\u200B/g, '')
    .replace(/\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function isPlaceholderValue(val: string): boolean {
  const t = val.trim();
  if (!t) return true;
  if (/^choose an item\.?$/i.test(t)) return true;
  if (/^click or tap here/i.test(t)) return true;
  if (/^select\b.*\.\.\.$/i.test(t)) return true;
  if (/^[—–-]+$/.test(t)) return true;
  return false;
}

function isTemplateHintLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  return KNOWN_TEMPLATE_HINTS.some((re) => re.test(t));
}

/**
 * Extracts text from a <w:p> EXCLUDING any embedded <mc:AlternateContent>, <w:drawing>, or <w:pict>
 * so floating text boxes never bleed into or duplicate paragraph headings.
 */
function getParagraphDirectText(node: Node): string {
  const parts: string[] = [];

  const walk = (n: Node) => {
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const ln = el.localName;
    if (
      ln === 'AlternateContent' ||
      ln === 'drawing' ||
      ln === 'pict' ||
      ln === 'txbxContent' ||
      ln === 'textbox' ||
      ln === 'pPr' ||
      ln === 'rPr' ||
      ln === 'sdtPr'
    ) {
      return;
    }
    if (ln === 't') {
      parts.push(el.textContent ?? '');
      return;
    }
    if (ln === 'tab') {
      parts.push(' ');
      return;
    }
    if (ln === 'br' || ln === 'cr') {
      const brType = el.getAttributeNS(W_NS, 'type') || el.getAttribute('w:type') || '';
      if (brType !== 'page' && brType !== 'column') {
        parts.push('\n');
      }
      return;
    }
    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i]);
    }
  };

  walk(node);
  return cleanText(parts.join(''));
}

function getParagraphWithListPrefix(p: Element): string {
  const txt = getParagraphDirectText(p).replace(/\s+$/g, '');
  if (!txt.trim()) return '';
  const pPr = getFirstDirectChild(p, 'pPr');
  const hasNumPr = Boolean(pPr && getFirstDirectChild(pPr, 'numPr'));
  if (hasNumPr && !/^\s*(?:[-•*]|\d+[.)])\s+/.test(txt)) {
    return `- ${txt.trim()}`;
  }
  return txt;
}

function isWBoolEnabled(rPr: Element, tagName: string): boolean {
  const el = getFirstDirectChild(rPr, tagName);
  if (!el) return false;
  const val = (el.getAttributeNS(W_NS, 'val') || el.getAttribute('w:val') || '').toLowerCase();
  return val !== '0' && val !== 'false' && val !== 'none';
}

/**
 * Extracts narrative paragraphs preserving rich Word formatting (bold, italic, underline, strike,
 * sub/sup, deliberate colors/highlights, bullet/numbered lists, blockquotes & alignment) when present,
 * and returning clean plain text when no rich formatting is present.
 */
function extractRichNarrativeFromParagraphs(ps: Element[]): string {
  if (ps.length === 0) return '';

  let hasRichFormatting = false;
  const blocks: RichBlock[] = [];
  let numCounter = 0;

  for (const p of ps) {
    const pPr = getFirstDirectChild(p, 'pPr');
    const hasNumPr = Boolean(pPr && getFirstDirectChild(pPr, 'numPr'));
    const jcEl = pPr ? getFirstDirectChild(pPr, 'jc') : null;
    const jcVal = (jcEl?.getAttributeNS(W_NS, 'val') || jcEl?.getAttribute('w:val') || '').toLowerCase();
    const align: RichAlign | undefined =
      jcVal === 'center'
        ? 'center'
        : jcVal === 'right'
          ? 'right'
          : jcVal === 'both' || jcVal === 'justify'
            ? 'justify'
            : undefined;
    if (align) hasRichFormatting = true;

    const pBdr = pPr ? getFirstDirectChild(pPr, 'pBdr') : null;
    const isBlockquote = Boolean(pBdr && getFirstDirectChild(pBdr, 'left'));
    const isHr =
      Boolean(pBdr && getFirstDirectChild(pBdr, 'bottom')) && !getParagraphDirectText(p).trim();
    if (isHr) {
      hasRichFormatting = true;
      blocks.push({ type: 'hr', runs: [] });
      continue;
    }

    const runs: RichRun[] = [];
    const directChildren = Array.from(p.childNodes).filter((n) => n.nodeType === 1) as Element[];

    const collectRun = (rEl: Element) => {
      // Skip drawings/AlternateContent inside runs
      const rTxt = getParagraphDirectText(rEl);
      if (!rTxt) return;
      const rPr = getFirstDirectChild(rEl, 'rPr');
      const run: RichRun = { text: rTxt };
      if (rPr) {
        if (isWBoolEnabled(rPr, 'b')) {
          run.bold = true;
          hasRichFormatting = true;
        }
        if (isWBoolEnabled(rPr, 'i')) {
          run.italic = true;
          hasRichFormatting = true;
        }
        const uEl = getFirstDirectChild(rPr, 'u');
        if (uEl) {
          const uVal = (uEl.getAttributeNS(W_NS, 'val') || uEl.getAttribute('w:val') || 'single').toLowerCase();
          if (uVal !== 'none') {
            run.underline = true;
            hasRichFormatting = true;
          }
        }
        if (isWBoolEnabled(rPr, 'strike') || isWBoolEnabled(rPr, 'dstrike')) {
          run.strike = true;
          hasRichFormatting = true;
        }
        const vaEl = getFirstDirectChild(rPr, 'vertAlign');
        const vaVal = (vaEl?.getAttributeNS(W_NS, 'val') || vaEl?.getAttribute('w:val') || '').toLowerCase();
        if (vaVal === 'superscript') {
          run.sup = true;
          hasRichFormatting = true;
        } else if (vaVal === 'subscript') {
          run.sub = true;
          hasRichFormatting = true;
        }
        const colorEl = getFirstDirectChild(rPr, 'color');
        const colorVal = (colorEl?.getAttributeNS(W_NS, 'val') || colorEl?.getAttribute('w:val') || '').toUpperCase();
        if (/^[0-9A-F]{6}$/.test(colorVal) && colorVal !== '000000' && colorVal !== '111111' && colorVal !== 'FFFFFF') {
          run.colorHex = colorVal;
          hasRichFormatting = true;
        }
        const shdEl = getFirstDirectChild(rPr, 'shd');
        const fillVal = (shdEl?.getAttributeNS(W_NS, 'fill') || shdEl?.getAttribute('w:fill') || '').toUpperCase();
        if (/^[0-9A-F]{6}$/.test(fillVal) && fillVal !== 'FFFFFF' && fillVal !== '000000') {
          run.highlightHex = fillVal;
          hasRichFormatting = true;
        }
      }
      runs.push(run);
    };

    for (const ch of directChildren) {
      if (ch.localName === 'r') {
        collectRun(ch);
      } else if (ch.localName === 'hyperlink') {
        for (const hr of getDirectChildren(ch, 'r')) collectRun(hr);
      }
    }

    const fullLine = runs.map((r) => r.text).join('');
    if (!fullLine.trim()) {
      if (blocks.length > 0) blocks.push({ type: 'paragraph', runs: [] });
      continue;
    }

    // Detect bullet or numbered list prefixes (from Word numPr OR our exporter's hanging-indent bullets/numbers)
    const indEl = pPr ? getFirstDirectChild(pPr, 'ind') : null;
    const indLeft = Number(indEl?.getAttributeNS(W_NS, 'left') || indEl?.getAttribute('w:left') || '0');
    const indHang = Number(indEl?.getAttributeNS(W_NS, 'hanging') || indEl?.getAttribute('w:hanging') || '0');

    const bulletGlyphMatch = fullLine.match(/^([•◦▪–])\s{1,3}(.*)$/);
    const numPrefixMatch = indHang > 0 ? fullLine.match(/^(\d+|[a-z])\.\s{1,3}(.*)$/) : null;

    if (hasNumPr || (indHang > 0 && bulletGlyphMatch)) {
      hasRichFormatting = true;
      numCounter = 0;
      const lvl = indLeft > 500 ? Math.min(3, Math.round((indLeft - 360) / 300)) : 0;
      // Strip the synthetic leading glyph run if it was our exporter's "•  " prefix
      const cleanedRuns = [...runs];
      if (bulletGlyphMatch && cleanedRuns[0] && /^[•◦▪–]\s+$/.test(cleanedRuns[0].text)) {
        cleanedRuns.shift();
      } else if (bulletGlyphMatch && cleanedRuns[0]) {
        cleanedRuns[0] = { ...cleanedRuns[0], text: cleanedRuns[0].text.replace(/^[•◦▪–]\s+/, '') };
      }
      blocks.push({ type: 'bullet', level: Math.max(0, lvl), align, runs: cleanedRuns });
      continue;
    }

    if (numPrefixMatch) {
      hasRichFormatting = true;
      numCounter++;
      const lvl = indLeft > 550 ? Math.min(3, Math.round((indLeft - 420) / 300)) : 0;
      const cleanedRuns = [...runs];
      if (cleanedRuns[0] && /^(?:\d+|[a-z])\.\s+$/.test(cleanedRuns[0].text)) {
        cleanedRuns.shift();
      } else if (cleanedRuns[0]) {
        cleanedRuns[0] = { ...cleanedRuns[0], text: cleanedRuns[0].text.replace(/^(?:\d+|[a-z])\.\s+/, '') };
      }
      blocks.push({ type: 'numbered', level: Math.max(0, lvl), orderIndex: numCounter, align, runs: cleanedRuns });
      continue;
    }

    numCounter = 0;
    if (isBlockquote) {
      hasRichFormatting = true;
      blocks.push({ type: 'blockquote', align, runs });
    } else {
      blocks.push({ type: 'paragraph', align, runs });
    }
  }

  // Trim trailing empty blocks
  while (
    blocks.length > 0 &&
    blocks[blocks.length - 1].type === 'paragraph' &&
    blocks[blocks.length - 1].runs.every((r) => !r.text.trim())
  ) {
    blocks.pop();
  }

  if (blocks.length === 0) return '';
  if (!hasRichFormatting) {
    return blocks
      .map((b) => b.runs.map((r) => r.text).join('').replace(/\s+$/g, ''))
      .join('\n')
      .trim();
  }
  return blocksToSafeHtml(blocks);
}

function extractTxbxContentText(txbxContent: Element): string {
  const ps = getDirectChildren(txbxContent, 'p');
  if (ps.length === 0) return cleanText(getParagraphDirectText(txbxContent)).trim();
  return extractRichNarrativeFromParagraphs(ps);
}

/**
 * Extracts text from any text boxes inside a paragraph without duplicating Choice + Fallback copies.
 */
function extractTextBoxTextFromNode(container: Element): string {
  const chunks: string[] = [];

  const collectInBranch = (branch: Element): string[] => {
    const out: string[] = [];
    const txbxs = Array.from(branch.getElementsByTagNameNS(W_NS, 'txbxContent'));
    for (const tb of txbxs) {
      const txt = extractTxbxContentText(tb);
      if (txt) out.push(txt);
    }
    return out;
  };

  const walk = (n: Node) => {
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const ln = el.localName;

    if (ln === 'AlternateContent' && el.namespaceURI === MC_NS) {
      const choice = getFirstDirectChild(el, 'Choice');
      const fallback = getFirstDirectChild(el, 'Fallback');
      const choiceTexts = choice ? collectInBranch(choice) : [];
      if (choiceTexts.length > 0) {
        chunks.push(...choiceTexts);
      } else if (fallback) {
        chunks.push(...collectInBranch(fallback));
      }
      return;
    }

    if (ln === 'txbxContent' && el.namespaceURI === W_NS) {
      const txt = extractTxbxContentText(el);
      if (txt) chunks.push(txt);
      return;
    }

    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i]);
    }
  };

  walk(container);
  return chunks.join('\n').trim();
}

/**
 * Extracts multi-paragraph text inside a table cell (including any w:sdt content controls),
 * preserving intentional line breaks and avoiding Choice+Fallback duplication.
 */
function getCellText(tc: Element): string {
  // Check if this cell wraps or contains an SDT showing placeholder text
  const sdt = tc.getElementsByTagNameNS(W_NS, 'sdt')[0];
  if (sdt) {
    const sdtPr = getFirstDirectChild(sdt, 'sdtPr');
    const showingPlcHdr = sdtPr ? getFirstDirectChild(sdtPr, 'showingPlcHdr') : null;
    const sdtContent = getFirstDirectChild(sdt, 'sdtContent');
    if (sdtContent) {
      const ps = Array.from(sdtContent.getElementsByTagNameNS(W_NS, 'p'));
      const raw =
        ps.length > 0
          ? ps.map((p) => getParagraphDirectText(p).replace(/\s+$/g, '')).join('\n').trim()
          : getParagraphDirectText(sdtContent).trim();
      if (showingPlcHdr && isPlaceholderValue(raw)) return '';
      if (raw) return raw;
    }
  }

  const lines: string[] = [];
  const directPs = getDirectChildren(tc, 'p');
  if (directPs.length > 0) {
    for (const p of directPs) {
      const directTxt = getParagraphWithListPrefix(p);
      const boxTxt = extractTextBoxTextFromNode(p);
      if (directTxt) lines.push(directTxt);
      else if (boxTxt) lines.push(boxTxt);
      else if (lines.length > 0) lines.push('');
    }
  } else {
    const allPs = Array.from(tc.getElementsByTagNameNS(W_NS, 'p'));
    for (const p of allPs) {
      const t = getParagraphWithListPrefix(p);
      if (t) lines.push(t);
    }
  }

  // Trim trailing blank lines while keeping internal paragraph spacing
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  while (lines.length > 0 && lines[0].trim() === '') {
    lines.shift();
  }
  return lines.join('\n').trim();
}

/**
 * Returns direct <w:tc> cells of a <w:tr>, unwrapping any <w:sdt><w:sdtContent><w:tc> wrappers
 * (like the Rotaract template's Section 01, SDG, Rotary, and PR Links dropdown cells).
 */
function getRowCells(tr: Element): Element[] {
  const cells: Element[] = [];
  for (let i = 0; i < tr.childNodes.length; i++) {
    const ch = tr.childNodes[i];
    if (ch.nodeType !== 1) continue;
    const el = ch as Element;
    if (el.localName === 'tc') {
      cells.push(el);
    } else if (el.localName === 'sdt') {
      const sdtContent = getFirstDirectChild(el, 'sdtContent');
      if (sdtContent) {
        const innerTcs = getDirectChildren(sdtContent, 'tc');
        if (innerTcs.length > 0) {
          cells.push(...innerTcs);
        } else {
          // Rare nested SDT
          const nested = Array.from(sdtContent.getElementsByTagNameNS(W_NS, 'tc'));
          if (nested[0]) cells.push(nested[0]);
        }
      }
    }
  }
  return cells;
}

/**
 * Extracts text from a cell or its wrapping <w:sdt> (properly honoring w:showingPlcHdr).
 */
function getRowCellValues(tr: Element): string[] {
  const values: string[] = [];
  for (let i = 0; i < tr.childNodes.length; i++) {
    const ch = tr.childNodes[i];
    if (ch.nodeType !== 1) continue;
    const el = ch as Element;
    if (el.localName === 'tc') {
      values.push(getCellText(el));
    } else if (el.localName === 'sdt') {
      const sdtPr = getFirstDirectChild(el, 'sdtPr');
      const showingPlcHdr = sdtPr ? getFirstDirectChild(sdtPr, 'showingPlcHdr') : null;
      const sdtContent = getFirstDirectChild(el, 'sdtContent');
      if (sdtContent) {
        const innerTcs = getDirectChildren(sdtContent, 'tc');
        if (innerTcs.length > 0) {
          for (const tc of innerTcs) {
            const val = getCellText(tc);
            values.push(showingPlcHdr && isPlaceholderValue(val) ? '' : val);
          }
        } else {
          const val = getParagraphDirectText(sdtContent).trim();
          values.push(showingPlcHdr && isPlaceholderValue(val) ? '' : val);
        }
      }
    }
  }
  return values;
}

function normalizeIsoDate(raw: string): { iso: string; note?: string } {
  const cleaned = cleanText(raw).trim();
  if (!cleaned || isPlaceholderValue(cleaned)) return { iso: '' };

  // Already YYYY-MM-DD
  const exactIso = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (exactIso) {
    const [, y, m, d] = exactIso;
    return { iso: formatYmd(Number(y), Number(m), Number(d)) };
  }

  // YYYY/MM/DD or YYYY.MM.DD
  const ymd = cleaned.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (ymd) {
    const [, y, m, d] = ymd;
    return { iso: formatYmd(Number(y), Number(m), Number(d)) };
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (defaults to DMY for Sri Lanka / AU / UK clubs)
  const dmy = cleaned.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (dmy) {
    let a = Number(dmy[1]);
    let b = Number(dmy[2]);
    let y = Number(dmy[3]);
    if (y < 100) y += 2000;
    let day = a;
    let month = b;
    if (b > 12 && a <= 12) {
      month = a;
      day = b;
    }
    const iso = formatYmd(y, month, day);
    if (iso) return { iso };
  }

  // "15th August 2026" or "15 Aug, 2026" or "15 - 16 August 2026"
  const dayMonthYear = cleaned.match(
    /^(\d{1,2})(?:st|nd|rd|th)?(?:\s*[-–&]\s*\d{1,2}(?:st|nd|rd|th)?)?\s+(?:of\s+)?([A-Za-z]+),?\s+(\d{4})$/i
  );
  if (dayMonthYear) {
    const day = Number(dayMonthYear[1]);
    const month = MONTH_MAP[dayMonthYear[2].toLowerCase()];
    const year = Number(dayMonthYear[3]);
    if (month) {
      const iso = formatYmd(year, month, day);
      if (iso) {
        const isRange = /[-–&]/.test(cleaned);
        return isRange
          ? { iso, note: `Date range "${cleaned}" mapped to start date ${iso}.` }
          : { iso };
      }
    }
  }

  // "August 15, 2026" or "Aug 15th 2026"
  const monthDayYear = cleaned.match(/^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
  if (monthDayYear) {
    const month = MONTH_MAP[monthDayYear[1].toLowerCase()];
    const day = Number(monthDayYear[2]);
    const year = Number(monthDayYear[3]);
    if (month) {
      const iso = formatYmd(year, month, day);
      if (iso) return { iso };
    }
  }

  // Embedded date inside a longer string (e.g., "15/08/2026 - 16/08/2026")
  const embeddedIso = cleaned.match(/(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})/);
  if (embeddedIso) {
    const iso = formatYmd(Number(embeddedIso[1]), Number(embeddedIso[2]), Number(embeddedIso[3]));
    if (iso) return { iso, note: `Date "${cleaned}" mapped to ${iso}.` };
  }
  const embeddedDmy = cleaned.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
  if (embeddedDmy) {
    let a = Number(embeddedDmy[1]);
    let b = Number(embeddedDmy[2]);
    const y = Number(embeddedDmy[3]);
    const iso = b > 12 && a <= 12 ? formatYmd(y, a, b) : formatYmd(y, b, a);
    if (iso) return { iso, note: `Date "${cleaned}" mapped to ${iso}.` };
  }

  return { iso: '', note: `Could not convert date "${cleaned}" to YYYY-MM-DD — please verify date field.` };
}

function formatYmd(y: number, m: number, d: number): string {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function detectCurrency(raw: string): CurrencyCode | null {
  const upper = raw.toUpperCase();
  if (/\bLKR\b|\bRS\.?\s*\d|රු/.test(upper)) return 'LKR';
  if (/\bAUD\b|\bA\$/.test(upper)) return 'AUD';
  if (/\bUSD\b|\bUS\$|\$\s*\d/.test(upper)) return 'USD';
  if (/\bGBP\b|£/.test(upper)) return 'GBP';
  if (/\bEUR\b|€/.test(upper)) return 'EUR';
  if (/\bINR\b|₹/.test(upper)) return 'INR';
  return null;
}

/**
 * Strips currency codes/commas/units ("LKR 25,000.00", "5.5 hrs", "12 members") so HTML <input type="number">
 * displays the exact numeric value cleanly.
 */
function extractNumericInput(raw: string): string {
  const cleaned = cleanText(raw).trim();
  if (!cleaned || isPlaceholderValue(cleaned)) return '';
  const withoutCommas = cleaned.replace(/,/g, '');
  const m = withoutCommas.match(/[+-]?\d+(?:\.\d+)?/);
  if (!m) return '';
  const num = Number(m[0]);
  if (!Number.isFinite(num)) return '';
  // Drop redundant ".00" on whole numbers for cleaner display while preserving decimals like ".5" or ".75"
  return Number.isInteger(num) ? String(num) : String(num);
}

function matchDropdownOption(
  raw: string,
  options: DropdownOption[] | undefined,
  extraAliases?: Record<string, string>
): string {
  const cleaned = cleanText(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned || isPlaceholderValue(cleaned)) return '';
  if (!options || options.length === 0) return cleaned;

  const lower = cleaned.toLowerCase();

  // 1. Exact value or displayText match
  for (const opt of options) {
    if (opt.value === cleaned || opt.displayText === cleaned) return opt.value;
  }
  // 2. Case-insensitive / whitespace-normalized match
  for (const opt of options) {
    if (
      opt.value.replace(/\s+/g, ' ').trim().toLowerCase() === lower ||
      opt.displayText.replace(/\s+/g, ' ').trim().toLowerCase() === lower
    ) {
      return opt.value;
    }
  }
  // 3. Alias lookup (e.g., "Pre" -> "Pre PR", "Yes" -> "YES")
  if (extraAliases && extraAliases[lower]) {
    const aliasTarget = extraAliases[lower].toLowerCase();
    const aliasMatch = options.find(
      (o) => o.value.toLowerCase() === aliasTarget || o.displayText.toLowerCase() === aliasTarget
    );
    if (aliasMatch) return aliasMatch.value;
  }
  // 4. Prefix / target-code match (great for SDG sub-goals like "4.7 ..." or "SDG 4.7")
  const sdgCodeMatch = cleaned.match(/\b(\d{1,2}\.[a-z0-9]+)\b/i);
  if (sdgCodeMatch) {
    const code = sdgCodeMatch[1].toLowerCase();
    const byCode = options.find((o) => {
      const ov = o.value.toLowerCase();
      const od = o.displayText.toLowerCase();
      return ov.startsWith(code) || od.startsWith(code) || ov.includes(` ${code}`) || od.includes(` ${code}`);
    });
    if (byCode) return byCode.value;
  }
  // 5. Partial substring match when unambiguous
  const partials = options.filter((o) => {
    const ov = o.value.toLowerCase();
    const od = o.displayText.toLowerCase();
    return ov.includes(lower) || od.includes(lower) || lower.includes(ov);
  });
  if (partials.length === 1) return partials[0].value;

  // Keep raw value rather than dropping it (FormSections renders a fallback <option> so it's always visible)
  return cleaned;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

interface DetectedImageMeta {
  mimeType: string;
  supported: boolean;
  width: number;
  height: number;
}

function detectImageFromBytes(
  bytes: Uint8Array,
  fileName: string,
  fallbackW = 1200,
  fallbackH = 900
): DetectedImageMeta {
  // PNG
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      mimeType: 'image/png',
      supported: true,
      width: view.getUint32(16, false) || fallbackW,
      height: view.getUint32(20, false) || fallbackH,
    };
  }

  // JPEG
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let w = fallbackW;
    let h = fallbackH;
    let pos = 2;
    while (pos + 4 < bytes.length) {
      while (pos < bytes.length && bytes[pos] !== 0xff) pos++;
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (pos + 1 >= bytes.length) break;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2 || pos + segLen > bytes.length) break;
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc &&
        pos + 7 < bytes.length
      ) {
        h = (bytes[pos + 3] << 8) | bytes[pos + 4];
        w = (bytes[pos + 5] << 8) | bytes[pos + 6];
        break;
      }
      pos += segLen;
    }
    return { mimeType: 'image/jpeg', supported: true, width: w || fallbackW, height: h || fallbackH };
  }

  // GIF
  if (
    bytes.length >= 10 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    const w = bytes[6] | (bytes[7] << 8);
    const h = bytes[8] | (bytes[9] << 8);
    return { mimeType: 'image/gif', supported: true, width: w || fallbackW, height: h || fallbackH };
  }

  // WEBP
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    let w = fallbackW;
    let h = fallbackH;
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    } else if (chunk === 'VP8 ' && bytes.length >= 30) {
      w = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      h = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
      w = 1 + (bits & 0x3fff);
      h = 1 + ((bits >>> 14) & 0x3fff);
    }
    return { mimeType: 'image/webp', supported: true, width: w || fallbackW, height: h || fallbackH };
  }

  // BMP
  if (bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = Math.abs(view.getInt32(18, true));
    const h = Math.abs(view.getInt32(22, true));
    return { mimeType: 'image/bmp', supported: true, width: w || fallbackW, height: h || fallbackH };
  }

  const lower = fileName.toLowerCase();
  if (lower.endsWith('.svg')) {
    return { mimeType: 'image/svg+xml', supported: false, width: fallbackW, height: fallbackH };
  }
  return { mimeType: 'application/octet-stream', supported: false, width: fallbackW, height: fallbackH };
}

interface ExtractedImageRef {
  rId: string;
  name: string;
  descr: string;
  isAnchored: boolean;
  xIn?: number;
  yIn?: number;
  widthIn?: number;
  heightIn?: number;
  zIndex?: number;
}

/**
 * Collects all embedded image references inside an element, reading ONLY <mc:Choice>
 * inside <mc:AlternateContent> (falling back to <mc:Fallback> only if Choice has no images)
 * so Word dual-markup images are never duplicated.
 */
function collectImageRefs(root: Element): ExtractedImageRef[] {
  const refs: ExtractedImageRef[] = [];

  const extractDrawing = (drawing: Element) => {
    const anchor = drawing.getElementsByTagNameNS(WP_NS, 'anchor')[0];
    const inline = drawing.getElementsByTagNameNS(WP_NS, 'inline')[0];
    const container = anchor || inline || drawing;

    const ext = container.getElementsByTagNameNS(WP_NS, 'extent')[0];
    const cx = ext ? Number(ext.getAttribute('cx') || '0') : 0;
    const cy = ext ? Number(ext.getAttribute('cy') || '0') : 0;

    let xIn: number | undefined;
    let yIn: number | undefined;
    let zIndex: number | undefined;
    if (anchor) {
      const posH = anchor.getElementsByTagNameNS(WP_NS, 'positionH')[0];
      const posV = anchor.getElementsByTagNameNS(WP_NS, 'positionV')[0];
      const offH = posH?.getElementsByTagNameNS(WP_NS, 'posOffset')[0]?.textContent;
      const offV = posV?.getElementsByTagNameNS(WP_NS, 'posOffset')[0]?.textContent;
      if (offH !== undefined && offH !== null && offH !== '') {
        xIn = Math.max(0, Math.round((Number(offH) / EMU_PER_INCH) * 100) / 100);
      }
      if (offV !== undefined && offV !== null && offV !== '') {
        yIn = Math.max(0, Math.round((Number(offV) / EMU_PER_INCH) * 100) / 100);
      }
      const relH = Number(anchor.getAttribute('relativeHeight') || '0');
      if (relH >= 251658240) {
        zIndex = Math.max(1, Math.round((relH - 251658240) / 1000));
      }
    }

    const docPr = container.getElementsByTagNameNS(WP_NS, 'docPr')[0];
    const name = docPr?.getAttribute('name') || '';
    const descr = docPr?.getAttribute('descr') || '';

    const blips = Array.from(container.getElementsByTagNameNS(A_NS, 'blip'));
    for (const blip of blips) {
      const rId = blip.getAttributeNS(R_NS, 'embed') || blip.getAttribute('r:embed') || '';
      if (!rId) continue;
      refs.push({
        rId,
        name,
        descr,
        isAnchored: Boolean(anchor),
        xIn,
        yIn,
        widthIn: cx > 0 ? Math.round((cx / EMU_PER_INCH) * 100) / 100 : undefined,
        heightIn: cy > 0 ? Math.round((cy / EMU_PER_INCH) * 100) / 100 : undefined,
        zIndex,
      });
    }
  };

  const extractPict = (pict: Element) => {
    const imgs = Array.from(pict.getElementsByTagNameNS(V_NS, 'imagedata'));
    for (const img of imgs) {
      const rId =
        img.getAttributeNS(R_NS, 'id') ||
        img.getAttribute('r:id') ||
        img.getAttribute('o:relid') ||
        '';
      if (!rId) continue;
      const title = img.getAttribute('o:title') || img.getAttribute('title') || '';
      refs.push({
        rId,
        name: title,
        descr: '',
        isAnchored: false,
      });
    }
  };

  const walk = (n: Node) => {
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const ln = el.localName;

    if (ln === 'AlternateContent' && el.namespaceURI === MC_NS) {
      const choice = getFirstDirectChild(el, 'Choice');
      const fallback = getFirstDirectChild(el, 'Fallback');
      const before = refs.length;
      if (choice) walk(choice);
      if (refs.length === before && fallback) {
        walk(fallback);
      }
      return;
    }

    if (ln === 'drawing' && el.namespaceURI === W_NS) {
      extractDrawing(el);
      return;
    }

    if (ln === 'pict' && el.namespaceURI === W_NS) {
      extractPict(el);
      return;
    }

    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i]);
    }
  };

  walk(root);
  return refs;
}

function detectMajorSection(pText: string): MajorSection | null {
  const t = pText.trim();
  if (!t) return null;
  if (/^section\s*0?1\b/i.test(t)) return 'sec01';
  if (/^section\s*0?2\b/i.test(t)) return 'sec02';
  if (/^section\s*0?3\b/i.test(t)) return 'sec03';
  if (/^section\s*0?4\b/i.test(t)) return 'sec04';
  if (/^section\s*0?5\b/i.test(t)) return 'sec05';
  if (/^section\s*0?6\b/i.test(t)) return 'sec06';
  if (/^section\s*0?7\b/i.test(t)) return 'sec07';
  if (/^section\s*0?8\b/i.test(t)) return 'sec08';
  if (/^annual\s+report\s+summary\b/i.test(t)) return 'summary';
  return null;
}

type NarrativeFieldKey =
  | 'projectDescription'
  | 'focusArea1'
  | 'focusArea2'
  | 'focusArea3'
  | 'overallGoalsAndTakeaways'
  | 'objective1'
  | 'objective2'
  | 'objective3'
  | 'howObjective1Met'
  | 'howObjective2Met'
  | 'howObjective3Met'
  | 'otherGoals'
  | 'projectPlanning'
  | 'shortTermOutcomes'
  | 'longTermOutcomes'
  | 'scopeForImprovement';

interface NarrativeHeadingMatch {
  key: NarrativeFieldKey;
  inlineRemainder: string;
}

function matchNarrativeHeading(
  pText: string,
  currentSection: MajorSection
): NarrativeHeadingMatch | null {
  const t = pText.trim();
  if (!t || currentSection === 'cover' || currentSection === 'sec08' || currentSection === 'summary') {
    return null;
  }

  const tryMatch = (key: NarrativeFieldKey, re: RegExp): NarrativeHeadingMatch | null => {
    const m = t.match(re);
    if (!m) return null;
    const remainder = (m[1] || '').trim();
    return { key, inlineRemainder: remainder };
  };

  return (
    tryMatch('projectDescription', /^project\s+description\s*\*?\s*:?\s*(.*)$/i) ||
    tryMatch('focusArea1', /^(?:1\.?\s*)?focus\s+area\s*0?1\s*\*?\s*(?:\(optional\))?\s*:?\s*(.*)$/i) ||
    tryMatch('focusArea2', /^(?:2\.?\s*)?focus\s+area\s*0?2\s*\*?\s*(?:\(optional\))?\s*:?\s*(.*)$/i) ||
    tryMatch('focusArea3', /^(?:3\.?\s*)?focus\s+area\s*0?3\s*\*?\s*(?:\(optional\))?\s*:?\s*(.*)$/i) ||
    tryMatch('overallGoalsAndTakeaways', /^overall\s+goals\s+(?:and|&)\s+takeaways\s*\*?\s*:?\s*(.*)$/i) ||
    tryMatch('howObjective1Met', /^how\s+objective\s*0?1\s+was\s+met\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('howObjective2Met', /^how\s+objective\s*0?2\s+was\s+met\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('howObjective3Met', /^how\s+objective\s*0?3\s+was\s+met\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('objective1', /^(?:1\.?\s*)?objective\s*0?1\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('objective2', /^(?:2\.?\s*)?objective\s*0?2\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('objective3', /^(?:3\.?\s*)?objective\s*0?3\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('otherGoals', /^other\s+goals\s*(?:\(optional\))?\s*\*?\s*:?\s*(.*)$/i) ||
    tryMatch('projectPlanning', /^project\s+planning\s*:?\s*\*?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i) ||
    tryMatch('shortTermOutcomes', /^project\s+outcomes\s*:?\s*short[\s-]*term\s*\*?\s*:?\s*(.*)$/i) ||
    tryMatch('longTermOutcomes', /^project\s+outcomes\s*:?\s*long[\s-]*term\s*\*?\s*:?\s*(.*)$/i) ||
    tryMatch('scopeForImprovement', /^scope\s+for\s+improvement\s*\*?\s*:?\s*(.*)$/i)
  );
}

function isStructuralSubheading(pText: string): boolean {
  const t = pText.trim();
  return (
    /^project\s+objectives\b/i.test(t) ||
    /^how\s+objectives\s+were\s+met\b/i.test(t) ||
    /^sustainable\s+development\s+goals\b/i.test(t) ||
    /^rotary\s+focus\s+areas\b/i.test(t) ||
    /^project\s+committee\b/i.test(t) ||
    /^project\s+attendance\b/i.test(t) ||
    /^rotaract\s+clubs\s*:/i.test(t) ||
    /^district\s+steering\s+committee/i.test(t) ||
    /^other\s+project\s+attendance/i.test(t) ||
    /^incomes\s*:/i.test(t) ||
    /^expenses\s*:/i.test(t) ||
    /^public\s+relations\s+plan/i.test(t) ||
    /^pr\s+content\s+timeline/i.test(t) ||
    /^public\s+relations\s+links/i.test(t) ||
    /^beneficiaries\s*:/i.test(t) ||
    /^partners\s*:/i.test(t)
  );
}

function isSingleCellBoxTable(tbl: Element): boolean {
  const rows = getDirectChildren(tbl, 'tr');
  if (rows.length !== 1) return false;
  const cells = getRowCells(rows[0]);
  return cells.length === 1;
}

function hasPageBreak(p: Element): boolean {
  const pPr = getFirstDirectChild(p, 'pPr');
  if (pPr && getFirstDirectChild(pPr, 'pageBreakBefore')) return true;
  const brs = Array.from(p.getElementsByTagNameNS(W_NS, 'br'));
  return brs.some((b) => (b.getAttributeNS(W_NS, 'type') || b.getAttribute('w:type')) === 'page');
}

function detectPhotoGroupHeading(pText: string): PhotoGroup | null {
  const t = pText.trim();
  if (!t || t.length > 70) return null;
  if (/\bpre[\s-]*event\b|\bpre[\s-]*pr\b|^before\s+(?:the\s+)?event/i.test(t)) return 'pre';
  if (/\bduring[\s-]*event\b|\bduring\s+the\s+event\b|^event\s+day\b/i.test(t)) return 'during';
  if (/\bpost[\s-]*event\b|\bpost[\s-]*pr\b|^after\s+(?:the\s+)?event/i.test(t)) return 'post';
  return null;
}

function normalizeZipMediaPath(target: string): string {
  let clean = decodeURIComponent(target).replace(/\\/g, '/').trim();
  if (clean.startsWith('/')) clean = clean.slice(1);
  if (clean.startsWith('../')) clean = clean.replace(/^(\.\.\/)+/, '');
  if (!clean.startsWith('word/')) {
    clean = `word/${clean.replace(/^\.\//, '')}`;
  }
  return clean;
}

function findZipFileCaseInsensitive(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
  const exact = zip.file(targetPath);
  if (exact) return exact;
  const lower = targetPath.toLowerCase();
  for (const key of Object.keys(zip.files)) {
    if (key.toLowerCase() === lower) return zip.files[key];
  }
  return null;
}

function isTotalOrSummaryRow(firstCell: string): boolean {
  const t = firstCell.trim();
  return /^total\b/i.test(t) || /^grand\s+total\b/i.test(t) || /^net\s+balance\b/i.test(t);
}

/**
 * Parses a filled Rotaract Project Report .docx (created either in Microsoft Word / Google Docs
 * from Project_Report_Template.docx OR exported by Rotaract Report Studio) into a clean ReportData
 * object with all sections, dropdowns, tables, totals, and Section 08 photographs intact.
 */
export async function importReportFromDocxBytes(
  docxBytes: Uint8Array | ArrayBuffer,
  fileName: string,
  reportId: string,
  metadata?: TemplateMetadata | null
): Promise<ImportedDocxResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(docxBytes);
  } catch {
    throw new Error('Could not open file as a valid .docx archive. Please select a Microsoft Word (.docx) report.');
  }

  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('This file does not contain word/document.xml. Please upload a valid .docx report.');
  }

  const doc = parseXml(docXml);
  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body) {
    throw new Error('Document XML has no <w:body> element.');
  }

  // Parse relationships (word/_rels/document.xml.rels) for image & external hyperlink extraction
  const relMap = new Map<string, string>();
  const externalLinkMap = new Map<string, string>();
  const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');
  if (relsXml) {
    const relsDoc = parseXml(relsXml);
    const relEls = relsDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < relEls.length; i++) {
      const id = relEls[i].getAttribute('Id') || '';
      const target = relEls[i].getAttribute('Target') || '';
      const mode = relEls[i].getAttribute('TargetMode') || '';
      const relType = relEls[i].getAttribute('Type') || '';
      if (!id || !target) continue;
      if (mode.toLowerCase() === 'external' || relType.endsWith('/hyperlink')) {
        externalLinkMap.set(id, target);
      } else {
        relMap.set(id, normalizeZipMediaPath(target));
      }
    }
  }

  const baseTitle = fileName.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Project Report';
  const report = createEmptyReport(reportId, baseTitle);
  // Start with empty arrays; we populate defaults at the end only for tables that had 0 imported rows
  const committeeRows: CommitteeMember[] = [];
  const rotaractRows: AttendanceEntry[] = [];
  const otherAttRows: AttendanceEntry[] = [];
  const incomeRows: FinanceEntry[] = [];
  const expenseRows: FinanceEntry[] = [];
  const prLinkRows: PrLinkEntry[] = [];
  const prTimelineItems: string[] = [];
  const beneficiaryItems: string[] = [];
  const partnerItems: string[] = [];
  const photos: PhotoItem[] = [];

  const warnings: string[] = [];
  const unmappedNotes: string[] = [];
  let detectedCurrency: CurrencyCode | null = null;
  let coverProjectName = '';
  const coverImageRids = new Set<string>();

  // Track which major section each top-level body element belongs to
  const bodyElements = Array.from(body.childNodes).filter((n) => n.nodeType === 1) as Element[];

  // Pre-pass: collect cover page title and cover logo rIds so we never import the cover logo as an event photo
  let seenSec01 = false;
  for (const el of bodyElements) {
    if (el.localName === 'p') {
      const t = getParagraphDirectText(el).trim();
      if (detectMajorSection(t)) {
        seenSec01 = true;
        break;
      }
      for (const ref of collectImageRefs(el)) coverImageRids.add(ref.rId);
      const quoted = t.match(/[“"]([^”"]+)[”"]/);
      if (quoted && !/^project\s+name$/i.test(quoted[1].trim())) {
        coverProjectName = quoted[1].trim();
      }
    } else if (el.localName === 'sdt') {
      for (const ref of collectImageRefs(el)) coverImageRids.add(ref.rId);
      const sdtPs = Array.from(el.getElementsByTagNameNS(W_NS, 'p'));
      for (const p of sdtPs) {
        const pt = getParagraphDirectText(p).trim();
        if (!pt || /^project\s+report$/i.test(pt)) continue;
        const quoted = pt.match(/[“"]([^”"]+)[”"]/);
        const candidate = (quoted ? quoted[1] : pt).trim();
        if (candidate && !/^project\s+name$/i.test(candidate) && !/^project\s+report$/i.test(candidate)) {
          coverProjectName = candidate;
        }
      }
    } else if (el.localName === 'tbl') {
      seenSec01 = true;
      break;
    }
  }
  void seenSec01;

  // Helper to resolve an ExtractedImageRef into a PhotoItem
  const materializePhoto = async (
    ref: ExtractedImageRef,
    group: PhotoGroup,
    caption: string,
    photoIndex: number,
    freeLayout?: PhotoItem['freeLayout']
  ): Promise<PhotoItem | null> => {
    const zipPath = relMap.get(ref.rId);
    if (!zipPath) {
      warnings.push(`Skipped an external or unresolvable image reference (${ref.name || ref.rId}).`);
      return null;
    }
    const zipEntry = findZipFileCaseInsensitive(zip, zipPath);
    if (!zipEntry) {
      warnings.push(`Missing media file inside DOCX: ${zipPath}`);
      return null;
    }
    const rawBytes = await zipEntry.async('uint8array');
    const fallbackW = ref.widthIn ? Math.round(ref.widthIn * 200) : 1200;
    const fallbackH = ref.heightIn ? Math.round(ref.heightIn * 200) : 900;
    const baseName = zipPath.split('/').pop() || `photo_${photoIndex + 1}.jpg`;
    const meta = detectImageFromBytes(rawBytes, baseName, fallbackW, fallbackH);

    if (!meta.supported) {
      warnings.push(
        `Skipped unsupported vector/metafile image "${ref.name || baseName}" (${meta.mimeType}).`
      );
      return null;
    }

    const base64 = bytesToBase64(rawBytes);
    const dataUrl = `data:${meta.mimeType};base64,${base64}`;
    const displayFileName =
      ref.name && /\.(png|jpe?g|webp|gif|bmp)$/i.test(ref.name) ? ref.name : baseName;

    return {
      id: uid('ph', photoIndex),
      fileName: displayFileName,
      mimeType: meta.mimeType,
      dataUrl,
      naturalWidth: meta.width,
      naturalHeight: meta.height,
      group,
      caption: caption.trim(),
      rotation: 0,
      lockAspectRatio: true,
      freeLayout,
    };
  };

  // Helper to classify & parse a data table semantically (never relying on brittle table indices)
  let currentSection: MajorSection = 'cover';
  let currentFinanceKind: 'income' | 'expense' = 'income';
  let foundIncomesTable = false;
  let foundExpensesTable = false;

  const parseSemanticTable = (tbl: Element, section: MajorSection): boolean => {
    const rows = getDirectChildren(tbl, 'tr');
    if (rows.length === 0) return false;

    const matrix = rows.map((tr) => getRowCellValues(tr));
    const r0 = matrix[0] || [];
    const r0Joined = r0.map((c) => c.toLowerCase()).join(' | ');
    const colCount = r0.length;

    // 1. Section 01 Initial table (2-column key-value table with Project Name / Project Type / Avenue...)
    const col0Labels = matrix.map((r) => (r[0] || '').toLowerCase());
    const looksLikeSec01 =
      colCount >= 2 &&
      col0Labels.some((l) => /project\s*name/.test(l)) &&
      col0Labels.some((l) => /avenue|venue|project\s*date|project\s*type/.test(l));

    if (looksLikeSec01) {
      if (currentSection === 'cover') currentSection = 'sec01';
      for (const row of matrix) {
        const label = (row[0] || '').trim().toLowerCase();
        const val = (row[1] || '').trim();
        if (!label) continue;
        if (/project\s*name/.test(label)) {
          if (val && !isPlaceholderValue(val)) report.projectName = val;
        } else if (/project\s*type/.test(label)) {
          if (val && !isPlaceholderValue(val)) {
            report.projectType = matchDropdownOption(val, metadata?.projectTypes);
          }
        } else if (/^clubs\b/.test(label)) {
          if (val && !isPlaceholderValue(val)) report.clubs = val;
        } else if (/initiated\s*date/.test(label)) {
          const parsed = normalizeIsoDate(val);
          if (parsed.iso) report.projectInitiatedDate = parsed.iso;
          if (parsed.note) warnings.push(`Section 01 Initiated Date: ${parsed.note}`);
        } else if (/project\s*date/.test(label)) {
          const parsed = normalizeIsoDate(val);
          if (parsed.iso) report.projectDate = parsed.iso;
          if (parsed.note) warnings.push(`Section 01 Project Date: ${parsed.note}`);
        } else if (/^venue\b/.test(label)) {
          if (val && !isPlaceholderValue(val)) report.venue = val;
        } else if (/secondary\s*avenue/.test(label)) {
          if (val && !isPlaceholderValue(val)) {
            report.secondaryAvenue = matchDropdownOption(val, metadata?.secondaryAvenues);
          }
        } else if (/^avenue\b/.test(label)) {
          if (val && !isPlaceholderValue(val)) {
            report.avenue = matchDropdownOption(val, metadata?.avenues);
          }
        }
      }
      return true;
    }

    // 2. SDG Table (3 columns: SDG Number | Main Goal | Sub-Goal)
    const looksLikeSdg =
      colCount >= 3 &&
      (/sdg\s*number/.test(r0Joined) ||
        matrix.slice(1).some((r) => /^sdg\s*1\b/i.test((r[0] || '').trim())));

    if (looksLikeSdg) {
      for (let i = 1; i < matrix.length; i++) {
        const row = matrix[i];
        const m = (row[0] || '').match(/sdg\s*(\d{1,2})/i);
        const sdgNum = m ? Number(m[1]) : i;
        if (sdgNum < 1 || sdgNum > 17) continue;
        const rawSub = (row[2] || '').trim();
        if (!rawSub || isPlaceholderValue(rawSub)) continue;
        const sdgMeta = metadata?.sdgs.find((s) => s.number === sdgNum);
        report.sdgSelections[sdgNum] = matchDropdownOption(rawSub, sdgMeta?.options);
      }
      return true;
    }

    // 3. Static 1-column Rotary Focus Area reference table (TBL #3) -> intentionally skip!
    if (colCount === 1 && /^rotary\s+focus\s+area$/i.test((r0[0] || '').trim())) {
      return true;
    }

    // 4. Rotary Focus Areas Selection Table (2 columns: Number | Rotary Focus Area)
    if (
      colCount >= 2 &&
      /number/.test((r0[0] || '').toLowerCase()) &&
      /rotary\s+focus\s+area/.test((r0[1] || '').toLowerCase())
    ) {
      let slot = 0;
      for (let i = 1; i < matrix.length && slot < 3; i++) {
        const rawArea = (matrix[i][1] || '').trim();
        if (rawArea && !isPlaceholderValue(rawArea)) {
          report.rotaryFocusAreas[slot] = matchDropdownOption(rawArea, metadata?.rotaryFocusAreas);
          slot++;
        }
      }
      return true;
    }

    // 5. Project Chairs Table (2 columns: Project Chair 01..03 | Name)
    if (colCount >= 2 && col0Labels.some((l) => /project\s*chair\s*0?[123]/.test(l))) {
      for (const row of matrix) {
        const lbl = (row[0] || '').toLowerCase();
        const val = (row[1] || '').trim();
        if (!val || isPlaceholderValue(val)) continue;
        if (/0?1\b/.test(lbl)) report.chairs[0] = val;
        else if (/0?2\b/.test(lbl)) report.chairs[1] = val;
        else if (/0?3\b/.test(lbl)) report.chairs[2] = val;
      }
      return true;
    }

    // 6. Project Committee Table (3 columns: Name | Job Role | Volunteer hours)
    if (
      colCount >= 3 &&
      /\bname\b/.test((r0[0] || '').toLowerCase()) &&
      (/role/.test((r0[1] || '').toLowerCase()) || /volunteer|hour/.test((r0[2] || '').toLowerCase()))
    ) {
      for (let i = 1; i < matrix.length; i++) {
        const [name, role, hrs] = matrix[i];
        if (isTotalOrSummaryRow(name || '')) continue;
        if (!name?.trim() && !role?.trim() && !hrs?.trim()) continue;
        committeeRows.push({
          id: uid('c', committeeRows.length),
          name: (name || '').trim(),
          role: (role || '').trim(),
          volunteerHours: extractNumericInput(hrs || ''),
        });
      }
      return true;
    }

    // 7. Rotaract Club Attendance Table (2 columns: Rotaract Club name | No. of Attendance)
    if (colCount >= 2 && /rotaract\s*club/.test((r0[0] || '').toLowerCase())) {
      for (let i = 1; i < matrix.length; i++) {
        const [club, cnt] = matrix[i];
        if (isTotalOrSummaryRow(club || '')) continue;
        if (!club?.trim() && !cnt?.trim()) continue;
        rotaractRows.push({
          id: uid('ra', rotaractRows.length),
          clubName: (club || '').trim(),
          count: extractNumericInput(cnt || ''),
        });
      }
      return true;
    }

    // 8. Other Project Attendance Table (2 columns: Other Club name | No. of Attendance)
    if (
      colCount >= 2 &&
      /other\s*(club|group|org|attendance)/i.test(r0[0] || '') &&
      /attendance|count|no\./i.test(r0[1] || '')
    ) {
      for (let i = 1; i < matrix.length; i++) {
        const [club, cnt] = matrix[i];
        if (isTotalOrSummaryRow(club || '')) continue;
        if (!club?.trim() && !cnt?.trim()) continue;
        otherAttRows.push({
          id: uid('oa', otherAttRows.length),
          clubName: (club || '').trim(),
          count: extractNumericInput(cnt || ''),
        });
      }
      return true;
    }

    // 9. District Steering Committee Attendance Table (1 column: No. of Attendance)
    if (colCount === 1 && rows.length >= 2 && /no\.?\s*of\s*attendance/i.test((r0[0] || '').trim())) {
      for (let i = 1; i < matrix.length; i++) {
        const num = extractNumericInput(matrix[i][0] || '');
        if (num !== '') {
          report.dscAttendance = num;
          break;
        }
      }
      return true;
    }

    // 10. Finance Tables (Incomes & Expenses: What? | Received/Paid Date | Amount)
    if (
      colCount >= 3 &&
      (/what\??/.test((r0[0] || '').toLowerCase()) || section === 'sec04') &&
      /amount/i.test(r0[2] || '')
    ) {
      const h1 = (r0[1] || '').toLowerCase();
      let isExpense = false;
      if (/paid\s*date/.test(h1)) {
        isExpense = true;
      } else if (/received\s*date/.test(h1)) {
        isExpense = false;
      } else if (currentFinanceKind === 'expense' || (foundIncomesTable && !foundExpensesTable)) {
        isExpense = true;
      }

      if (isExpense) foundExpensesTable = true;
      else foundIncomesTable = true;

      const targetList = isExpense ? expenseRows : incomeRows;
      const prefix = isExpense ? 'exp' : 'inc';
      for (let i = 1; i < matrix.length; i++) {
        const [what, dateRaw, amtRaw] = matrix[i];
        if (isTotalOrSummaryRow(what || '')) continue;
        if (!what?.trim() && !dateRaw?.trim() && !amtRaw?.trim()) continue;
        const cur = detectCurrency(amtRaw || '');
        if (cur && !detectedCurrency) detectedCurrency = cur;
        const parsedDate = normalizeIsoDate(dateRaw || '');
        if (parsedDate.note && dateRaw?.trim()) {
          warnings.push(`Finance (${isExpense ? 'Expense' : 'Income'} "${what?.trim() || i}"): ${parsedDate.note}`);
        }
        targetList.push({
          id: uid(prefix, targetList.length),
          what: (what || '').trim(),
          date: parsedDate.iso,
          amount: extractNumericInput(amtRaw || ''),
        });
      }
      return true;
    }

    // 11. PR Links Table (3 columns: URL... | Is PR (Pre/During/Post) | Is PR Paid)
    if (
      colCount >= 3 &&
      (/url|pr\s*post/i.test(r0[0] || '') || /pre\s*\/?\s*during/i.test(r0[1] || ''))
    ) {
      const phaseAliases: Record<string, string> = {
        pre: 'Pre PR',
        'pre-pr': 'Pre PR',
        'pre event': 'Pre PR',
        'pre-event': 'Pre PR',
        during: 'PR During Event',
        'during pr': 'PR During Event',
        'during event': 'PR During Event',
        post: 'Post PR',
        'post-pr': 'Post PR',
        'post event': 'Post PR',
        'post-event': 'Post PR',
      };
      const paidAliases: Record<string, string> = {
        yes: 'YES',
        y: 'YES',
        paid: 'YES',
        no: 'NO',
        n: 'NO',
        unpaid: 'NO',
        organic: 'NO',
      };
      for (let i = 1; i < matrix.length; i++) {
        const [urlRaw, phaseRaw, paidRaw] = matrix[i];
        let url = cleanText(urlRaw || '').trim();
        // If user inserted a Word hyperlink with display text like "Instagram Post", resolve the real URL target!
        if (!/^https?:\/\//i.test(url)) {
          const rowCells = getRowCells(rows[i]);
          const linkCell = rowCells[0];
          const hl = linkCell?.getElementsByTagNameNS(W_NS, 'hyperlink')[0];
          if (hl) {
            const rid = hl.getAttributeNS(R_NS, 'id') || hl.getAttribute('r:id') || '';
            const href = rid ? externalLinkMap.get(rid) : undefined;
            if (href && /^https?:\/\//i.test(href)) {
              url = href.trim();
            }
          }
        }
        const phase = matchDropdownOption(phaseRaw || '', metadata?.prPhases, phaseAliases);
        const paid = matchDropdownOption(paidRaw || '', metadata?.prPaidOptions, paidAliases);
        if (!url && !phase && !paid) continue;
        prLinkRows.push({
          id: uid('pr', prLinkRows.length),
          url,
          phase,
          paid,
        });
      }
      return true;
    }

    // 12. Beneficiaries Table (1 column: Beneficiaries)
    if (colCount === 1 && rows.length >= 2 && /^beneficiaries\b/i.test((r0[0] || '').trim())) {
      for (let i = 1; i < matrix.length; i++) {
        const val = (matrix[i][0] || '').trim();
        if (val && !isPlaceholderValue(val)) beneficiaryItems.push(val);
      }
      return true;
    }

    // 13. Partners Table (1 column: Partners)
    if (colCount === 1 && rows.length >= 2 && /^partners\b/i.test((r0[0] || '').trim())) {
      for (let i = 1; i < matrix.length; i++) {
        const val = (matrix[i][0] || '').trim();
        if (val && !isPlaceholderValue(val)) partnerItems.push(val);
      }
      return true;
    }

    return false;
  };

  // Main pass through <w:body> children
  let activeNarrativeField: NarrativeFieldKey | null = null;
  let inPrTimeline = false;
  let photoGroup: PhotoGroup = 'during';
  let freeCanvasPage = 0;
  let sawFreeAnchoredPhotos = false;
  let maxPresetPhotoCols = 1;
  let maxPresetPhotoHeightIn = 0;
  const pagePhotosMap = new Map<number, PhotoItem[]>();
  let lastSingleInlinePhoto: PhotoItem | null = null;
  const summaryLines: string[] = [];
  let sawWhatNeedsInstructions = false;

  const appendNarrative = (key: NarrativeFieldKey, addition: string) => {
    const trimmed = addition.trim();
    if (!trimmed) return;
    const existing = report[key];
    if (!existing) {
      report[key] = trimmed;
    } else if (!existing.includes(trimmed)) {
      report[key] = `${existing}\n${trimmed}`;
    }
  };

  for (let idx = 0; idx < bodyElements.length; idx++) {
    const el = bodyElements[idx];
    const tag = el.localName;

    if (tag === 'sectPr' || tag === 'bookmarkStart' || tag === 'bookmarkEnd') continue;

    // Top-level SDT (Cover Page already extracted above)
    if (tag === 'sdt') {
      continue;
    }

    if (tag === 'p') {
      const pText = getParagraphDirectText(el);
      const pTrim = pText.trim();
      const boxText = extractTextBoxTextFromNode(el);

      // Check for major section switch
      const nextSection = detectMajorSection(pTrim);
      if (nextSection) {
        currentSection = nextSection;
        activeNarrativeField = null;
        inPrTimeline = false;
        lastSingleInlinePhoto = null;
        if (nextSection === 'sec08') {
          photoGroup = 'during';
          freeCanvasPage = 0;
        }
        continue;
      }

      // Track Finance Income/Expense context heading
      if (currentSection === 'sec04') {
        if (/^incomes\b/i.test(pTrim)) {
          currentFinanceKind = 'income';
          continue;
        }
        if (/^expenses\b/i.test(pTrim)) {
          currentFinanceKind = 'expense';
          continue;
        }
      }

      // Section 08: Photographs (headings, inline/anchored drawings, captions)
      if (currentSection === 'sec08') {
        if (hasPageBreak(el) && photos.length > 0) {
          freeCanvasPage++;
        }

        const detectedGroup = detectPhotoGroupHeading(pTrim);
        if (detectedGroup) {
          photoGroup = detectedGroup;
          lastSingleInlinePhoto = null;
          continue;
        }

        const imgRefs = collectImageRefs(el).filter((r) => !coverImageRids.has(r.rId));
        if (imgRefs.length > 0) {
          const addedHere: PhotoItem[] = [];
          for (const ref of imgRefs) {
            let freeLayout: PhotoItem['freeLayout'] | undefined;
            if (ref.isAnchored && ref.xIn !== undefined && ref.yIn !== undefined) {
              sawFreeAnchoredPhotos = true;
              freeLayout = {
                pageIndex: freeCanvasPage,
                xIn: ref.xIn,
                yIn: ref.yIn,
                widthIn: ref.widthIn ?? 3.0,
                heightIn: ref.heightIn ?? 2.25,
                zIndex: ref.zIndex ?? photos.length + 1,
              };
            }
            const item = await materializePhoto(ref, photoGroup, '', photos.length, freeLayout);
            if (item) {
              photos.push(item);
              addedHere.push(item);
              if (freeLayout) {
                const list = pagePhotosMap.get(freeCanvasPage) ?? [];
                list.push(item);
                pagePhotosMap.set(freeCanvasPage, list);
              }
            }
          }
          // If the same paragraph also has caption text (not a template hint), attach it
          if (addedHere.length === 1 && pTrim && !isTemplateHintLine(pTrim)) {
            addedHere[0].caption = pTrim;
            lastSingleInlinePhoto = null;
          } else {
            lastSingleInlinePhoto = addedHere.length === 1 ? addedHere[0] : null;
          }
          continue;
        }

        // Caption paragraph inside Section 08
        if (pTrim && !isTemplateHintLine(pTrim)) {
          // Free canvas pipe-separated caption summary line: "1. Cap A   |   2. Cap B"
          const pageItems = pagePhotosMap.get(freeCanvasPage);
          if (sawFreeAnchoredPhotos && pageItems && pageItems.length > 0 && /^1\.\s+/.test(pTrim)) {
            const parts = pTrim.split(/\s*\|\s*/);
            parts.forEach((part, pIdx) => {
              const stripped = part.replace(/^\d+\.\s*/, '').trim();
              if (stripped && pageItems[pIdx]) {
                pageItems[pIdx].caption = stripped;
              }
            });
            lastSingleInlinePhoto = null;
            continue;
          }
          if (lastSingleInlinePhoto && !lastSingleInlinePhoto.caption && pTrim.length <= 240) {
            lastSingleInlinePhoto.caption = pTrim;
            lastSingleInlinePhoto = null;
            continue;
          }
        }
        continue;
      }

      // Annual Report Summary section
      if (currentSection === 'summary') {
        if (!pTrim) continue;
        if (/^what needs to be included:?$/i.test(pTrim)) {
          sawWhatNeedsInstructions = true;
          continue;
        }
        if (isTemplateHintLine(pTrim)) continue;
        summaryLines.push(pTrim);
        if (boxText && !isTemplateHintLine(boxText)) summaryLines.push(boxText);
        continue;
      }

      // Section 05: PR Content Timeline
      if (currentSection === 'sec05') {
        if (/^pr\s+content\s+timeline/i.test(pTrim)) {
          activeNarrativeField = null;
          inPrTimeline = true;
          continue;
        }
        if (/^public\s+relations\s+links/i.test(pTrim)) {
          activeNarrativeField = null;
          inPrTimeline = false;
          continue;
        }
        if (/^public\s+relations\s+plan/i.test(pTrim)) {
          activeNarrativeField = null;
          continue;
        }
        if (inPrTimeline) {
          if (pTrim && !isTemplateHintLine(pTrim)) {
            const cleanItem = pTrim.replace(/^(?:\d+[.)]\s*|[•\-*]\s+)/, '').trim();
            if (cleanItem) prTimelineItems.push(cleanItem);
          }
          continue;
        }
      }

      // Check narrative field headings (Sec 02, Sec 05 Project Planning, Sec 07)
      const narrativeMatch = matchNarrativeHeading(pTrim, currentSection);
      if (narrativeMatch) {
        activeNarrativeField = narrativeMatch.key;
        if (boxText && !isTemplateHintLine(boxText)) {
          appendNarrative(activeNarrativeField, boxText);
        }
        // Only use inline remainder after the heading if it's genuinely user content (not hint/punctuation)
        const rem = narrativeMatch.inlineRemainder
          .replace(/^\*+\s*/, '')
          .replace(/^\(optional\)\s*/i, '')
          .trim();
        if (rem && !isTemplateHintLine(rem) && !/^\(?ex\s*[–-]/i.test(rem)) {
          appendNarrative(activeNarrativeField, rem);
        }
        continue;
      }

      // Check structural subheadings that close an open narrative field
      if (isStructuralSubheading(pTrim)) {
        activeNarrativeField = null;
        // Fallback: if user typed DSC count inline on "District Steering Committee Attendance: 12"
        if (currentSection === 'sec03' && /^district\s+steering\s+committee/i.test(pTrim)) {
          const afterColon = pTrim.split(':').slice(1).join(':').trim();
          const num = extractNumericInput(afterColon);
          if (num !== '' && !report.dscAttendance) {
            report.dscAttendance = num;
          }
        }
        continue;
      }

      // Plain paragraph or moved text box belonging to the currently active narrative field
      if (activeNarrativeField) {
        if (boxText && !isTemplateHintLine(boxText)) {
          appendNarrative(activeNarrativeField, boxText);
        }
        if (pTrim && !isTemplateHintLine(pTrim)) {
          appendNarrative(activeNarrativeField, pTrim);
        }
        continue;
      }

      // Capture stray text boxes / non-hint text in non-narrative spots so nothing is silently lost
      if (currentSection !== 'cover' && pTrim && !isTemplateHintLine(pTrim) && pTrim.length > 3) {
        // Ignore harmless section subtitles already baked into template
        if (
          !/^beneficiaries\s*:|^partners\s*:|^other\s+project\s+attendance/i.test(pTrim) &&
          !/^rotaract\s+clubs\s*:/i.test(pTrim)
        ) {
          unmappedNotes.push(`[${currentSection}] ${pTrim.slice(0, 140)}`);
        }
      }
      continue;
    }

    if (tag === 'tbl') {
      // Section 08 photo layout tables (Preset mode or user-created photo grid in Word!)
      if (currentSection === 'sec08') {
        const tblRows = getDirectChildren(el, 'tr');
        for (const tr of tblRows) {
          const cells = getRowCells(tr);
          if (cells.length > maxPresetPhotoCols) {
            maxPresetPhotoCols = cells.length;
          }
          for (const tc of cells) {
            const imgRefs = collectImageRefs(tc).filter((r) => !coverImageRids.has(r.rId));
            if (imgRefs.length === 0) continue;
            const cellCaptionRaw = getCellText(tc);
            const cellCaption = isTemplateHintLine(cellCaptionRaw) ? '' : cellCaptionRaw;
            for (let ri = 0; ri < imgRefs.length; ri++) {
              const ref = imgRefs[ri];
              if (ref.heightIn && ref.heightIn > maxPresetPhotoHeightIn) {
                maxPresetPhotoHeightIn = ref.heightIn;
              }
              const item = await materializePhoto(
                ref,
                photoGroup,
                ri === 0 ? cellCaption : '',
                photos.length
              );
              if (item) photos.push(item);
            }
          }
        }
        lastSingleInlinePhoto = null;
        continue;
      }

      // Single-cell bordered flow container table right after a narrative heading (App-exported reports!)
      if (activeNarrativeField && isSingleCellBoxTable(el)) {
        const rows = getDirectChildren(el, 'tr');
        const cell = getRowCells(rows[0])[0];
        if (cell) {
          const cellPs = getDirectChildren(cell, 'p');
          const cellText =
            cellPs.length > 0 ? extractRichNarrativeFromParagraphs(cellPs) : getCellText(cell);
          if (cellText && !isTemplateHintLine(cellText)) {
            appendNarrative(activeNarrativeField, cellText);
          }
        }
        continue;
      }

      // Semantic data table classification
      const handled = parseSemanticTable(el, currentSection);
      if (handled) {
        activeNarrativeField = null;
        continue;
      }

      // Fallback: if an unrecognized single-cell table sits in a section with an active narrative field
      if (activeNarrativeField) {
        const fallbackRows = getDirectChildren(el, 'tr');
        const txt = fallbackRows.map((tr) => getRowCellValues(tr).join(' ')).join('\n').trim();
        if (txt) appendNarrative(activeNarrativeField, txt);
      }
    }
  }

  // Fallback scan: if Section 08 yielded 0 photos, check body after cover for any embedded user photos
  if (photos.length === 0) {
    let passedCover = false;
    for (const el of bodyElements) {
      if (el.localName === 'p' && detectMajorSection(getParagraphDirectText(el))) {
        passedCover = true;
      }
      if (!passedCover) continue;
      const refs = collectImageRefs(el).filter((r) => !coverImageRids.has(r.rId));
      for (const ref of refs) {
        const item = await materializePhoto(ref, 'during', '', photos.length);
        if (item) photos.push(item);
      }
    }
    if (photos.length > 0) {
      warnings.push(
        `Recovered ${photos.length} image(s) placed outside Section 08 into Section 08 Photographs.`
      );
    }
  }

  // Reconcile Project Name between Section 01 and Cover Page
  if (!report.projectName.trim() && coverProjectName) {
    report.projectName = coverProjectName;
  }
  if (report.projectName.trim()) {
    report.title = report.projectName.trim();
  }

  // Apply detected currency
  if (detectedCurrency) {
    report.currency = detectedCurrency;
  }

  // Populate dynamic arrays (preserving at least 1 starter row when empty so form inputs render cleanly)
  if (committeeRows.length > 0) report.committee = committeeRows;
  if (rotaractRows.length > 0) report.rotaractAttendance = rotaractRows;
  if (otherAttRows.length > 0) report.otherAttendance = otherAttRows;
  if (incomeRows.length > 0) report.incomes = incomeRows;
  if (expenseRows.length > 0) report.expenses = expenseRows;
  if (prLinkRows.length > 0) report.prLinks = prLinkRows;
  if (prTimelineItems.length > 0) report.prPlanTimeline = prTimelineItems;
  if (beneficiaryItems.length > 0) report.beneficiaries = beneficiaryItems;
  if (partnerItems.length > 0) report.partners = partnerItems;

  // Assign Photos + detected layout mode & preset
  report.photos = photos;
  if (sawFreeAnchoredPhotos) {
    report.photoLayoutMode = 'free';
  } else {
    report.photoLayoutMode = 'preset';
    let inferredPreset: PhotoPreset = 2;
    if (maxPresetPhotoCols >= 2) {
      inferredPreset = maxPresetPhotoHeightIn > 0 && maxPresetPhotoHeightIn <= 2.35 ? 6 : 4;
    } else if (maxPresetPhotoHeightIn > 4.2) {
      inferredPreset = 1;
    }
    report.photoPreset = inferredPreset;
  }

  // Parse Annual Report Summary lines
  report.annualSummary.keepInstructions = sawWhatNeedsInstructions;
  const computedTotals = computeReportTotals(report);
  const autoChairs = report.chairs.filter((c) => c.trim()).join(', ') || '—';
  const autoParticipants = String(computedTotals.totalParticipants);
  const autoHours = String(computedTotals.totalVolunteerHours);
  const autoSdgs = computedTotals.sdgsMetSummary || 'None selected';

  let collectingDescription = false;
  const summaryDescLines: string[] = [];

  for (const line of summaryLines) {
    if (/^overall\s+description\s*:?$/i.test(line)) {
      collectingDescription = true;
      continue;
    }
    const inlineDesc = line.match(/^overall\s+description\s*:\s*(.+)$/i);
    if (inlineDesc) {
      collectingDescription = true;
      summaryDescLines.push(inlineDesc[1].trim());
      continue;
    }
    if (!collectingDescription) {
      const mChairs = line.match(/^project\s+chairs?\s*:\s*(.+)$/i);
      if (mChairs) {
        const val = mChairs[1].trim();
        if (val && val !== autoChairs && val !== '—') {
          report.annualSummary.chairsOverride = val;
        }
        continue;
      }
      const mPart = line.match(/^total\s+(?:number\s+of\s+)?participants\s*:\s*(.+)$/i);
      if (mPart) {
        const val = mPart[1].trim();
        if (val && val !== autoParticipants) {
          report.annualSummary.totalParticipantsOverride = val;
        }
        continue;
      }
      const mHours = line.match(/^total\s+(?:number\s+of\s+)?volunteer\s+hours\s*:\s*(.+)$/i);
      if (mHours) {
        const val = mHours[1].trim();
        if (val && val !== autoHours) {
          report.annualSummary.totalVolunteerHoursOverride = val;
        }
        continue;
      }
      const mSdgs = line.match(/^(?:sustainable\s+development\s+goals|sdgs?)\s*(?:met)?\s*:\s*(.+)$/i);
      if (mSdgs) {
        const val = mSdgs[1].trim();
        if (val && val !== autoSdgs && !/^none\s+selected$/i.test(val)) {
          report.annualSummary.sdgsMetOverride = val;
        }
        continue;
      }
    }
    // Any remaining freeform summary paragraphs go straight into Overall Description
    summaryDescLines.push(line);
  }

  if (summaryDescLines.length > 0) {
    report.annualSummary.shortDescription = summaryDescLines.join('\n').trim();
  }

  // Build transparent Import Summary stats
  const narrativeKeys: NarrativeFieldKey[] = [
    'projectDescription',
    'focusArea1',
    'focusArea2',
    'focusArea3',
    'overallGoalsAndTakeaways',
    'objective1',
    'objective2',
    'objective3',
    'howObjective1Met',
    'howObjective2Met',
    'howObjective3Met',
    'otherGoals',
    'projectPlanning',
    'shortTermOutcomes',
    'longTermOutcomes',
    'scopeForImprovement',
  ];
  const filledNarrativeFields = narrativeKeys.filter((k) => report[k].trim().length > 0).length;

  const summary: ImportedDocxSummary = {
    fileName,
    projectName: report.projectName || baseTitle,
    filledNarrativeFields,
    totalNarrativeFields: narrativeKeys.length,
    sdgsCount: Object.values(report.sdgSelections).filter((v) => v && v.trim()).length,
    rotaryFocusCount: report.rotaryFocusAreas.filter((v) => v && v.trim()).length,
    committeeCount: committeeRows.length,
    attendanceCount: rotaractRows.length + otherAttRows.length + (report.dscAttendance ? 1 : 0),
    incomesCount: incomeRows.length,
    expensesCount: expenseRows.length,
    prLinksCount: prLinkRows.length,
    beneficiariesCount: beneficiaryItems.length,
    partnersCount: partnerItems.length,
    photosCount: photos.length,
    detectedLayoutMode: report.photoLayoutMode,
    warnings,
    unmappedNotes: unmappedNotes.slice(0, 10),
  };

  return { report, summary };
}

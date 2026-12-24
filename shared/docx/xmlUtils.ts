import { DOMParser, XMLSerializer, type Document, type Element, type Node } from '@xmldom/xmldom';
import { isRichHtml, parseRichTextToBlocks } from '../richText.js';

export type { Document, Element, Node };

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
export const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
export const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const WPS_NS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
export const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
export const V_NS = 'urn:schemas-microsoft-com:vml';
export const W14_NS = 'http://schemas.microsoft.com/office/word/2010/wordml';

// Page content width for US Letter (8.5") with 1" left + 1" right margins = 6.5" = 9360 twips
export const DEFAULT_CONTENT_WIDTH_TWIPS = 9360;
export const TWIPS_PER_INCH = 1440;
export const EMU_PER_INCH = 914400;
export const EMU_PER_TWIP = 635;

export function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'text/xml');
}

export function serializeXml(doc: Document): string {
  return new XMLSerializer().serializeToString(doc);
}

/**
 * Strip characters illegal in XML 1.0 (control chars except \t, \n, \r, and FFFE/FFFF)
 * and normalize line endings to \n. Preserves ZWJ (\u200D) for Sinhala/Tamil/Emoji.
 */
export function sanitizeXmlText(input: string | undefined | null): string {
  if (!input) return '';
  return String(input)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, '');
}

/**
 * Insert zero-width break opportunities (\u200B) inside very long unbroken tokens (URLs, hashes)
 * so Word/LibreOffice never overflows table cells or bordered containers horizontally.
 */
export function softBreakLongTokens(text: string, maxTokenLen = 36): string {
  if (!text) return '';
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (part.length <= maxTokenLen || /^\s+$/.test(part)) return part;
      // Insert \u200B after common URL/path delimiters first
      let out = part.replace(/([/?&=_\-.,:;]+)/g, '$1\u200B');
      // If any segment between \u200B is still longer than maxTokenLen, chunk it
      out = out
        .split('\u200B')
        .map((seg) => {
          if (seg.length <= maxTokenLen) return seg;
          const chunks: string[] = [];
          // Iterate by Unicode code points so we never split surrogate pairs or grapheme clusters mid-pair
          const chars = Array.from(seg);
          for (let i = 0; i < chars.length; i += maxTokenLen) {
            chunks.push(chars.slice(i, i + maxTokenLen).join(''));
          }
          return chunks.join('\u200B');
        })
        .join('\u200B');
      return out;
    })
    .join('');
}

export type TextScript = 'latin' | 'sinhala' | 'tamil' | 'rtl' | 'emoji';

export interface ScriptSegment {
  text: string;
  script: TextScript;
}

const SINHALA_RE = /[\u0D80-\u0DFF]/;
const TAMIL_RE = /[\u0B80-\u0BFF]/;
const RTL_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

function classifyCodePoint(ch: string, prevScript: TextScript): TextScript {
  // Keep zero-width joiners and variation selectors attached to previous script
  const cp = ch.codePointAt(0) ?? 0;
  if (cp === 0x200d || cp === 0x200c || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) {
    return prevScript;
  }
  if (SINHALA_RE.test(ch)) return 'sinhala';
  if (TAMIL_RE.test(ch)) return 'tamil';
  if (RTL_RE.test(ch)) return 'rtl';
  if (EMOJI_RE.test(ch) || (cp >= 0x1f1e6 && cp <= 0x1f1ff)) return 'emoji';
  return 'latin';
}

export function segmentByScript(text: string): ScriptSegment[] {
  const chars = Array.from(text);
  if (chars.length === 0) return [];
  const segments: ScriptSegment[] = [];
  let currentScript: TextScript = classifyCodePoint(chars[0], 'latin');
  let buffer = chars[0];

  for (let i = 1; i < chars.length; i++) {
    const ch = chars[i];
    const nextScript = classifyCodePoint(ch, currentScript);
    if (nextScript === currentScript) {
      buffer += ch;
    } else {
      segments.push({ text: buffer, script: currentScript });
      currentScript = nextScript;
      buffer = ch;
    }
  }
  if (buffer) {
    segments.push({ text: buffer, script: currentScript });
  }
  return segments;
}

export function createWElement(doc: Document, localName: string, attrs?: Record<string, string>): Element {
  const el = doc.createElementNS(W_NS, `w:${localName}`);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('xml:')) {
        el.setAttribute(k, v);
      } else {
        el.setAttributeNS(W_NS, `w:${k}`, v);
      }
    }
  }
  return el;
}

export function getDirectChildren(parent: Node, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.childNodes.length; i++) {
    const n = parent.childNodes[i];
    if (n.nodeType === 1 && (n as Element).localName === localName) {
      out.push(n as Element);
    }
  }
  return out;
}

export function getFirstDirectChild(parent: Node, localName: string): Element | null {
  for (let i = 0; i < parent.childNodes.length; i++) {
    const n = parent.childNodes[i];
    if (n.nodeType === 1 && (n as Element).localName === localName) {
      return n as Element;
    }
  }
  return null;
}

export function getElementText(el: Node): string {
  const ts = (el as Element).getElementsByTagNameNS(W_NS, 't');
  let out = '';
  for (let i = 0; i < ts.length; i++) {
    out += ts[i].textContent ?? '';
  }
  return out;
}

export function ensureChild(doc: Document, parent: Element, localName: string, prepend = false): Element {
  let child = getFirstDirectChild(parent, localName);
  if (!child) {
    child = createWElement(doc, localName);
    if (prepend && parent.firstChild) {
      parent.insertBefore(child, parent.firstChild);
    } else {
      parent.appendChild(child);
    }
  }
  return child;
}

export interface RunStyleOptions {
  fontFamily?: string;
  fontSizeHalfPt?: number; // e.g., 22 = 11pt, 24 = 12pt
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  vertAlign?: 'subscript' | 'superscript';
  colorHex?: string;
  highlightHex?: string;
  code?: boolean;
  baseRPr?: Element | null;
}

/**
 * Append script-aware <w:r> runs for a single line of text into a <w:p>.
 * Automatically sets appropriate fallback fonts for Sinhala, Tamil, Emoji, and RTL.
 */
export function appendScriptAwareRuns(
  doc: Document,
  p: Element,
  rawLine: string,
  opts: RunStyleOptions = {}
): void {
  const safe = softBreakLongTokens(sanitizeXmlText(rawLine));
  if (!safe) return;

  const segments = segmentByScript(safe);
  // If paragraph has RTL script as primary non-whitespace content, mark bidi on pPr
  const firstMeaningful = segments.find((s) => s.text.trim().length > 0);
  if (firstMeaningful?.script === 'rtl') {
    const pPr = ensureChild(doc, p, 'pPr', true);
    if (!getFirstDirectChild(pPr, 'bidi')) {
      pPr.appendChild(createWElement(doc, 'bidi'));
    }
  }

  for (const seg of segments) {
    const r = createWElement(doc, 'r');
    const rPr = opts.baseRPr
      ? (opts.baseRPr.cloneNode(true) as Element)
      : createWElement(doc, 'rPr');

    // Apply explicit overrides if provided
    if (opts.fontFamily && seg.script === 'latin') {
      setRFonts(doc, rPr, opts.fontFamily, opts.fontFamily, opts.fontFamily);
    }
    if (opts.fontSizeHalfPt) {
      setOrReplaceChild(doc, rPr, 'sz', { val: String(opts.fontSizeHalfPt) });
      setOrReplaceChild(doc, rPr, 'szCs', { val: String(opts.fontSizeHalfPt) });
    }
    if (opts.bold !== undefined) {
      if (opts.bold) {
        setOrReplaceChild(doc, rPr, 'b', {});
        setOrReplaceChild(doc, rPr, 'bCs', {});
      } else {
        removeDirectChildren(rPr, 'b');
        removeDirectChildren(rPr, 'bCs');
      }
    }
    if (opts.italic !== undefined) {
      if (opts.italic) {
        setOrReplaceChild(doc, rPr, 'i', {});
        setOrReplaceChild(doc, rPr, 'iCs', {});
      } else {
        removeDirectChildren(rPr, 'i');
        removeDirectChildren(rPr, 'iCs');
      }
    }
    if (opts.underline) {
      setOrReplaceChild(doc, rPr, 'u', { val: 'single' });
    }
    if (opts.strike) {
      setOrReplaceChild(doc, rPr, 'strike', {});
    }
    if (opts.vertAlign) {
      setOrReplaceChild(doc, rPr, 'vertAlign', { val: opts.vertAlign });
    }
    if (opts.colorHex) {
      setOrReplaceChild(doc, rPr, 'color', { val: opts.colorHex.replace(/^#/, '') });
    }
    if (opts.highlightHex) {
      setOrReplaceChild(doc, rPr, 'shd', {
        val: 'clear',
        color: 'auto',
        fill: opts.highlightHex.replace(/^#/, ''),
      });
    }
    if (opts.code && seg.script === 'latin') {
      setRFonts(doc, rPr, 'Consolas', 'Consolas', 'Consolas');
      if (!opts.highlightHex) {
        setOrReplaceChild(doc, rPr, 'shd', { val: 'clear', color: 'auto', fill: 'F1F5F9' });
      }
    }

    // Script-specific fallback fonts & bidi/lang hints
    if (seg.script === 'sinhala') {
      setRFonts(doc, rPr, 'Noto Sans Sinhala', 'Noto Sans Sinhala', 'Iskoola Pota');
      setOrReplaceChild(doc, rPr, 'lang', { val: 'en-GB', bidi: 'si-LK' });
    } else if (seg.script === 'tamil') {
      setRFonts(doc, rPr, 'Noto Sans Tamil', 'Noto Sans Tamil', 'Latha');
      setOrReplaceChild(doc, rPr, 'lang', { val: 'en-GB', bidi: 'ta-LK' });
    } else if (seg.script === 'emoji') {
      setRFonts(doc, rPr, 'Segoe UI Emoji', 'Segoe UI Emoji', 'Segoe UI Emoji', 'Segoe UI Emoji');
    } else if (seg.script === 'rtl') {
      setRFonts(doc, rPr, 'Arial', 'Arial', 'Arial');
      if (!getFirstDirectChild(rPr, 'rtl')) {
        rPr.appendChild(createWElement(doc, 'rtl'));
      }
    }

    if (rPr.childNodes.length > 0) {
      r.appendChild(rPr);
    }

    const t = createWElement(doc, 't');
    t.setAttribute('xml:space', 'preserve');
    t.textContent = seg.text;
    r.appendChild(t);
    p.appendChild(r);
  }
}

export function setRFonts(
  doc: Document,
  rPr: Element,
  ascii: string,
  hAnsi: string,
  cs: string,
  eastAsia?: string
): void {
  removeDirectChildren(rPr, 'rFonts');
  const attrs: Record<string, string> = { ascii, hAnsi, cs };
  if (eastAsia) attrs.eastAsia = eastAsia;
  const rf = createWElement(doc, 'rFonts', attrs);
  if (rPr.firstChild) {
    rPr.insertBefore(rf, rPr.firstChild);
  } else {
    rPr.appendChild(rf);
  }
}

export function setOrReplaceChild(
  doc: Document,
  parent: Element,
  localName: string,
  attrs: Record<string, string>
): Element {
  removeDirectChildren(parent, localName);
  const el = createWElement(doc, localName, attrs);
  parent.appendChild(el);
  return el;
}

export function removeDirectChildren(parent: Element, localName: string): void {
  const children = getDirectChildren(parent, localName);
  for (const ch of children) {
    parent.removeChild(ch);
  }
}

/**
 * Create one or more <w:p> paragraphs from either rich formatted HTML or plain multi-line text,
 * faithfully rendering bold, italic, underline, strike, sub/sup, colors, highlights, headings,
 * nested bullet & numbered lists, blockquotes, alignment, and horizontal dividers into native OOXML.
 */
export function buildTextParagraphs(
  doc: Document,
  rawText: string,
  opts: RunStyleOptions & { spacingAfter?: number; spacingBefore?: number; line?: number } = {}
): Element[] {
  const cleaned = sanitizeXmlText(rawText);
  if (!cleaned.trim()) {
    const emptyP = createWElement(doc, 'p');
    const pPr = createWElement(doc, 'pPr');
    pPr.appendChild(
      createWElement(doc, 'spacing', {
        after: String(opts.spacingAfter ?? 60),
        line: String(opts.line ?? 260),
        lineRule: 'auto',
      })
    );
    emptyP.appendChild(pPr);
    return [emptyP];
  }

  // Fast path for legacy plain text (preserves exact existing formatting & bullet behavior)
  if (!isRichHtml(cleaned)) {
    const lines = cleaned.split('\n');
    const paragraphs: Element[] = [];

    for (const line of lines) {
      const p = createWElement(doc, 'p');
      const pPr = createWElement(doc, 'pPr');
      const spacingAttrs: Record<string, string> = {
        after: String(opts.spacingAfter ?? 80),
        line: String(opts.line ?? 260),
        lineRule: 'auto',
      };
      if (opts.spacingBefore !== undefined) {
        spacingAttrs.before = String(opts.spacingBefore);
      }
      pPr.appendChild(createWElement(doc, 'spacing', spacingAttrs));

      const bulletMatch = line.match(/^\s*([-•*])\s+(.*)$/);
      if (bulletMatch) {
        pPr.appendChild(createWElement(doc, 'ind', { left: '360', hanging: '180' }));
        p.appendChild(pPr);
        appendScriptAwareRuns(doc, p, `•  ${bulletMatch[2]}`, opts);
      } else {
        p.appendChild(pPr);
        appendScriptAwareRuns(doc, p, line, opts);
      }
      paragraphs.push(p);
    }

    return paragraphs;
  }

  // Rich HTML path -> native Word OOXML paragraphs & styled runs
  const blocks = parseRichTextToBlocks(cleaned);
  if (blocks.length === 0) {
    return buildTextParagraphs(doc, '', opts);
  }

  const BULLET_GLYPHS = ['•', '◦', '▪', '–'];
  const baseFontSize = opts.fontSizeHalfPt ?? 22;
  const paragraphs: Element[] = [];

  for (const block of blocks) {
    const p = createWElement(doc, 'p');
    const pPr = createWElement(doc, 'pPr');

    const spacingAttrs: Record<string, string> = {
      after: String(
        block.type === 'bullet' || block.type === 'numbered'
          ? 50
          : block.type === 'heading3' || block.type === 'heading4'
            ? 80
            : opts.spacingAfter ?? 90
      ),
      line: String(opts.line ?? 260),
      lineRule: 'auto',
    };
    if (block.type === 'heading3') spacingAttrs.before = '140';
    else if (block.type === 'heading4') spacingAttrs.before = '100';
    else if (block.type === 'blockquote') spacingAttrs.before = '60';
    else if (opts.spacingBefore !== undefined) spacingAttrs.before = String(opts.spacingBefore);

    pPr.appendChild(createWElement(doc, 'spacing', spacingAttrs));

    if (block.align) {
      const jcVal = block.align === 'justify' ? 'both' : block.align;
      pPr.appendChild(createWElement(doc, 'jc', { val: jcVal }));
    }

    if (block.type === 'hr') {
      const pBdr = createWElement(doc, 'pBdr');
      pBdr.appendChild(
        createWElement(doc, 'bottom', { val: 'single', sz: '6', space: '4', color: 'CBD5E1' })
      );
      pPr.appendChild(pBdr);
      p.appendChild(pPr);
      paragraphs.push(p);
      continue;
    }

    if (block.type === 'heading3' || block.type === 'heading4') {
      pPr.appendChild(createWElement(doc, 'keepNext'));
    }

    if (block.type === 'blockquote') {
      pPr.appendChild(createWElement(doc, 'ind', { left: '360', right: '180' }));
      const pBdr = createWElement(doc, 'pBdr');
      pBdr.appendChild(
        createWElement(doc, 'left', { val: 'single', sz: '18', space: '10', color: '7030A0' })
      );
      pPr.appendChild(pBdr);
    }

    if (block.type === 'bullet') {
      const lvl = Math.max(0, Math.min(3, block.level ?? 0));
      pPr.appendChild(
        createWElement(doc, 'ind', { left: String(360 + lvl * 300), hanging: '180' })
      );
    } else if (block.type === 'numbered') {
      const lvl = Math.max(0, Math.min(3, block.level ?? 0));
      pPr.appendChild(
        createWElement(doc, 'ind', { left: String(420 + lvl * 300), hanging: '240' })
      );
    }

    p.appendChild(pPr);

    // Prepend bullet glyph or numbered prefix
    if (block.type === 'bullet') {
      const lvl = Math.max(0, Math.min(3, block.level ?? 0));
      appendScriptAwareRuns(doc, p, `${BULLET_GLYPHS[lvl]}  `, {
        ...opts,
        bold: false,
        italic: false,
      });
    } else if (block.type === 'numbered') {
      const lvl = Math.max(0, Math.min(3, block.level ?? 0));
      const idx = block.orderIndex ?? 1;
      const prefix =
        lvl === 1
          ? `${String.fromCharCode(96 + (((idx - 1) % 26) + 1))}.  `
          : `${idx}.  `;
      appendScriptAwareRuns(doc, p, prefix, {
        ...opts,
        bold: true,
        italic: false,
      });
    }

    // Append each styled rich run
    for (const run of block.runs) {
      const isHeading = block.type === 'heading3' || block.type === 'heading4';
      const runOpts: RunStyleOptions = {
        ...opts,
        fontSizeHalfPt:
          block.type === 'heading3'
            ? Math.max(26, baseFontSize + 4)
            : block.type === 'heading4'
              ? Math.max(24, baseFontSize + 2)
              : opts.fontSizeHalfPt,
        bold: run.bold ?? (isHeading ? true : opts.bold),
        italic: run.italic ?? (block.type === 'blockquote' ? true : opts.italic),
        underline: run.underline || Boolean(run.href),
        strike: run.strike,
        vertAlign: run.sup ? 'superscript' : run.sub ? 'subscript' : undefined,
        colorHex:
          run.colorHex ||
          (block.type === 'heading3'
            ? '1B365D'
            : block.type === 'blockquote'
              ? '475569'
              : opts.colorHex),
        highlightHex: run.highlightHex,
        code: run.code,
      };
      appendScriptAwareRuns(doc, p, run.text, runOpts);
    }

    paragraphs.push(p);
  }

  return paragraphs;
}

export function setKeepNext(doc: Document, p: Element): void {
  const pPr = ensureChild(doc, p, 'pPr', true);
  if (!getFirstDirectChild(pPr, 'keepNext')) {
    pPr.appendChild(createWElement(doc, 'keepNext'));
  }
}

export function setPageBreakBefore(doc: Document, p: Element): void {
  const pPr = ensureChild(doc, p, 'pPr', true);
  if (!getFirstDirectChild(pPr, 'pageBreakBefore')) {
    pPr.appendChild(createWElement(doc, 'pageBreakBefore'));
  }
}

export function setRowCantSplit(doc: Document, tr: Element): void {
  const trPr = ensureChild(doc, tr, 'trPr', true);
  if (!getFirstDirectChild(trPr, 'cantSplit')) {
    trPr.appendChild(createWElement(doc, 'cantSplit'));
  }
}

export function setRowHeader(doc: Document, tr: Element): void {
  const trPr = ensureChild(doc, tr, 'trPr', true);
  if (!getFirstDirectChild(trPr, 'tblHeader')) {
    trPr.appendChild(createWElement(doc, 'tblHeader'));
  }
}

export function createIdGenerator(existingIds: Set<number>, start = 100000): () => number {
  let next = start;
  return () => {
    while (existingIds.has(next)) {
      next++;
    }
    existingIds.add(next);
    return next;
  };
}

/**
 * Universal (Browser + Node.js) Rich Text engine for Rotaract Report Studio.
 *
 * - 100% backward compatible with plain-text fields in existing saved reports.
 * - Parses sanitized semantic HTML (or legacy plain text) into a clean RichBlock / RichRun AST
 *   for faithful OOXML (.docx) export, safe HTML display, and accurate word counts.
 * - Includes strict allowlist HTML sanitization + Word / Google Docs / ChatGPT / Markdown smart paste.
 */

export interface RichRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  sub?: boolean;
  sup?: boolean;
  code?: boolean;
  colorHex?: string; // 6-digit uppercase hex without #
  highlightHex?: string; // 6-digit uppercase hex without #
  href?: string;
}

export type RichAlign = 'left' | 'center' | 'right' | 'justify';

export interface RichBlock {
  type: 'paragraph' | 'heading3' | 'heading4' | 'bullet' | 'numbered' | 'blockquote' | 'hr';
  level?: number; // 0-based list nesting depth
  orderIndex?: number; // 1-based list counter for numbered items
  align?: RichAlign;
  runs: RichRun[];
}

const KNOWN_RICH_TAG_RE =
  /<\/?(?:p|div|br|strong|b|em|i|u|s|del|strike|sub|sup|code|mark|span|a|h[1-6]|ul|ol|li|blockquote|hr)(?=[\s/>])/i;

export function isRichHtml(value: string | undefined | null): boolean {
  if (!value) return false;
  return KNOWN_RICH_TAG_RE.test(value);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

/**
 * Normalizes a CSS color (hex or rgb(...)) to a clean 6-digit uppercase hex without `#`, or undefined.
 */
export function normalizeCssColorToHex(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'transparent' || s === 'inherit' || s === 'initial' || s === 'auto' || s === 'windowtext') {
    return undefined;
  }
  const hex6 = s.match(/^#([0-9a-f]{6})$/i);
  if (hex6) return hex6[1].toUpperCase();
  const hex3 = s.match(/^#([0-9a-f]{3})$/i);
  if (hex3) {
    const [r, g, b] = hex3[1];
    return `${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const rgb = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgb) {
    if (rgb[4] !== undefined && Number(rgb[4]) === 0) return undefined;
    const toHex = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return `${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`.toUpperCase();
  }
  const named: Record<string, string> = {
    black: '000000',
    white: 'FFFFFF',
    red: 'DC2626',
    blue: '2563EB',
    green: '059669',
    purple: '7030A0',
    navy: '1B365D',
    orange: 'D97706',
    yellow: 'FEF08A',
    gray: '475569',
    grey: '475569',
  };
  return named[s];
}

function isSafeHref(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  return undefined;
}

function parseAlignFromStyle(style: string): RichAlign | undefined {
  const m = style.match(/text-align\s*:\s*(left|center|right|justify)/i);
  return m ? (m[1].toLowerCase() as RichAlign) : undefined;
}

function parseStyleProp(style: string, prop: string): string | undefined {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const m = style.match(re);
  return m ? m[1].trim() : undefined;
}

function parseAttr(attrStr: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = attrStr.match(re);
  if (!m) return undefined;
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '');
}

/**
 * Parses plain text (with optional `- item`, `• item`, `1. item` lines) into RichBlocks.
 */
function parsePlainTextToBlocks(raw: string): RichBlock[] {
  const cleaned = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!cleaned.trim()) return [];
  const lines = cleaned.split('\n');
  const blocks: RichBlock[] = [];
  let numCounter = 0;

  for (const line of lines) {
    const bulletMatch = line.match(/^(\s*)([-•*])\s+(.*)$/);
    if (bulletMatch) {
      numCounter = 0;
      const level = Math.min(3, Math.floor(bulletMatch[1].length / 2));
      blocks.push({
        type: 'bullet',
        level,
        runs: [{ text: bulletMatch[3] }],
      });
      continue;
    }

    const numMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (numMatch) {
      const level = Math.min(3, Math.floor(numMatch[1].length / 2));
      numCounter = numCounter > 0 ? numCounter + 1 : Number(numMatch[2]) || 1;
      blocks.push({
        type: 'numbered',
        level,
        orderIndex: numCounter,
        runs: [{ text: numMatch[3] }],
      });
      continue;
    }

    numCounter = 0;
    blocks.push({
      type: 'paragraph',
      runs: line ? [{ text: line }] : [],
    });
  }
  return blocks;
}

interface InlineState {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  sub?: boolean;
  sup?: boolean;
  code?: boolean;
  colorHex?: string;
  highlightHex?: string;
  href?: string;
}

function mergeAdjacentRuns(runs: RichRun[]): RichRun[] {
  const out: RichRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(r.bold) &&
      Boolean(prev.italic) === Boolean(r.italic) &&
      Boolean(prev.underline) === Boolean(r.underline) &&
      Boolean(prev.strike) === Boolean(r.strike) &&
      Boolean(prev.sub) === Boolean(r.sub) &&
      Boolean(prev.sup) === Boolean(r.sup) &&
      Boolean(prev.code) === Boolean(r.code) &&
      prev.colorHex === r.colorHex &&
      prev.highlightHex === r.highlightHex &&
      prev.href === r.href
    ) {
      prev.text += r.text;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/**
 * Universal pure-JS tokenizer that turns semantic HTML (or plain text) into a clean RichBlock[] AST.
 * Runs identically in both Node.js and browser environments.
 */
export function parseRichTextToBlocks(input: string | undefined | null): RichBlock[] {
  if (!input || !input.trim()) return [];
  if (!isRichHtml(input)) {
    return parsePlainTextToBlocks(input);
  }

  // Strip comments, <script>, <style> safely first
  const stripped = input
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const blocks: RichBlock[] = [];
  const inlineStack: InlineState[] = [{}];
  const listStack: Array<{ kind: 'ul' | 'ol'; count: number }> = [];

  let currentBlock: RichBlock | null = null;
  let inBlockquote = false;
  let pendingAlign: RichAlign | undefined;

  const currentInline = (): InlineState => inlineStack[inlineStack.length - 1] || {};

  const flushBlock = (keepEmpty = false) => {
    if (!currentBlock) return;
    currentBlock.runs = mergeAdjacentRuns(currentBlock.runs);
    const hasText = currentBlock.runs.some((r) => r.text.length > 0);
    if (hasText || keepEmpty || currentBlock.type === 'hr') {
      blocks.push(currentBlock);
    }
    currentBlock = null;
  };

  const ensureBlock = (type: RichBlock['type'] = 'paragraph', align?: RichAlign) => {
    if (!currentBlock) {
      currentBlock = {
        type: inBlockquote && type === 'paragraph' ? 'blockquote' : type,
        align: align ?? pendingAlign,
        runs: [],
      };
    }
  };

  const pushText = (rawChunk: string) => {
    const decoded = decodeHtmlEntities(rawChunk).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Ignore pure whitespace newlines between block tags
    if (!currentBlock && /^\s+$/.test(decoded) && decoded.includes('\n')) return;
    const normalized = decoded.replace(/\n+/g, ' ');
    if (!normalized) return;
    if (!currentBlock && !normalized.trim()) return;
    ensureBlock('paragraph');
    const st = currentInline();
    currentBlock!.runs.push({
      text: normalized,
      ...(st.bold ? { bold: true } : {}),
      ...(st.italic ? { italic: true } : {}),
      ...(st.underline ? { underline: true } : {}),
      ...(st.strike ? { strike: true } : {}),
      ...(st.sub ? { sub: true } : {}),
      ...(st.sup ? { sup: true } : {}),
      ...(st.code ? { code: true } : {}),
      ...(st.colorHex ? { colorHex: st.colorHex } : {}),
      ...(st.highlightHex ? { highlightHex: st.highlightHex } : {}),
      ...(st.href ? { href: st.href } : {}),
    });
  };

  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(stripped)) !== null) {
    if (match.index > lastIndex) {
      pushText(stripped.slice(lastIndex, match.index));
    }
    lastIndex = tokenRe.lastIndex;

    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] || '';
    const isSelfClosing = match[4] === '/';

    if (tag === 'br') {
      if (currentBlock) {
        const snap: RichBlock = currentBlock;
        const prevType: RichBlock['type'] = snap.type;
        const prevAlign: RichAlign | undefined = snap.align;
        const prevLevel: number | undefined = snap.level;
        flushBlock(true);
        // Line break inside paragraph starts a fresh line block of same alignment
        if (prevType === 'paragraph' || prevType === 'blockquote') {
          currentBlock = { type: prevType, align: prevAlign, level: prevLevel, runs: [] };
        }
      } else {
        blocks.push({ type: 'paragraph', runs: [] });
      }
      continue;
    }

    if (tag === 'hr') {
      flushBlock();
      blocks.push({ type: 'hr', runs: [] });
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      if (!isClose) {
        flushBlock();
        listStack.push({ kind: tag, count: 0 });
      } else {
        flushBlock();
        if (listStack.length > 0) listStack.pop();
      }
      continue;
    }

    if (tag === 'li') {
      if (!isClose) {
        flushBlock();
        const top = listStack[listStack.length - 1];
        const level = Math.max(0, Math.min(3, listStack.length - 1));
        const style = parseAttr(attrs, 'style') || '';
        const align = parseAlignFromStyle(style);
        if (top && top.kind === 'ol') {
          top.count++;
          currentBlock = { type: 'numbered', level, orderIndex: top.count, align, runs: [] };
        } else {
          currentBlock = { type: 'bullet', level, align, runs: [] };
        }
      } else {
        flushBlock();
      }
      continue;
    }

    if (tag === 'blockquote') {
      if (!isClose) {
        flushBlock();
        inBlockquote = true;
      } else {
        flushBlock();
        inBlockquote = false;
      }
      continue;
    }

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      if (!isClose) {
        flushBlock();
        const style = parseAttr(attrs, 'style') || '';
        const align = parseAlignFromStyle(style);
        currentBlock = {
          type: tag === 'h1' || tag === 'h2' || tag === 'h3' ? 'heading3' : 'heading4',
          align,
          runs: [],
        };
      } else {
        flushBlock();
      }
      continue;
    }

    if (tag === 'p' || tag === 'div') {
      if (!isClose) {
        const style = parseAttr(attrs, 'style') || '';
        const align = parseAlignFromStyle(style) || (parseAttr(attrs, 'align') as RichAlign | undefined);
        // Inside <li>, a nested <p> keeps the list item block active instead of breaking out
        if (currentBlock && (currentBlock.type === 'bullet' || currentBlock.type === 'numbered')) {
          if (align) currentBlock.align = align;
        } else {
          flushBlock();
          pendingAlign = align;
          currentBlock = {
            type: inBlockquote ? 'blockquote' : 'paragraph',
            align,
            runs: [],
          };
        }
      } else {
        if (currentBlock && (currentBlock.type === 'bullet' || currentBlock.type === 'numbered')) {
          // Stay in list item
        } else {
          flushBlock();
          pendingAlign = undefined;
        }
      }
      continue;
    }

    // Inline formatting tags
    const isInlineTag =
      tag === 'strong' ||
      tag === 'b' ||
      tag === 'em' ||
      tag === 'i' ||
      tag === 'u' ||
      tag === 's' ||
      tag === 'del' ||
      tag === 'strike' ||
      tag === 'sub' ||
      tag === 'sup' ||
      tag === 'code' ||
      tag === 'mark' ||
      tag === 'span' ||
      tag === 'a';

    if (isInlineTag) {
      if (!isClose && !isSelfClosing) {
        const next: InlineState = { ...currentInline() };
        const style = parseAttr(attrs, 'style') || '';

        if (tag === 'strong' || tag === 'b') {
          const fw = parseStyleProp(style, 'font-weight')?.toLowerCase();
          // Guard against Google Docs' <b style="font-weight:normal"> wrapper!
          if (fw !== 'normal' && fw !== '400') {
            next.bold = true;
          }
        }
        if (tag === 'em' || tag === 'i') next.italic = true;
        if (tag === 'u') next.underline = true;
        if (tag === 's' || tag === 'del' || tag === 'strike') next.strike = true;
        if (tag === 'sub') next.sub = true;
        if (tag === 'sup') next.sup = true;
        if (tag === 'code') next.code = true;
        if (tag === 'mark') {
          next.highlightHex =
            normalizeCssColorToHex(parseStyleProp(style, 'background-color')) || 'FEF08A';
        }
        if (tag === 'a') {
          const safe = isSafeHref(parseAttr(attrs, 'href'));
          if (safe) {
            next.href = safe;
            next.underline = true;
            if (!next.colorHex) next.colorHex = '2563EB';
          }
        }
        if (style) {
          const fw = parseStyleProp(style, 'font-weight')?.toLowerCase();
          if (fw === 'bold' || fw === 'bolder' || (fw && Number(fw) >= 600)) next.bold = true;
          const fs = parseStyleProp(style, 'font-style')?.toLowerCase();
          if (fs === 'italic' || fs === 'oblique') next.italic = true;
          const td = parseStyleProp(style, 'text-decoration')?.toLowerCase() || '';
          if (td.includes('underline')) next.underline = true;
          if (td.includes('line-through')) next.strike = true;
          const col = normalizeCssColorToHex(parseStyleProp(style, 'color'));
          if (col) next.colorHex = col;
          const bg = normalizeCssColorToHex(
            parseStyleProp(style, 'background-color') || parseStyleProp(style, 'background')
          );
          if (bg) next.highlightHex = bg;
        }
        inlineStack.push(next);
      } else if (isClose && inlineStack.length > 1) {
        inlineStack.pop();
      }
    }
  }

  if (lastIndex < stripped.length) {
    pushText(stripped.slice(lastIndex));
  }
  flushBlock();

  // Trim trailing empty paragraphs
  while (
    blocks.length > 0 &&
    blocks[blocks.length - 1].type === 'paragraph' &&
    blocks[blocks.length - 1].runs.every((r) => !r.text.trim())
  ) {
    blocks.pop();
  }

  return blocks;
}

function serializeRunToSafeHtml(run: RichRun): string {
  let html = escapeHtml(run.text);
  const styles: string[] = [];
  if (run.colorHex) styles.push(`color:#${run.colorHex}`);
  if (run.highlightHex) styles.push(`background-color:#${run.highlightHex}`);

  if (run.code) html = `<code>${html}</code>`;
  if (run.sub) html = `<sub>${html}</sub>`;
  if (run.sup) html = `<sup>${html}</sup>`;
  if (run.strike) html = `<s>${html}</s>`;
  if (run.underline && !run.href) html = `<u>${html}</u>`;
  if (run.italic) html = `<em>${html}</em>`;
  if (run.bold) html = `<strong>${html}</strong>`;
  if (styles.length > 0) {
    html = `<span style="${styles.join(';')}">${html}</span>`;
  }
  if (run.href) {
    const safe = isSafeHref(run.href);
    if (safe) {
      html = `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
    }
  }
  return html;
}

/**
 * Serializes RichBlock[] back into strictly safe, canonical semantic HTML (XSS-proof).
 */
export function blocksToSafeHtml(blocks: RichBlock[]): string {
  if (blocks.length === 0) return '';
  const out: string[] = [];
  const openLists: Array<'ul' | 'ol'> = [];

  const closeListsTo = (targetDepth: number) => {
    while (openLists.length > targetDepth) {
      const tag = openLists.pop()!;
      out.push(`</${tag}>`);
    }
  };

  for (const b of blocks) {
    if (b.type === 'bullet' || b.type === 'numbered') {
      const wantTag: 'ul' | 'ol' = b.type === 'bullet' ? 'ul' : 'ol';
      const depth = Math.max(0, Math.min(3, b.level ?? 0)) + 1;

      if (openLists.length > depth) {
        closeListsTo(depth);
      }
      if (openLists.length === depth && openLists[depth - 1] !== wantTag) {
        closeListsTo(depth - 1);
      }
      while (openLists.length < depth) {
        openLists.push(wantTag);
        out.push(`<${wantTag}>`);
      }

      const alignAttr = b.align && b.align !== 'left' ? ` style="text-align:${b.align}"` : '';
      const inner = b.runs.map(serializeRunToSafeHtml).join('') || '<br>';
      out.push(`<li${alignAttr}>${inner}</li>`);
      continue;
    }

    closeListsTo(0);

    if (b.type === 'hr') {
      out.push('<hr>');
      continue;
    }

    const alignAttr = b.align && b.align !== 'left' ? ` style="text-align:${b.align}"` : '';
    const inner = b.runs.map(serializeRunToSafeHtml).join('') || '<br>';

    if (b.type === 'heading3') {
      out.push(`<h3${alignAttr}>${inner}</h3>`);
    } else if (b.type === 'heading4') {
      out.push(`<h4${alignAttr}>${inner}</h4>`);
    } else if (b.type === 'blockquote') {
      out.push(`<blockquote${alignAttr}>${inner}</blockquote>`);
    } else {
      out.push(`<p${alignAttr}>${inner}</p>`);
    }
  }

  closeListsTo(0);
  return out.join('');
}

/**
 * Converts any stored value (plain text or rich HTML) into strictly sanitized, display-ready HTML.
 */
export function richTextToSafeHtml(value: string | undefined | null): string {
  if (!value || !value.trim()) return '';
  return blocksToSafeHtml(parseRichTextToBlocks(value));
}

/**
 * Converts plain text (optionally with Markdown **bold**, *italic*, bullets & numbered lists)
 * into clean rich HTML. Used when pasting Markdown/plain text from ChatGPT or editors.
 */
export function smartPlainTextToHtml(raw: string): string {
  const cleaned = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!cleaned.trim()) return '';

  const parseInlineMarkdown = (text: string): RichRun[] => {
    const runs: RichRun[] = [];
    // Matches **bold**, __bold__, ~~strike~~, `code`, *italic*
    const re = /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\*([^*\n]+)\*)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) {
        runs.push({ text: text.slice(last, m.index) });
      }
      if (m[2] || m[3]) runs.push({ text: m[2] || m[3], bold: true });
      else if (m[4]) runs.push({ text: m[4], strike: true });
      else if (m[5]) runs.push({ text: m[5], code: true });
      else if (m[6]) runs.push({ text: m[6], italic: true });
      last = re.lastIndex;
    }
    if (last < text.length) {
      runs.push({ text: text.slice(last) });
    }
    return runs;
  };

  const lines = cleaned.split('\n');
  const blocks: RichBlock[] = [];
  let numCounter = 0;

  for (const line of lines) {
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      numCounter = 0;
      blocks.push({ type: 'hr', runs: [] });
      continue;
    }
    const hMatch = line.match(/^\s*(#{1,4})\s+(.+)$/);
    if (hMatch) {
      numCounter = 0;
      blocks.push({
        type: hMatch[1].length <= 2 ? 'heading3' : 'heading4',
        runs: parseInlineMarkdown(hMatch[2].trim()),
      });
      continue;
    }
    const qMatch = line.match(/^\s*>\s+(.+)$/);
    if (qMatch) {
      numCounter = 0;
      blocks.push({ type: 'blockquote', runs: parseInlineMarkdown(qMatch[1]) });
      continue;
    }
    const bMatch = line.match(/^(\s*)([-•*▪◦])\s+(.+)$/);
    if (bMatch) {
      numCounter = 0;
      blocks.push({
        type: 'bullet',
        level: Math.min(3, Math.floor(bMatch[1].length / 2)),
        runs: parseInlineMarkdown(bMatch[3]),
      });
      continue;
    }
    const nMatch = line.match(/^(\s*)(\d+)[.)]\s+(.+)$/);
    if (nMatch) {
      numCounter = numCounter > 0 ? numCounter + 1 : Number(nMatch[2]) || 1;
      blocks.push({
        type: 'numbered',
        level: Math.min(3, Math.floor(nMatch[1].length / 2)),
        orderIndex: numCounter,
        runs: parseInlineMarkdown(nMatch[3]),
      });
      continue;
    }
    numCounter = 0;
    if (line.trim()) {
      blocks.push({ type: 'paragraph', runs: parseInlineMarkdown(line) });
    }
  }

  return blocksToSafeHtml(blocks);
}

/**
 * Extracts clean plain text from either plain text or rich HTML (used for word count, audit,
 * and Annual Summary fallback snippets).
 */
export function richTextToPlainText(value: string | undefined | null): string {
  if (!value) return '';
  if (!isRichHtml(value)) return value;
  const blocks = parseRichTextToBlocks(value);
  return blocks
    .map((b) => {
      if (b.type === 'hr') return '';
      const txt = b.runs.map((r) => r.text).join('');
      if (b.type === 'bullet') return `- ${txt}`;
      if (b.type === 'numbered') return `${b.orderIndex ?? 1}. ${txt}`;
      return txt;
    })
    .filter((line) => line.trim().length > 0)
    .join('\n')
    .trim();
}

export function hasRichContent(value: string | undefined | null): boolean {
  return richTextToPlainText(value).trim().length > 0;
}

/**
 * Decides whether a RichBlock[] contains any rich formatting beyond simple plain text.
 * If completely plain, returns clean plain text so unformatted fields stay compact and readable;
 * otherwise returns strictly sanitized semantic HTML.
 */
export function canonicalizeRichValue(rawHtml: string): string {
  const blocks = parseRichTextToBlocks(rawHtml);
  if (blocks.length === 0) return '';
  const hasAnyFormatting = blocks.some(
    (b) =>
      b.type !== 'paragraph' ||
      (b.align && b.align !== 'left') ||
      b.runs.some(
        (r) =>
          r.bold ||
          r.italic ||
          r.underline ||
          r.strike ||
          r.sub ||
          r.sup ||
          r.code ||
          r.colorHex ||
          r.highlightHex ||
          r.href
      )
  );
  if (!hasAnyFormatting) {
    return blocks
      .map((b) => b.runs.map((r) => r.text).join(''))
      .join('\n')
      .trim();
  }
  return blocksToSafeHtml(blocks);
}

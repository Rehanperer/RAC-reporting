import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Quote,
  Link2,
  Minus,
  RemoveFormatting,
  Undo2,
  Redo2,
  Highlighter,
  Palette,
  Code,
  Superscript,
  Subscript,
  Maximize2,
  Minimize2,
  Sparkles,
  Unlink,
  Check,
} from 'lucide-react';
import {
  blocksToSafeHtml,
  canonicalizeRichValue,
  escapeHtml,
  normalizeCssColorToHex,
  parseRichTextToBlocks,
  richTextToSafeHtml,
  smartPlainTextToHtml,
  type RichAlign,
} from '../../../../shared/richText';

interface RichTextEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  minHeight?: number;
  className?: string;
  compact?: boolean;
  readOnly?: boolean;
}

const TEXT_COLORS: Array<{ label: string; hex: string | null }> = [
  { label: 'Default', hex: null },
  { label: 'Rotaract Purple', hex: '#7030A0' },
  { label: 'Navy', hex: '#1B365D' },
  { label: 'Electric Blue', hex: '#2563EB' },
  { label: 'Emerald', hex: '#059669' },
  { label: 'Crimson', hex: '#DC2626' },
  { label: 'Amber', hex: '#D97706' },
  { label: 'Slate', hex: '#475569' },
];

const HIGHLIGHT_COLORS: Array<{ label: string; hex: string | null }> = [
  { label: 'None', hex: null },
  { label: 'Yellow', hex: '#FEF08A' },
  { label: 'Mint', hex: '#BBF7D0' },
  { label: 'Sky', hex: '#BAE6FD' },
  { label: 'Lavender', hex: '#E9D5FF' },
  { label: 'Rose', hex: '#FECDD3' },
  { label: 'Peach', hex: '#FED7AA' },
];

/**
 * Checks whether a pasted foreground color is a neutral black/white/grey default
 * (from Word, Google Docs, or dark/light web pages) that should inherit the theme instead of
 * becoming invisible black-on-dark or white-on-white.
 */
function isNeutralThemeColor(hex: string): boolean {
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max - min;
  // Pure dark neutral (<= 48) or pure light neutral (>= 215) with low saturation
  if (sat <= 24 && (max <= 55 || min >= 205)) return true;
  return false;
}

/**
 * Checks whether a pasted background color is a generic page surface (white/black/dark-mode card)
 * rather than an intentional highlighter mark.
 */
function isGenericSurfaceBg(hex: string): boolean {
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max - min;
  // White, off-white, black, or neutral grey UI surfaces
  return sat <= 18 && (min >= 232 || max <= 48);
}

/**
 * Cleans pasted HTML from Microsoft Word, Google Docs, ChatGPT, Notion, and web pages
 * using the browser's native HTML5 DOMParser, preserving bold, italic, underline, strike,
 * sub/sup, deliberate colors/highlights, headings, links, blockquotes, and real nested lists
 * (including Word MsoListParagraph fake lists!).
 */
function cleanPastedHtmlInBrowser(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const root = doc.body;
  if (!root) return '';

  // Remove non-content elements
  root.querySelectorAll('script, style, meta, link, title, iframe, object, embed, svg, img').forEach((el) => {
    el.remove();
  });

  // Unwrap Google Docs' transparent <b style="font-weight:normal"> wrapper
  root.querySelectorAll('b').forEach((b) => {
    const fw = (b.style.fontWeight || '').toLowerCase();
    if (fw === 'normal' || fw === '400' || b.id.startsWith('docs-internal-guid-')) {
      const span = doc.createElement('span');
      while (b.firstChild) span.appendChild(b.firstChild);
      b.replaceWith(span);
    }
  });

  // Convert Microsoft Word MsoListParagraph elements into real <ul> / <ol> lists!
  const allNodes = Array.from(root.childNodes);
  let activeWordList: { el: HTMLElement; kind: 'ul' | 'ol' } | null = null;

  for (const node of allNodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) {
      if (node.textContent?.trim()) activeWordList = null;
      continue;
    }
    const el = node as HTMLElement;
    const cls = el.className || '';
    const styleAttr = el.getAttribute('style') || '';
    const isWordListPara =
      el.tagName === 'P' && (/MsoListParagraph/i.test(cls) || /mso-list\s*:/i.test(styleAttr));

    if (!isWordListPara) {
      activeWordList = null;
      continue;
    }

    // Read & remove Word's <span style="mso-list:Ignore"> bullet/number marker
    let markerText = '';
    el.querySelectorAll('span').forEach((sp) => {
      const spStyle = sp.getAttribute('style') || '';
      if (/mso-list\s*:\s*ignore/i.test(spStyle)) {
        markerText += sp.textContent || '';
        sp.remove();
      }
    });
    const fullText = (markerText || el.textContent || '').trim();
    const isOrdered = /^\d+[.)]|^[a-zA-Z][.)]|^\(\d+\)/.test(fullText);
    const wantKind: 'ul' | 'ol' = isOrdered ? 'ol' : 'ul';

    if (!markerText) {
      // Strip leading bullet/number text from first text node if mso-list:Ignore wasn't wrapped
      const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const firstText = walker.nextNode() as Text | null;
      if (firstText && firstText.nodeValue) {
        firstText.nodeValue = firstText.nodeValue.replace(
          /^\s*(?:[·•▪◦o§\-*]|\d+[.)]|[a-zA-Z][.)])\s+/,
          ''
        );
      }
    }

    if (!activeWordList || activeWordList.kind !== wantKind) {
      const listEl: HTMLElement = doc.createElement(wantKind);
      el.parentNode?.insertBefore(listEl, el);
      activeWordList = { el: listEl, kind: wantKind };
    }

    const li = doc.createElement('li');
    while (el.firstChild) li.appendChild(el.firstChild);
    activeWordList.el.appendChild(li);
    el.remove();
  }

  // Normalize inline styles (Word/Docs/ChatGPT spans) -> clean semantic tags
  const serializeClean = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtml(node.nodeValue || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const childrenHtml = Array.from(el.childNodes).map(serializeClean).join('');

    if (tag === 'br') return '<br>';
    if (tag === 'hr') return '<hr>';

    // Collect inline CSS semantics
    const st = el.style;
    const fw = (st.fontWeight || '').toLowerCase();
    const isBold = tag === 'strong' || tag === 'b' || fw === 'bold' || fw === 'bolder' || Number(fw) >= 600;
    const isItalic = tag === 'em' || tag === 'i' || st.fontStyle === 'italic' || st.fontStyle === 'oblique';
    const td = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`.toLowerCase();
    const isUnderline = tag === 'u' || td.includes('underline');
    const isStrike = tag === 's' || tag === 'del' || tag === 'strike' || td.includes('line-through');
    const va = (st.verticalAlign || '').toLowerCase();
    const isSup = tag === 'sup' || va === 'super';
    const isSub = tag === 'sub' || va === 'sub';
    const isCode = tag === 'code';

    let colorHex = normalizeCssColorToHex(st.color);
    if (colorHex && isNeutralThemeColor(colorHex)) colorHex = undefined;

    let bgHex = normalizeCssColorToHex(st.backgroundColor);
    if (tag === 'mark' && !bgHex) bgHex = 'FEF08A';
    if (bgHex && isGenericSurfaceBg(bgHex)) bgHex = undefined;

    const alignRaw = (st.textAlign || el.getAttribute('align') || '').toLowerCase();
    const align: RichAlign | undefined =
      alignRaw === 'center' || alignRaw === 'right' || alignRaw === 'justify' ? alignRaw : undefined;
    const alignAttr = align ? ` style="text-align:${align}"` : '';

    // Block wrappers
    if (tag === 'ul' || tag === 'ol') return `<${tag}>${childrenHtml}</${tag}>`;
    if (tag === 'li') return `<li${alignAttr}>${childrenHtml}</li>`;
    if (tag === 'blockquote') return `<blockquote${alignAttr}>${childrenHtml}</blockquote>`;
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') return `<h3${alignAttr}>${childrenHtml}</h3>`;
    if (tag === 'h4' || tag === 'h5' || tag === 'h6') return `<h4${alignAttr}>${childrenHtml}</h4>`;
    if (tag === 'p' || tag === 'div' || tag === 'tr') {
      if (!childrenHtml.trim()) return '';
      return `<p${alignAttr}>${childrenHtml}</p>`;
    }
    if (tag === 'td' || tag === 'th') {
      return `${childrenHtml} `;
    }

    // Inline wrappers
    let out = childrenHtml;
    if (isCode) out = `<code>${out}</code>`;
    if (isSub) out = `<sub>${out}</sub>`;
    if (isSup) out = `<sup>${out}</sup>`;
    if (isStrike) out = `<s>${out}</s>`;
    if (isUnderline && tag !== 'a') out = `<u>${out}</u>`;
    if (isItalic) out = `<em>${out}</em>`;
    if (isBold) out = `<strong>${out}</strong>`;

    const spanStyles: string[] = [];
    if (colorHex) spanStyles.push(`color:#${colorHex}`);
    if (bgHex) spanStyles.push(`background-color:#${bgHex}`);
    if (spanStyles.length > 0) {
      out = `<span style="${spanStyles.join(';')}">${out}</span>`;
    }
    if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      if (/^(https?:\/\/|mailto:)/i.test(href.trim())) {
        out = `<a href="${escapeHtml(href.trim())}" target="_blank" rel="noopener noreferrer">${out}</a>`;
      }
    }
    return out;
  };

  const intermediate = Array.from(root.childNodes).map(serializeClean).join('');
  return blocksToSafeHtml(parseRichTextToBlocks(intermediate));
}

interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  sup: boolean;
  sub: boolean;
  code: boolean;
  bulletList: boolean;
  numberedList: boolean;
  blockTag: 'p' | 'h3' | 'h4' | 'blockquote';
  align: RichAlign;
  inLink: boolean;
}

const DEFAULT_FORMATS: ActiveFormats = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  sup: false,
  sub: false,
  code: false,
  bulletList: false,
  numberedList: false,
  blockTag: 'p',
  align: 'left',
  inLink: false,
};

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder,
  minHeight = 110,
  className = '',
  compact = false,
  readOnly = false,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>(value);
  const savedRangeRef = useRef<Range | null>(null);
  const pasteBadgeTimerRef = useRef<number | null>(null);
  const emitTimerRef = useRef<number | null>(null);

  const [focused, setFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [formats, setFormats] = useState<ActiveFormats>(DEFAULT_FORMATS);
  const [openMenu, setOpenMenu] = useState<'color' | 'highlight' | 'link' | null>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [pasteBadge, setPasteBadge] = useState<string | null>(null);
  const [isEmpty, setIsEmpty] = useState(() => !value.trim());

  useEffect(() => {
    return () => {
      if (pasteBadgeTimerRef.current) window.clearTimeout(pasteBadgeTimerRef.current);
      if (emitTimerRef.current) window.clearTimeout(emitTimerRef.current);
    };
  }, []);

  // Sync external value changes (switching reports/sections, sample report, import, auto-fix)
  // without disrupting cursor position while the user is typing!
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastEmittedRef.current) {
      el.innerHTML = richTextToSafeHtml(value);
      lastEmittedRef.current = value;
      setIsEmpty(!el.textContent?.trim() && !el.querySelector('hr'));
    }
  }, [value]);

  // Initial mount populate
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = richTextToSafeHtml(value);
    lastEmittedRef.current = value;
    setIsEmpty(!el.textContent?.trim() && !el.querySelector('hr'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitChange = useCallback(() => {
    if (emitTimerRef.current) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    const el = editorRef.current;
    if (!el) return;
    const rawHtml = el.innerHTML;
    const canonical = canonicalizeRichValue(rawHtml);
    setIsEmpty(!canonical.trim());
    if (canonical !== lastEmittedRef.current) {
      lastEmittedRef.current = canonical;
      onChange(canonical);
    }
  }, [onChange]);

  const scheduleEmitChange = useCallback(() => {
    const el = editorRef.current;
    if (el) {
      setIsEmpty(!el.textContent?.trim() && !el.querySelector('hr'));
    }
    if (emitTimerRef.current) window.clearTimeout(emitTimerRef.current);
    emitTimerRef.current = window.setTimeout(() => {
      emitTimerRef.current = null;
      emitChange();
    }, 150);
  }, [emitChange]);

  const refreshActiveFormats = useCallback(() => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
      return;
    }

    let blockTag: ActiveFormats['blockTag'] = 'p';
    let inCode = false;
    let inLink = false;
    let cur: Node | null = sel.anchorNode;
    while (cur && cur !== el) {
      if (cur.nodeType === Node.ELEMENT_NODE) {
        const t = (cur as HTMLElement).tagName.toLowerCase();
        if (t === 'h3') blockTag = 'h3';
        else if (t === 'h4') blockTag = 'h4';
        else if (t === 'blockquote') blockTag = 'blockquote';
        if (t === 'code') inCode = true;
        if (t === 'a') inLink = true;
      }
      cur = cur.parentNode;
    }

    const q = (cmd: string) => {
      try {
        return document.queryCommandState(cmd);
      } catch {
        return false;
      }
    };

    const align: RichAlign = q('justifyCenter')
      ? 'center'
      : q('justifyRight')
        ? 'right'
        : q('justifyFull')
          ? 'justify'
          : 'left';

    const nextFormats: ActiveFormats = {
      bold: q('bold'),
      italic: q('italic'),
      underline: q('underline'),
      strike: q('strikeThrough'),
      sup: q('superscript'),
      sub: q('subscript'),
      code: inCode,
      bulletList: q('insertUnorderedList'),
      numberedList: q('insertOrderedList'),
      blockTag,
      align,
      inLink,
    };

    setFormats((prev) =>
      prev.bold === nextFormats.bold &&
      prev.italic === nextFormats.italic &&
      prev.underline === nextFormats.underline &&
      prev.strike === nextFormats.strike &&
      prev.sup === nextFormats.sup &&
      prev.sub === nextFormats.sub &&
      prev.code === nextFormats.code &&
      prev.bulletList === nextFormats.bulletList &&
      prev.numberedList === nextFormats.numberedList &&
      prev.blockTag === nextFormats.blockTag &&
      prev.align === nextFormats.align &&
      prev.inLink === nextFormats.inLink
        ? prev
        : nextFormats
    );
  }, []);

  useEffect(() => {
    if (!focused) return;
    const onSelChange = () => refreshActiveFormats();
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, [focused, refreshActiveFormats]);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const exec = (cmd: string, val?: string) => {
    if (readOnly) return;
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      // ignore unsupported
    }
    document.execCommand(cmd, false, val);
    emitChange();
    refreshActiveFormats();
  };

  const applyBlockTag = (tag: 'p' | 'h3' | 'h4' | 'blockquote') => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand('formatBlock', false, `<${tag}>`);
    emitChange();
    refreshActiveFormats();
  };

  const toggleInlineCode = () => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return;
    el.focus();
    const range = sel.getRangeAt(0);
    // Unwrap if already inside <code>
    let cur: Node | null = range.commonAncestorContainer;
    while (cur && cur !== el) {
      if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === 'CODE') {
        const codeEl = cur as HTMLElement;
        const textNode = document.createTextNode(codeEl.textContent || '');
        codeEl.replaceWith(textNode);
        emitChange();
        refreshActiveFormats();
        return;
      }
      cur = cur.parentNode;
    }
    const selectedText = range.toString();
    if (!selectedText) return;
    document.execCommand('insertHTML', false, `<code>${escapeHtml(selectedText)}</code>`);
    emitChange();
    refreshActiveFormats();
  };

  const applyColor = (hex: string | null) => {
    restoreSelection();
    if (!hex) {
      document.execCommand('removeFormat', false);
    } else {
      try {
        document.execCommand('styleWithCSS', false, 'true');
      } catch {
        // ignore
      }
      document.execCommand('foreColor', false, hex);
    }
    setOpenMenu(null);
    emitChange();
    refreshActiveFormats();
  };

  const applyHighlight = (hex: string | null) => {
    restoreSelection();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      // ignore
    }
    document.execCommand('hiliteColor', false, hex || 'transparent');
    setOpenMenu(null);
    emitChange();
    refreshActiveFormats();
  };

  const openLinkPopover = () => {
    saveSelection();
    let existingHref = '';
    const sel = window.getSelection();
    let cur: Node | null = sel?.anchorNode ?? null;
    while (cur && cur !== editorRef.current) {
      if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === 'A') {
        existingHref = (cur as HTMLAnchorElement).getAttribute('href') || '';
        break;
      }
      cur = cur.parentNode;
    }
    setLinkUrl(existingHref);
    setOpenMenu((m) => (m === 'link' ? null : 'link'));
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    restoreSelection();
    if (!trimmed) {
      document.execCommand('unlink', false);
    } else {
      const normalized = /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const sel = window.getSelection();
      if (sel && sel.isCollapsed) {
        document.execCommand(
          'insertHTML',
          false,
          `<a href="${escapeHtml(normalized)}" target="_blank" rel="noopener noreferrer">${escapeHtml(normalized)}</a>`
        );
      } else {
        document.execCommand('createLink', false, normalized);
      }
    }
    setOpenMenu(null);
    setLinkUrl('');
    emitChange();
    refreshActiveFormats();
  };

  const handleClearFormatting = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) {
      document.execCommand('removeFormat', false);
      document.execCommand('unlink', false);
    } else {
      // Clear formatting across the entire box cleanly while preserving text lines
      const blocks = parseRichTextToBlocks(el.innerHTML);
      const plain = blocks
        .map((b) => b.runs.map((r) => r.text).join(''))
        .filter((line) => line.trim().length > 0)
        .join('\n');
      el.innerHTML = richTextToSafeHtml(plain);
    }
    emitChange();
    refreshActiveFormats();
  };

  // Smart Paste: preserves bold, italic, underline, colors, headings, links, and bullet/numbered lists
  // pasted directly from Microsoft Word, Google Docs, ChatGPT, Notion, websites, or Markdown!
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (readOnly) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    const rawHtml = e.clipboardData.getData('text/html');
    const rawPlain = e.clipboardData.getData('text/plain');

    let safeHtml = '';
    let label = '';

    if (rawHtml && rawHtml.trim()) {
      safeHtml = cleanPastedHtmlInBrowser(rawHtml);
      if (/<(strong|em|u|s|ul|ol|h3|h4|blockquote|a|span\s+style)/i.test(safeHtml)) {
        label = 'Formatted paste applied';
      }
    }

    // If HTML was absent or collapsed to plain text while plain text has Markdown formatting (**bold**, - list, 1. list)
    if (
      (!safeHtml || !/<(strong|em|u|s|ul|ol|h3|h4|blockquote|a|span\s+style)/i.test(safeHtml)) &&
      rawPlain &&
      rawPlain.trim()
    ) {
      const hasMarkdown =
        /(\*\*[^*]+\*\*|^\s*[-•*]\s+|^\s*\d+[.)]\s+|^\s*#{1,4}\s+|^\s*>\s+)/m.test(rawPlain);
      if (hasMarkdown) {
        safeHtml = smartPlainTextToHtml(rawPlain);
        label = 'Markdown formatting applied';
      } else if (!safeHtml) {
        safeHtml = richTextToSafeHtml(rawPlain);
      }
    }

    if (safeHtml) {
      document.execCommand('insertHTML', false, safeHtml);
    } else if (rawPlain) {
      document.execCommand('insertText', false, rawPlain);
    }

    emitChange();
    refreshActiveFormats();

    if (label) {
      setPasteBadge(label);
      if (pasteBadgeTimerRef.current) window.clearTimeout(pasteBadgeTimerRef.current);
      pasteBadgeTimerRef.current = window.setTimeout(() => setPasteBadge(null), 2200);
    }
  };

  // Live typing shortcuts: Tab/Shift+Tab for nested lists, `- ` / `1. ` / `> ` auto-lists, Cmd+Shift+X strike
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const mod = e.metaKey || e.ctrlKey;

    if (mod && e.shiftKey && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      exec('strikeThrough');
      return;
    }

    if (mod && e.key.toLowerCase() === 'k') {
      // Only hijack Cmd+K inside editor if text is selected to insert a link; otherwise let App switch reports
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        e.preventDefault();
        e.stopPropagation();
        openLinkPopover();
      }
      return;
    }

    if (e.key === 'Tab') {
      const sel = window.getSelection();
      let inList = false;
      let cur: Node | null = sel?.anchorNode ?? null;
      while (cur && cur !== editorRef.current) {
        if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === 'LI') {
          inList = true;
          break;
        }
        cur = cur.parentNode;
      }
      if (inList) {
        e.preventDefault();
        exec(e.shiftKey ? 'outdent' : 'indent');
      }
      return;
    }

    // Auto-convert `- `, `* `, `1. `, `> ` typed at the start of a line into real lists / quotes!
    if (e.key === ' ') {
      const sel = window.getSelection();
      if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return;
      const anchor = sel.anchorNode;
      if (!anchor || anchor.nodeType !== Node.TEXT_NODE) return;
      const before = (anchor.nodeValue || '').slice(0, sel.anchorOffset);

      if (before === '-' || before === '*' || before === '•') {
        e.preventDefault();
        const range = sel.getRangeAt(0);
        range.setStart(anchor, 0);
        range.deleteContents();
        exec('insertUnorderedList');
      } else if (before === '1.' || before === '1)') {
        e.preventDefault();
        const range = sel.getRangeAt(0);
        range.setStart(anchor, 0);
        range.deleteContents();
        exec('insertOrderedList');
      } else if (before === '>') {
        e.preventDefault();
        const range = sel.getRangeAt(0);
        range.setStart(anchor, 0);
        range.deleteContents();
        applyBlockTag('blockquote');
      }
    }
  };

  const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();

  return (
    <div className={`rte-shell${focused ? ' focused' : ''}${expanded ? ' expanded' : ''}${readOnly ? ' rte-readonly' : ''} ${className}`}>
      {/* TOP FORMATTING TOOLBAR */}
      {!readOnly && (
      <div className="rte-toolbar" role="toolbar" aria-label="Text formatting toolbar">
        {/* Block Style Dropdown */}
        <select
          className="rte-block-select"
          value={formats.blockTag}
          title="Paragraph / Heading style"
          onChange={(e) => applyBlockTag(e.target.value as ActiveFormats['blockTag'])}
        >
          <option value="p">Normal</option>
          <option value="h3">Heading</option>
          <option value="h4">Subheading</option>
          <option value="blockquote">Quote</option>
        </select>

        <span className="rte-sep" />

        {/* Inline Styles */}
        <button
          type="button"
          className={`rte-btn${formats.bold ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('bold')}
          title="Bold (⌘/Ctrl + B)"
        >
          <Bold size={13.5} />
        </button>
        <button
          type="button"
          className={`rte-btn${formats.italic ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('italic')}
          title="Italic (⌘/Ctrl + I)"
        >
          <Italic size={13.5} />
        </button>
        <button
          type="button"
          className={`rte-btn${formats.underline ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('underline')}
          title="Underline (⌘/Ctrl + U)"
        >
          <Underline size={13.5} />
        </button>
        <button
          type="button"
          className={`rte-btn${formats.strike ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('strikeThrough')}
          title="Strikethrough (⌘/Ctrl + Shift + X)"
        >
          <Strikethrough size={13.5} />
        </button>
        {!compact && (
          <>
            <button
              type="button"
              className={`rte-btn${formats.sup ? ' active' : ''}`}
              onMouseDown={keepFocus}
              onClick={() => exec('superscript')}
              title="Superscript"
            >
              <Superscript size={13.5} />
            </button>
            <button
              type="button"
              className={`rte-btn${formats.sub ? ' active' : ''}`}
              onMouseDown={keepFocus}
              onClick={() => exec('subscript')}
              title="Subscript"
            >
              <Subscript size={13.5} />
            </button>
            <button
              type="button"
              className={`rte-btn${formats.code ? ' active' : ''}`}
              onMouseDown={keepFocus}
              onClick={toggleInlineCode}
              title="Inline Code / Monospace"
            >
              <Code size={13.5} />
            </button>
          </>
        )}

        <span className="rte-sep" />

        {/* Text Color & Highlight Swatch Triggers */}
        <button
          type="button"
          className={`rte-btn${openMenu === 'color' ? ' active' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => setOpenMenu((m) => (m === 'color' ? null : 'color'))}
          title="Text Color"
        >
          <Palette size={13.5} />
        </button>

        <button
          type="button"
          className={`rte-btn${openMenu === 'highlight' ? ' active' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => setOpenMenu((m) => (m === 'highlight' ? null : 'highlight'))}
          title="Highlight Color"
        >
          <Highlighter size={13.5} />
        </button>

        <span className="rte-sep" />

        {/* Lists & Nesting */}
        <button
          type="button"
          className={`rte-btn${formats.bulletList ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('insertUnorderedList')}
          title="Bullet List (or type '- ')"
        >
          <List size={14} />
        </button>
        <button
          type="button"
          className={`rte-btn${formats.numberedList ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('insertOrderedList')}
          title="Numbered List (or type '1. ')"
        >
          <ListOrdered size={14} />
        </button>
        <button
          type="button"
          className="rte-btn"
          onMouseDown={keepFocus}
          onClick={() => exec('outdent')}
          title="Decrease Indent (Shift + Tab in list)"
        >
          <IndentDecrease size={13.5} />
        </button>
        <button
          type="button"
          className="rte-btn"
          onMouseDown={keepFocus}
          onClick={() => exec('indent')}
          title="Increase Indent (Tab in list)"
        >
          <IndentIncrease size={13.5} />
        </button>

        <span className="rte-sep" />

        {/* Alignment */}
        <button
          type="button"
          className={`rte-btn${formats.align === 'left' ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('justifyLeft')}
          title="Align Left"
        >
          <AlignLeft size={13.5} />
        </button>
        <button
          type="button"
          className={`rte-btn${formats.align === 'center' ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('justifyCenter')}
          title="Align Center"
        >
          <AlignCenter size={13.5} />
        </button>
        <button
          type="button"
          className={`rte-btn${formats.align === 'right' ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => exec('justifyRight')}
          title="Align Right"
        >
          <AlignRight size={13.5} />
        </button>
        {!compact && (
          <button
            type="button"
            className={`rte-btn${formats.align === 'justify' ? ' active' : ''}`}
            onMouseDown={keepFocus}
            onClick={() => exec('justifyFull')}
            title="Justify"
          >
            <AlignJustify size={13.5} />
          </button>
        )}

        <span className="rte-sep" />

        {/* Blockquote, Link, Divider */}
        <button
          type="button"
          className={`rte-btn${formats.blockTag === 'blockquote' ? ' active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => applyBlockTag(formats.blockTag === 'blockquote' ? 'p' : 'blockquote')}
          title="Blockquote / Callout (or type '> ')"
        >
          <Quote size={13.5} />
        </button>

        <button
          type="button"
          className={`rte-btn${formats.inLink || openMenu === 'link' ? ' active' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={openLinkPopover}
          title="Insert / Edit Hyperlink"
        >
          <Link2 size={13.5} />
        </button>

        {!compact && (
          <button
            type="button"
            className="rte-btn"
            onMouseDown={keepFocus}
            onClick={() => exec('insertHorizontalRule')}
            title="Insert Horizontal Divider"
          >
            <Minus size={13.5} />
          </button>
        )}

        <span className="rte-sep" />

        {/* Undo, Redo, Clear Formatting, Expand */}
        <button
          type="button"
          className="rte-btn"
          onMouseDown={keepFocus}
          onClick={() => exec('undo')}
          title="Undo (⌘/Ctrl + Z)"
        >
          <Undo2 size={13.5} />
        </button>
        <button
          type="button"
          className="rte-btn"
          onMouseDown={keepFocus}
          onClick={() => exec('redo')}
          title="Redo (⌘/Ctrl + Shift + Z)"
        >
          <Redo2 size={13.5} />
        </button>
        <button
          type="button"
          className="rte-btn"
          onMouseDown={keepFocus}
          onClick={handleClearFormatting}
          title="Clear Formatting"
        >
          <RemoveFormatting size={13.5} />
        </button>
        <button
          type="button"
          className={`rte-btn${expanded ? ' active' : ''}`}
          style={{ marginLeft: 'auto' }}
          onMouseDown={keepFocus}
          onClick={() => setExpanded((x) => !x)}
          title={expanded ? 'Collapse box height' : 'Expand box height'}
        >
          {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>
      </div>
      )}

      {/* INLINE SUB-BAR FOR COLOR / HIGHLIGHT / HYPERLINK (NEVER CLIPS ON MOBILE OR NARROW PANES!) */}
      {openMenu === 'color' && (
        <div className="rte-inline-panel" onMouseDown={keepFocus} onPointerDown={keepFocus}>
          <span className="rte-popover-title" style={{ marginBottom: 0 }}>Text Color</span>
          <div className="rte-swatch-row">
            {TEXT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                className="rte-swatch"
                title={c.label}
                style={{
                  background: c.hex || 'var(--text-primary)',
                  borderStyle: c.hex ? 'solid' : 'dashed',
                }}
                onClick={() => applyColor(c.hex)}
              />
            ))}
          </div>
        </div>
      )}

      {openMenu === 'highlight' && (
        <div className="rte-inline-panel" onMouseDown={keepFocus} onPointerDown={keepFocus}>
          <span className="rte-popover-title" style={{ marginBottom: 0 }}>Highlight</span>
          <div className="rte-swatch-row">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                className="rte-swatch"
                title={c.label}
                style={{
                  background: c.hex || 'transparent',
                  borderStyle: c.hex ? 'solid' : 'dashed',
                }}
                onClick={() => applyHighlight(c.hex)}
              />
            ))}
          </div>
        </div>
      )}

      {openMenu === 'link' && (
        <div className="rte-inline-panel rte-inline-link">
          <input
            type="url"
            inputMode="url"
            className="input rte-link-input"
            placeholder="https://..."
            value={linkUrl}
            autoFocus
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              } else if (e.key === 'Escape') {
                setOpenMenu(null);
              }
            }}
          />
          <button type="button" className="btn btn-sm btn-primary" onClick={applyLink} title="Apply link">
            <Check size={14} /> Apply
          </button>
          {formats.inLink && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              title="Remove link"
              onClick={() => {
                restoreSelection();
                document.execCommand('unlink', false);
                setOpenMenu(null);
                emitChange();
              }}
            >
              <Unlink size={14} />
            </button>
          )}
        </div>
      )}

      {/* SMART PASTE FEEDBACK PILL */}
      {pasteBadge && (
        <div className="rte-paste-pill">
          <Sparkles size={11.5} />
          <span>{pasteBadge}</span>
        </div>
      )}

      {/* CONTENTEDITABLE SURFACE */}
      <div className="rte-body-wrap">
        {isEmpty && placeholder && <div className="rte-placeholder">{placeholder}</div>}
        <div
          ref={editorRef}
          className="rte-content"
          contentEditable={!readOnly}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-readonly={readOnly || undefined}
          style={{ minHeight: expanded ? Math.max(300, minHeight) : minHeight }}
          onFocus={() => {
            if (readOnly) return;
            setFocused(true);
            setOpenMenu(null);
            refreshActiveFormats();
          }}
          onBlur={() => {
            setFocused(false);
            if (!readOnly) emitChange();
          }}
          onInput={() => {
            if (readOnly) return;
            scheduleEmitChange();
            refreshActiveFormats();
          }}
          onKeyUp={refreshActiveFormats}
          onMouseUp={refreshActiveFormats}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />
      </div>
    </div>
  );
};

/**
 * Safely renders stored rich HTML (or legacy plain text) inside Live Preview and Print/PDF sheets.
 * Passes through our strict AST sanitizer so arbitrary HTML/scripts can never execute.
 */
export const RichTextView: React.FC<{
  value: string;
  className?: string;
  style?: React.CSSProperties;
  emptyFallback?: string;
}> = ({ value, className = '', style, emptyFallback = '' }) => {
  const safeHtml = richTextToSafeHtml(value);
  if (!safeHtml) {
    return (
      <div className={`rich-doc-view ${className}`} style={style}>
        {emptyFallback}
      </div>
    );
  }
  return (
    <div
      className={`rich-doc-view ${className}`}
      style={style}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
};

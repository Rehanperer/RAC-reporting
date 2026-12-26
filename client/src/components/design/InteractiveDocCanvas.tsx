import React, { useEffect, useRef, useState } from 'react';
import { Copy, Trash2, Plus, X, Layers, Scissors } from 'lucide-react';
import {
  DEFAULT_SECTION_PAGE_BREAKS,
  computeReportTotals,
  type CollaboratorPresence,
  type DesignAddedImage,
  type DesignAddedTextBox,
  type DesignConfig,
  type DesignPageKey,
  type LocalCursorPayload,
  type PageBreakKey,
  type ReportData,
  type TemplateMetadata,
} from '../../../../shared/types';
import type { SectionId } from '../form/FormSections';
import type { DesignSelection } from './selectionTypes';
import { LiveCursorsOverlay } from '../collab/LiveCursorsOverlay';
import {
  canonicalizeRichValue,
  hasRichContent,
  richTextToPlainText,
  richTextToSafeHtml,
} from '../../../../shared/richText';

interface InteractiveDocCanvasProps {
  report: ReportData;
  metadata: TemplateMetadata | null;
  activeSection: SectionId;
  selection: DesignSelection;
  zoom: number;
  autoFit?: boolean;
  snapEnabled: boolean;
  designLocked?: boolean;
  collaborators?: CollaboratorPresence[];
  showCursors?: boolean;
  onLocalCursorEvent?: (cursor: LocalCursorPayload | null, immediate?: boolean) => void;
  onSelect: (sel: DesignSelection) => void;
  onActivePageChange: (page: Exclude<DesignPageKey, 'header'>) => void;
  onUpdateReport: (updater: (prev: ReportData) => ReportData) => void;
  onUpdateDesign: (next: DesignConfig) => void;
  onComputedFitZoom?: (z: number) => void;
}

const PX_PER_IN = 96;
const PAGE_W_PX = 816; // 8.5in
const SNAP_IN = 0.125;

function snap(v: number, enabled: boolean): number {
  if (!enabled) return Math.round(v * 100) / 100;
  return Math.round(v / SNAP_IN) * SNAP_IN;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

/** Seamless Word-like rich inline contentEditable box on the white page */
const InlineDocTextarea: React.FC<{
  value: string;
  placeholder?: string;
  onChange: (val: string) => void;
  style?: React.CSSProperties;
  minHeight?: number;
}> = ({ value, placeholder, onChange, style, minHeight = 72 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>(value);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (value !== lastEmittedRef.current) {
      el.innerHTML = richTextToSafeHtml(value);
      lastEmittedRef.current = value;
    }
  }, [value]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = richTextToSafeHtml(value);
    lastEmittedRef.current = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncUp = () => {
    const el = ref.current;
    if (!el) return;
    const canonical = canonicalizeRichValue(el.innerHTML);
    if (canonical !== lastEmittedRef.current) {
      lastEmittedRef.current = canonical;
      onChange(canonical);
    }
  };

  return (
    <div
      ref={ref}
      className="doc-inline-textarea rich-doc-view"
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder || ''}
      onClick={(e) => e.stopPropagation()}
      onInput={syncUp}
      onBlur={syncUp}
      style={{ minHeight, whiteSpace: 'normal', ...style }}
    />
  );
};

/** Seamless single-line inline editable input on the white page */
const InlineDocInput: React.FC<{
  value: string;
  placeholder?: string;
  onChange: (val: string) => void;
  onFocus?: () => void;
  style?: React.CSSProperties;
}> = ({ value, placeholder, onChange, onFocus, style }) => (
  <input
    type="text"
    className="doc-inline-input"
    value={value}
    placeholder={placeholder}
    onClick={(e) => e.stopPropagation()}
    onFocus={onFocus}
    onChange={(e) => onChange(e.target.value)}
    style={style}
  />
);

export const InteractiveDocCanvas: React.FC<InteractiveDocCanvasProps> = ({
  report,
  metadata,
  activeSection,
  selection,
  zoom,
  autoFit,
  snapEnabled,
  designLocked = false,
  collaborators = [],
  showCursors = true,
  onLocalCursorEvent,
  onSelect,
  onActivePageChange,
  onUpdateReport,
  onUpdateDesign,
  onComputedFitZoom,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [editingTextBoxId, setEditingTextBoxId] = useState<string | null>(null);
  const [snapGuide, setSnapGuide] = useState<{ page: string; vCenter?: boolean; hCenter?: boolean } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !autoFit || !onComputedFitZoom) return;
    const compute = () => {
      const avail = el.clientWidth - 44;
      if (avail <= 100) return;
      const fit = Math.max(0.4, Math.min(0.95, Math.round((avail / PAGE_W_PX) * 100) / 100));
      onComputedFitZoom(fit);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [autoFit, onComputedFitZoom]);

  const design = report.design;
  const totals = computeReportTotals(report);
  const stripHints = design.removeTemplateInstructions !== false;
  const pageBreaks: Record<PageBreakKey, boolean> = {
    ...DEFAULT_SECTION_PAGE_BREAKS,
    ...(design.sectionPageBreaks ?? {}),
  };

  const togglePageBreak = (key: PageBreakKey) => {
    patchDesign({
      sectionPageBreaks: {
        ...pageBreaks,
        [key]: !pageBreaks[key],
      },
    });
  };

  const marginTopIn = design.enabled ? design.marginTopIn : 1;
  const marginBottomIn = design.enabled ? design.marginBottomIn : 1;
  const marginLeftIn = design.enabled ? design.marginLeftIn : 1;
  const marginRightIn = design.enabled ? design.marginRightIn : 1;
  const contentWIn = Math.max(3.5, 8.5 - (marginLeftIn + marginRightIn));
  const contentHIn = Math.max(4.0, 11.0 - (marginTopIn + marginBottomIn));

  const headingColor = design.enabled ? design.headingColor : '#7030A0';
  const tableHeaderColor = design.enabled ? design.tableHeaderColor : '#7030A0';
  const bannerColor = design.enabled ? design.headerBannerColor : '#1B365D';
  const bannerTitle = design.enabled ? design.headerBannerTitle : 'PROJECT REPORT';
  const bodyFont = design.enabled && design.bodyFont ? design.bodyFont : 'Montserrat';
  const headingFont = design.enabled && design.headingFont ? design.headingFont : bodyFont;
  const headingSizePx = Math.round(((design.enabled && design.headingSizePt) || 16) * 1.25);
  const headingAlign = (design.enabled && design.headingAlign) || 'left';

  const coverLogoSrc =
    (design.enabled && design.coverLogo.replacementDataUrl) || metadata?.media.coverLogoDataUrl || '';
  const headerLogoSrc =
    (design.enabled && design.headerLogo.replacementDataUrl) || metadata?.media.headerLogoDataUrl || '';
  const headerStarsSrc =
    (design.enabled && design.headerStars.replacementDataUrl) || metadata?.media.headerStarsDataUrl || '';

  const patchDesign = (partial: Partial<DesignConfig>) => {
    if (designLocked) return;
    onUpdateDesign({ ...design, ...partial, enabled: true });
  };

  // Scroll to active section when clicked in left sidebar
  useEffect(() => {
    if (!scrollRef.current) return;
    const target = scrollRef.current.querySelector(`[data-design-page="${activeSection}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeSection]);

  // Keyboard nudge & delete for selected canvas object (when not typing in input/textarea)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (!selection) return;

      if (e.key === 'Escape') {
        onSelect(null);
        setEditingTextBoxId(null);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (selection.kind === 'textBox') {
          patchDesign({ addedTextBoxes: design.addedTextBoxes.filter((b) => b.id !== selection.id) });
          onSelect(null);
        } else if (selection.kind === 'image') {
          patchDesign({ addedImages: design.addedImages.filter((im) => im.id !== selection.id) });
          onSelect(null);
        } else if (selection.kind === 'customBlock') {
          patchDesign({ customBlocks: (design.customBlocks ?? []).filter((b) => b.id !== selection.id) });
          onSelect(null);
        } else if (selection.kind === 'graphic') {
          patchDesign({ [selection.key]: { ...design[selection.key], visible: false } } as Partial<DesignConfig>);
          onSelect(null);
        }
        return;
      }

      const step = e.shiftKey ? 0.25 : 0.05;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;

      e.preventDefault();
      if (selection.kind === 'textBox') {
        patchDesign({
          addedTextBoxes: design.addedTextBoxes.map((b) =>
            b.id === selection.id
              ? {
                  ...b,
                  xIn: Math.max(0, Math.min(contentWIn - b.widthIn, Math.round((b.xIn + dx) * 100) / 100)),
                  yIn: Math.max(0, Math.min(contentHIn - b.heightIn, Math.round((b.yIn + dy) * 100) / 100)),
                }
              : b
          ),
        });
      } else if (selection.kind === 'image') {
        patchDesign({
          addedImages: design.addedImages.map((im) =>
            im.id === selection.id
              ? {
                  ...im,
                  xIn: Math.max(0, Math.min(contentWIn - im.widthIn, Math.round((im.xIn + dx) * 100) / 100)),
                  yIn: Math.max(0, Math.min(contentHIn - im.heightIn, Math.round((im.yIn + dy) * 100) / 100)),
                }
              : im
          ),
        });
      } else if (selection.kind === 'graphic') {
        const g = design[selection.key];
        patchDesign({
          [selection.key]: {
            ...g,
            offsetXIn: Math.round((g.offsetXIn + dx) * 100) / 100,
            offsetYIn: Math.round((g.offsetYIn + dy) * 100) / 100,
          },
        } as Partial<DesignConfig>);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selection, design, contentWIn, contentHIn]);

  // Drag / Resize handlers for Template Graphics (Pointer Events: mouse + touch)
  const startGraphicTransform = (
    e: React.PointerEvent,
    key: 'coverLogo' | 'headerLogo' | 'headerStars',
    mode: 'move' | 'scale'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect({ kind: 'graphic', key });
    const g = design[key];
    const startX = e.clientX;
    const startY = e.clientY;

    const onMove = (ev: PointerEvent) => {
      const dxPx = (ev.clientX - startX) / zoom;
      const dyPx = (ev.clientY - startY) / zoom;
      if (mode === 'move') {
        const nextX = snap(g.offsetXIn + dxPx / PX_PER_IN, snapEnabled);
        const nextY = snap(g.offsetYIn + dyPx / PX_PER_IN, snapEnabled);
        patchDesign({
          [key]: { ...g, offsetXIn: Math.max(-3, Math.min(3, nextX)), offsetYIn: Math.max(-2, Math.min(4, nextY)) },
        } as Partial<DesignConfig>);
      } else {
        const deltaScale = dxPx / 220;
        const nextScale = Math.round(Math.max(0.25, Math.min(2.2, g.scale + deltaScale)) * 100) / 100;
        patchDesign({
          [key]: { ...g, scale: nextScale },
        } as Partial<DesignConfig>);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag / Resize handlers for Added Floating Text Boxes & Images (Pointer Events: mouse + touch)
  const startFloatingTransform = (
    e: React.PointerEvent,
    kind: 'textBox' | 'image',
    item: DesignAddedTextBox | DesignAddedImage,
    mode: 'move' | 'resize'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect({ kind, id: item.id });
    const startX = e.clientX;
    const startY = e.clientY;
    const aspect = item.widthIn / Math.max(0.2, item.heightIn);

    const onMove = (ev: PointerEvent) => {
      const dxIn = (ev.clientX - startX) / (PX_PER_IN * zoom);
      const dyIn = (ev.clientY - startY) / (PX_PER_IN * zoom);

      let xIn = item.xIn;
      let yIn = item.yIn;
      let widthIn = item.widthIn;
      let heightIn = item.heightIn;

      if (mode === 'move') {
        xIn = snap(Math.max(0, Math.min(contentWIn - widthIn, item.xIn + dxIn)), snapEnabled);
        yIn = snap(Math.max(0, Math.min(contentHIn - heightIn, item.yIn + dyIn)), snapEnabled);
        // Magnetic center snapping
        const centerX = contentWIn / 2 - widthIn / 2;
        let vCenter = false;
        if (snapEnabled && Math.abs(xIn - centerX) < 0.14) {
          xIn = Math.round(centerX * 100) / 100;
          vCenter = true;
        }
        setSnapGuide({ page: item.page, vCenter });
      } else {
        widthIn = snap(Math.max(0.5, Math.min(contentWIn - xIn, item.widthIn + dxIn)), snapEnabled);
        const lock = kind === 'image' && (item as DesignAddedImage).lockAspectRatio !== false;
        heightIn = lock
          ? Math.round((widthIn / aspect) * 100) / 100
          : snap(Math.max(0.3, Math.min(contentHIn - yIn, item.heightIn + dyIn)), snapEnabled);
      }

      if (kind === 'textBox') {
        patchDesign({
          addedTextBoxes: design.addedTextBoxes.map((b) =>
            b.id === item.id ? { ...b, xIn, yIn, widthIn, heightIn } : b
          ),
        });
      } else {
        patchDesign({
          addedImages: design.addedImages.map((im) =>
            im.id === item.id ? { ...im, xIn, yIn, widthIn, heightIn } : im
          ),
        });
      }
    };

    const onUp = () => {
      setSnapGuide(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const renderFloatingOverlay = (pageKey: Exclude<DesignPageKey, 'header'>) => {
    const boxes = design.addedTextBoxes.filter((b) => b.page === pageKey);
    const imgs = design.addedImages.filter((im) => im.page === pageKey);

    return (
      <div
        className="doc-floating-layer"
        style={{
          top: marginTopIn * PX_PER_IN,
          left: marginLeftIn * PX_PER_IN,
          width: contentWIn * PX_PER_IN,
          height: contentHIn * PX_PER_IN,
        }}
      >
        {/* Center alignment guide line */}
        {snapGuide?.page === pageKey && snapGuide.vCenter && (
          <div className="snap-guide-v" style={{ left: '50%' }} />
        )}

        {boxes.map((tb) => {
          const isSel = selection?.kind === 'textBox' && selection.id === tb.id;
          const isEditing = editingTextBoxId === tb.id;
          return (
            <div
              key={tb.id}
              className={`floating-item ${isSel ? 'selected' : ''}`}
              onPointerDown={(e) => {
                if (!isEditing) startFloatingTransform(e, 'textBox', tb, 'move');
                else e.stopPropagation();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: 'textBox', id: tb.id });
                setEditingTextBoxId(tb.id);
              }}
              style={{
                left: tb.xIn * PX_PER_IN,
                top: tb.yIn * PX_PER_IN,
                width: tb.widthIn * PX_PER_IN,
                height: tb.heightIn * PX_PER_IN,
                zIndex: tb.zOrder === 'back' ? 1 : 15,
                touchAction: isEditing ? 'auto' : 'none',
                background: tb.fillColorHex && tb.fillColorHex !== 'transparent' ? tb.fillColorHex : 'transparent',
                border:
                  (tb.borderWidthPt ?? 0.75) > 0 && tb.borderColorHex !== 'transparent'
                    ? `${tb.borderWidthPt ?? 0.75}pt solid ${tb.borderColorHex}`
                    : isSel
                      ? '1px dashed #2b83f6'
                      : '1px dashed transparent',
                padding: '4px 7px',
              }}
            >
              {isSel && (
                <div className="floating-mini-bar" onPointerDown={(e) => e.stopPropagation()}>
                  <span>{tb.xIn.toFixed(2)}", {tb.yIn.toFixed(2)}"</span>
                  <button
                    type="button"
                    title={isEditing ? 'Done editing' : 'Edit text'}
                    onClick={() => setEditingTextBoxId(isEditing ? null : tb.id)}
                  >
                    {isEditing ? 'Done' : 'Edit'}
                  </button>
                  <button
                    type="button"
                    title="Duplicate"
                    onClick={() => {
                      const copy: DesignAddedTextBox = { ...tb, id: uid('tb'), xIn: Math.min(contentWIn - tb.widthIn, tb.xIn + 0.25), yIn: Math.min(contentHIn - tb.heightIn, tb.yIn + 0.25) };
                      patchDesign({ addedTextBoxes: [...design.addedTextBoxes, copy] });
                      onSelect({ kind: 'textBox', id: copy.id });
                    }}
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    onClick={() => {
                      patchDesign({ addedTextBoxes: design.addedTextBoxes.filter((x) => x.id !== tb.id) });
                      onSelect(null);
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              )}

              {isEditing ? (
                <textarea
                  autoFocus
                  value={tb.text}
                  onBlur={() => setEditingTextBoxId(null)}
                  onChange={(e) =>
                    patchDesign({
                      addedTextBoxes: design.addedTextBoxes.map((b) =>
                        b.id === tb.id ? { ...b, text: e.target.value } : b
                      ),
                    })
                  }
                  style={{
                    width: '100%',
                    height: '100%',
                    border: 'none',
                    outline: 'none',
                    resize: 'none',
                    background: 'transparent',
                    fontFamily: tb.fontFamily || bodyFont,
                    fontSize: `${tb.fontSizePt}pt`,
                    fontWeight: tb.bold ? 700 : 400,
                    fontStyle: tb.italic ? 'italic' : 'normal',
                    textDecoration: tb.underline ? 'underline' : 'none',
                    textAlign: tb.align || 'left',
                    color: tb.colorHex,
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    whiteSpace: 'pre-wrap',
                    overflow: 'hidden',
                    fontFamily: tb.fontFamily || bodyFont,
                    fontSize: `${tb.fontSizePt}pt`,
                    fontWeight: tb.bold ? 700 : 400,
                    fontStyle: tb.italic ? 'italic' : 'normal',
                    textDecoration: tb.underline ? 'underline' : 'none',
                    textAlign: tb.align || 'left',
                    color: tb.colorHex,
                  }}
                >
                  {tb.text}
                </div>
              )}

              {isSel && (
                <div
                  className="resize-handle br"
                  onPointerDown={(e) => startFloatingTransform(e, 'textBox', tb, 'resize')}
                />
              )}
            </div>
          );
        })}

        {imgs.map((img) => {
          const isSel = selection?.kind === 'image' && selection.id === img.id;
          return (
            <div
              key={img.id}
              className={`floating-item ${isSel ? 'selected' : ''}`}
              onPointerDown={(e) => startFloatingTransform(e, 'image', img, 'move')}
              style={{
                left: img.xIn * PX_PER_IN,
                top: img.yIn * PX_PER_IN,
                width: img.widthIn * PX_PER_IN,
                height: img.heightIn * PX_PER_IN,
                zIndex: img.zOrder === 'back' ? 1 : 14,
                touchAction: 'none',
              }}
            >
              {isSel && (
                <div className="floating-mini-bar" onPointerDown={(e) => e.stopPropagation()}>
                  <span>{img.widthIn.toFixed(2)}×{img.heightIn.toFixed(2)}"</span>
                  <button
                    type="button"
                    title="Toggle Front/Back"
                    onClick={() =>
                      patchDesign({
                        addedImages: design.addedImages.map((x) =>
                          x.id === img.id ? { ...x, zOrder: x.zOrder === 'back' ? 'front' : 'back' } : x
                        ),
                      })
                    }
                  >
                    <Layers size={11} />
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    onClick={() => {
                      patchDesign({ addedImages: design.addedImages.filter((x) => x.id !== img.id) });
                      onSelect(null);
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              )}
              <img
                src={img.dataUrl}
                alt={img.fileName}
                draggable={false}
                style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }}
              />
              {isSel && (
                <div
                  className="resize-handle br"
                  onPointerDown={(e) => startFloatingTransform(e, 'image', img, 'resize')}
                />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderCustomBlocks = (pageKey: Exclude<DesignPageKey, 'header'>) => {
    const blocks = (design.customBlocks ?? []).filter((b) => b.page === pageKey);
    if (blocks.length === 0) return null;
    return blocks.map((blk) => {
      const isSel = selection?.kind === 'customBlock' && selection.id === blk.id;
      return (
        <div
          key={blk.id}
          onClick={(e) => {
            e.stopPropagation();
            onSelect({ kind: 'customBlock', id: blk.id });
          }}
          style={{
            marginBottom: 10,
            padding: 4,
            borderRadius: 4,
            outline: isSel ? '2px solid #2b83f6' : '1px dashed transparent',
          }}
        >
          <InlineDocTextarea
            value={blk.text}
            minHeight={28}
            onChange={(val) =>
              patchDesign({
                customBlocks: (design.customBlocks ?? []).map((x) =>
                  x.id === blk.id ? { ...x, text: val } : x
                ),
              })
            }
            style={{
              fontFamily: blk.fontFamily || bodyFont,
              fontSize: `${blk.fontSizePt}pt`,
              fontWeight: blk.bold ? 700 : 400,
              fontStyle: blk.italic ? 'italic' : 'normal',
              textDecoration: blk.underline ? 'underline' : 'none',
              textAlign: blk.align || 'left',
              color: blk.colorHex,
              border: 'none',
              padding: '2px 4px',
            }}
          />
        </div>
      );
    });
  };

  const renderPageHeader = () => {
    const isBannerSel = selection?.kind === 'banner';
    const isLogoSel = selection?.kind === 'graphic' && selection.key === 'headerLogo';
    const isStarsSel = selection?.kind === 'graphic' && selection.key === 'headerStars';
    const headerAddedImages = design.addedImages.filter((im) => im.page === 'header');

    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 18,
          marginTop: -24,
          marginLeft: -24,
          marginRight: -12,
          position: 'relative',
        }}
      >
        <div
          onClick={(e) => {
            e.stopPropagation();
            onSelect({ kind: 'banner' });
          }}
          style={{
            background: bannerColor,
            color: '#ffffff',
            padding: '10px 28px 10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            minWidth: 420,
            outline: isBannerSel ? '2px solid #2b83f6' : undefined,
            outlineOffset: 2,
            cursor: 'pointer',
          }}
        >
          {(!design.enabled || design.headerStars.visible) && headerStarsSrc && (
            <div
              className={`graphic-wrap ${isStarsSel ? 'selected' : ''}`}
              onPointerDown={(e) => startGraphicTransform(e, 'headerStars', 'move')}
              style={{
                touchAction: 'none',
                transform: design.enabled
                  ? `translate(${design.headerStars.offsetXIn * PX_PER_IN}px, ${design.headerStars.offsetYIn * PX_PER_IN}px)`
                  : undefined,
              }}
            >
              <img
                src={headerStarsSrc}
                alt="Stars"
                draggable={false}
                style={{ height: 30 * (design.enabled ? design.headerStars.scale : 1), display: 'block' }}
              />
              {isStarsSel && (
                <div className="resize-handle br" onPointerDown={(e) => startGraphicTransform(e, 'headerStars', 'scale')} />
              )}
            </div>
          )}

          <input
            type="text"
            value={bannerTitle}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'banner' });
            }}
            onChange={(e) => patchDesign({ headerBannerTitle: e.target.value })}
            style={{
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: 22,
              letterSpacing: '0.02em',
              width: 310,
              fontFamily: headingFont,
            }}
          />
        </div>

        {(!design.enabled || design.headerLogo.visible) && headerLogoSrc && (
          <div
            className={`graphic-wrap ${isLogoSel ? 'selected' : ''}`}
            onPointerDown={(e) => startGraphicTransform(e, 'headerLogo', 'move')}
            style={{
              touchAction: 'none',
              transform: design.enabled
                ? `translate(${design.headerLogo.offsetXIn * PX_PER_IN}px, ${design.headerLogo.offsetYIn * PX_PER_IN}px)`
                : undefined,
            }}
          >
            <img
              src={headerLogoSrc}
              alt="Header Logo"
              draggable={false}
              style={{
                height: 44 * (design.enabled ? design.headerLogo.scale : 1),
                objectFit: 'contain',
                display: 'block',
              }}
            />
            {isLogoSel && (
              <div className="resize-handle br" onPointerDown={(e) => startGraphicTransform(e, 'headerLogo', 'scale')} />
            )}
          </div>
        )}

        {headerAddedImages.map((im) => (
          <img
            key={im.id}
            src={im.dataUrl}
            alt={im.fileName}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'image', id: im.id });
            }}
            style={{
              position: 'absolute',
              left: im.xIn * PX_PER_IN,
              top: im.yIn * PX_PER_IN,
              width: im.widthIn * PX_PER_IN,
              height: im.heightIn * PX_PER_IN,
              outline: selection?.kind === 'image' && selection.id === im.id ? '2px solid #2b83f6' : undefined,
              cursor: 'pointer',
            }}
          />
        ))}
      </div>
    );
  };

  const renderEditableSectionHeading = (secKey: string, defaultLabel: string) => {
    const val = (design.enabled && design.headingOverrides[secKey]) || defaultLabel;
    const isSel = selection?.kind === 'heading' && selection.secKey === secKey;
    return (
      <input
        type="text"
        className="doc-inline-heading"
        value={val}
        onClick={(e) => {
          e.stopPropagation();
          onSelect({ kind: 'heading', secKey });
        }}
        onChange={(e) =>
          patchDesign({ headingOverrides: { ...design.headingOverrides, [secKey]: e.target.value } })
        }
        style={{
          color: headingColor,
          fontSize: headingSizePx,
          fontFamily: headingFont,
          textAlign: headingAlign,
          outline: isSel ? '2px solid #2b83f6' : undefined,
        }}
      />
    );
  };

  const pageStyle: React.CSSProperties = {
    paddingTop: `${marginTopIn * 72}px`,
    paddingBottom: `${marginBottomIn * 72}px`,
    paddingLeft: `${marginLeftIn * 72}px`,
    paddingRight: `${marginRightIn * 72}px`,
    fontFamily: `'${bodyFont}', 'Noto Sans Sinhala', 'Noto Sans Tamil', sans-serif`,
  };

  const borderStyle: React.CSSProperties = {
    borderColor: design.enabled ? design.pageBorderColor || '#222222' : '#222222',
    display: design.enabled && design.pageBorderVisible === false ? 'none' : 'block',
  };

  const tblStyle: React.CSSProperties = {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: 12,
    marginBottom: 14,
  };

  const thStyle: React.CSSProperties = {
    background: tableHeaderColor,
    color: '#ffffff',
    padding: '6px 8px',
    border: '1px solid #333333',
    textAlign: 'left',
  };

  const tdStyle: React.CSSProperties = {
    padding: '4px 6px',
    border: '1px solid #888888',
    verticalAlign: 'top',
  };

  const isCoverLogoSel = selection?.kind === 'graphic' && selection.key === 'coverLogo';
  const isCoverTitleSel = selection?.kind === 'coverTitle';

  // Render content for each body section (sec01..summary) so they can either sit on separate pages or merge onto the SAME page!
  type BodySectionKey = Exclude<DesignPageKey, 'cover' | 'header'>;
  const bodyOrder: Array<{ key: BodySectionKey; breakKey?: PageBreakKey; label: string }> = [
    { key: 'sec01', label: 'Section 01: Initial' },
    { key: 'sec02', breakKey: 'sec02', label: 'Section 02: Description' },
    { key: 'sec03', breakKey: 'sec03', label: 'Section 03: Committee & Attendance' },
    { key: 'sec04', breakKey: 'sec04', label: 'Section 04: Finance' },
    { key: 'sec05', breakKey: 'sec05', label: 'Section 05: Planning' },
    { key: 'sec06', breakKey: 'sec06', label: 'Section 06: Stakeholders' },
    { key: 'sec07', breakKey: 'sec07', label: 'Section 07: Outcomes & Scope' },
    { key: 'sec08', breakKey: 'sec08', label: 'Section 08: Photographs' },
    { key: 'summary', breakKey: 'summary', label: 'Annual Report Summary' },
  ];

  // Group consecutive sections onto the same visual page card whenever their page break is OFF!
  const groupedPages: Array<{
    pageBreakKey?: PageBreakKey;
    sections: Array<{ key: BodySectionKey; breakKey?: PageBreakKey; label: string }>;
  }> = [];

  for (const sec of bodyOrder) {
    const startsNewPage = !sec.breakKey || pageBreaks[sec.breakKey];
    if (groupedPages.length === 0 || startsNewPage) {
      groupedPages.push({ pageBreakKey: sec.breakKey, sections: [sec] });
    } else {
      groupedPages[groupedPages.length - 1].sections.push(sec);
    }
  }

  const renderInlineSubBreakControl = (key: PageBreakKey, label: string) => {
    const isOn = pageBreaks[key];
    return (
      <button
        type="button"
        className={`doc-inline-break-pill ${isOn ? 'active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          togglePageBreak(key);
        }}
        title={isOn ? `Click so ${label} stays on the same page` : `Click to start ${label} on a fresh page in DOCX`}
      >
        <Scissors size={11} />
        {isOn ? `Page break before ${label} (click to remove)` : `+ Break page before ${label}`}
      </button>
    );
  };

  const renderSectionBody = (secKey: BodySectionKey): React.ReactNode => {
    if (secKey === 'sec01') {
      return (
        <>
          {renderEditableSectionHeading('sec01', 'Section 01: Initial')}
          {!stripHints && (
            <div style={{ color: '#dc2626', fontSize: 12, fontWeight: 700, marginBottom: 10 }}>* → Mandatory</div>
          )}
          <table style={tblStyle}>
            <tbody>
              <tr style={{ background: '#ffffff' }}>
                <td style={{ ...tdStyle, width: '36%', fontWeight: 700 }}>Project Name *</td>
                <td style={tdStyle}>
                  <InlineDocInput value={report.projectName} placeholder="Type project name..." onChange={(v) => onUpdateReport((p) => ({ ...p, projectName: v }))} />
                </td>
              </tr>
              <tr style={{ background: '#f3f4f6' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Project Type *</td>
                <td style={tdStyle}>
                  <InlineDocInput value={report.projectType} placeholder="Type project type..." onChange={(v) => onUpdateReport((p) => ({ ...p, projectType: v }))} />
                </td>
              </tr>
              <tr style={{ background: '#ffffff' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Clubs *</td>
                <td style={tdStyle}>
                  <InlineDocInput value={report.clubs} placeholder="Clubs..." onChange={(v) => onUpdateReport((p) => ({ ...p, clubs: v }))} />
                </td>
              </tr>
              <tr style={{ background: '#f3f4f6' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Project Date *</td>
                <td style={tdStyle}>
                  <InlineDocInput value={report.projectDate} placeholder="YYYY-MM-DD" onChange={(v) => onUpdateReport((p) => ({ ...p, projectDate: v }))} />
                </td>
              </tr>
              <tr style={{ background: '#ffffff' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Project Initiated Date *</td>
                <td style={tdStyle}>
                  <InlineDocInput value={report.projectInitiatedDate} placeholder="YYYY-MM-DD" onChange={(v) => onUpdateReport((p) => ({ ...p, projectInitiatedDate: v }))} />
                </td>
              </tr>
              <tr style={{ background: '#f3f4f6' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Venue *</td>
                <td style={tdStyle}>
                  <InlineDocInput value={report.venue} placeholder="Venue..." onChange={(v) => onUpdateReport((p) => ({ ...p, venue: v }))} />
                </td>
              </tr>
              <tr style={{ background: '#ffffff' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Avenue *</td>
                <td style={tdStyle}>
                  <select
                    className="doc-inline-select"
                    value={report.avenue}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateReport((p) => ({ ...p, avenue: e.target.value }))}
                  >
                    <option value="">Select Avenue...</option>
                    {(metadata?.avenues ?? []).map((a) => (
                      <option key={a.value} value={a.value}>{a.displayText}</option>
                    ))}
                  </select>
                </td>
              </tr>
              <tr style={{ background: '#f3f4f6' }}>
                <td style={{ ...tdStyle, fontWeight: 700 }}>Secondary Avenue</td>
                <td style={tdStyle}>
                  <select
                    className="doc-inline-select"
                    value={report.secondaryAvenue}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateReport((p) => ({ ...p, secondaryAvenue: e.target.value }))}
                  >
                    {(metadata?.secondaryAvenues ?? []).map((a) => (
                      <option key={a.value} value={a.value}>{a.displayText}</option>
                    ))}
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
          {renderCustomBlocks('sec01')}
        </>
      );
    }

    if (secKey === 'sec02') {
      return (
        <>
          {renderEditableSectionHeading('sec02', 'Section 02: Description')}
          {renderCustomBlocks('sec02')}
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Description *</div>
          <InlineDocTextarea
            value={report.projectDescription}
            placeholder="Click here to type the project description directly on the page..."
            minHeight={72}
            onChange={(v) => onUpdateReport((p) => ({ ...p, projectDescription: v }))}
          />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>1. Focus Area 1 *</div>
          <InlineDocTextarea value={report.focusArea1} placeholder="Focus area 1..." minHeight={48} onChange={(v) => onUpdateReport((p) => ({ ...p, focusArea1: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>2. Focus Area 2 (Optional)</div>
          <InlineDocTextarea value={report.focusArea2} placeholder="Focus area 2..." minHeight={40} onChange={(v) => onUpdateReport((p) => ({ ...p, focusArea2: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>3. Focus Area 3 (Optional)</div>
          <InlineDocTextarea value={report.focusArea3} placeholder="Focus area 3..." minHeight={40} onChange={(v) => onUpdateReport((p) => ({ ...p, focusArea3: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Overall Goals and Takeaways *</div>
          <InlineDocTextarea value={report.overallGoalsAndTakeaways} placeholder="Overall goals and takeaways..." minHeight={52} onChange={(v) => onUpdateReport((p) => ({ ...p, overallGoalsAndTakeaways: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Objective 1 *</div>
          <InlineDocTextarea value={report.objective1} placeholder="Ex – Enhance Fellowship among club members" minHeight={40} onChange={(v) => onUpdateReport((p) => ({ ...p, objective1: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>How Objective 1 was met *</div>
          <InlineDocTextarea value={report.howObjective1Met} placeholder="Ex – Conducting interactive ice-breaker sessions" minHeight={40} onChange={(v) => onUpdateReport((p) => ({ ...p, howObjective1Met: v }))} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, marginBottom: 4 }}>
            <strong>Sustainable Development Goals ({totals.sdgsMetCount} selected)</strong>
            {renderInlineSubBreakControl('sdgs', 'SDGs')}
          </div>
          <div style={{ fontSize: 12, marginBottom: 10, color: '#374151' }}>
            {totals.sdgsMetSummary || 'None selected (choose in Data Entry → 02 Description)'}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, marginBottom: 4 }}>
            <strong>Rotary Focus Areas</strong>
            {renderInlineSubBreakControl('rotary', 'Rotary Focus')}
          </div>
          <div style={{ fontSize: 12, marginBottom: 10, color: '#374151' }}>
            {report.rotaryFocusAreas.filter(Boolean).join(' • ') || 'None selected'}
          </div>

          <div style={{ fontWeight: 700, marginBottom: 4 }}>Other Goals (Optional)</div>
          <InlineDocTextarea value={report.otherGoals} minHeight={40} onChange={(v) => onUpdateReport((p) => ({ ...p, otherGoals: v }))} />
        </>
      );
    }

    if (secKey === 'sec03') {
      return (
        <>
          {renderEditableSectionHeading('sec03', 'Section 03: Committee & Attendance')}
          {renderCustomBlocks('sec03')}
          <table style={tblStyle}>
            <tbody>
              {[0, 1, 2].map((i) => (
                <tr key={i}>
                  <td style={{ ...tdStyle, width: '32%', fontWeight: 700 }}>Project Chair 0{i + 1}{i === 0 ? ' *' : ''}</td>
                  <td style={tdStyle}>
                    <InlineDocInput
                      value={report.chairs[i]}
                      placeholder={`Chair 0${i + 1}...`}
                      onChange={(v) =>
                        onUpdateReport((p) => {
                          const next: [string, string, string] = [...p.chairs] as [string, string, string];
                          next[i] = v;
                          return { ...p, chairs: next };
                        })
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Project Committee *</strong>
            <button
              type="button"
              className="doc-inline-add-btn"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateReport((p) => ({
                  ...p,
                  committee: [...p.committee, { id: uid('c'), name: '', role: '', volunteerHours: '' }],
                }));
              }}
            >
              <Plus size={11} /> Row
            </button>
          </div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Name</th>
                <th style={thStyle}>Job Role</th>
                <th style={{ ...thStyle, width: 110 }}>Hours</th>
                <th style={{ ...thStyle, width: 28 }} />
              </tr>
            </thead>
            <tbody>
              {report.committee.map((m, idx) => (
                <tr key={m.id}>
                  <td style={tdStyle}>
                    <InlineDocInput value={m.name} onChange={(v) => onUpdateReport((p) => ({ ...p, committee: p.committee.map((x, i) => (i === idx ? { ...x, name: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={m.role} onChange={(v) => onUpdateReport((p) => ({ ...p, committee: p.committee.map((x, i) => (i === idx ? { ...x, role: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={m.volunteerHours} style={{ textAlign: 'right' }} onChange={(v) => onUpdateReport((p) => ({ ...p, committee: p.committee.map((x, i) => (i === idx ? { ...x, volunteerHours: v } : x)) }))} />
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>
                    <button
                      type="button"
                      className="doc-inline-del-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateReport((p) => ({ ...p, committee: p.committee.length > 1 ? p.committee.filter((_, i) => i !== idx) : p.committee }));
                      }}
                    >
                      <X size={11} />
                    </button>
                  </td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                <td style={tdStyle}>Total Volunteer Hours</td>
                <td style={tdStyle} />
                <td style={{ ...tdStyle, textAlign: 'right' }}>{totals.totalVolunteerHours}</td>
                <td style={tdStyle} />
              </tr>
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Project Attendance * (Total: {totals.totalParticipants})</strong>
            {renderInlineSubBreakControl('attendance', 'Attendance')}
          </div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Rotaract Club / Group</th>
                <th style={{ ...thStyle, width: 130 }}>Attendance</th>
              </tr>
            </thead>
            <tbody>
              {report.rotaractAttendance.map((r, idx) => (
                <tr key={r.id}>
                  <td style={tdStyle}>
                    <InlineDocInput value={r.clubName} onChange={(v) => onUpdateReport((p) => ({ ...p, rotaractAttendance: p.rotaractAttendance.map((x, i) => (i === idx ? { ...x, clubName: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={r.count} style={{ textAlign: 'right' }} onChange={(v) => onUpdateReport((p) => ({ ...p, rotaractAttendance: p.rotaractAttendance.map((x, i) => (i === idx ? { ...x, count: v } : x)) }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    }

    if (secKey === 'sec04') {
      return (
        <>
          {renderEditableSectionHeading('sec04', 'Section 04: Finance')}
          {renderCustomBlocks('sec04')}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Incomes *</strong>
            <button
              type="button"
              className="doc-inline-add-btn"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateReport((p) => ({ ...p, incomes: [...p.incomes, { id: uid('inc'), what: '', date: '', amount: '' }] }));
              }}
            >
              <Plus size={11} /> Row
            </button>
          </div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>What?</th>
                <th style={{ ...thStyle, width: 120 }}>Received Date</th>
                <th style={{ ...thStyle, width: 120 }}>Amount ({report.currency})</th>
              </tr>
            </thead>
            <tbody>
              {report.incomes.map((inc, idx) => (
                <tr key={inc.id}>
                  <td style={tdStyle}>
                    <InlineDocInput value={inc.what} onChange={(v) => onUpdateReport((p) => ({ ...p, incomes: p.incomes.map((x, i) => (i === idx ? { ...x, what: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={inc.date} onChange={(v) => onUpdateReport((p) => ({ ...p, incomes: p.incomes.map((x, i) => (i === idx ? { ...x, date: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={inc.amount} style={{ textAlign: 'right' }} onChange={(v) => onUpdateReport((p) => ({ ...p, incomes: p.incomes.map((x, i) => (i === idx ? { ...x, amount: v } : x)) }))} />
                  </td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                <td style={tdStyle}>Total Income</td>
                <td style={tdStyle} />
                <td style={{ ...tdStyle, textAlign: 'right' }}>
                  {report.currency} {totals.totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Expenses *</strong>
            <button
              type="button"
              className="doc-inline-add-btn"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateReport((p) => ({ ...p, expenses: [...p.expenses, { id: uid('exp'), what: '', date: '', amount: '' }] }));
              }}
            >
              <Plus size={11} /> Row
            </button>
          </div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>What?</th>
                <th style={{ ...thStyle, width: 120 }}>Paid Date</th>
                <th style={{ ...thStyle, width: 120 }}>Amount ({report.currency})</th>
              </tr>
            </thead>
            <tbody>
              {report.expenses.map((exp, idx) => (
                <tr key={exp.id}>
                  <td style={tdStyle}>
                    <InlineDocInput value={exp.what} onChange={(v) => onUpdateReport((p) => ({ ...p, expenses: p.expenses.map((x, i) => (i === idx ? { ...x, what: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={exp.date} onChange={(v) => onUpdateReport((p) => ({ ...p, expenses: p.expenses.map((x, i) => (i === idx ? { ...x, date: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>
                    <InlineDocInput value={exp.amount} style={{ textAlign: 'right' }} onChange={(v) => onUpdateReport((p) => ({ ...p, expenses: p.expenses.map((x, i) => (i === idx ? { ...x, amount: v } : x)) }))} />
                  </td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                <td style={tdStyle}>Total Expenses</td>
                <td style={tdStyle} />
                <td style={{ ...tdStyle, textAlign: 'right' }}>
                  {report.currency} {totals.totalExpense.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
            </tbody>
          </table>
        </>
      );
    }

    if (secKey === 'sec05') {
      return (
        <>
          {renderEditableSectionHeading('sec05', 'Section 05: Planning')}
          {renderCustomBlocks('sec05')}
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Planning:</div>
          <InlineDocTextarea value={report.projectPlanning} placeholder="Detailed plan about how the project was executed..." minHeight={72} onChange={(v) => onUpdateReport((p) => ({ ...p, projectPlanning: v }))} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Public Relations Plan & Links:</strong>
            {renderInlineSubBreakControl('prPlan', 'PR Plan')}
          </div>
          <table style={tblStyle}>
            <thead>
              <tr>
                <th style={thStyle}>URL</th>
                <th style={{ ...thStyle, width: 135 }}>Phase</th>
                <th style={{ ...thStyle, width: 85 }}>Paid</th>
              </tr>
            </thead>
            <tbody>
              {report.prLinks.map((l, idx) => (
                <tr key={l.id}>
                  <td style={tdStyle}>
                    <InlineDocInput value={l.url} placeholder="https://..." onChange={(v) => onUpdateReport((p) => ({ ...p, prLinks: p.prLinks.map((x, i) => (i === idx ? { ...x, url: v } : x)) }))} />
                  </td>
                  <td style={tdStyle}>{l.phase || 'Choose an item.'}</td>
                  <td style={tdStyle}>{l.paid || 'Choose an item.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    }

    if (secKey === 'sec06') {
      return (
        <>
          {renderEditableSectionHeading('sec06', 'Section 06: Stakeholders')}
          {renderCustomBlocks('sec06')}
          <table style={{ ...tblStyle, width: '65%' }}>
            <thead><tr><th style={thStyle}>Beneficiaries</th></tr></thead>
            <tbody>
              {report.beneficiaries.map((b, idx) => (
                <tr key={idx}>
                  <td style={tdStyle}>
                    <InlineDocInput value={b} placeholder="Beneficiary..." onChange={(v) => onUpdateReport((p) => ({ ...p, beneficiaries: p.beneficiaries.map((x, i) => (i === idx ? v : x)) }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <table style={{ ...tblStyle, width: '65%' }}>
            <thead><tr><th style={thStyle}>Partners</th></tr></thead>
            <tbody>
              {report.partners.map((pt, idx) => (
                <tr key={idx}>
                  <td style={tdStyle}>
                    <InlineDocInput value={pt} placeholder="Partner..." onChange={(v) => onUpdateReport((p) => ({ ...p, partners: p.partners.map((x, i) => (i === idx ? v : x)) }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    }

    if (secKey === 'sec07') {
      return (
        <>
          {renderEditableSectionHeading('sec07', 'Section 07: Outcomes & Scope')}
          {renderCustomBlocks('sec07')}
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Outcomes: Short term</div>
          <InlineDocTextarea value={report.shortTermOutcomes} placeholder="Immediate results and feedback from the event..." minHeight={64} onChange={(v) => onUpdateReport((p) => ({ ...p, shortTermOutcomes: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Outcomes: Long term</div>
          <InlineDocTextarea value={report.longTermOutcomes} placeholder="Sustained community or club impact over time..." minHeight={64} onChange={(v) => onUpdateReport((p) => ({ ...p, longTermOutcomes: v }))} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Scope for Improvement</div>
          <InlineDocTextarea value={report.scopeForImprovement} placeholder="What could be improved for future editions..." minHeight={64} onChange={(v) => onUpdateReport((p) => ({ ...p, scopeForImprovement: v }))} />
        </>
      );
    }

    if (secKey === 'sec08') {
      return (
        <>
          {renderEditableSectionHeading('sec08', 'Section 08: Photographs')}
          {renderCustomBlocks('sec08')}
          {!stripHints && (
            <div style={{ fontSize: 12, marginBottom: 12 }}>
              Attach all photographs from event (pre/during/post) — {report.photos.length} photo(s)
            </div>
          )}
          {report.photos.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: report.photoPreset >= 4 ? '1fr 1fr' : '1fr', gap: 12 }}>
              {report.photos.slice(0, 6).map((ph) => (
                <div key={ph.id} style={{ textAlign: 'center' }}>
                  <img src={ph.dataUrl} alt={ph.caption || ph.fileName} style={{ maxWidth: '100%', maxHeight: 200, objectFit: 'contain' }} />
                  {ph.caption && <div style={{ fontSize: 11, fontStyle: 'italic', marginTop: 3 }}>{ph.caption}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      );
    }

    // Annual Report Summary
    return (
      <>
        <input
          type="text"
          className="doc-inline-heading"
          value={(design.enabled && design.headingOverrides['summary']) || 'ANNUAL REPORT SUMMARY'}
          onClick={(e) => {
            e.stopPropagation();
            onSelect({ kind: 'heading', secKey: 'summary' });
          }}
          onChange={(e) => patchDesign({ headingOverrides: { ...design.headingOverrides, summary: e.target.value } })}
          style={{ textAlign: 'center', color: '#111111', fontSize: 20, fontFamily: headingFont }}
        />
        {renderCustomBlocks('summary')}
        {!stripHints && report.annualSummary.keepInstructions && (
          <div style={{ marginBottom: 16, fontSize: 13 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>WHAT NEEDS TO BE INCLUDED:</div>
            <ul style={{ margin: '0 0 0 22px', padding: 0 }}>
              <li>The project chairs.</li>
              <li>The total number of participants.</li>
              <li>The total number of volunteer hours.</li>
              <li>The sustainable development goals met.</li>
              <li>Overall description of the project (small paragraph)</li>
            </ul>
          </div>
        )}
        <div style={{ fontSize: 13, lineHeight: 1.7 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <strong>Project Chairs:</strong>
            <InlineDocInput
              value={report.annualSummary.chairsOverride ?? (report.chairs.filter(Boolean).join(', ') || '')}
              placeholder="Chairs..."
              onChange={(v) => onUpdateReport((p) => ({ ...p, annualSummary: { ...p.annualSummary, chairsOverride: v } }))}
            />
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <strong>Total Participants:</strong>
            <InlineDocInput
              value={report.annualSummary.totalParticipantsOverride ?? String(totals.totalParticipants)}
              onChange={(v) => onUpdateReport((p) => ({ ...p, annualSummary: { ...p.annualSummary, totalParticipantsOverride: v } }))}
            />
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <strong>Total Volunteer Hours:</strong>
            <InlineDocInput
              value={report.annualSummary.totalVolunteerHoursOverride ?? String(totals.totalVolunteerHours)}
              onChange={(v) => onUpdateReport((p) => ({ ...p, annualSummary: { ...p.annualSummary, totalVolunteerHoursOverride: v } }))}
            />
          </div>
          <div style={{ marginTop: 10 }}>
            <strong>Overall Description:</strong>
            <InlineDocTextarea
              value={
                hasRichContent(report.annualSummary.shortDescription)
                  ? report.annualSummary.shortDescription
                  : richTextToPlainText(report.projectDescription).slice(0, 400)
              }
              placeholder="Overall description of the project (small paragraph)..."
              minHeight={68}
              onChange={(v) => onUpdateReport((p) => ({ ...p, annualSummary: { ...p.annualSummary, shortDescription: v } }))}
            />
          </div>
        </div>
      </>
    );
  };

  return (
    <div
      className="design-canvas-scroll"
      ref={scrollRef}
      onClick={() => {
        onSelect(null);
        setEditingTextBoxId(null);
      }}
    >
      {/* Centered stack with margin: auto so narrow viewports never clip the left edge */}
      <div style={{ margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
      {/* Subtle Word-style Top Ruler */}
      <div className="doc-ruler" style={{ width: PAGE_W_PX * zoom }}>
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className="doc-ruler-tick" style={{ left: `${(i / 8.5) * 100}%` }}>
            {i}"
          </span>
        ))}
      </div>

      <div
        style={{ zoom, position: 'relative' }}
        onPointerMove={(e) => {
          if (!onLocalCursorEvent) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width < 10 || rect.height < 10) return;
          onLocalCursorEvent({
            x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
            y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
            scope: 'design',
            moved: true,
          });
        }}
        onPointerDown={(e) => {
          if (!onLocalCursorEvent) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width < 10 || rect.height < 10) return;
          onLocalCursorEvent(
            {
              x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
              y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
              scope: 'design',
              clickTs: Date.now(),
              moved: true,
            },
            true
          );
        }}
        onPointerLeave={() => onLocalCursorEvent?.(null)}
      >
        <LiveCursorsOverlay
          collaborators={collaborators}
          scope="design"
          activeSection="design"
          enabled={showCursors}
          counterScale={1 / Math.max(0.55, zoom)}
        />
        {/* ==================== PAGE 1: COVER ==================== */}
        <div
          className="doc-page"
          data-design-page="cover"
          onMouseDown={() => onActivePageChange('cover')}
          style={{
            ...pageStyle,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 32,
            marginBottom: 14,
          }}
        >
          <div className="doc-page-border" style={borderStyle} />

          {(!design.enabled || design.coverLogo.visible) && coverLogoSrc && (
            <div
              className={`graphic-wrap ${isCoverLogoSel ? 'selected' : ''}`}
              onPointerDown={(e) => startGraphicTransform(e, 'coverLogo', 'move')}
              style={{
                touchAction: 'none',
                transform: design.enabled
                  ? `translate(${design.coverLogo.offsetXIn * PX_PER_IN}px, ${design.coverLogo.offsetYIn * PX_PER_IN}px)`
                  : undefined,
                zIndex: design.coverLogo.zOrder === 'back' ? 1 : 10,
              }}
            >
              <img
                src={coverLogoSrc}
                alt="Cover Logo"
                draggable={false}
                style={{ maxWidth: 380 * (design.enabled ? design.coverLogo.scale : 1), display: 'block' }}
              />
              {isCoverLogoSel && (
                <div className="resize-handle br" onPointerDown={(e) => startGraphicTransform(e, 'coverLogo', 'scale')} />
              )}
            </div>
          )}

          <input
            type="text"
            className="doc-inline-input"
            value={design.enabled && design.coverTitleText !== undefined ? design.coverTitleText : 'Project Report'}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'coverTitle' });
            }}
            onChange={(e) => patchDesign({ coverTitleText: e.target.value })}
            style={{
              fontSize: Math.round(((design.enabled && design.coverTitleSizePt) || 72) * 0.78),
              fontWeight: 500,
              textAlign: 'center',
              color: (design.enabled && design.coverTitleColor) || '#000000',
              fontFamily: (design.enabled && design.coverTitleFont) || bodyFont,
              width: '90%',
              outline: isCoverTitleSel ? '2px solid #2b83f6' : undefined,
            }}
          />

          {(!design.enabled || design.coverDividerVisible !== false) && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: 'coverDivider' });
              }}
              style={{
                width: '82%',
                height: 2,
                background: (design.enabled && design.coverDividerColor) || '#5B9BD5',
                cursor: 'pointer',
              }}
            />
          )}

          <InlineDocInput
            value={report.projectName}
            placeholder="“PROJECT NAME”"
            onChange={(val) => onUpdateReport((prev) => ({ ...prev, projectName: val }))}
            style={{ fontSize: 38, fontWeight: 500, textAlign: 'center', width: '88%' }}
          />

          {renderCustomBlocks('cover')}
          {renderFloatingOverlay('cover')}
        </div>

        {/* ==================== DYNAMICALLY GROUPED BODY PAGES (WITH CLICK-TO-SPLIT / CLICK-TO-MERGE!) ==================== */}
        {groupedPages.map((pageGroup, pIdx) => {
          const primarySec = pageGroup.sections[0];
          return (
            <React.Fragment key={primarySec.key}>
              {pageGroup.pageBreakKey && (
                <div className="page-break-bar" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="page-break-btn"
                    onClick={() => togglePageBreak(pageGroup.pageBreakKey!)}
                    title="Click to remove this page break and merge onto the previous page"
                  >
                    <Scissors size={12} />
                    Page Break before {primarySec.label} — Click to merge onto previous page
                  </button>
                </div>
              )}

              <div
                className="doc-page"
                data-design-page={primarySec.key}
                onMouseDown={() => onActivePageChange(primarySec.key)}
                style={{ ...pageStyle, marginBottom: 14 }}
              >
                <div className="doc-page-border" style={borderStyle} />
                <div className="doc-page-badge">Page {pIdx + 2}</div>
                {renderPageHeader()}

                {pageGroup.sections.map((sec, sIdx) => (
                  <div
                    key={sec.key}
                    data-design-page={sec.key}
                    onMouseDown={() => onActivePageChange(sec.key)}
                    style={{ marginTop: sIdx > 0 ? 16 : 0 }}
                  >
                    {sIdx > 0 && sec.breakKey && (
                      <div className="page-merge-bar" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="page-merge-btn"
                          onClick={() => togglePageBreak(sec.breakKey!)}
                          title="Click to push this section onto its own new page"
                        >
                          <Scissors size={11} />
                          Same page as above — Click to split {sec.label} onto a new page
                        </button>
                      </div>
                    )}
                    {renderSectionBody(sec.key)}
                  </div>
                ))}

                {pageGroup.sections.map((sec) => (
                  <React.Fragment key={`fl_${sec.key}`}>
                    {renderFloatingOverlay(sec.key)}
                  </React.Fragment>
                ))}
              </div>
            </React.Fragment>
          );
        })}
      </div>
      </div>
    </div>
  );
};

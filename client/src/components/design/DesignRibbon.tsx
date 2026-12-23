import React, { useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  RotateCcw,
  Type,
  ImagePlus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Underline,
  Layers,
  Magnet,
  ZoomIn,
  ZoomOut,
  Save,
  Trash2,
  FileCheck2,
  ChevronDown,
  Pilcrow,
  Square,
} from 'lucide-react';
import type {
  DesignAddedTextBox,
  DesignConfig,
  DesignCustomBlock,
  DesignPageKey,
  SavedTemplatePreset,
} from '../../../../shared/types';
import { processImageUpload } from '../../api/client';
import { DESIGN_FONT_OPTIONS, type DesignSelection } from './selectionTypes';

interface DesignRibbonProps {
  design: DesignConfig;
  activePage: Exclude<DesignPageKey, 'header'>;
  selection: DesignSelection;
  zoom: number;
  autoFit?: boolean;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  savedTemplates: SavedTemplatePreset[];
  onUpdateDesign: (next: DesignConfig) => void;
  onSelect: (sel: DesignSelection) => void;
  onUndo: () => void;
  onRedo: () => void;
  onResetToOriginal: () => void;
  onZoomChange: (z: number) => void;
  onFitZoom?: () => void;
  onToggleSnap: () => void;
  onSaveTemplate: (name: string) => void;
  onLoadTemplate: (preset: SavedTemplatePreset) => void;
  onDeleteTemplate: (id: string) => void;
  onOpenAccuratePreview: () => void;
  onNotify: (msg: string) => void;
}

export const DesignRibbon: React.FC<DesignRibbonProps> = ({
  design,
  activePage,
  selection,
  zoom,
  autoFit,
  snapEnabled,
  canUndo,
  canRedo,
  savedTemplates,
  onUpdateDesign,
  onSelect,
  onUndo,
  onRedo,
  onResetToOriginal,
  onZoomChange,
  onFitZoom,
  onToggleSnap,
  onSaveTemplate,
  onLoadTemplate,
  onDeleteTemplate,
  onOpenAccuratePreview,
  onNotify,
}) => {
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const imageInputRef = useRef<HTMLInputElement>(null);

  const patch = (partial: Partial<DesignConfig>) => {
    onUpdateDesign({ ...design, ...partial, enabled: true });
  };

  const selectedTextBox =
    selection?.kind === 'textBox'
      ? design.addedTextBoxes.find((b) => b.id === selection.id) ?? null
      : null;

  const selectedBlock =
    selection?.kind === 'customBlock'
      ? (design.customBlocks ?? []).find((b) => b.id === selection.id) ?? null
      : null;

  const updateSelectedTextBox = (p: Partial<DesignAddedTextBox>) => {
    if (!selectedTextBox) return;
    patch({
      addedTextBoxes: design.addedTextBoxes.map((b) =>
        b.id === selectedTextBox.id ? { ...b, ...p } : b
      ),
    });
  };

  const updateSelectedBlock = (p: Partial<DesignCustomBlock>) => {
    if (!selectedBlock) return;
    patch({
      customBlocks: (design.customBlocks ?? []).map((b) =>
        b.id === selectedBlock.id ? { ...b, ...p } : b
      ),
    });
  };

  const handleInsertTextBox = () => {
    const id = `tb_${Date.now().toString(36)}`;
    const box: DesignAddedTextBox = {
      id,
      page: activePage,
      text: 'Double-click to type...',
      xIn: 1.5,
      yIn: activePage === 'cover' ? 7.6 : 1.6,
      widthIn: 3.2,
      heightIn: 0.75,
      fontFamily: design.bodyFont || 'Montserrat',
      fontSizePt: 11,
      bold: false,
      italic: false,
      underline: false,
      align: 'left',
      colorHex: '#111111',
      borderColorHex: '#2563EB',
      borderWidthPt: 0.75,
      fillColorHex: '#FFFFFF',
      zOrder: 'front',
    };
    patch({ addedTextBoxes: [...design.addedTextBoxes, box] });
    onSelect({ kind: 'textBox', id });
    onNotify(`Inserted Text Box on ${activePage}. Drag to move or double-click to edit.`);
  };

  const handleInsertCustomBlock = () => {
    const id = `blk_${Date.now().toString(36)}`;
    const block: DesignCustomBlock = {
      id,
      page: activePage,
      text: 'Click to edit custom paragraph...',
      fontFamily: design.bodyFont || 'Montserrat',
      fontSizePt: 11,
      bold: false,
      italic: false,
      underline: false,
      colorHex: '#111111',
      align: 'left',
    };
    patch({ customBlocks: [...(design.customBlocks ?? []), block] });
    onSelect({ kind: 'customBlock', id });
    onNotify(`Inserted inline paragraph in ${activePage}.`);
  };

  const handleInsertImageFile = async (file: File) => {
    try {
      const processed = await processImageUpload(file, true);
      const ratio = processed.naturalWidth / Math.max(1, processed.naturalHeight);
      const wIn = 2.4;
      const hIn = Math.min(3.2, Math.max(0.6, Math.round((wIn / ratio) * 100) / 100));
      const id = `img_${Date.now().toString(36)}`;
      patch({
        addedImages: [
          ...design.addedImages,
          {
            id,
            page: activePage,
            dataUrl: processed.dataUrl,
            fileName: processed.fileName,
            naturalWidth: processed.naturalWidth,
            naturalHeight: processed.naturalHeight,
            xIn: 2.0,
            yIn: activePage === 'cover' ? 1.0 : 2.0,
            widthIn: wIn,
            heightIn: hIn,
            lockAspectRatio: true,
            zOrder: 'front',
          },
        ],
      });
      onSelect({ kind: 'image', id });
      onNotify(`Inserted image on ${activePage}. Drag corners to resize.`);
    } catch (err) {
      onNotify(`Could not insert image: ${(err as Error).message}`);
    }
  };

  // Context-aware typography bindings (applies to selected textBox / customBlock / coverTitle / global)
  const currentFont = selectedTextBox
    ? selectedTextBox.fontFamily
    : selectedBlock
      ? selectedBlock.fontFamily
      : selection?.kind === 'coverTitle'
        ? design.coverTitleFont || ''
        : selection?.kind === 'heading'
          ? design.headingFont
          : design.bodyFont;

  const currentSize = selectedTextBox
    ? selectedTextBox.fontSizePt
    : selectedBlock
      ? selectedBlock.fontSizePt
      : selection?.kind === 'coverTitle'
        ? design.coverTitleSizePt ?? 72
        : selection?.kind === 'heading'
          ? design.headingSizePt ?? 16
          : 11;

  const currentColor = selectedTextBox
    ? selectedTextBox.colorHex
    : selectedBlock
      ? selectedBlock.colorHex
      : selection?.kind === 'coverTitle'
        ? design.coverTitleColor ?? '#000000'
        : selection?.kind === 'heading'
          ? design.headingColor
          : selection?.kind === 'banner'
            ? design.headerBannerColor
            : design.headingColor;

  const currentAlign = selectedTextBox
    ? selectedTextBox.align ?? 'left'
    : selectedBlock
      ? selectedBlock.align ?? 'left'
      : selection?.kind === 'heading'
        ? design.headingAlign ?? 'left'
        : 'left';

  const applyFont = (f: string) => {
    if (selectedTextBox) updateSelectedTextBox({ fontFamily: f || 'Montserrat' });
    else if (selectedBlock) updateSelectedBlock({ fontFamily: f || 'Montserrat' });
    else if (selection?.kind === 'coverTitle') patch({ coverTitleFont: f });
    else if (selection?.kind === 'heading') patch({ headingFont: f });
    else patch({ bodyFont: f });
  };

  const applySize = (sz: number) => {
    const safe = Math.max(8, Math.min(96, sz));
    if (selectedTextBox) updateSelectedTextBox({ fontSizePt: safe });
    else if (selectedBlock) updateSelectedBlock({ fontSizePt: safe });
    else if (selection?.kind === 'coverTitle') patch({ coverTitleSizePt: safe });
    else if (selection?.kind === 'heading') patch({ headingSizePt: safe });
  };

  const applyColor = (hex: string) => {
    if (selectedTextBox) updateSelectedTextBox({ colorHex: hex });
    else if (selectedBlock) updateSelectedBlock({ colorHex: hex });
    else if (selection?.kind === 'coverTitle') patch({ coverTitleColor: hex });
    else if (selection?.kind === 'banner') patch({ headerBannerColor: hex });
    else patch({ headingColor: hex });
  };

  const applyAlign = (align: 'left' | 'center' | 'right') => {
    if (selectedTextBox) updateSelectedTextBox({ align });
    else if (selectedBlock) updateSelectedBlock({ align });
    else patch({ headingAlign: align });
  };

  const toggleZOrder = (z: 'front' | 'back') => {
    if (selectedTextBox) updateSelectedTextBox({ zOrder: z });
    else if (selection?.kind === 'image') {
      patch({
        addedImages: design.addedImages.map((im) =>
          im.id === selection.id ? { ...im, zOrder: z } : im
        ),
      });
    } else if (selection?.kind === 'graphic') {
      patch({
        [selection.key]: { ...design[selection.key], zOrder: z },
      } as Partial<DesignConfig>);
    }
  };

  return (
    <div className="design-ribbon">
      {/* History */}
      <div className="ribbon-group">
        <button type="button" className="btn btn-sm btn-icon" onClick={onUndo} disabled={!canUndo} title="Undo (Cmd/Ctrl+Z)">
          <Undo2 size={14} />
        </button>
        <button type="button" className="btn btn-sm btn-icon" onClick={onRedo} disabled={!canRedo} title="Redo (Cmd/Ctrl+Shift+Z)">
          <Redo2 size={14} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={onResetToOriginal}
          disabled={!design.enabled}
          title="Reset layout and styles to original template"
        >
          <RotateCcw size={13} /> Reset
        </button>
      </div>

      <div className="ribbon-divider" />

      {/* Insert */}
      <div className="ribbon-group">
        <button type="button" className="btn btn-sm" onClick={handleInsertTextBox} title="Insert floating text box on current page">
          <Type size={13} /> Text Box
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => imageInputRef.current?.click()}
          title="Insert movable image on current page"
        >
          <ImagePlus size={13} /> Image
        </button>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*,.heic,.heif"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleInsertImageFile(f);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn btn-sm" onClick={handleInsertCustomBlock} title="Insert inline paragraph block on current page">
          <Pilcrow size={13} /> Paragraph
        </button>
      </div>

      <div className="ribbon-divider" />

      {/* Context-aware Typography */}
      <div className="ribbon-group">
        <select
          className="select ribbon-select"
          value={currentFont}
          onChange={(e) => applyFont(e.target.value)}
          title="Font family"
        >
          {DESIGN_FONT_OPTIONS.map((f) => (
            <option key={f} value={f}>
              {f || 'Template Font'}
            </option>
          ))}
        </select>

        <input
          type="number"
          className="input ribbon-size-input"
          min={8}
          max={96}
          value={currentSize}
          disabled={!selectedTextBox && !selectedBlock && selection?.kind !== 'coverTitle' && selection?.kind !== 'heading'}
          onChange={(e) => applySize(Number(e.target.value) || 11)}
          title="Font size (pt)"
        />

        {(selectedTextBox || selectedBlock) && (
          <>
            <button
              type="button"
              className={`btn btn-sm btn-icon ${(selectedTextBox?.bold || selectedBlock?.bold) ? 'btn-primary' : ''}`}
              onClick={() =>
                selectedTextBox
                  ? updateSelectedTextBox({ bold: !selectedTextBox.bold })
                  : updateSelectedBlock({ bold: !selectedBlock?.bold })
              }
              title="Bold"
            >
              <Bold size={13} />
            </button>
            <button
              type="button"
              className={`btn btn-sm btn-icon ${(selectedTextBox?.italic || selectedBlock?.italic) ? 'btn-primary' : ''}`}
              onClick={() =>
                selectedTextBox
                  ? updateSelectedTextBox({ italic: !selectedTextBox.italic })
                  : updateSelectedBlock({ italic: !selectedBlock?.italic })
              }
              title="Italic"
            >
              <Italic size={13} />
            </button>
            <button
              type="button"
              className={`btn btn-sm btn-icon ${(selectedTextBox?.underline || selectedBlock?.underline) ? 'btn-primary' : ''}`}
              onClick={() =>
                selectedTextBox
                  ? updateSelectedTextBox({ underline: !selectedTextBox.underline })
                  : updateSelectedBlock({ underline: !selectedBlock?.underline })
              }
              title="Underline"
            >
              <Underline size={13} />
            </button>
          </>
        )}

        <label className="ribbon-color-btn" title={selection?.kind === 'banner' ? 'Banner fill color' : 'Text / Heading color'}>
          <span style={{ fontSize: 11, fontWeight: 700 }}>A</span>
          <span className="ribbon-color-bar" style={{ background: currentColor }} />
          <input
            type="color"
            value={currentColor}
            onChange={(e) => applyColor(e.target.value)}
            style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}
          />
        </label>

        <div className="segmented" style={{ padding: 1 }}>
          <button type="button" className={currentAlign === 'left' ? 'active' : ''} onClick={() => applyAlign('left')} title="Align Left">
            <AlignLeft size={13} />
          </button>
          <button type="button" className={currentAlign === 'center' ? 'active' : ''} onClick={() => applyAlign('center')} title="Align Center">
            <AlignCenter size={13} />
          </button>
          <button type="button" className={currentAlign === 'right' ? 'active' : ''} onClick={() => applyAlign('right')} title="Align Right">
            <AlignRight size={13} />
          </button>
        </div>
      </div>

      <div className="ribbon-divider" />

      {/* Arrange, Snap & Borders */}
      <div className="ribbon-group">
        <button
          type="button"
          className={`btn btn-sm ${snapEnabled ? 'btn-primary' : ''}`}
          onClick={onToggleSnap}
          title="Toggle magnetic snap & alignment guides"
        >
          <Magnet size={13} /> Snap
        </button>
        <button
          type="button"
          className={`btn btn-sm ${design.pageBorderVisible !== false ? '' : 'btn-danger'}`}
          onClick={() => patch({ pageBorderVisible: design.pageBorderVisible === false })}
          title="Toggle document page border"
        >
          <Square size={13} /> Border
        </button>
        {(selectedTextBox || selection?.kind === 'image' || selection?.kind === 'graphic') && (
          <>
            <button type="button" className="btn btn-sm" onClick={() => toggleZOrder('front')} title="Bring to front">
              <Layers size={13} /> Front
            </button>
            <button type="button" className="btn btn-sm" onClick={() => toggleZOrder('back')} title="Send behind text">
              Back
            </button>
          </>
        )}
      </div>

      <div style={{ flex: 1 }} />

      {/* Templates Popover, Zoom & Accurate DOCX Check */}
      <div className="ribbon-group" style={{ position: 'relative' }}>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setShowTemplatesMenu((v) => !v)}
        >
          <Save size={13} /> Templates ({savedTemplates.length}) <ChevronDown size={12} />
        </button>

        {showTemplatesMenu && (
          <div className="ribbon-popover">
            <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 8 }}>Saved Custom Templates</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              <input
                className="input"
                placeholder="Template name..."
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (!templateName.trim()) {
                    onNotify('Enter a template name first.');
                    return;
                  }
                  onSaveTemplate(templateName.trim());
                  setTemplateName('');
                }}
              >
                Save
              </button>
            </div>
            {savedTemplates.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No saved templates yet.</div>
            ) : (
              savedTemplates.map((t) => (
                <div
                  key={t.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: 'var(--bg-subtle)',
                    marginBottom: 4,
                  }}
                >
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 500 }}
                    onClick={() => {
                      onLoadTemplate(t);
                      setShowTemplatesMenu(false);
                    }}
                  >
                    {t.name}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-icon btn-danger"
                    onClick={() => onDeleteTemplate(t.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => onZoomChange(Math.max(0.4, Math.round((zoom - 0.1) * 100) / 100))}
          title="Zoom out"
        >
          <ZoomOut size={14} />
        </button>
        <button
          type="button"
          className={`btn btn-sm ${autoFit ? 'btn-primary' : ''}`}
          style={{ padding: '3px 7px', minWidth: 46 }}
          onClick={() => onFitZoom?.()}
          title="Auto-fit document page to canvas width"
        >
          {autoFit ? 'Fit' : `${Math.round(zoom * 100)}%`}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => onZoomChange(Math.min(1.4, Math.round((zoom + 0.1) * 100) / 100))}
          title="Zoom in"
        >
          <ZoomIn size={14} />
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onOpenAccuratePreview}
          title="Render & inspect the real generated DOCX"
        >
          <FileCheck2 size={13} /> Verify DOCX
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import { Upload, Trash2, Eye, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_SECTION_PAGE_BREAKS,
  type DesignAddedImage,
  type DesignAddedTextBox,
  type DesignConfig,
  type DesignCustomBlock,
  type DesignGraphicOverride,
  type DesignPageKey,
  type PageBreakKey,
} from '../../../../shared/types';
import { processImageUpload } from '../../api/client';
import { DESIGN_FONT_OPTIONS, DESIGN_PAGE_LABELS, type DesignSelection } from './selectionTypes';

interface DesignInspectorProps {
  design: DesignConfig;
  selection: DesignSelection;
  onUpdateDesign: (next: DesignConfig) => void;
  onSelect: (sel: DesignSelection) => void;
  onClose?: () => void;
  onNotify: (msg: string) => void;
}

export const DesignInspector: React.FC<DesignInspectorProps> = ({
  design,
  selection,
  onUpdateDesign,
  onSelect,
  onClose,
  onNotify,
}) => {
  const patch = (partial: Partial<DesignConfig>) => {
    onUpdateDesign({ ...design, ...partial, enabled: true });
  };

  const patchGraphic = (
    key: 'coverLogo' | 'headerLogo' | 'headerStars',
    partial: Partial<DesignGraphicOverride>
  ) => {
    onUpdateDesign({
      ...design,
      enabled: true,
      [key]: { ...design[key], ...partial },
    });
  };

  const replaceGraphicFile = async (
    key: 'coverLogo' | 'headerLogo' | 'headerStars',
    file: File
  ) => {
    try {
      const res = await processImageUpload(file, true);
      patchGraphic(key, { replacementDataUrl: res.dataUrl, visible: true });
      onNotify(`Replaced ${key} image.`);
    } catch (err) {
      onNotify(`Could not replace image: ${(err as Error).message}`);
    }
  };

  // 1. Template Graphic Selected (Cover Logo / Header Logo / Header Stars)
  if (selection?.kind === 'graphic') {
    const key = selection.key;
    const g = design[key];
    const titles = {
      coverLogo: 'Cover Page Logo',
      headerLogo: 'Header Right Logo',
      headerStars: 'Header Stars Graphic',
    };
    return (
      <aside className="design-inspector">
        <div className="inspector-header">
          <strong>{titles[key]}</strong>
          <button type="button" className="btn btn-sm" onClick={() => onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-body">
          <div className="field">
            <label>Position Offset (inches)</label>
            <div className="field-grid">
              <div>
                <span className="inspector-mini-label">X Offset</span>
                <input
                  type="number"
                  step="0.05"
                  className="input"
                  value={Number(g.offsetXIn.toFixed(2))}
                  onChange={(e) => patchGraphic(key, { offsetXIn: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <span className="inspector-mini-label">Y Offset</span>
                <input
                  type="number"
                  step="0.05"
                  className="input"
                  value={Number(g.offsetYIn.toFixed(2))}
                  onChange={(e) => patchGraphic(key, { offsetYIn: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
          </div>

          <div className="field">
            <label>Scale ({Math.round(g.scale * 100)}%)</label>
            <input
              type="range"
              min={0.25}
              max={2.2}
              step={0.05}
              value={g.scale}
              onChange={(e) => patchGraphic(key, { scale: Number(e.target.value) })}
            />
          </div>

          <div className="field">
            <label>Layer Order</label>
            <div className="segmented" style={{ width: '100%' }}>
              {(['default', 'front', 'back'] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  style={{ flex: 1, justifyContent: 'center' }}
                  className={(g.zOrder || 'default') === z ? 'active' : ''}
                  onClick={() => patchGraphic(key, { zOrder: z })}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>

          <div className="field" style={{ gap: 8 }}>
            <label className="btn" style={{ cursor: 'pointer', width: '100%' }}>
              <Upload size={14} /> Replace Graphic Image
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void replaceGraphicFile(key, f);
                  e.target.value = '';
                }}
              />
            </label>
            {g.replacementDataUrl && (
              <button
                type="button"
                className="btn"
                onClick={() => patchGraphic(key, { replacementDataUrl: null })}
              >
                <RotateCcw size={13} /> Restore Original Image
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => patchGraphic(key, { offsetXIn: 0, offsetYIn: 0, scale: 1, zOrder: 'default' })}
            >
              Reset Position & Size
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                patchGraphic(key, { visible: false });
                onSelect(null);
              }}
            >
              <Trash2 size={13} /> Hide / Remove Graphic
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // 2. Added Floating Text Box Selected
  if (selection?.kind === 'textBox') {
    const tb = design.addedTextBoxes.find((b) => b.id === selection.id);
    if (!tb) return null;
    const upd = (p: Partial<DesignAddedTextBox>) =>
      patch({
        addedTextBoxes: design.addedTextBoxes.map((b) => (b.id === tb.id ? { ...b, ...p } : b)),
      });

    return (
      <aside className="design-inspector">
        <div className="inspector-header">
          <strong>Text Box</strong>
          <button type="button" className="btn btn-sm" onClick={() => onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-body">
          <div className="field">
            <label>Text Content</label>
            <textarea
              className="textarea"
              rows={3}
              value={tb.text}
              onChange={(e) => upd({ text: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Anchored Page</label>
            <select
              className="select"
              value={tb.page}
              onChange={(e) => upd({ page: e.target.value as DesignPageKey })}
            >
              {DESIGN_PAGE_LABELS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>X (in)</label>
              <input type="number" step="0.05" className="input" value={tb.xIn} onChange={(e) => upd({ xIn: Number(e.target.value) || 0 })} />
            </div>
            <div className="field">
              <label>Y (in)</label>
              <input type="number" step="0.05" className="input" value={tb.yIn} onChange={(e) => upd({ yIn: Number(e.target.value) || 0 })} />
            </div>
            <div className="field">
              <label>Width (in)</label>
              <input type="number" step="0.1" min="0.5" className="input" value={tb.widthIn} onChange={(e) => upd({ widthIn: Number(e.target.value) || 1 })} />
            </div>
            <div className="field">
              <label>Height (in)</label>
              <input type="number" step="0.1" min="0.3" className="input" value={tb.heightIn} onChange={(e) => upd({ heightIn: Number(e.target.value) || 0.5 })} />
            </div>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>Text Color</label>
              <input type="color" className="input" style={{ height: 34, padding: 2 }} value={tb.colorHex} onChange={(e) => upd({ colorHex: e.target.value })} />
            </div>
            <div className="field">
              <label>Border Color</label>
              <input
                type="color"
                className="input"
                style={{ height: 34, padding: 2 }}
                value={tb.borderColorHex === 'transparent' ? '#000000' : tb.borderColorHex}
                onChange={(e) => upd({ borderColorHex: e.target.value, borderWidthPt: tb.borderWidthPt || 0.75 })}
              />
            </div>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>Fill Color</label>
              <input
                type="color"
                className="input"
                style={{ height: 34, padding: 2 }}
                value={!tb.fillColorHex || tb.fillColorHex === 'transparent' ? '#ffffff' : tb.fillColorHex}
                onChange={(e) => upd({ fillColorHex: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Border Width (pt)</label>
              <input
                type="number"
                step="0.25"
                min="0"
                max="6"
                className="input"
                value={tb.borderWidthPt ?? 0.75}
                onChange={(e) => upd({ borderWidthPt: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="field" style={{ flexDirection: 'row', gap: 6 }}>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => upd({ fillColorHex: 'transparent' })}>
              Transparent Fill
            </button>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => upd({ borderWidthPt: 0 })}>
              No Border
            </button>
          </div>
          <button
            type="button"
            className="btn btn-danger"
            style={{ width: '100%', marginTop: 8 }}
            onClick={() => {
              patch({ addedTextBoxes: design.addedTextBoxes.filter((b) => b.id !== tb.id) });
              onSelect(null);
            }}
          >
            <Trash2 size={13} /> Delete Text Box
          </button>
        </div>
      </aside>
    );
  }

  // 3. Added Floating Image Selected
  if (selection?.kind === 'image') {
    const img = design.addedImages.find((im) => im.id === selection.id);
    if (!img) return null;
    const upd = (p: Partial<DesignAddedImage>) =>
      patch({
        addedImages: design.addedImages.map((im) => (im.id === img.id ? { ...im, ...p } : im)),
      });

    return (
      <aside className="design-inspector">
        <div className="inspector-header">
          <strong>Inserted Image</strong>
          <button type="button" className="btn btn-sm" onClick={() => onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-body">
          <div className="field">
            <label>Anchored Page</label>
            <select
              className="select"
              value={img.page}
              onChange={(e) => upd({ page: e.target.value as DesignPageKey })}
            >
              {DESIGN_PAGE_LABELS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>X (in)</label>
              <input type="number" step="0.05" className="input" value={img.xIn} onChange={(e) => upd({ xIn: Number(e.target.value) || 0 })} />
            </div>
            <div className="field">
              <label>Y (in)</label>
              <input type="number" step="0.05" className="input" value={img.yIn} onChange={(e) => upd({ yIn: Number(e.target.value) || 0 })} />
            </div>
            <div className="field">
              <label>Width (in)</label>
              <input type="number" step="0.1" min="0.3" className="input" value={img.widthIn} onChange={(e) => upd({ widthIn: Number(e.target.value) || 1 })} />
            </div>
            <div className="field">
              <label>Height (in)</label>
              <input type="number" step="0.1" min="0.3" className="input" value={img.heightIn} onChange={(e) => upd({ heightIn: Number(e.target.value) || 1 })} />
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={img.lockAspectRatio !== false}
              onChange={(e) => upd({ lockAspectRatio: e.target.checked })}
            />
            Lock aspect ratio on resize
          </label>
          <button
            type="button"
            className="btn btn-danger"
            style={{ width: '100%' }}
            onClick={() => {
              patch({ addedImages: design.addedImages.filter((im) => im.id !== img.id) });
              onSelect(null);
            }}
          >
            <Trash2 size={13} /> Delete Image
          </button>
        </div>
      </aside>
    );
  }

  // 4. Custom Inline Paragraph Block Selected
  if (selection?.kind === 'customBlock') {
    const blk = (design.customBlocks ?? []).find((b) => b.id === selection.id);
    if (!blk) return null;
    const upd = (p: Partial<DesignCustomBlock>) =>
      patch({
        customBlocks: (design.customBlocks ?? []).map((b) => (b.id === blk.id ? { ...b, ...p } : b)),
      });
    return (
      <aside className="design-inspector">
        <div className="inspector-header">
          <strong>Custom Paragraph</strong>
          <button type="button" className="btn btn-sm" onClick={() => onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-body">
          <div className="field">
            <label>Text</label>
            <textarea className="textarea" rows={4} value={blk.text} onChange={(e) => upd({ text: e.target.value })} />
          </div>
          <div className="field">
            <label>Text Color</label>
            <input type="color" className="input" style={{ height: 34, padding: 2 }} value={blk.colorHex} onChange={(e) => upd({ colorHex: e.target.value })} />
          </div>
          <button
            type="button"
            className="btn btn-danger"
            style={{ width: '100%' }}
            onClick={() => {
              patch({ customBlocks: (design.customBlocks ?? []).filter((b) => b.id !== blk.id) });
              onSelect(null);
            }}
          >
            <Trash2 size={13} /> Delete Paragraph
          </button>
        </div>
      </aside>
    );
  }

  // 5. Default Document & Page Properties (when nothing or heading/banner/coverTitle is selected)
  const hiddenGraphics = (
    [
      ['coverLogo', 'Cover Page Logo'],
      ['headerLogo', 'Header Right Logo'],
      ['headerStars', 'Header Stars'],
    ] as const
  ).filter(([k]) => !design[k].visible);

  return (
    <aside className="design-inspector">
      <div className="inspector-header">
        <strong>Document & Page Style</strong>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 11, color: design.enabled ? 'var(--accent)' : 'var(--text-muted)' }}>
            {design.enabled ? 'Customized' : 'Original'}
          </span>
          {onClose && (
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={onClose}
              title="Hide inspector panel"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>
      <div className="inspector-body">
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0, lineHeight: 1.5 }}>
          Click directly on any text, heading, table cell, or logo on the white page to edit or drag it freely.
        </p>

        {/* Page Breaks & Clean Export Control */}
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--bg-subtle)',
            marginBottom: 14,
          }}
        >
          <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 8 }}>Page Breaks & Clean Export</div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginBottom: 10, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={design.removeTemplateInstructions !== false}
              onChange={(e) => patch({ removeTemplateInstructions: e.target.checked })}
            />
            Remove template instructions on export
          </label>

          <div className="field" style={{ marginBottom: 10 }}>
            <label>Text Box Min Height</label>
            <div style={{ display: 'flex', gap: 4 }}>
              {(
                [
                  [0.55, 'Compact'],
                  [0.75, 'Normal'],
                  [1.3, 'Tall'],
                ] as const
              ).map(([h, lbl]) => (
                <button
                  key={lbl}
                  type="button"
                  className={`btn btn-sm ${(design.boxMinHeightIn ?? 0.75) === h ? 'btn-primary' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => patch({ boxMinHeightIn: h })}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() =>
                patch({
                  sectionPageBreaks: {
                    sec02: true,
                    sdgs: false,
                    rotary: false,
                    sec03: true,
                    attendance: false,
                    sec04: false,
                    sec05: true,
                    prPlan: false,
                    sec06: false,
                    sec07: false,
                    sec08: true,
                    summary: true,
                  },
                })
              }
            >
              Compact Pages
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => patch({ sectionPageBreaks: { ...DEFAULT_SECTION_PAGE_BREAKS } })}
            >
              Standard Breaks
            </button>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>
            Start on new page (click to toggle):
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {(
              [
                ['sec02', 'Sec 02'],
                ['sdgs', 'SDGs'],
                ['rotary', 'Rotary'],
                ['sec03', 'Sec 03'],
                ['attendance', 'Attendance'],
                ['sec04', 'Sec 04'],
                ['sec05', 'Sec 05'],
                ['prPlan', 'PR Plan'],
                ['sec06', 'Sec 06'],
                ['sec07', 'Sec 07'],
                ['sec08', 'Sec 08'],
                ['summary', 'Summary'],
              ] as Array<[PageBreakKey, string]>
            ).map(([bk, lbl]) => {
              const active =
                design.sectionPageBreaks?.[bk] ?? DEFAULT_SECTION_PAGE_BREAKS[bk];
              return (
                <button
                  key={bk}
                  type="button"
                  className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  onClick={() =>
                    patch({
                      sectionPageBreaks: {
                        ...DEFAULT_SECTION_PAGE_BREAKS,
                        ...(design.sectionPageBreaks ?? {}),
                        [bk]: !active,
                      },
                    })
                  }
                >
                  {lbl}
                </button>
              );
            })}
          </div>
        </div>

        <div className="field">
          <label>Header Banner Title</label>
          <input
            className="input"
            value={design.headerBannerTitle}
            onChange={(e) => patch({ headerBannerTitle: e.target.value })}
          />
        </div>

        <div className="field-grid">
          <div className="field">
            <label>Banner Color</label>
            <input type="color" className="input" style={{ height: 34, padding: 2 }} value={design.headerBannerColor} onChange={(e) => patch({ headerBannerColor: e.target.value })} />
          </div>
          <div className="field">
            <label>Heading Color</label>
            <input type="color" className="input" style={{ height: 34, padding: 2 }} value={design.headingColor} onChange={(e) => patch({ headingColor: e.target.value })} />
          </div>
          <div className="field">
            <label>Table Header</label>
            <input type="color" className="input" style={{ height: 34, padding: 2 }} value={design.tableHeaderColor} onChange={(e) => patch({ tableHeaderColor: e.target.value })} />
          </div>
          <div className="field">
            <label>Page Border</label>
            <input type="color" className="input" style={{ height: 34, padding: 2 }} value={design.pageBorderColor || '#000000'} onChange={(e) => patch({ pageBorderColor: e.target.value, pageBorderVisible: true })} />
          </div>
        </div>

        <div className="field">
          <label>Cover Divider Line</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={design.coverDividerVisible !== false}
                onChange={(e) => patch({ coverDividerVisible: e.target.checked })}
              />
              Show
            </label>
            <input
              type="color"
              className="input"
              style={{ height: 30, padding: 2, width: 64 }}
              value={design.coverDividerColor || '#5B9BD5'}
              onChange={(e) => patch({ coverDividerColor: e.target.value, coverDividerVisible: true })}
            />
          </div>
        </div>

        <div className="field">
          <label>Global Body Font</label>
          <select className="select" value={design.bodyFont} onChange={(e) => patch({ bodyFont: e.target.value })}>
            {DESIGN_FONT_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f || 'Original Template Default'}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label>Global Heading Font</label>
          <select className="select" value={design.headingFont} onChange={(e) => patch({ headingFont: e.target.value })}>
            {DESIGN_FONT_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f || 'Original Template Default'}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label>Page Margins (inches)</label>
          <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => patch({ marginTopIn: 1, marginBottomIn: 1, marginLeftIn: 1, marginRightIn: 1 })}>
              Normal (1")
            </button>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => patch({ marginTopIn: 0.6, marginBottomIn: 0.6, marginLeftIn: 0.6, marginRightIn: 0.6 })}>
              Narrow
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
            {(
              [
                ['marginTopIn', 'Top'],
                ['marginBottomIn', 'Bot'],
                ['marginLeftIn', 'Left'],
                ['marginRightIn', 'Right'],
              ] as const
            ).map(([k, lbl]) => (
              <div key={k}>
                <span className="inspector-mini-label">{lbl}</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.4"
                  max="2.0"
                  className="input"
                  style={{ padding: '5px 6px', fontSize: 12 }}
                  value={design[k]}
                  onChange={(e) => patch({ [k]: Number(e.target.value) || 1.0 })}
                />
              </div>
            ))}
          </div>
        </div>

        {hiddenGraphics.length > 0 && (
          <div className="field" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <label>Hidden Template Graphics</label>
            {hiddenGraphics.map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className="btn btn-sm"
                style={{ justifyContent: 'flex-start', marginBottom: 4 }}
                onClick={() => patchGraphic(k, { visible: true })}
              >
                <Eye size={13} /> Restore {lbl}
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};

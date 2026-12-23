import React, { useRef, useState } from 'react';
import {
  Upload,
  RotateCw,
  Crop,
  Trash2,
  GripVertical,
  Grid,
  Move,
  Lock,
  Unlock,
  Plus,
} from 'lucide-react';
import type {
  PhotoGroup,
  PhotoItem,
  PhotoLayoutMode,
  PhotoPreset,
  ReportData,
} from '../../../../shared/types';
import { processImageUpload } from '../../api/client';
import { persistDataUrlToBlobIfCloud } from '../../api/cloud';

interface PhotoSectionProps {
  report: ReportData;
  onChange: (updater: (prev: ReportData) => ReportData) => void;
  onNotify: (msg: string) => void;
}

const CANVAS_W_IN = 6.5;
const CANVAS_H_IN = 8.6;
const PX_PER_IN = 82; // 533px x 705px interactive page canvas
const SNAP_IN = 0.25;

function snapVal(v: number, enabled: boolean): number {
  if (!enabled) return Math.round(v * 100) / 100;
  return Math.round(v / SNAP_IN) * SNAP_IN;
}

function uid(): string {
  return `ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function rotateDataUrl90(dataUrl: string): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.height;
      canvas.height = img.width;
      const ctx = canvas.getContext('2d')!;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve({
        dataUrl: canvas.toDataURL('image/jpeg', 0.88),
        width: canvas.width,
        height: canvas.height,
      });
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

async function cropDataUrl(
  dataUrl: string,
  cropPct: { x: number; y: number; w: number; h: number }
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const sx = Math.round((cropPct.x / 100) * img.width);
      const sy = Math.round((cropPct.y / 100) * img.height);
      const sw = Math.max(10, Math.round((cropPct.w / 100) * img.width));
      const sh = Math.max(10, Math.round((cropPct.h / 100) * img.height));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      resolve({
        dataUrl: canvas.toDataURL('image/jpeg', 0.88),
        width: sw,
        height: sh,
      });
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

export const PhotoSection: React.FC<PhotoSectionProps> = ({ report, onChange, onNotify }) => {
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [canvasPage, setCanvasPage] = useState(0);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<PhotoItem | null>(null);
  const [cropBox, setCropBox] = useState({ x: 10, y: 10, w: 80, h: 80 });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true);
    const added: PhotoItem[] = [];
    try {
      for (let i = 0; i < arr.length; i++) {
        const f = arr[i];
        const processed = await processImageUpload(f, false);
        const ratio = processed.naturalWidth / Math.max(1, processed.naturalHeight);
        const defaultW = 3.0;
        const defaultH = Math.min(3.6, Math.max(1.2, defaultW / ratio));
        const existingCount = report.photos.length + added.length;
        added.push({
          id: uid(),
          fileName: processed.fileName,
          mimeType: processed.mimeType,
          dataUrl: processed.dataUrl,
          naturalWidth: processed.naturalWidth,
          naturalHeight: processed.naturalHeight,
          group: 'during',
          caption: '',
          rotation: 0,
          lockAspectRatio: true,
          freeLayout: {
            pageIndex: Math.floor(existingCount / 4),
            xIn: (existingCount % 2) * 3.25 + 0.1,
            yIn: Math.floor((existingCount % 4) / 2) * 4.0 + 0.2,
            widthIn: Math.round(defaultW * 100) / 100,
            heightIn: Math.round(defaultH * 100) / 100,
            zIndex: existingCount + 1,
          },
        });
      }
      onChange((prev) => ({ ...prev, photos: [...prev.photos, ...added] }));
      onNotify(`Added ${added.length} photo(s).`);
    } catch (err) {
      onNotify(`Upload error: ${(err as Error).message}`);
    } finally {
      setUploading(false);
    }
  };

  const updatePhoto = (id: string, patch: Partial<PhotoItem>) => {
    onChange((prev) => ({
      ...prev,
      photos: prev.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const removePhoto = (id: string) => {
    onChange((prev) => ({
      ...prev,
      photos: prev.photos.filter((p) => p.id !== id),
    }));
    if (selectedId === id) setSelectedId(null);
  };

  const handleRotate = async (photo: PhotoItem) => {
    try {
      const res = await rotateDataUrl90(photo.dataUrl);
      const finalUrl = await persistDataUrlToBlobIfCloud(res.dataUrl, photo.fileName || 'rotated.jpg');
      updatePhoto(photo.id, {
        dataUrl: finalUrl,
        naturalWidth: res.width,
        naturalHeight: res.height,
        rotation: (photo.rotation + 90) % 360,
      });
    } catch (err) {
      onNotify(`Rotate failed: ${(err as Error).message}`);
    }
  };

  const applyCrop = async () => {
    if (!cropTarget) return;
    try {
      const res = await cropDataUrl(cropTarget.dataUrl, cropBox);
      const finalUrl = await persistDataUrlToBlobIfCloud(res.dataUrl, cropTarget.fileName || 'cropped.jpg');
      updatePhoto(cropTarget.id, {
        dataUrl: finalUrl,
        naturalWidth: res.width,
        naturalHeight: res.height,
      });
      setCropTarget(null);
      onNotify('Photo cropped.');
    } catch (err) {
      onNotify(`Crop failed: ${(err as Error).message}`);
    }
  };

  const reorderPhotos = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    onChange((prev) => {
      const copy = [...prev.photos];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return { ...prev, photos: copy };
    });
  };

  // Free canvas drag / resize handlers
  const startCanvasDrag = (
    e: React.MouseEvent,
    photo: PhotoItem,
    mode: 'move' | 'resize'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(photo.id);
    const fl = photo.freeLayout ?? {
      pageIndex: canvasPage,
      xIn: 0.25,
      yIn: 0.25,
      widthIn: 3,
      heightIn: 2.25,
      zIndex: 1,
    };
    const startX = e.clientX;
    const startY = e.clientY;
    const aspect = photo.naturalWidth / Math.max(1, photo.naturalHeight);

    const onMove = (ev: MouseEvent) => {
      const dxIn = (ev.clientX - startX) / PX_PER_IN;
      const dyIn = (ev.clientY - startY) / PX_PER_IN;
      if (mode === 'move') {
        const nextX = snapVal(Math.max(0, Math.min(CANVAS_W_IN - fl.widthIn, fl.xIn + dxIn)), snapEnabled);
        const nextY = snapVal(Math.max(0, Math.min(CANVAS_H_IN - fl.heightIn, fl.yIn + dyIn)), snapEnabled);
        updatePhoto(photo.id, {
          freeLayout: { ...fl, xIn: nextX, yIn: nextY },
        });
      } else {
        let nextW = snapVal(Math.max(0.75, Math.min(CANVAS_W_IN - fl.xIn, fl.widthIn + dxIn)), snapEnabled);
        let nextH = photo.lockAspectRatio
          ? Math.round((nextW / aspect) * 100) / 100
          : snapVal(Math.max(0.75, Math.min(CANVAS_H_IN - fl.yIn, fl.heightIn + dyIn)), snapEnabled);
        if (fl.yIn + nextH > CANVAS_H_IN) {
          nextH = Math.max(0.75, CANVAS_H_IN - fl.yIn);
          if (photo.lockAspectRatio) nextW = Math.round(nextH * aspect * 100) / 100;
        }
        updatePhoto(photo.id, {
          freeLayout: { ...fl, widthIn: nextW, heightIn: nextH },
        });
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const maxPageIdx = Math.max(
    canvasPage,
    ...report.photos.map((p) => p.freeLayout?.pageIndex ?? 0),
    0
  );

  const pagePhotos = report.photos.filter((p) => (p.freeLayout?.pageIndex ?? 0) === canvasPage);

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Section 08: Photographs ({report.photos.length})</h2>
            <p className="card-subtitle">
              Drag & drop JPG, PNG, WEBP, or HEIC. EXIF orientation & compression are handled automatically.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div className="segmented">
              <button
                type="button"
                className={report.photoLayoutMode === 'preset' ? 'active' : ''}
                onClick={() => onChange((prev) => ({ ...prev, photoLayoutMode: 'preset' as PhotoLayoutMode }))}
              >
                <Grid size={13} /> Preset Grid
              </button>
              <button
                type="button"
                className={report.photoLayoutMode === 'free' ? 'active' : ''}
                onClick={() => onChange((prev) => ({ ...prev, photoLayoutMode: 'free' as PhotoLayoutMode }))}
              >
                <Move size={13} /> Free Canvas
              </button>
            </div>
          </div>
        </div>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files) void handleFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          style={{
            border: `2px dashed ${dragOver ? 'var(--accent)' : 'var(--border-strong)'}`,
            background: dragOver ? 'var(--accent-soft)' : 'var(--bg-subtle)',
            borderRadius: 10,
            padding: '20px 16px',
            textAlign: 'center',
            cursor: 'pointer',
            marginBottom: 14,
          }}
        >
          <Upload size={22} style={{ color: 'var(--accent)', marginBottom: 6 }} />
          <div style={{ fontWeight: 600 }}>
            {uploading ? 'Processing & compressing images...' : 'Drop photos here or click to browse'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
            Supports multiple JPG, PNG, WEBP, and Apple HEIC files
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.heic,.heif"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files) void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Preset selector */}
        {report.photoLayoutMode === 'preset' && (
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Photos per page:
            </span>
            {([1, 2, 4, 6] as PhotoPreset[]).map((n) => (
              <button
                key={n}
                type="button"
                className={`btn btn-sm ${report.photoPreset === n ? 'btn-primary' : ''}`}
                onClick={() => onChange((prev) => ({ ...prev, photoPreset: n }))}
              >
                {n} / page
              </button>
            ))}
          </div>
        )}

        {/* Free Canvas Editor */}
        {report.photoLayoutMode === 'free' && (
          <div style={{ marginBottom: 18 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                {Array.from({ length: maxPageIdx + 1 }, (_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={`btn btn-sm ${canvasPage === idx ? 'btn-primary' : ''}`}
                    onClick={() => setCanvasPage(idx)}
                  >
                    Page {idx + 1}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCanvasPage(maxPageIdx + 1)}
                >
                  <Plus size={13} /> New Page
                </button>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={snapEnabled}
                  onChange={(e) => setSnapEnabled(e.target.checked)}
                />
                Snap to 0.25" grid
              </label>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-start',
                padding: 16,
                background: 'var(--bg-canvas)',
                borderRadius: 10,
                overflow: 'auto',
              }}
            >
              <div
                onClick={() => setSelectedId(null)}
                style={{
                  margin: '0 auto',
                  flexShrink: 0,
                  width: CANVAS_W_IN * PX_PER_IN,
                  height: CANVAS_H_IN * PX_PER_IN,
                  background: '#ffffff',
                  border: '1px solid #9ca3af',
                  boxShadow: 'var(--shadow-page)',
                  position: 'relative',
                  backgroundImage: snapEnabled
                    ? `linear-gradient(to right, rgba(99,102,241,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(99,102,241,0.08) 1px, transparent 1px)`
                    : undefined,
                  backgroundSize: `${SNAP_IN * PX_PER_IN}px ${SNAP_IN * PX_PER_IN}px`,
                }}
              >
                {pagePhotos.length === 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#6b7280',
                      fontSize: 13,
                    }}
                  >
                    Assign photos below to Page {canvasPage + 1} to position them here.
                  </div>
                )}
                {pagePhotos.map((photo) => {
                  const fl = photo.freeLayout ?? {
                    pageIndex: canvasPage,
                    xIn: 0.25,
                    yIn: 0.25,
                    widthIn: 3,
                    heightIn: 2.25,
                    zIndex: 1,
                  };
                  const isSel = selectedId === photo.id;
                  return (
                    <div
                      key={photo.id}
                      onMouseDown={(e) => startCanvasDrag(e, photo, 'move')}
                      style={{
                        position: 'absolute',
                        left: fl.xIn * PX_PER_IN,
                        top: fl.yIn * PX_PER_IN,
                        width: fl.widthIn * PX_PER_IN,
                        height: fl.heightIn * PX_PER_IN,
                        zIndex: fl.zIndex,
                        border: isSel ? '2px solid #2b83f6' : '1px solid rgba(0,0,0,0.2)',
                        cursor: 'move',
                        userSelect: 'none',
                        background: '#f9fafb',
                      }}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.caption || photo.fileName}
                        draggable={false}
                        style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          top: 2,
                          left: 2,
                          background: 'rgba(15,23,42,0.72)',
                          color: '#fff',
                          fontSize: 10,
                          padding: '1px 5px',
                          borderRadius: 4,
                        }}
                      >
                        {fl.xIn.toFixed(2)}", {fl.yIn.toFixed(2)}" ({fl.widthIn.toFixed(2)}×{fl.heightIn.toFixed(2)}")
                      </div>
                      <div
                        onMouseDown={(e) => startCanvasDrag(e, photo, 'resize')}
                        title="Drag to resize"
                        style={{
                          position: 'absolute',
                          right: -5,
                          bottom: -5,
                          width: 12,
                          height: 12,
                          background: '#2b83f6',
                          border: '2px solid #fff',
                          borderRadius: 3,
                          cursor: 'nwse-resize',
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Photo List (Drag to Reorder, Group, Caption, Crop, Rotate) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {report.photos.map((photo, idx) => (
            <div
              key={photo.id}
              className="photo-row-card"
              draggable
              onDragStart={() => setDraggedIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggedIdx !== null) reorderPhotos(draggedIdx, idx);
                setDraggedIdx(null);
              }}
            >
              <GripVertical size={16} style={{ color: 'var(--text-muted)', cursor: 'grab', flexShrink: 0 }} />
              <img
                src={photo.dataUrl}
                alt={photo.fileName}
                style={{
                  width: 78,
                  height: 60,
                  objectFit: 'cover',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  flexShrink: 0,
                }}
              />
              <div className="photo-row-fields">
                <input
                  className="input"
                  placeholder="Photo caption..."
                  value={photo.caption}
                  onChange={(e) => updatePhoto(photo.id, { caption: e.target.value })}
                />
                <select
                  className="select"
                  value={photo.group}
                  onChange={(e) => updatePhoto(photo.id, { group: e.target.value as PhotoGroup })}
                >
                  <option value="pre">Pre-Event</option>
                  <option value="during">During Event</option>
                  <option value="post">Post-Event</option>
                </select>
                {report.photoLayoutMode === 'free' ? (
                  <select
                    className="select"
                    value={photo.freeLayout?.pageIndex ?? 0}
                    onChange={(e) =>
                      updatePhoto(photo.id, {
                        freeLayout: {
                          ...(photo.freeLayout ?? {
                            pageIndex: 0,
                            xIn: 0.25,
                            yIn: 0.25,
                            widthIn: 3,
                            heightIn: 2.25,
                            zIndex: idx + 1,
                          }),
                          pageIndex: Number(e.target.value),
                        },
                      })
                    }
                  >
                    {Array.from({ length: maxPageIdx + 2 }, (_, pIdx) => (
                      <option key={pIdx} value={pIdx}>
                        Page {pIdx + 1}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', alignSelf: 'center' }}>
                    {photo.naturalWidth}×{photo.naturalHeight}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-icon btn-sm"
                  title={photo.lockAspectRatio ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                  onClick={() => updatePhoto(photo.id, { lockAspectRatio: !photo.lockAspectRatio })}
                >
                  {photo.lockAspectRatio ? <Lock size={14} /> : <Unlock size={14} />}
                </button>
                <button
                  type="button"
                  className="btn btn-icon btn-sm"
                  title="Rotate 90°"
                  onClick={() => void handleRotate(photo)}
                >
                  <RotateCw size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-icon btn-sm"
                  title="Crop photo"
                  onClick={() => {
                    setCropTarget(photo);
                    setCropBox({ x: 10, y: 10, w: 80, h: 80 });
                  }}
                >
                  <Crop size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-icon btn-sm btn-danger"
                  title="Remove photo"
                  onClick={() => removePhoto(photo.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Crop Dialog */}
      {cropTarget && (
        <div className="modal-backdrop" onClick={() => setCropTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>Crop Photo — {cropTarget.fileName}</strong>
              <button type="button" className="btn btn-sm" onClick={() => setCropTarget(null)}>
                Close
              </button>
            </div>
            <div className="modal-body">
              <div style={{ position: 'relative', display: 'inline-block', width: '100%', marginBottom: 14 }}>
                <img
                  src={cropTarget.dataUrl}
                  alt="Crop preview"
                  style={{ width: '100%', maxHeight: 280, objectFit: 'contain', display: 'block', background: '#111' }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: `${cropBox.x}%`,
                    top: `${cropBox.y}%`,
                    width: `${cropBox.w}%`,
                    height: `${cropBox.h}%`,
                    border: '2px dashed #2b83f6',
                    background: 'rgba(43,131,246,0.14)',
                    pointerEvents: 'none',
                  }}
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>Left ({cropBox.x}%)</label>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={cropBox.x}
                    onChange={(e) => {
                      const x = Number(e.target.value);
                      setCropBox((b) => ({ ...b, x, w: Math.min(b.w, 100 - x) }));
                    }}
                  />
                </div>
                <div className="field">
                  <label>Top ({cropBox.y}%)</label>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={cropBox.y}
                    onChange={(e) => {
                      const y = Number(e.target.value);
                      setCropBox((b) => ({ ...b, y, h: Math.min(b.h, 100 - y) }));
                    }}
                  />
                </div>
                <div className="field">
                  <label>Width ({cropBox.w}%)</label>
                  <input
                    type="range"
                    min={15}
                    max={100 - cropBox.x}
                    value={cropBox.w}
                    onChange={(e) => setCropBox((b) => ({ ...b, w: Number(e.target.value) }))}
                  />
                </div>
                <div className="field">
                  <label>Height ({cropBox.h}%)</label>
                  <input
                    type="range"
                    min={15}
                    max={100 - cropBox.y}
                    value={cropBox.h}
                    onChange={(e) => setCropBox((b) => ({ ...b, h: Number(e.target.value) }))}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setCropTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void applyCrop()}>
                Apply Crop
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

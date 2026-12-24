import type { ReportData, TemplateMetadata } from '../../../shared/types';
import { getMeta, setMeta } from '../state/db';
import {
  dataUrlToBlob,
  isBlobUploadEnabled,
  isCloudSyncEnabled,
  uploadBlobToCloud,
} from './cloud';

export interface PreviewRenderResponse {
  engine: 'libreoffice' | 'client-docx-preview';
  pages?: string[];
  docxBase64?: string;
  docxBytes?: Uint8Array;
  disclaimer: string;
}

export interface ProcessedImageResponse {
  dataUrl: string;
  mimeType: string;
  naturalWidth: number;
  naturalHeight: number;
  fileName: string;
}

const TEMPLATE_PUBLIC_URL = '/Project_Report_Template.docx';
const TEMPLATE_META_CACHE_KEY = 'templateMetadata_v2_cropped';
const MAX_REMOTE_IMAGE_CACHE = 24;

function getMaxImageDim(): number {
  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
    return 1440;
  }
  return 1800;
}

let cachedTemplateBytes: Promise<ArrayBuffer> | null = null;
let backendAvailable: boolean | null = null;
let backendHasLibreOffice = false;
const remoteImageDataUrlCache = new Map<string, string>();

function setRemoteImageCache(url: string, dataUrl: string): void {
  if (remoteImageDataUrlCache.has(url)) {
    remoteImageDataUrlCache.delete(url);
  }
  remoteImageDataUrlCache.set(url, dataUrl);
  while (remoteImageDataUrlCache.size > MAX_REMOTE_IMAGE_CACHE) {
    const oldestKey = remoteImageDataUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      remoteImageDataUrlCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

function loadStaticTemplateBytes(): Promise<ArrayBuffer> {
  if (!cachedTemplateBytes) {
    cachedTemplateBytes = fetch(TEMPLATE_PUBLIC_URL).then(async (res) => {
      if (!res.ok) {
        cachedTemplateBytes = null;
        throw new Error(`Could not load Project_Report_Template.docx (${res.status})`);
      }
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('text/html')) {
        cachedTemplateBytes = null;
        throw new Error('Template asset missing from public directory.');
      }
      return res.arrayBuffer();
    });
  }
  return cachedTemplateBytes;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return res.ok && ct.includes('application/json');
}

/**
 * Word's Project_Report_Template.docx uses <a:srcRect l="9872" t="5256" r="13974" b="67862"/>
 * on word/media/image3.png (a 3-variant logo sprite) so only the top magenta Rotaract logo is shown.
 * Crops the sprite in-browser so Live Preview, Print/PDF & Design Mode match Microsoft Word exactly.
 */
async function cropTemplateLogoDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl || typeof document === 'undefined') return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Logo decode failed'));
      el.src = dataUrl;
    });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    // Only apply the 3-variant sprite crop when the image is the original square sprite (~1:1)
    if (w < 100 || h < 100 || Math.abs(w - h) / Math.max(w, h) > 0.15) {
      return dataUrl;
    }
    const sx = Math.round(w * 0.09872);
    const sy = Math.round(h * 0.05256);
    const sw = Math.round(w * (1 - 0.09872 - 0.13974));
    const sh = Math.round(h * (1 - 0.05256 - 0.67862));
    if (sw <= 20 || sh <= 20) return dataUrl;

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvas.toDataURL('image/png');
  } catch {
    return dataUrl;
  }
}

export async function fetchTemplateMetadata(): Promise<TemplateMetadata> {
  if (isCloudSyncEnabled()) {
    backendAvailable = false;
  }
  let meta: TemplateMetadata | null = null;

  // Fast boot on mobile & desktop cloud sessions: return cached parsed metadata from IndexedDB immediately
  if (backendAvailable === false) {
    try {
      const cached = await getMeta<TemplateMetadata>(TEMPLATE_META_CACHE_KEY);
      if (cached && cached.sdgs?.length === 17 && cached.media?.coverLogoDataUrl) {
        return cached;
      }
    } catch {
      // Ignore IDB cache miss and parse fresh
    }
  }

  if (backendAvailable !== false) {
    try {
      const res = await fetch('/api/template/metadata');
      if (isJsonResponse(res)) {
        meta = (await res.json()) as TemplateMetadata;
        backendAvailable = true;
        backendHasLibreOffice = Boolean(meta.capabilities?.libreOfficeAvailable);
      } else {
        backendAvailable = false;
      }
    } catch {
      backendAvailable = false;
    }
  }

  if (!meta) {
    const [templateBytes, { parseTemplateMetadataFromBytes }] = await Promise.all([
      loadStaticTemplateBytes(),
      import('../../../shared/docx/templateParserCore'),
    ]);
    meta = await parseTemplateMetadataFromBytes(templateBytes, {
      libreOfficeAvailable: false,
      pdftoppmAvailable: false,
    });
  }

  if (meta.media?.coverLogoDataUrl) {
    const croppedLogo = await cropTemplateLogoDataUrl(meta.media.coverLogoDataUrl);
    meta = {
      ...meta,
      media: {
        ...meta.media,
        coverLogoDataUrl: croppedLogo,
        headerLogoDataUrl: croppedLogo,
      },
    };
  }

  if (backendAvailable === false) {
    void setMeta(TEMPLATE_META_CACHE_KEY, meta).catch(() => {});
  }

  return meta;
}

async function urlToDataUrl(url: string): Promise<string> {
  if (!url || url.startsWith('data:')) return url;
  const cached = remoteImageDataUrlCache.get(url);
  if (cached) return cached;

  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) {
    throw new Error(`Could not fetch photo for DOCX export (${res.status})`);
  }
  const blob = await res.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image bytes.'));
    reader.readAsDataURL(blob);
  });
  setRemoteImageCache(url, dataUrl);
  return dataUrl;
}

/**
 * Resolves any Vercel Blob CDN URLs in photos / Design Mode graphics into inline base64 data URLs
 * right before mutating the DOCX XML so every photo embeds cleanly into word/media/.
 */
async function resolveReportMediaToDataUrls(report: ReportData): Promise<ReportData> {
  const photos = await Promise.all(
    report.photos.map(async (p) => ({
      ...p,
      dataUrl: await urlToDataUrl(p.dataUrl),
    }))
  );

  const cov = report.design.coverLogo.replacementDataUrl
    ? await urlToDataUrl(report.design.coverLogo.replacementDataUrl)
    : null;
  const hdr = report.design.headerLogo.replacementDataUrl
    ? await urlToDataUrl(report.design.headerLogo.replacementDataUrl)
    : null;
  const str = report.design.headerStars.replacementDataUrl
    ? await urlToDataUrl(report.design.headerStars.replacementDataUrl)
    : null;
  const addedImages = await Promise.all(
    (report.design.addedImages ?? []).map(async (im) => ({
      ...im,
      dataUrl: await urlToDataUrl(im.dataUrl),
    }))
  );

  return {
    ...report,
    photos,
    design: {
      ...report.design,
      coverLogo: { ...report.design.coverLogo, replacementDataUrl: cov },
      headerLogo: { ...report.design.headerLogo, replacementDataUrl: hdr },
      headerStars: { ...report.design.headerStars, replacementDataUrl: str },
      addedImages,
    },
  };
}

async function generateDocxInBrowser(report: ReportData): Promise<Uint8Array> {
  const [templateBytes, hydratedReport, { generateFilledDocxFromBytes }, { validateDocxBuffer }] =
    await Promise.all([
      loadStaticTemplateBytes(),
      resolveReportMediaToDataUrls(report),
      import('../../../shared/docx/docxFillerCore'),
      import('../../../shared/docx/docxValidator'),
    ]);
  const outBytes = await generateFilledDocxFromBytes(templateBytes, hydratedReport);
  const validation = await validateDocxBuffer(outBytes);
  if (!validation.valid) {
    throw new Error(`Generated DOCX failed OOXML validation: ${validation.errors.join('; ')}`);
  }
  return outBytes;
}

export async function exportDocxFile(report: ReportData): Promise<Blob> {
  if (backendAvailable === true) {
    const hydrated = await resolveReportMediaToDataUrls(report);
    const serialized = JSON.stringify(hydrated);
    if (serialized.length < 3_500_000) {
      try {
        const res = await fetch('/api/export/docx', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: serialized,
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('wordprocessingml')) {
          return res.blob();
        }
      } catch {
        // Fall through cleanly to browser-local OOXML engine
      }
    }
  }

  const outBytes = await generateDocxInBrowser(report);
  const copy = new Uint8Array(outBytes.byteLength);
  copy.set(outBytes);
  return new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function renderAccuratePreview(report: ReportData): Promise<PreviewRenderResponse> {
  if (backendAvailable === true && backendHasLibreOffice) {
    try {
      const hydrated = await resolveReportMediaToDataUrls(report);
      const res = await fetch('/api/preview/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hydrated),
      });
      if (isJsonResponse(res)) {
        return res.json();
      }
    } catch {
      // Fall through cleanly to in-browser DOCX generation + docx-preview
    }
  }

  const outBytes = await generateDocxInBrowser(report);
  return {
    engine: 'client-docx-preview',
    docxBytes: outBytes,
    disclaimer:
      'Rendered in-browser directly from the generated DOCX file. Page breaks, floating graphics, SVG headers, and exact Word typography may differ slightly from Microsoft Word.',
  };
}

function isHeicFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.heic') ||
    lower.endsWith('.heif') ||
    file.type === 'image/heic' ||
    file.type === 'image/heif'
  );
}

async function decodeAndCompressInBrowser(
  blob: Blob,
  fileName: string,
  preserveTransparency: boolean
): Promise<ProcessedImageResponse> {
  let width: number;
  let height: number;
  let drawSource: CanvasImageSource;
  let cleanup: () => void = () => {};

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    width = bitmap.width;
    height = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const objectUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Browser could not decode image.'));
      el.src = objectUrl;
    });
    width = img.naturalWidth;
    height = img.naturalHeight;
    drawSource = img;
    cleanup = () => URL.revokeObjectURL(objectUrl);
  }

  try {
    const maxDim = getMaxImageDim();
    const scale = Math.min(1, maxDim / Math.max(width, height, 1));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    const outputPng = preserveTransparency || blob.type === 'image/png';
    if (!outputPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    const outMime = outputPng ? 'image/png' : 'image/jpeg';
    const cleanName = fileName.replace(/\.(heic|heif)$/i, '.jpg');

    // In Cloud Workspace mode with Vercel Blob enabled, upload compressed image directly to Vercel Blob CDN!
    if (isBlobUploadEnabled()) {
      const outBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode image.'))),
          outMime,
          outputPng ? undefined : 0.84
        );
      });
      const blobUrl = await uploadBlobToCloud(outBlob, cleanName);
      return {
        dataUrl: blobUrl,
        mimeType: outMime,
        naturalWidth: targetW,
        naturalHeight: targetH,
        fileName: cleanName,
      };
    }

    const dataUrl = outputPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.84);
    return {
      dataUrl,
      mimeType: outMime,
      naturalWidth: targetW,
      naturalHeight: targetH,
      fileName: cleanName,
    };
  } finally {
    cleanup();
  }
}

export async function processImageUpload(
  file: File,
  preserveTransparency = false
): Promise<ProcessedImageResponse> {
  // Always attempt native browser decode FIRST (including HEIC on modern iOS Safari/Chrome!)
  // so 12MP–48MP phone camera photos skip slow main-thread WASM conversion whenever possible.
  try {
    return await decodeAndCompressInBrowser(file, file.name, preserveTransparency);
  } catch {
    // Fall through to server or heic2any fallback if browser cannot natively decode this file
  }

  if (backendAvailable === true && file.size < 4_000_000) {
    try {
      const form = new FormData();
      form.append('image', file);
      form.append('preserveTransparency', String(preserveTransparency));
      const res = await fetch('/api/images/process', {
        method: 'POST',
        body: form,
      });
      if (isJsonResponse(res)) {
        return res.json();
      }
    } catch {
      // Fall through to in-browser HEIC converter
    }
  }

  if (isHeicFile(file)) {
    const heic2anyMod = await import('heic2any');
    const heic2any = heic2anyMod.default;
    const converted = await heic2any({
      blob: file,
      toType: preserveTransparency ? 'image/png' : 'image/jpeg',
      quality: 0.86,
    });
    const outBlob = Array.isArray(converted) ? converted[0] : converted;
    return decodeAndCompressInBrowser(outBlob, file.name, preserveTransparency);
  }

  throw new Error(`Unsupported image format: ${file.name}`);
}

export async function importDocxReportFile(
  file: File,
  reportId: string,
  metadata?: TemplateMetadata | null,
  onProgress?: (status: string) => void
): Promise<import('../../../shared/docx/docxImporterCore').ImportedDocxResult> {
  onProgress?.('Reading Word document XML & tables...');
  const [buf, { importReportFromDocxBytes }] = await Promise.all([
    file.arrayBuffer(),
    import('../../../shared/docx/docxImporterCore'),
  ]);

  const imported = await importReportFromDocxBytes(buf, file.name, reportId, metadata);

  if (imported.report.photos.length > 0) {
    const cloudBlob = isBlobUploadEnabled();
    onProgress?.(
      cloudBlob
        ? `Optimizing & uploading ${imported.report.photos.length} extracted photo(s) to cloud...`
        : `Optimizing ${imported.report.photos.length} extracted photo(s)...`
    );

    const processedPhotos = new Array(imported.report.photos.length);
    const CONCURRENCY = 3;
    let nextIdx = 0;

    const worker = async () => {
      while (nextIdx < imported.report.photos.length) {
        const i = nextIdx++;
        const ph = imported.report.photos[i];
        const needsReencode =
          cloudBlob ||
          ph.mimeType === 'image/bmp' ||
          ph.mimeType === 'image/gif' ||
          ph.naturalWidth > getMaxImageDim() ||
          ph.naturalHeight > getMaxImageDim() ||
          ph.dataUrl.length > 750_000;

        if (!needsReencode) {
          processedPhotos[i] = ph;
          continue;
        }

        try {
          const blob = dataUrlToBlob(ph.dataUrl);
          const preserveAlpha = ph.mimeType === 'image/png';
          const optimized = await decodeAndCompressInBrowser(blob, ph.fileName, preserveAlpha);
          processedPhotos[i] = {
            ...ph,
            dataUrl: optimized.dataUrl,
            mimeType: optimized.mimeType,
            naturalWidth: optimized.naturalWidth,
            naturalHeight: optimized.naturalHeight,
            fileName: optimized.fileName,
          };
        } catch {
          // Keep original extracted dataUrl if browser canvas re-encode fails
          processedPhotos[i] = ph;
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, imported.report.photos.length) }, () => worker())
    );
    imported.report.photos = processedPhotos;
  }

  return imported;
}

export interface AiChatApiResponse {
  reply: string;
  toolCalls: import('../../../shared/aiTypes').AiActionCall[];
  model: string;
  rawAssistantMessage?: {
    role: 'assistant';
    content: string;
    tool_calls?: Array<{
      id: string;
      type: 'function';
      function: { name: string; arguments: string };
    }>;
  };
}

export async function sendAiChatMessage(payload: {
  messages: import('../../../shared/aiTypes').AiChatHistoryMessage[];
  snapshot: import('../../../shared/aiTypes').AiWorkspaceSnapshot;
  writingStyle: import('../../../shared/aiTypes').WritingStyleId;
  allowTools?: boolean;
}): Promise<AiChatApiResponse> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'RAC-Studio',
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 401) {
    throw new Error('SESSION_EXPIRED');
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const data = ct.includes('application/json') ? await res.json() : {};

  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `AI request failed (${res.status})`);
  }

  return data as AiChatApiResponse;
}

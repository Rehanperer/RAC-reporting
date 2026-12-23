import type { ReportData, TemplateMetadata } from '../../../shared/types';
import { parseTemplateMetadataFromBytes } from '../../../shared/docx/templateParserCore';
import { generateFilledDocxFromBytes } from '../../../shared/docx/docxFillerCore';
import { validateDocxBuffer } from '../../../shared/docx/docxValidator';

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
const MAX_IMAGE_DIM = 1800;

let cachedTemplateBytes: Promise<ArrayBuffer> | null = null;
let backendAvailable: boolean | null = null;
let backendHasLibreOffice = false;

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

export async function fetchTemplateMetadata(): Promise<TemplateMetadata> {
  // Try local/self-hosted Node backend first (gives LibreOffice capability flag when installed)
  if (backendAvailable !== false) {
    try {
      const res = await fetch('/api/template/metadata');
      if (isJsonResponse(res)) {
        const meta = (await res.json()) as TemplateMetadata;
        backendAvailable = true;
        backendHasLibreOffice = Boolean(meta.capabilities?.libreOfficeAvailable);
        return meta;
      }
      backendAvailable = false;
    } catch {
      backendAvailable = false;
    }
  }

  // Static hosting / browser-local mode: parse the exact Project_Report_Template.docx directly in-browser
  const templateBytes = await loadStaticTemplateBytes();
  return parseTemplateMetadataFromBytes(templateBytes, {
    libreOfficeAvailable: false,
    pdftoppmAvailable: false,
  });
}

async function generateDocxInBrowser(report: ReportData): Promise<Uint8Array> {
  const templateBytes = await loadStaticTemplateBytes();
  const outBytes = await generateFilledDocxFromBytes(templateBytes, report);
  const validation = await validateDocxBuffer(outBytes);
  if (!validation.valid) {
    throw new Error(`Generated DOCX failed OOXML validation: ${validation.errors.join('; ')}`);
  }
  return outBytes;
}

export async function exportDocxFile(report: ReportData): Promise<Blob> {
  // Prefer local Node backend only when reachable and payload is modest; otherwise run the exact same
  // OOXML mutator right in the browser (zero 4.5 MB cloud payload limit, 100% private, instant).
  if (backendAvailable === true) {
    const serialized = JSON.stringify(report);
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
  // Only call the Node backend for Accurate Preview if LibreOffice is actually installed on the host
  if (backendAvailable === true && backendHasLibreOffice) {
    try {
      const res = await fetch('/api/preview/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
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
    // createImageBitmap applies EXIF orientation automatically in all modern browsers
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
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(width, height, 1));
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
    const dataUrl = outputPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.84);

    return {
      dataUrl,
      mimeType: outMime,
      naturalWidth: targetW,
      naturalHeight: targetH,
      fileName: fileName.replace(/\.(heic|heif)$/i, '.jpg'),
    };
  } finally {
    cleanup();
  }
}

export async function processImageUpload(
  file: File,
  preserveTransparency = false
): Promise<ProcessedImageResponse> {
  // 1. Standard JPG/PNG/WEBP/GIF: process instantly right in the browser (handles huge DSLR/phone photos
  //    with EXIF orientation + compression and zero network upload or cloud size limits).
  if (!isHeicFile(file)) {
    try {
      return await decodeAndCompressInBrowser(file, file.name, preserveTransparency);
    } catch {
      // Fall back to server processor if browser couldn't decode an unusual format
    }
  }

  // 2. HEIC/HEIF: try local Node backend first if active and under 4 MB, else convert in-browser via heic2any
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

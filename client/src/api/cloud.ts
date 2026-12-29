import { upload } from '@vercel/blob/client';
import type { ClubDirectory, ReportData, SavedTemplatePreset } from '../../../shared/types';

export interface SessionInfo {
  mode: 'local' | 'cloud';
  authenticated: boolean;
  memberName?: string;
  expiresAt?: string;
  blobEnabled?: boolean;
}

export interface SaveReportConflictError extends Error {
  conflict: true;
  latestReport: ReportData;
}

const CSRF_HEADERS: Record<string, string> = {
  'X-Requested-With': 'RAC-Studio',
};

let cloudModeActive = false;
let cloudBlobEnabled = false;

export function setCloudRuntimeFlags(cloud: boolean, blobEnabled: boolean): void {
  cloudModeActive = cloud;
  cloudBlobEnabled = blobEnabled;
}

export function isCloudSyncEnabled(): boolean {
  return cloudModeActive;
}

export function isBlobUploadEnabled(): boolean {
  return cloudModeActive && cloudBlobEnabled;
}

function isJsonRes(res: Response): boolean {
  return (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
}

export async function fetchSession(): Promise<SessionInfo> {
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!isJsonRes(res)) {
      // Pure static host without /api functions -> local IndexedDB mode
      return { mode: 'local', authenticated: true };
    }
    const data = (await res.json()) as SessionInfo;
    if (data.mode === 'cloud' && data.authenticated) {
      setCloudRuntimeFlags(true, Boolean(data.blobEnabled));
    } else {
      setCloudRuntimeFlags(false, false);
    }
    return data;
  } catch {
    return { mode: 'local', authenticated: true };
  }
}

export async function loginToClubWorkspace(
  memberName: string,
  passcode: string,
  honeypot = ''
): Promise<{
  ok: true;
  session: SessionInfo;
} | {
  ok: false;
  error: string;
  retryAfterSeconds?: number;
}> {
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADERS,
    },
    body: JSON.stringify({ memberName, passcode, website: honeypot }),
  });

  const payload: Partial<SessionInfo> & { error?: string; retryAfterSeconds?: number } = isJsonRes(res)
    ? ((await res.json()) as Partial<SessionInfo> & { error?: string; retryAfterSeconds?: number })
    : { error: `Sign-in failed (${res.status}).` };

  if (!res.ok) {
    return {
      ok: false,
      error: payload.error || 'Invalid Club Access Code.',
      retryAfterSeconds: payload.retryAfterSeconds,
    };
  }

  const session = payload as SessionInfo;
  setCloudRuntimeFlags(session.mode === 'cloud' && session.authenticated, Boolean(session.blobEnabled));
  return { ok: true, session };
}

export async function logoutFromClubWorkspace(allDevices = false): Promise<void> {
  await fetch(`/api/auth/session${allDevices ? '?all=1' : ''}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: CSRF_HEADERS,
  });
  setCloudRuntimeFlags(false, false);
}

export async function cloudListReports(): Promise<ReportData[]> {
  const res = await fetch('/api/reports', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to load cloud reports (${res.status})`);
  const data = (await res.json()) as { reports: ReportData[] };
  return data.reports ?? [];
}

export async function cloudGetReport(id: string): Promise<ReportData | null> {
  const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to load report (${res.status})`);
  const data = (await res.json()) as { report?: ReportData };
  return data.report ?? null;
}

export async function cloudSaveReport(
  report: ReportData,
  opts?: { expectedVersion?: number; force?: boolean }
): Promise<ReportData> {
  const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADERS,
    },
    body: JSON.stringify({
      report,
      expectedVersion: opts?.expectedVersion,
      force: opts?.force ?? false,
    }),
  });

  if (res.status === 401) throw new Error('SESSION_EXPIRED');

  if (res.status === 409) {
    const body = (await res.json()) as { error?: string; latestReport: ReportData };
    const err = new Error(body.error || 'Report modified by another member.') as SaveReportConflictError;
    err.conflict = true;
    err.latestReport = body.latestReport;
    throw err;
  }

  if (!res.ok) {
    const body = isJsonRes(res) ? ((await res.json()) as { error?: string }) : {};
    throw new Error(body.error || `Failed to save report (${res.status})`);
  }

  const data = (await res.json()) as { report: ReportData };
  return data.report;
}

export async function cloudDeleteReport(id: string): Promise<void> {
  const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: CSRF_HEADERS,
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to delete report (${res.status})`);
}

export async function cloudLoadDirectory(): Promise<ClubDirectory> {
  const res = await fetch('/api/directory', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to load Club Directory (${res.status})`);
  const data = (await res.json()) as { directory: ClubDirectory };
  return data.directory;
}

export async function cloudSaveDirectory(directory: ClubDirectory): Promise<ClubDirectory> {
  const res = await fetch('/api/directory', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADERS,
    },
    body: JSON.stringify({ directory }),
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to save Club Directory (${res.status})`);
  const data = (await res.json()) as { directory: ClubDirectory };
  return data.directory;
}

export async function cloudListTemplates(): Promise<SavedTemplatePreset[]> {
  const res = await fetch('/api/templates', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to load templates (${res.status})`);
  const data = (await res.json()) as { templates: SavedTemplatePreset[] };
  return data.templates ?? [];
}

export async function cloudSaveTemplate(template: SavedTemplatePreset): Promise<SavedTemplatePreset> {
  const res = await fetch('/api/templates', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADERS,
    },
    body: JSON.stringify({ template }),
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to save template (${res.status})`);
  const data = (await res.json()) as { template: SavedTemplatePreset };
  return data.template;
}

export async function cloudDeleteTemplate(id: string): Promise<void> {
  const res = await fetch(`/api/templates?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: CSRF_HEADERS,
  });
  if (res.status === 401) throw new Error('SESSION_EXPIRED');
  if (!res.ok) throw new Error(`Failed to delete template (${res.status})`);
}

function sanitizeBlobFileName(raw: string, ext: string): string {
  const base = raw
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 48) || 'photo';
  return `rac-media/${base}_${Date.now().toString(36)}.${ext}`;
}

/**
 * Uploads an image Blob directly from browser -> Vercel Blob CDN (bypasses 4.5 MB function limit).
 */
export async function uploadBlobToCloud(blob: Blob, fileName: string): Promise<string> {
  const mime = blob.type || 'image/jpeg';
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const pathname = sanitizeBlobFileName(fileName, ext);

  const result = await upload(pathname, blob, {
    access: 'public',
    handleUploadUrl: '/api/blob/upload',
    contentType: mime,
    headers: CSRF_HEADERS,
  });

  return result.url;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_OFFICE_VIEWER_BYTES = 9.8 * 1024 * 1024; // Microsoft Office Online viewer enforces 10 MB max for DOCX

/**
 * Uploads an ephemeral generated DOCX into `rac-previews/` on Vercel Blob so Microsoft's
 * Word Web Viewer can render the exact exported pagination/typography inside the browser.
 */
export async function uploadPreviewDocxToCloud(docxBlob: Blob): Promise<string> {
  if (!isBlobUploadEnabled()) {
    throw new Error('Microsoft Word Exact Preview requires the hosted Cloud Workspace.');
  }
  if (docxBlob.size > MAX_OFFICE_VIEWER_BYTES) {
    throw new Error(
      `This DOCX is ${(docxBlob.size / (1024 * 1024)).toFixed(1)} MB, which exceeds Microsoft Word Web Viewer's 10 MB limit. Use the local DOCX preview tab or Export DOCX directly.`
    );
  }
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const randHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const pathname = `rac-previews/${randHex}.docx`;

  const result = await upload(pathname, docxBlob, {
    access: 'public',
    handleUploadUrl: '/api/blob/upload',
    contentType: DOCX_MIME,
    headers: CSRF_HEADERS,
  });

  return result.url;
}

/**
 * Immediately deletes a temporary `rac-previews/*.docx` preview blob (safe on tab unload with keepalive).
 */
export function deletePreviewDocxFromCloud(blobUrl: string, keepalive = false): void {
  if (!blobUrl || !isBlobUploadEnabled()) return;
  try {
    void fetch(`/api/blob/upload?url=${encodeURIComponent(blobUrl)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      keepalive,
      headers: CSRF_HEADERS,
    }).catch(() => {});
  } catch {
    // ignore cleanup failures (15-min server sweep handles orphans)
  }
}

/**
 * Pure-JS base64 data URL -> Blob decoder (avoids fetch(data:...) so strict CSP connect-src stays intact).
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid data URL.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;,]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const isBase64 = /;base64$/i.test(header);

  if (!isBase64) {
    return new Blob([decodeURIComponent(body)], { type: mime });
  }

  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Converts a base64 data URL into a Blob and uploads it to Vercel Blob when cloud Blob is active.
 */
export async function persistDataUrlToBlobIfCloud(
  dataUrl: string,
  fileName: string
): Promise<string> {
  if (!isBlobUploadEnabled() || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  const blob = dataUrlToBlob(dataUrl);
  return uploadBlobToCloud(blob, fileName);
}

/**
 * Before saving a report to Neon Postgres, lifts any inline base64 images into Vercel Blob
 * so Postgres JSON stays lean and multi-photo reports never hit API body size caps.
 */
export async function liftInlineImagesToBlob(report: ReportData): Promise<ReportData> {
  if (!isBlobUploadEnabled()) return report;
  let changed = false;

  const nextPhotos = await Promise.all(
    report.photos.map(async (p) => {
      if (p.dataUrl.startsWith('data:image/')) {
        const url = await persistDataUrlToBlobIfCloud(p.dataUrl, p.fileName || 'photo.jpg');
        if (url !== p.dataUrl) {
          changed = true;
          return { ...p, dataUrl: url };
        }
      }
      return p;
    })
  );

  let nextDesign = report.design;
  const liftDesignUrl = async (val: string | null | undefined, name: string): Promise<string | null | undefined> => {
    if (val && val.startsWith('data:image/')) {
      const url = await persistDataUrlToBlobIfCloud(val, name);
      if (url !== val) {
        changed = true;
        return url;
      }
    }
    return val;
  };

  const covUrl = await liftDesignUrl(report.design.coverLogo.replacementDataUrl, 'cover_logo.png');
  const hdrUrl = await liftDesignUrl(report.design.headerLogo.replacementDataUrl, 'header_logo.png');
  const strUrl = await liftDesignUrl(report.design.headerStars.replacementDataUrl, 'header_stars.png');
  const nextAddedImages = await Promise.all(
    (report.design.addedImages ?? []).map(async (im) => {
      if (im.dataUrl.startsWith('data:image/')) {
        const url = await persistDataUrlToBlobIfCloud(im.dataUrl, im.fileName || 'design_img.png');
        if (url !== im.dataUrl) {
          changed = true;
          return { ...im, dataUrl: url };
        }
      }
      return im;
    })
  );

  if (changed) {
    nextDesign = {
      ...report.design,
      coverLogo: { ...report.design.coverLogo, replacementDataUrl: covUrl ?? null },
      headerLogo: { ...report.design.headerLogo, replacementDataUrl: hdrUrl ?? null },
      headerStars: { ...report.design.headerStars, replacementDataUrl: strUrl ?? null },
      addedImages: nextAddedImages,
    };
    return { ...report, photos: nextPhotos, design: nextDesign };
  }

  return report;
}

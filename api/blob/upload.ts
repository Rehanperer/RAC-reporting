import { del, list } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import {
  getAuthenticatedSession,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PREVIEW_MAX_AGE_MS = 15 * 60 * 1000; // Auto-purge temporary Word preview blobs after 15 minutes

/**
 * Strictly validates that a URL points ONLY to an ephemeral `.docx` inside `rac-previews/`
 * on Vercel Blob storage — never allowing deletion of permanent `rac-media/` photos or arbitrary hosts.
 */
export function isDeletablePreviewBlobUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || rawUrl.length > 512) return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    if (!u.hostname.toLowerCase().endsWith('.public.blob.vercel-storage.com')) return false;
    if (u.pathname.includes('..') || u.pathname.includes('%2e') || u.pathname.includes('%2E')) {
      return false;
    }
    return /^\/rac-previews\/[a-zA-Z0-9._-]{16,140}\.docx$/.test(u.pathname);
  } catch {
    return false;
  }
}

async function purgeStalePreviewBlobs(): Promise<void> {
  try {
    const res = await list({ prefix: 'rac-previews/', limit: 100 });
    const cutoff = Date.now() - PREVIEW_MAX_AGE_MS;
    const staleUrls = res.blobs
      .filter((b) => new Date(b.uploadedAt).getTime() < cutoff)
      .map((b) => b.url);
    if (staleUrls.length > 0) {
      await del(staleUrls);
    }
  } catch {
    // Non-fatal background sweep
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return jsonResponse({ error: 'Blob storage is not configured.' }, 503);
    }

    const bodyRes = await parseJsonBody<HandleUploadBody>(request, 64 * 1024);
    if (!bodyRes.ok) {
      return jsonResponse({ error: bodyRes.error }, bodyRes.status);
    }

    const jsonResponseBody = await handleUpload({
      body: bodyRes.data,
      request,
      onBeforeGenerateToken: async (pathname) => {
        // Strictly enforce CSRF + authenticated Neon club session before issuing any upload token
        const csrf = verifyCsrfAndOrigin(request);
        if (!csrf.ok) {
          throw new Error(csrf.error);
        }

        const session = await getAuthenticatedSession(request);
        if (!session) {
          throw new Error('Unauthorized: please sign in to upload files.');
        }

        if (pathname.includes('..')) {
          throw new Error('Invalid upload pathname.');
        }

        const isMediaImage = /^rac-media\/[a-zA-Z0-9._-]{1,120}$/.test(pathname);
        const isTempPreviewDocx = /^rac-previews\/[a-f0-9]{24,64}\.docx$/.test(pathname);

        if (!isMediaImage && !isTempPreviewDocx) {
          throw new Error('Invalid upload pathname.');
        }

        if (isTempPreviewDocx) {
          // Opportunistically sweep expired preview blobs (> 15 min) so storage stays clean
          void purgeStalePreviewBlobs();
          return {
            allowedContentTypes: [DOCX_MIME],
            maximumSizeInBytes: 10 * 1024 * 1024, // 10 MB (Microsoft Office Online viewer ceiling)
            addRandomSuffix: true,
            allowOverwrite: false,
            tokenPayload: JSON.stringify({
              uploadedBy: session.memberName,
              kind: 'temp_preview',
            }),
          };
        }

        return {
          allowedContentTypes: ALLOWED_IMAGE_TYPES,
          maximumSizeInBytes: 12 * 1024 * 1024, // 12 MB safety ceiling (compressed images are ~200-500 KB)
          addRandomSuffix: true,
          allowOverwrite: false,
          tokenPayload: JSON.stringify({
            uploadedBy: session.memberName,
            kind: 'media',
          }),
        };
      },
      onUploadCompleted: async () => {
        // Verified server-to-server callback from Vercel Blob
      },
    });

    return jsonResponse(jsonResponseBody, 200);
  } catch (err) {
    const msg = (err as Error).message || 'Upload failed.';
    const status = msg.startsWith('Unauthorized')
      ? 401
      : msg.includes('Cross-origin') || msg.includes('security header')
        ? 403
        : 400;
    console.error('[blob/upload POST] error:', msg);
    return jsonResponse({ error: msg }, status);
  }
}

/**
 * DELETE /api/blob/upload?url=<previewBlobUrl>
 * Immediately deletes a temporary `rac-previews/*.docx` preview blob when replaced or closed.
 */
export async function DELETE(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) return jsonResponse({ error: csrf.error }, 403);

    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return jsonResponse({ ok: true }, 200);
    }

    const session = await getAuthenticatedSession(request);
    if (!session) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const urlParam = new URL(request.url).searchParams.get('url');
    if (!isDeletablePreviewBlobUrl(urlParam)) {
      return jsonResponse({ error: 'Invalid preview blob URL.' }, 400);
    }

    await del(urlParam);
    return jsonResponse({ ok: true }, 200);
  } catch (err) {
    console.error('[blob/upload DELETE] error:', (err as Error).message);
    return jsonResponse({ error: 'Failed to remove temporary preview.' }, 500);
  }
}

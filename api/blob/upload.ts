import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import {
  getAuthenticatedSession,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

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
          throw new Error('Unauthorized: please sign in to upload photos.');
        }

        // Enforce safe pathname prefix & characters (blocks path traversal)
        if (!/^rac-media\/[a-zA-Z0-9._-]{1,120}$/.test(pathname) || pathname.includes('..')) {
          throw new Error('Invalid upload pathname.');
        }

        return {
          allowedContentTypes: ALLOWED_IMAGE_TYPES,
          maximumSizeInBytes: 12 * 1024 * 1024, // 12 MB safety ceiling (compressed images are ~200-500 KB)
          addRandomSuffix: true,
          allowOverwrite: false,
          tokenPayload: JSON.stringify({
            uploadedBy: session.memberName,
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
    const status = msg.startsWith('Unauthorized') ? 401 : msg.includes('Cross-origin') || msg.includes('security header') ? 403 : 400;
    console.error('[blob/upload POST] error:', msg);
    return jsonResponse({ error: msg }, status);
  }
}

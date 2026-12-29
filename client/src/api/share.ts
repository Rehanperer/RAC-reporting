import type { PublicReportPreview, ShareLinkMeta } from '../../../shared/types';
import { isCloudSyncEnabled } from './cloud';

const CSRF_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'RAC-Studio',
};

export type ShareResolveResult =
  | {
      ok: true;
      mode: 'editor';
      authenticated: true;
      reportId: string;
      memberName?: string;
    }
  | {
      ok: true;
      mode: 'preview';
      authenticated: false;
      preview: PublicReportPreview;
      shareMeta: {
        hideFinance: boolean;
        expiresAt: string | null;
      };
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function extractShareTokenFromUrl(): string | null {
  try {
    const pathMatch = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]{32,96})\/?$/);
    if (pathMatch) return pathMatch[1];
    const queryToken = new URLSearchParams(window.location.search).get('share');
    if (queryToken && /^[A-Za-z0-9_-]{32,96}$/.test(queryToken)) return queryToken;
    return null;
  } catch {
    return null;
  }
}

export function buildShareUrl(token: string): string {
  return `${window.location.origin}/s/${encodeURIComponent(token)}`;
}

export async function resolveShareToken(token: string): Promise<ShareResolveResult> {
  try {
    const res = await fetch(`/api/share?token=${encodeURIComponent(token)}`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof payload.error === 'string'
            ? payload.error
            : 'This share link is invalid, expired, or has been revoked.',
      };
    }
    if (payload.mode === 'editor' && typeof payload.reportId === 'string') {
      return {
        ok: true,
        mode: 'editor',
        authenticated: true,
        reportId: payload.reportId,
        memberName: typeof payload.memberName === 'string' ? payload.memberName : undefined,
      };
    }
    return {
      ok: true,
      mode: 'preview',
      authenticated: false,
      preview: payload.preview as PublicReportPreview,
      shareMeta: (payload.shareMeta as { hideFinance: boolean; expiresAt: string | null }) ?? {
        hideFinance: false,
        expiresAt: null,
      },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Unable to reach the workspace server. Please check your connection and try again.',
    };
  }
}

export async function getActiveShareLink(reportId: string): Promise<ShareLinkMeta | null> {
  if (!isCloudSyncEnabled()) return null;
  const res = await fetch(`/api/share?reportId=${encodeURIComponent(reportId)}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to load share link (${res.status})`);
  }
  const data = (await res.json()) as { share?: ShareLinkMeta | null };
  return data.share ?? null;
}

export async function createOrUpdateShareLink(params: {
  reportId: string;
  hideFinance: boolean;
  expiresInDays: number;
  rotate?: boolean;
}): Promise<ShareLinkMeta> {
  const res = await fetch('/api/share', {
    method: 'POST',
    credentials: 'same-origin',
    headers: CSRF_HEADERS,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as { share?: ShareLinkMeta; error?: string };
  if (!res.ok || !data.share) {
    throw new Error(data.error || `Failed to create share link (${res.status})`);
  }
  return data.share;
}

export async function revokeShareLink(reportId: string): Promise<void> {
  const res = await fetch(`/api/share?reportId=${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: CSRF_HEADERS,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to revoke share link (${res.status})`);
  }
}

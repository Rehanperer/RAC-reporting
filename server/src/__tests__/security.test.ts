import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  buildSessionCookieHeader,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  getPasscodeVersion,
  isValidResourceId,
  parseCookie,
  parseJsonBody,
  sanitizeMemberName,
  verifyCsrfAndOrigin,
  verifyPasscodeConstantTime,
} from '../../../api/_lib/security.js';
import {
  isValidShareToken,
  projectReportForPublicPreview,
  sanitizePublicImageSrc,
  sanitizePublicUrl,
} from '../../../shared/shareSecurity.js';
import { decryptShareToken, encryptShareToken, hashShareToken } from '../../../api/share.js';
import { isDeletablePreviewBlobUrl } from '../../../api/blob/upload.js';
import { createEmptyReport } from '../../../shared/types.js';

describe('Club Workspace Security Controls', () => {
  it('verifies passcodes via scrypt + timingSafeEqual and rotates version fingerprint cleanly', () => {
    const secret = 'a'.repeat(64);
    const code = 'RAC-TEST-1234-ABCD';

    expect(verifyPasscodeConstantTime(code, code, secret)).toBe(true);
    expect(verifyPasscodeConstantTime(`  ${code}  `, code, secret)).toBe(true);
    expect(verifyPasscodeConstantTime('RAC-TEST-1234-ABCE', code, secret)).toBe(false);
    expect(verifyPasscodeConstantTime('', code, secret)).toBe(false);
    expect(verifyPasscodeConstantTime('x'.repeat(200), code, secret)).toBe(false);

    const v1 = getPasscodeVersion(code, secret);
    const v2 = getPasscodeVersion('RAC-NEW-CODE-9999', secret);
    expect(v1).not.toBe(v2);
    expect(v1.length).toBe(24);
  });

  it('blocks CSRF requests missing custom header or originating from another domain', () => {
    const validReq = new Request('https://rac-reporting.vercel.app/api/reports', {
      method: 'POST',
      headers: {
        host: 'rac-reporting.vercel.app',
        origin: 'https://rac-reporting.vercel.app',
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
      },
    });
    expect(verifyCsrfAndOrigin(validReq).ok).toBe(true);

    const missingHeaderReq = new Request('https://rac-reporting.vercel.app/api/reports', {
      method: 'POST',
      headers: {
        host: 'rac-reporting.vercel.app',
        origin: 'https://rac-reporting.vercel.app',
      },
    });
    expect(verifyCsrfAndOrigin(missingHeaderReq).ok).toBe(false);

    const evilOriginReq = new Request('https://rac-reporting.vercel.app/api/reports', {
      method: 'POST',
      headers: {
        host: 'rac-reporting.vercel.app',
        origin: 'https://evil-attacker.example',
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
      },
    });
    expect(verifyCsrfAndOrigin(evilOriginReq).ok).toBe(false);

    const missingOriginReq = new Request('https://rac-reporting.vercel.app/api/reports', {
      method: 'DELETE',
      headers: {
        host: 'rac-reporting.vercel.app',
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
      },
    });
    expect(verifyCsrfAndOrigin(missingOriginReq).ok).toBe(false);
  });

  it('sets hardened __Host- HttpOnly Secure SameSite=Strict cookies on HTTPS', () => {
    const httpsReq = new Request('https://rac-reporting.vercel.app/api/auth/session', {
      method: 'POST',
      headers: { 'x-forwarded-proto': 'https' },
    });
    const cookie = buildSessionCookieHeader(httpsReq, 'tok_secret_value');
    expect(cookie).toContain('__Host-rac_session=tok_secret_value');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');

    expect(parseCookie('foo=bar; __Host-rac_session=abc123', '__Host-rac_session')).toBe('abc123');
  });

  it('sanitizes member names, validates IDs, and rejects oversized or non-JSON bodies', async () => {
    expect(sanitizeMemberName('  Rehan <script> Perera \n')).toBe('Rehan script Perera');
    expect(sanitizeMemberName('A')).toBeNull();
    expect(sanitizeMemberName('x'.repeat(61))).toBeNull();

    expect(isValidResourceId('rep_abc123_xyz')).toBe(true);
    expect(isValidResourceId('../etc/passwd')).toBe(false);
    expect(isValidResourceId('id; DROP TABLE reports;')).toBe(false);

    const nonJsonReq = new Request('https://rac-reporting.vercel.app/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{"ok":true}',
    });
    const nonJsonRes = await parseJsonBody(nonJsonReq, 1024);
    expect(nonJsonRes.ok).toBe(false);
    if (!nonJsonRes.ok) expect(nonJsonRes.status).toBe(415);

    const hugeReq = new Request('https://rac-reporting.vercel.app/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: 'a'.repeat(2000) }),
    });
    const hugeRes = await parseJsonBody(hugeReq, 500);
    expect(hugeRes.ok).toBe(false);
    if (!hugeRes.ok) expect(hugeRes.status).toBe(413);
  });

  it('enforces strict share token format, AES-256-GCM encryption at rest, and tamper detection', () => {
    const prevSecret = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';
    try {
      const token = crypto.randomBytes(32).toString('base64url');
      expect(isValidShareToken(token)).toBe(true);
      expect(isValidShareToken('short_tok')).toBe(false);
      expect(isValidShareToken('../etc/passwd/../../../../etc/shadow')).toBe(false);
      expect(isValidShareToken(`${token}; DROP TABLE reports;`)).toBe(false);

      const h1 = hashShareToken(token);
      const h2 = hashShareToken(token);
      expect(h1).toBe(h2);
      expect(h1).not.toContain(token);

      const cipher1 = encryptShareToken(token);
      const cipher2 = encryptShareToken(token);
      expect(cipher1).not.toBe(cipher2); // fresh random 96-bit IV each time
      expect(cipher1).not.toContain(token);
      expect(decryptShareToken(cipher1)).toBe(token);
      expect(decryptShareToken(cipher2)).toBe(token);

      // Tampering with ciphertext must fail GCM auth tag verification
      const tampered = `${cipher1.slice(0, -4)}AAAA`;
      expect(decryptShareToken(tampered)).toBeNull();
    } finally {
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
    }
  });

  it('projects guest previews safely: strips internal fields, blocks XSS URLs, and enforces hideFinance server-side', () => {
    const rep = createEmptyReport('rep_secret_internal_99', 'Green Campus 2026');
    rep.projectName = 'Green Campus 2026';
    rep.version = 14;
    rep.updatedBy = 'Secret Internal Author';
    rep.locks = {
      reportLocked: {
        lockedBy: 'Secretary',
        lockedAt: '2026-12-20T00:00:00Z',
        note: 'Internal board approval note',
      },
    };
    rep.incomes = [{ id: 'i1', what: 'Private Donor', date: '2026-12-01', amount: '500000' }];
    rep.expenses = [{ id: 'e1', what: 'Vendor Cost', date: '2026-12-02', amount: '250000' }];
    rep.prLinks = [
      { id: 'p1', url: 'https://instagram.com/p/123', phase: 'During', paid: 'No' },
      { id: 'p2', url: 'javascript:alert(document.cookie)', phase: 'Pre', paid: 'No' },
    ];
    rep.photos = [
      {
        id: 'ph1',
        fileName: 'ok.jpg',
        mimeType: 'image/jpeg',
        group: 'during',
        caption: 'Safe',
        dataUrl: 'https://abc.public.blob.vercel-storage.com/photo.jpg',
        naturalWidth: 800,
        naturalHeight: 600,
        rotation: 0,
        lockAspectRatio: true,
      },
      {
        id: 'ph2',
        fileName: 'evil.svg',
        mimeType: 'image/svg+xml',
        group: 'during',
        caption: 'XSS',
        dataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
        naturalWidth: 800,
        naturalHeight: 600,
        rotation: 0,
        lockAspectRatio: true,
      },
    ];

    expect(sanitizePublicUrl('javascript:alert(1)')).toBe('');
    expect(sanitizePublicUrl('www.rotary.org')).toBe('https://www.rotary.org');
    expect(sanitizePublicImageSrc('javascript:alert(1)')).toBe('');
    expect(sanitizePublicImageSrc('data:image/svg+xml;base64,abc')).toBe('');

    const hiddenPreview = projectReportForPublicPreview(rep, true);
    expect('id' in hiddenPreview).toBe(false);
    expect('version' in hiddenPreview).toBe(false);
    expect('updatedBy' in hiddenPreview).toBe(false);
    expect('locks' in hiddenPreview).toBe(false);
    expect(hiddenPreview.hideFinance).toBe(true);
    expect(hiddenPreview.incomes).toEqual([]);
    expect(hiddenPreview.expenses).toEqual([]);
    expect(hiddenPreview.prLinks[0].url).toBe('https://instagram.com/p/123');
    expect(hiddenPreview.prLinks[1].url).toBe('');
    expect(hiddenPreview.photos.length).toBe(1);
    expect(hiddenPreview.photos[0].id).toBe('ph1');

    const fullPreview = projectReportForPublicPreview(rep, false);
    expect(fullPreview.hideFinance).toBe(false);
    expect(fullPreview.incomes.length).toBe(1);
    expect(fullPreview.expenses.length).toBe(1);
  });

  it('strictly restricts preview blob deletion to ephemeral rac-previews/*.docx on Vercel Blob', () => {
    expect(
      isDeletablePreviewBlobUrl(
        'https://abc123.public.blob.vercel-storage.com/rac-previews/0123456789abcdef01234567-xyz99.docx'
      )
    ).toBe(true);
    // Must NEVER allow deleting permanent user photos in rac-media/
    expect(
      isDeletablePreviewBlobUrl(
        'https://abc123.public.blob.vercel-storage.com/rac-media/photo-123.jpg'
      )
    ).toBe(false);
    // Must reject path traversal, wrong protocol, and external hosts
    expect(
      isDeletablePreviewBlobUrl(
        'https://abc123.public.blob.vercel-storage.com/rac-previews/../rac-media/secret.docx'
      )
    ).toBe(false);
    expect(
      isDeletablePreviewBlobUrl(
        'http://abc123.public.blob.vercel-storage.com/rac-previews/0123456789abcdef01234567.docx'
      )
    ).toBe(false);
    expect(
      isDeletablePreviewBlobUrl(
        'https://evil.example/rac-previews/0123456789abcdef01234567.docx'
      )
    ).toBe(false);
  });
});

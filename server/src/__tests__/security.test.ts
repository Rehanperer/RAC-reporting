import { describe, it, expect } from 'vitest';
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
});

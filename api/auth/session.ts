import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  checkAuthRateLimit,
  createClubSession,
  getAuthenticatedSession,
  hashClientIp,
  isCloudConfigured,
  jsonResponse,
  parseJsonBody,
  recordAuthAttempt,
  revokeAllClubSessions,
  revokeCurrentSession,
  sanitizeMemberName,
  verifyClubPasscode,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';

export async function GET(request: Request): Promise<Response> {
  try {
    if (!isCloudConfigured()) {
      return jsonResponse({ mode: 'local', authenticated: true });
    }

    const session = await getAuthenticatedSession(request);
    if (!session) {
      return jsonResponse({ mode: 'cloud', authenticated: false });
    }

    return jsonResponse({
      mode: 'cloud',
      authenticated: true,
      memberName: session.memberName,
      expiresAt: session.expiresAt,
      blobEnabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    });
  } catch (err) {
    console.error('[auth/session GET] error:', err);
    return jsonResponse({ error: 'Authentication service temporarily unavailable.' }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!isCloudConfigured()) {
      return jsonResponse({ mode: 'local', authenticated: true });
    }

    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) {
      return jsonResponse({ error: csrf.error }, 403);
    }

    const bodyRes = await parseJsonBody<{
      memberName?: unknown;
      passcode?: unknown;
      website?: unknown; // bot honeypot
    }>(request, 8 * 1024);
    if (!bodyRes.ok) {
      return jsonResponse({ error: bodyRes.error }, bodyRes.status);
    }

    const ipHash = hashClientIp(request);

    // Persistent DB-backed rate limit & escalating lockout check
    const rate = await checkAuthRateLimit(ipHash);
    if (!rate.allowed) {
      return jsonResponse(
        {
          error: rate.reason || 'Too many failed attempts. Please wait and try again.',
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        429,
        { 'Retry-After': String(rate.retryAfterSeconds) }
      );
    }

    // Honeypot check: bots filling hidden fields are counted as failed attempts & rejected
    if (typeof bodyRes.data.website === 'string' && bodyRes.data.website.trim().length > 0) {
      await recordAuthAttempt(ipHash, false);
      return jsonResponse({ error: 'Invalid access code or name.' }, 401);
    }

    const memberName = sanitizeMemberName(bodyRes.data.memberName);
    if (!memberName) {
      return jsonResponse(
        { error: 'Please enter your name (2–60 characters).' },
        400
      );
    }

    const candidatePasscode =
      typeof bodyRes.data.passcode === 'string' ? bodyRes.data.passcode : '';

    // Memory-hard scrypt + constant-time verification
    const valid = verifyClubPasscode(candidatePasscode);
    await recordAuthAttempt(ipHash, valid);

    if (!valid) {
      return jsonResponse({ error: 'Invalid Club Access Code.' }, 401);
    }

    const { rawToken, session } = await createClubSession(memberName, ipHash);

    return jsonResponse(
      {
        mode: 'cloud',
        authenticated: true,
        memberName: session.memberName,
        expiresAt: session.expiresAt,
        blobEnabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
      },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(request, rawToken) }
    );
  } catch (err) {
    console.error('[auth/session POST] error:', err);
    return jsonResponse({ error: 'Could not sign in right now. Please try again.' }, 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    if (!isCloudConfigured()) {
      return jsonResponse({ ok: true });
    }

    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) {
      return jsonResponse({ error: csrf.error }, 403);
    }

    const url = new URL(request.url);
    const revokeAll = url.searchParams.get('all') === '1';

    if (revokeAll) {
      const session = await getAuthenticatedSession(request);
      if (!session) {
        return jsonResponse({ error: 'Unauthorized.' }, 401);
      }
      await revokeAllClubSessions();
    } else {
      await revokeCurrentSession(request);
    }

    return jsonResponse(
      { ok: true, signedOutAll: revokeAll },
      200,
      { 'Set-Cookie': buildClearSessionCookieHeader(request) }
    );
  } catch (err) {
    console.error('[auth/session DELETE] error:', err);
    return jsonResponse({ error: 'Sign out failed.' }, 500);
  }
}

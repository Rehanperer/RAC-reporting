import type { AiChatHistoryMessage, AiWorkspaceSnapshot, WritingStyleId } from '../../shared/aiTypes.js';
import { runGroqAssistant } from '../_lib/groq.js';
import {
  getAuthenticatedSession,
  isCloudConfigured,
  jsonResponse,
  parseJsonBody,
  verifyCsrfAndOrigin,
} from '../_lib/security.js';

// Simple per-instance sliding burst limiter (30 AI requests / 5 minutes per session/IP)
const recentHits = new Map<string, number[]>();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_HITS_PER_WINDOW = 30;

function checkAiBurstLimit(key: string): boolean {
  const now = Date.now();
  const list = (recentHits.get(key) ?? []).filter((ts) => now - ts < WINDOW_MS);
  if (list.length >= MAX_HITS_PER_WINDOW) {
    recentHits.set(key, list);
    return false;
  }
  list.push(now);
  recentHits.set(key, list);
  return true;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = verifyCsrfAndOrigin(request);
    if (!csrf.ok) {
      return jsonResponse({ error: csrf.error }, 403);
    }

    let rateKey = 'local';
    if (isCloudConfigured()) {
      const session = await getAuthenticatedSession(request);
      if (!session) {
        return jsonResponse({ error: 'Authentication required.' }, 401);
      }
      rateKey = session.tokenHash;
    }

    if (!checkAiBurstLimit(rateKey)) {
      return jsonResponse(
        { error: 'AI Copilot rate limit reached. Please wait a minute and try again.' },
        429
      );
    }

    const parsed = await parseJsonBody<{
      messages?: AiChatHistoryMessage[];
      snapshot?: AiWorkspaceSnapshot;
      writingStyle?: WritingStyleId;
      allowTools?: boolean;
    }>(request, 384 * 1024);

    if (!parsed.ok) {
      return jsonResponse({ error: parsed.error }, parsed.status);
    }

    const { messages, snapshot, writingStyle = 'district_citation', allowTools = true } = parsed.data;
    if (!Array.isArray(messages) || messages.length === 0 || !snapshot) {
      return jsonResponse({ error: 'Missing chat messages or workspace snapshot.' }, 400);
    }

    const result = await runGroqAssistant({
      messages,
      snapshot,
      writingStyle,
      allowTools,
    });

    return jsonResponse(result, 200);
  } catch (err) {
    console.error('[POST /api/ai/chat] error:', (err as Error).message);
    return jsonResponse(
      { error: (err as Error).message || 'AI assistant failed to respond.' },
      500
    );
  }
}

import {
  GROQ_AI_TOOLS,
  buildRotaractSystemPrompt,
  type AiActionCall,
  type AiChatHistoryMessage,
  type AiWorkspaceSnapshot,
  type WritingStyleId,
} from '../../shared/aiTypes.js';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
// Ordered from highest quality (120B flagship) to fast high-context fallbacks available on Groq
const MODEL_CASCADE = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
] as const;

function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export interface GroqAssistantRequest {
  messages: AiChatHistoryMessage[];
  snapshot: AiWorkspaceSnapshot;
  writingStyle: WritingStyleId;
  allowTools?: boolean;
}

export interface GroqAssistantResponse {
  reply: string;
  toolCalls: AiActionCall[];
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

interface GroqApiResponse {
  model?: string;
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: 'function';
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  error?: {
    message?: string;
    code?: string;
    type?: string;
  };
}

function safeParseToolArgs(raw: string | undefined): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function callGroqRaw(
  apiKey: string,
  payload: Record<string, unknown>
): Promise<{ status: number; data: GroqApiResponse }> {
  const res = await fetch(GROQ_CHAT_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  let data: GroqApiResponse = {};
  try {
    data = (await res.json()) as GroqApiResponse;
  } catch {
    data = { error: { message: `Groq returned HTTP ${res.status}` } };
  }
  return { status: res.status, data };
}

/**
 * Calls Groq's OpenAI-compatible chat completions API with full Rotaract domain context
 * and tool calling, including graceful automatic retry on tool_use_failed or 429 rate limits.
 */
export async function runGroqAssistant(req: GroqAssistantRequest): Promise<GroqAssistantResponse> {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }

  const systemPrompt = buildRotaractSystemPrompt(req.snapshot, req.writingStyle || 'district_citation');

  // Keep recent history bounded (last 24 messages) and drop any orphaned leading tool messages
  let recentSlice = req.messages.slice(-24);
  while (recentSlice.length > 0 && recentSlice[0].role === 'tool') {
    recentSlice = recentSlice.slice(1);
  }
  const trimmedHistory = recentSlice.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.tool_call_id || 'call_1',
        name: m.name || 'tool',
        content: m.content.slice(0, 6000),
      };
    }
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: 'assistant',
        content: m.content || '',
        tool_calls: m.tool_calls,
      };
    }
    return {
      role: m.role,
      content: m.content.slice(0, 12000),
    };
  });

  const baseMessages = [{ role: 'system', content: systemPrompt }, ...trimmedHistory];
  const useTools = req.allowTools !== false;

  const makePayload = (model: string, withTools: boolean, temp: number) => ({
    model,
    messages: baseMessages,
    temperature: temp,
    max_completion_tokens: 2800,
    ...(withTools ? { tools: GROQ_AI_TOOLS, tool_choice: 'auto', parallel_tool_calls: true } : {}),
  });

  // Cascade across available Groq models so 429 rate limits, 404 deprecations, or 503 blips never break the user
  let attempt: { status: number; data: GroqApiResponse } = {
    status: 500,
    data: { error: { message: 'No Groq model attempted.' } },
  };
  let chosenModel: string = MODEL_CASCADE[0];

  for (const model of MODEL_CASCADE) {
    chosenModel = model;
    attempt = await callGroqRaw(apiKey, makePayload(model, useTools, 0.35));

    // Retry once at low temperature if strict tool-call validator tripped, then retry text-only
    if (attempt.status === 400 && attempt.data.error?.code === 'tool_use_failed') {
      attempt = await callGroqRaw(apiKey, makePayload(model, useTools, 0.1));
      if (attempt.status === 400 && attempt.data.error?.code === 'tool_use_failed') {
        attempt = await callGroqRaw(apiKey, makePayload(model, false, 0.35));
      }
    }

    if (attempt.status >= 200 && attempt.status < 300) {
      break;
    }

    // Retry next model in cascade on rate-limit, unavailable model, or transient upstream error
    const code = attempt.data.error?.code || '';
    const retryable =
      attempt.status === 429 ||
      attempt.status === 413 ||
      attempt.status === 404 ||
      attempt.status === 503 ||
      attempt.status === 502 ||
      code === 'model_not_found' ||
      code === 'model_decommissioned';
    if (!retryable) {
      break;
    }
  }

  if (attempt.status < 200 || attempt.status >= 300) {
    const errMsg = attempt.data.error?.message || `AI service returned HTTP ${attempt.status}`;
    throw new Error(errMsg);
  }

  const msg = attempt.data.choices?.[0]?.message;
  const replyText = stripReasoningTags(msg?.content || '');
  const rawCalls = msg?.tool_calls ?? [];

  const toolCalls: AiActionCall[] = rawCalls
    .filter((tc) => tc.function?.name)
    .map((tc, idx) => ({
      id: tc.id || `call_${Date.now()}_${idx}`,
      name: tc.function!.name!,
      arguments: safeParseToolArgs(tc.function?.arguments),
    }));

  return {
    reply: replyText,
    toolCalls,
    model: attempt.data.model || chosenModel,
    rawAssistantMessage:
      rawCalls.length > 0
        ? {
            role: 'assistant',
            content: replyText,
            tool_calls: rawCalls.map((tc, idx) => ({
              id: tc.id || `call_${Date.now()}_${idx}`,
              type: 'function' as const,
              function: {
                name: tc.function?.name || '',
                arguments: tc.function?.arguments || '{}',
              },
            })),
          }
        : undefined,
  };
}

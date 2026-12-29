import {
  GROQ_AI_TOOLS,
  buildRotaractSystemPrompt,
  type AiActionCall,
  type AiChatHistoryMessage,
  type AiWorkspaceSnapshot,
  type WritingStyleId,
} from '../../shared/aiTypes.js';
import type { DropdownOption, SdgAutoMapResult, SdgAutoMapSuggestion, SdgMetadata } from '../../shared/types.js';
import {
  heuristicAutoMapSdgsAndRotary,
  matchOfficialRotaryOption,
  matchOfficialSdgOption,
} from '../../shared/sdgMapper.js';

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

export async function runGroqSdgAutoMapper(params: {
  reportText: string;
  sdgs: SdgMetadata[];
  rotaryFocusAreas: DropdownOption[];
}): Promise<SdgAutoMapResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || !params.reportText.trim()) {
    return heuristicAutoMapSdgsAndRotary(params.reportText, params.sdgs, params.rotaryFocusAreas);
  }

  const sdgCatalog = params.sdgs
    .map((s) => `SDG ${s.number} (${s.mainGoal}): ${s.options.map((o) => o.value).join(' | ')}`)
    .join('\n');
  const rotaryCatalog = params.rotaryFocusAreas.map((r) => r.value).join(' | ');

  const systemPrompt = [
    'You are an expert Rotaract District 3220 & Rotary International reporting advisor.',
    'Analyze the project details and select ONLY the most genuinely relevant UN SDG sub-goals (typically 2 to 5, never pad weak matches) and top 1 to 3 Rotary Focus Areas.',
    'CRITICAL: You MUST choose exact verbatim strings from the Official Catalog provided below.',
    'Return ONLY valid JSON with this exact shape:',
    '{"sdgs":[{"sdgNumber":13,"subGoalValue":"exact catalog option","reason":"1 concise sentence explaining why this project meets it","confidence":"high"}],"rotaryFocusAreas":[{"value":"exact rotary option","reason":"1 concise sentence"}],"summaryNote":"1 short summary sentence"}',
  ].join('\n');

  const userPrompt = `PROJECT DETAILS:\n${params.reportText.slice(0, 5000)}\n\nOFFICIAL SDG CATALOG:\n${sdgCatalog}\n\nOFFICIAL ROTARY FOCUS AREAS:\n${rotaryCatalog}`;

  for (const model of MODEL_CASCADE) {
    try {
      const resp = await fetch(GROQ_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 1200,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as GroqApiResponse;
      const raw = stripReasoningTags(data.choices?.[0]?.message?.content || '');
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;

      const parsed = JSON.parse(jsonMatch[0]) as {
        sdgs?: Array<{ sdgNumber?: number; subGoalValue?: string; reason?: string; confidence?: string }>;
        rotaryFocusAreas?: Array<{ value?: string; reason?: string }>;
        summaryNote?: string;
      };

      const mappedSdgs: SdgAutoMapSuggestion[] = [];
      const seenSdg = new Set<number>();
      for (const item of parsed.sdgs ?? []) {
        const num = Number(item.sdgNumber);
        if (!Number.isInteger(num) || num < 1 || num > 17 || seenSdg.has(num)) continue;
        const matched = matchOfficialSdgOption(params.sdgs, num, String(item.subGoalValue || ''));
        if (!matched) continue;
        seenSdg.add(num);
        mappedSdgs.push({
          sdgNumber: matched.sdg.number,
          sdgLabel: matched.sdg.label,
          mainGoal: matched.sdg.mainGoal,
          subGoalValue: matched.option.value,
          reason: String(item.reason || 'Directly aligns with project activities and impact.').slice(0, 220),
          confidence: item.confidence === 'medium' ? 'medium' : 'high',
        });
      }

      const mappedRotary: Array<{ value: string; reason: string }> = [];
      const seenRotary = new Set<string>();
      for (const item of parsed.rotaryFocusAreas ?? []) {
        const matched = matchOfficialRotaryOption(params.rotaryFocusAreas, String(item.value || ''));
        if (!matched || seenRotary.has(matched.value)) continue;
        seenRotary.add(matched.value);
        mappedRotary.push({
          value: matched.value,
          reason: String(item.reason || 'Aligns with Rotary International focus area.').slice(0, 220),
        });
        if (mappedRotary.length >= 3) break;
      }

      if (mappedSdgs.length > 0 || mappedRotary.length > 0) {
        return {
          sdgs: mappedSdgs,
          rotaryFocusAreas: mappedRotary,
          summaryNote:
            String(parsed.summaryNote || '').trim() ||
            `Matched ${mappedSdgs.length} UN SDG sub-goal(s) and ${mappedRotary.length} Rotary Focus Area(s).`,
          source: 'groq',
        };
      }
    } catch {
      // Try next model or heuristic fallback
    }
  }

  return heuristicAutoMapSdgsAndRotary(params.reportText, params.sdgs, params.rotaryFocusAreas);
}

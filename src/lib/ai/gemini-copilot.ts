export type AiCopilotTaskType =
  | 'MENU_DESCRIPTION'
  | 'PROMOTION_COPY'
  | 'REVIEW_THEMES'
  | 'COMBO_SUGGESTIONS';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const GEMINI_REQUEST_TIMEOUT_MS = 15_000;

/**
 * Strips any accidental PII keys or patterns (phones, emails, tokens, addresses)
 * before sending aggregated context strings to Gemini.
 */
export function stripPiiFromAiContext(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }

  const bannedKeys = new Set([
    'phone',
    'customerphone',
    'email',
    'customeremail',
    'address',
    'deliveryaddress',
    'token',
    'password',
    'secret',
    'apikey',
  ]);

  const redactString = (str: string): string =>
    str
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
      .replace(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, '[redacted-phone]')
      .trim()
      .slice(0, 1200);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (bannedKeys.has(k.toLowerCase())) continue;
    if (typeof v === 'string') {
      out[k] = redactString(v);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = v
        .slice(0, 25)
        .map((item) =>
          typeof item === 'string'
            ? redactString(item)
            : typeof item === 'number' || typeof item === 'boolean'
              ? item
              : typeof item === 'object' && item !== null
                ? stripPiiFromAiContext(item)
                : null
        )
        .filter((x) => x !== null);
    } else if (typeof v === 'object' && v !== null) {
      out[k] = stripPiiFromAiContext(v);
    }
  }
  return out;
}

export function buildGeminiPromptForTask(
  task: AiCopilotTaskType,
  sanitizedContext: Record<string, unknown>
): string {
  const ctxJson = JSON.stringify(sanitizedContext);

  switch (task) {
    case 'MENU_DESCRIPTION':
      return [
        'You are helping a campus pizza and burger kitchen manager at Lovely Professional University (Food Square, Phagwara, India) draft a short menu description.',
        'Write a crisp, appetizing 1-2 sentence menu card description in plain English. Do NOT invent claims about organic/stone ovens/imported cheese unless present in context. Prices are INR.',
        `Dish Context: ${ctxJson}`,
      ].join('\n');

    case 'PROMOTION_COPY':
      return [
        'Draft 2 short, punchy WhatsApp & hostel notice promo options (each under 180 characters) for university students at Oven Xpress Food Square. Use ₹ for Indian Rupees.',
        'Never include misleading countdown scarcity. Mark cleanly as draft.',
        `Promo Context: ${ctxJson}`,
      ].join('\n');

    case 'REVIEW_THEMES':
      return [
        'Summarize these anonymized customer ratings & comments for a campus restaurant manager.',
        'Output 3 short bulleted Strengths, 3 short Areas to Improve, and 1 practical kitchen action item. Never invent customer names.',
        `Aggregate Reviews: ${ctxJson}`,
      ].join('\n');

    case 'COMBO_SUGGESTIONS':
      return [
        'Suggest 3 student-friendly meal combo ideas (with suggested combo bundle price in INR ₹ giving 10-15% savings) using only the provided active menu items/velocity stats.',
        'Keep prices realistic for campus budgets and briefly explain why each pair works together.',
        `Menu & Velocity Data: ${ctxJson}`,
      ].join('\n');
  }
}

export interface GeminiGenerationResponse {
  text: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export async function callGeminiFlashCopilot(params: {
  task: AiCopilotTaskType;
  context: Record<string, unknown>;
  apiKey?: string;
  model?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<GeminiGenerationResponse> {
  const apiKey = params.apiKey ?? process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const model =
    params.model?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_GEMINI_MODEL;

  const cleanContext = stripPiiFromAiContext(params.context);
  const prompt = buildGeminiPromptForTask(params.task, cleanContext);
  const fetchImpl = params.fetchFn ?? fetch;

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    params.timeoutMs ?? GEMINI_REQUEST_TIMEOUT_MS
  );

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: Math.min(800, Math.max(80, params.maxOutputTokens ?? 350)),
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `Gemini API responded with HTTP ${response.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`
      );
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!text) {
      throw new Error('Gemini API returned an empty draft.');
    }

    return {
      text,
      model,
      promptTokens: payload.usageMetadata?.promptTokenCount ?? 0,
      completionTokens: payload.usageMetadata?.candidatesTokenCount ?? 0,
      totalTokens: payload.usageMetadata?.totalTokenCount ?? 0,
    };
  } finally {
    clearTimeout(timeout);
  }
}

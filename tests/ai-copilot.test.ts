import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeminiPromptForTask,
  callGeminiFlashCopilot,
  stripPiiFromAiContext,
} from '../src/lib/ai/gemini-copilot';

test('stripPiiFromAiContext scrubs banned PII fields and phone/email strings', () => {
  const cleaned = stripPiiFromAiContext({
    dishName: 'Margherita',
    customerPhone: '+91 9876543210',
    email: 'student@lpu.in',
    reviewNote: 'Loved it, call me at 9876543210 or mail foo.bar@lpu.co.in',
  });

  assert.equal('customerPhone' in cleaned, false);
  assert.equal('email' in cleaned, false);
  assert.equal(cleaned.dishName, 'Margherita');
  assert.ok(String(cleaned.reviewNote).includes('[redacted-phone]'));
  assert.ok(String(cleaned.reviewNote).includes('[redacted-email]'));
});

test('callGeminiFlashCopilot calls Gemini REST endpoint with scrubbed prompt and returns token metadata', async () => {
  let capturedUrl = '';
  let capturedBody = '';

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = String(init?.body || '');
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: 'Crisp oven-baked pizza topped with peri-peri paneer.' }],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 42,
          candidatesTokenCount: 15,
          totalTokenCount: 57,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await callGeminiFlashCopilot({
    task: 'MENU_DESCRIPTION',
    context: { name: 'Peri Paneer Pizza', customerPhone: '9876543210' },
    apiKey: 'fake-gemini-key',
    model: 'gemini-2.5-flash',
    fetchFn: mockFetch,
  });

  assert.ok(capturedUrl.includes('gemini-2.5-flash:generateContent'));
  assert.equal(capturedBody.includes('9876543210'), false);
  assert.equal(res.text, 'Crisp oven-baked pizza topped with peri-peri paneer.');
  assert.equal(res.totalTokens, 57);
  assert.equal(res.model, 'gemini-2.5-flash');
});

test('buildGeminiPromptForTask returns structured prompt without leaking claims', () => {
  const prompt = buildGeminiPromptForTask('COMBO_SUGGESTIONS', {
    catalog: [{ name: 'Cheeseburger', priceInr: 149 }],
  });
  assert.ok(prompt.includes('student-friendly meal combo'));
  assert.ok(prompt.includes('Cheeseburger'));
});

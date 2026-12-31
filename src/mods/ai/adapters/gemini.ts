import { keyRejected, postJson, type Refusal, refusalError, unreadable } from './http.js';
import { bag, type Complete, finish, list } from './types.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

/** Gemini answers 400 (not 401) for a bad key; the reason sits in error.details[]. */
function classify(refusal: Refusal) {
  const details = list(bag(bag(refusal.body).error).details).map(bag);
  if (refusal.status === 400 && details.some((d) => d.reason === 'API_KEY_INVALID')) {
    return keyRejected();
  }
  return refusalError(refusal.status);
}

/**
 * Gemini generateContent. The key goes in the x-goog-api-key header, never in the URL; the
 * model in the path comes from the allow-list only.
 */
export const gemini: Complete = async (key, model, request) => {
  const json = await postJson(
    'GEMINI',
    `${BASE}${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': key.reveal() },
    {
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
      generationConfig: { maxOutputTokens: request.maxTokens },
    },
    classify,
  );
  const parts = list(bag(bag(list(bag(json).candidates)[0]).content).parts).map(bag);
  const out = finish(parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join(''));
  if (out === null) throw unreadable();
  return out;
};

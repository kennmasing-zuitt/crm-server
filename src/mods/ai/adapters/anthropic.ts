import { postJson, unreadable } from './http.js';
import { bag, type Complete, finish, list } from './types.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';

/** Anthropic Messages API. The key goes in the x-api-key header only. */
export const anthropic: Complete = async (key, model, request) => {
  const json = await postJson(
    'ANTHROPIC',
    ENDPOINT,
    { 'x-api-key': key.reveal(), 'anthropic-version': '2023-06-01' },
    {
      model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: [{ role: 'user', content: request.prompt }],
    },
  );
  const text = list(bag(json).content)
    .map(bag)
    .filter((part) => part.type === 'text')
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
  const out = finish(text);
  if (out === null) throw unreadable();
  return out;
};

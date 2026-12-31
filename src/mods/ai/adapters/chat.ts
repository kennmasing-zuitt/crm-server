import type { AiProvider } from '../../../generated/graphql.js';
import { postJson, unreadable } from './http.js';
import { bag, type Complete, finish, list } from './types.js';

/**
 * OpenAI-style chat completions (OpenAI and OpenRouter share the shape). The key goes in the
 * Authorization header only.
 */
function chat(provider: AiProvider, url: string, tokensField: string): Complete {
  return async (key, model, request) => {
    const json = await postJson(
      provider,
      url,
      { authorization: `Bearer ${key.reveal()}` },
      {
        model,
        [tokensField]: request.maxTokens,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.prompt },
        ],
      },
    );
    const first = bag(list(bag(json).choices)[0]);
    const out = finish(bag(first.message).content);
    if (out === null) throw unreadable();
    return out;
  };
}

export const openai = chat(
  'OPENAI',
  'https://api.openai.com/v1/chat/completions',
  'max_completion_tokens',
);
export const openrouter = chat(
  'OPENROUTER',
  'https://openrouter.ai/api/v1/chat/completions',
  'max_tokens',
);

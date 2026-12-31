import type { AiProvider } from '../../../generated/graphql.js';
import { postJson, unreadable } from './http.js';
import { bag, type Complete, finish, list } from './types.js';

/**
 * OpenAI-style chat completions (OpenAI and OpenRouter share the shape). The key goes in the
 * Authorization header only. `extra` holds fixed body fields of one provider.
 */
function chat(
  provider: AiProvider,
  url: string,
  tokensField: string,
  extra: Readonly<Record<string, string>> = {},
): Complete {
  return async (key, model, request) => {
    const json = await postJson(
      provider,
      url,
      { authorization: `Bearer ${key.reveal()}` },
      {
        model,
        ...extra,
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

// The GPT-6 models reason by default (effort medium), and reasoning tokens count against
// max_completion_tokens: a short draft could come back empty. Both allow-listed models document
// reasoning effort `none` on Chat Completions.
export const openai = chat(
  'OPENAI',
  'https://api.openai.com/v1/chat/completions',
  'max_completion_tokens',
  { reasoning_effort: 'none' },
);
export const openrouter = chat(
  'OPENROUTER',
  'https://openrouter.ai/api/v1/chat/completions',
  'max_tokens',
);

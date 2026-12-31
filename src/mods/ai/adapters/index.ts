import type { AiProvider } from '../../../generated/graphql.js';
import { anthropic } from './anthropic.js';
import { openai, openrouter } from './chat.js';
import { gemini } from './gemini.js';
import type { Complete } from './types.js';

export type { CompletionRequest, Complete } from './types.js';

export const ADAPTERS: Readonly<Record<AiProvider, Complete>> = {
  ANTHROPIC: anthropic,
  OPENAI: openai,
  GEMINI: gemini,
  OPENROUTER: openrouter,
};

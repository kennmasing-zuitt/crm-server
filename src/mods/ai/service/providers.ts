import type { AiProvider } from '../../../generated/graphql.js';

/**
 * The four providers and their fixed hosts (DECISIONS row 4, plan C section 6). No visitor-supplied
 * URL exists anywhere: the host comes from here, the model from the allow-list below.
 */
export interface ProviderDef {
  host: string;
  /** Allow-listed models; the first is the default. */
  models: readonly [string, ...string[]];
}

export const PROVIDERS: Readonly<Record<AiProvider, ProviderDef>> = {
  ANTHROPIC: { host: 'api.anthropic.com', models: ['claude-haiku-4-5', 'claude-sonnet-4-5'] },
  OPENAI: { host: 'api.openai.com', models: ['gpt-4o-mini', 'gpt-4.1-mini'] },
  GEMINI: {
    host: 'generativelanguage.googleapis.com',
    models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
  },
  OPENROUTER: {
    host: 'openrouter.ai',
    models: ['openai/gpt-4o-mini', 'anthropic/claude-haiku-4.5', 'google/gemini-2.5-flash'],
  },
};

export const AI_PROVIDERS = Object.keys(PROVIDERS) as AiProvider[];

/** Every host the adapters may call. A URL on any other host is refused before fetch. */
export const ALLOWED_HOSTS: ReadonlySet<string> = new Set(
  Object.values(PROVIDERS).map((def) => def.host),
);

export const isProvider = (value: unknown): value is AiProvider =>
  typeof value === 'string' && (AI_PROVIDERS as string[]).includes(value);

export const isAllowedModel = (provider: AiProvider, model: unknown): model is string =>
  typeof model === 'string' && PROVIDERS[provider].models.includes(model);
